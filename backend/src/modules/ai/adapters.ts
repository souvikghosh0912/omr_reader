import { AIProviderError } from '../../lib/errors.js';
import type {
  AIAdapter,
  AdapterKind,
  ChatMessage,
  ChatResult,
  ContentPart,
  DocumentResult,
  ModelConfiguration,
} from './types.js';

/**
 * Shared HTTP behaviour for every adapter: timeouts, retries with
 * exponential backoff, and error translation.
 */
abstract class BaseAdapter implements AIAdapter {
  abstract readonly kind: AdapterKind;

  async chat(
    configuration: ModelConfiguration,
    messages: ChatMessage[],
    signal?: AbortSignal,
  ): Promise<ChatResult> {
    return this.withRetries(configuration, signal, () => this.doChat(configuration, messages, signal));
  }

  async parseDocument(
    configuration: ModelConfiguration,
    pages: Array<{ buffer: Buffer; mimeType: string }>,
    options: { maxOutputTokens?: number },
    signal?: AbortSignal,
  ): Promise<DocumentResult> {
    return this.withRetries(configuration, signal, () =>
      this.doParseDocument(configuration, pages, options, signal),
    );
  }

  protected abstract doChat(
    configuration: ModelConfiguration,
    messages: ChatMessage[],
    signal?: AbortSignal,
  ): Promise<ChatResult>;

  protected abstract doParseDocument(
    configuration: ModelConfiguration,
    pages: Array<{ buffer: Buffer; mimeType: string }>,
    options: { maxOutputTokens?: number },
    signal?: AbortSignal,
  ): Promise<DocumentResult>;

  /**
   * Retries transient failures with exponential backoff.
   *
   * Only server-side errors and rate limits are retried; a bad request is
   * the caller's mistake and is surfaced immediately.
   */
  protected async withRetries<T>(
    configuration: ModelConfiguration,
    signal: AbortSignal | undefined,
    operation: () => Promise<T>,
  ): Promise<T> {
    const attempts = Math.max(0, configuration.maxRetries) + 1;
    let lastError: unknown;

    for (let attempt = 0; attempt < attempts; attempt += 1) {
      try {
        return await operation();
      } catch (error) {
        lastError = error;

        const status = error instanceof AIProviderError ? error.providerStatus : undefined;
        const retryable = status === undefined || status === 429 || status >= 500;

        if (!retryable || attempt === attempts - 1) break;

        const backoff = Math.min(8000, 500 * 2 ** attempt);
        await delay(backoff, signal);
      }
    }

    if (lastError instanceof AIProviderError) throw lastError;
    throw new AIProviderError(
      lastError instanceof Error ? lastError.message : 'The AI provider request failed.',
      undefined,
    );
  }
}

function delay(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(new AIProviderError('The request was cancelled.'));
      return;
    }

    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort);
      resolve();
    }, ms);

    function onAbort(): void {
      clearTimeout(timer);
      reject(new AIProviderError('The request was cancelled.'));
    }

    signal?.addEventListener('abort', onAbort, { once: true });
  });
}

/**
 * Adapter for NVIDIA's OpenAI-compatible chat completions endpoint.
 *
 * This is the shape used by the hosted `integrate.api.nvidia.com` service
 * and by self-hosted NIM containers, and it carries both text and image
 * prompts.
 */
export class OpenAIChatAdapter extends BaseAdapter {
  readonly kind: AdapterKind = 'openai-chat';

  protected async doChat(
    configuration: ModelConfiguration,
    messages: ChatMessage[],
    signal?: AbortSignal,
  ): Promise<ChatResult> {
    const response = await this.post(
      configuration,
      '/v1/chat/completions',
      {
        model: configuration.model,
        messages: messages.map((message) => ({
          role: message.role,
          content:
            typeof message.content === 'string'
              ? message.content
              : message.content.map((part) =>
                  part.type === 'text'
                    ? { type: 'text', text: part.text }
                    : { type: 'image_url', image_url: part.image_url },
                ),
        })),
        temperature: configuration.temperature,
        max_tokens: configuration.maxTokens,
        stream: false,
      },
      signal,
    );

    const choice = (response as { choices?: Array<{ message?: { content?: unknown } }> }).choices?.[0];
    const content = choice?.message?.content;

    if (typeof content === 'string') {
      return { text: content, usage: readUsage(response), raw: response };
    }

    if (Array.isArray(content)) {
      // Some providers return the content as a list of parts.
      const text = content
        .map((part) =>
          typeof part === 'string'
            ? part
            : typeof part === 'object' && part !== null && 'text' in part
              ? String((part as { text: unknown }).text)
              : '',
        )
        .join('');
      return { text, usage: readUsage(response), raw: response };
    }

    throw new AIProviderError('The AI provider returned an unexpected response.', 502, response);
  }

  protected async doParseDocument(
    configuration: ModelConfiguration,
    pages: Array<{ buffer: Buffer; mimeType: string }>,
    options: { maxOutputTokens?: number },
    signal?: AbortSignal,
  ): Promise<DocumentResult> {
    // Fall back to a vision chat over the page images when the model has no
    // dedicated parsing endpoint.
    const content: ContentPart[] = [
      {
        type: 'text',
        text:
          options.maxOutputTokens !== undefined
            ? `Extract the full text of this document page. Be exhaustive and preserve the reading order.`
            : 'Extract the full text of this document page. Be exhaustive and preserve the reading order.',
      },
    ];

    for (const page of pages) {
      content.push({
        type: 'image_url',
        image_url: { url: `data:${page.mimeType};base64,${page.buffer.toString('base64')}` },
      });
    }

    const result = await this.doChat(configuration, [{ role: 'user', content }], signal);
    return { content: result.text, usage: result.usage, raw: result.raw };
  }

  private async post(
    configuration: ModelConfiguration,
    path: string,
    body: unknown,
    signal?: AbortSignal,
  ): Promise<unknown> {
    const url = `${configuration.baseUrl.replace(/\/+$/, '')}${path}`;

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), configuration.timeoutMs);
    signal?.addEventListener('abort', () => controller.abort(), { once: true });

    try {
      const response = await fetch(url, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${configuration.apiKey}`,
          Accept: 'application/json',
        },
        body: JSON.stringify(body),
        signal: controller.signal,
      });

      if (!response.ok) {
        const text = await response.text().catch(() => '');
        throw new AIProviderError(
          `The AI provider rejected the request (HTTP ${response.status}).`,
          response.status,
          text.slice(0, 2000),
        );
      }

      return (await response.json()) as unknown;
    } catch (error) {
      if (error instanceof AIProviderError) throw error;
      if ((error as Error).name === 'AbortError') {
        throw new AIProviderError(
          `The AI provider did not respond within ${configuration.timeoutMs}ms.`,
          504,
        );
      }
      throw new AIProviderError(
        `The AI provider could not be reached: ${(error as Error).message}`,
        502,
      );
    } finally {
      clearTimeout(timer);
    }
  }
}

function readUsage(response: unknown): ChatResult['usage'] {
  const usage = (response as { usage?: Record<string, unknown> }).usage;
  if (!usage) return undefined;

  const promptTokens = typeof usage.prompt_tokens === 'number' ? usage.prompt_tokens : undefined;
  const completionTokens =
    typeof usage.completion_tokens === 'number' ? usage.completion_tokens : undefined;
  const totalTokens = typeof usage.total_tokens === 'number' ? usage.total_tokens : undefined;

  return { promptTokens, completionTokens, totalTokens };
}

/**
 * Adapter for NVIDIA Nemotron Parse.
 *
 * The native endpoint accepts one rendered page as a multipart upload and
 * answers with Markdown that interleaves the text with coordinate and
 * layout-class tokens — exactly the "raw extraction" the importer needs.
 */
export class NemotronParseAdapter extends BaseAdapter {
  readonly kind: AdapterKind = 'nim-parse';

  protected async doChat(
    configuration: ModelConfiguration,
    messages: ChatMessage[],
    signal?: AbortSignal,
  ): Promise<ChatResult> {
    // Nemotron Parse is not a chat model. A chat request is routed through
    // the OpenAI-compatible endpoint, which the hosted service also serves.
    const response = await this.postJson(
      configuration,
      '/v1/chat/completions',
      {
        model: configuration.model,
        messages,
        temperature: configuration.temperature,
        max_tokens: configuration.maxTokens,
        stream: false,
      },
      signal,
    );

    const choice = (response as { choices?: Array<{ message?: { content?: unknown } }> }).choices?.[0];
    const text = choice?.message?.content;

    if (typeof text !== 'string') {
      throw new AIProviderError('The AI provider returned an unexpected response.', 502, response);
    }

    return { text, usage: readUsage(response), raw: response };
  }

  protected async doParseDocument(
    configuration: ModelConfiguration,
    pages: Array<{ buffer: Buffer; mimeType: string }>,
    options: { maxOutputTokens?: number },
    signal?: AbortSignal,
  ): Promise<DocumentResult> {
    if (pages.length === 0) {
      throw new AIProviderError('No pages were provided to the document parser.', 400);
    }

    const form = new FormData();
    const page = pages[0] as { buffer: Buffer; mimeType: string };
    form.append(
      'document',
      new Blob([new Uint8Array(page.buffer)], { type: page.mimeType }),
      `page.${page.mimeType === 'image/png' ? 'png' : 'jpg'}`,
    );

    if (options.maxOutputTokens !== undefined) {
      form.append(
        'options',
        JSON.stringify({ decoding: { max_output_tokens: options.maxOutputTokens } }),
      );
    }

    const response = await this.postMultipart(configuration, '/v1/parse', form, signal);
    const content = (response as { content?: unknown }).content;

    if (typeof content !== 'string') {
      throw new AIProviderError('The document parser returned an unexpected response.', 502, response);
    }

    const usage = (response as { usage?: { output_tokens?: number } }).usage;

    return {
      content,
      usage: usage ? { outputTokens: usage.output_tokens } : undefined,
      raw: response,
    };
  }

  private async postJson(
    configuration: ModelConfiguration,
    path: string,
    body: unknown,
    signal?: AbortSignal,
  ): Promise<unknown> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), configuration.timeoutMs);
    signal?.addEventListener('abort', () => controller.abort(), { once: true });

    try {
      const response = await fetch(
        `${configuration.baseUrl.replace(/\/+$/, '')}${path}`,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${configuration.apiKey}`,
            Accept: 'application/json',
          },
          body: JSON.stringify(body),
          signal: controller.signal,
        },
      );

      if (!response.ok) {
        const text = await response.text().catch(() => '');
        throw new AIProviderError(
          `The AI provider rejected the request (HTTP ${response.status}).`,
          response.status,
          text.slice(0, 2000),
        );
      }

      return (await response.json()) as unknown;
    } catch (error) {
      if (error instanceof AIProviderError) throw error;
      if ((error as Error).name === 'AbortError') {
        throw new AIProviderError(
          `The AI provider did not respond within ${configuration.timeoutMs}ms.`,
          504,
        );
      }
      throw new AIProviderError(
        `The AI provider could not be reached: ${(error as Error).message}`,
        502,
      );
    } finally {
      clearTimeout(timer);
    }
  }

  private async postMultipart(
    configuration: ModelConfiguration,
    path: string,
    form: FormData,
    signal?: AbortSignal,
  ): Promise<unknown> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), configuration.timeoutMs);
    signal?.addEventListener('abort', () => controller.abort(), { once: true });

    try {
      const response = await fetch(
        `${configuration.baseUrl.replace(/\/+$/, '')}${path}`,
        {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${configuration.apiKey}`,
            Accept: 'application/json',
          },
          body: form,
          signal: controller.signal,
        },
      );

      if (!response.ok) {
        const text = await response.text().catch(() => '');
        throw new AIProviderError(
          `The document parser rejected the request (HTTP ${response.status}).`,
          response.status,
          text.slice(0, 2000),
        );
      }

      return (await response.json()) as unknown;
    } catch (error) {
      if (error instanceof AIProviderError) throw error;
      if ((error as Error).name === 'AbortError') {
        throw new AIProviderError(
          `The document parser did not respond within ${configuration.timeoutMs}ms.`,
          504,
        );
      }
      throw new AIProviderError(
        `The document parser could not be reached: ${(error as Error).message}`,
        502,
      );
    } finally {
      clearTimeout(timer);
    }
  }
}

/**
 * Adapter for NVIDIA's OCR endpoint.
 *
 * The endpoint takes one image as a multipart upload and answers with the
 * recognised text and per-line confidence.
 */
export class NvidiaOcrAdapter extends BaseAdapter {
  readonly kind: AdapterKind = 'nim-ocr';

  protected async doChat(
    configuration: ModelConfiguration,
    messages: ChatMessage[],
    signal?: AbortSignal,
  ): Promise<ChatResult> {
    throw new AIProviderError(
      'The OCR endpoint does not support chat completions. Assign a chat-capable model to this role.',
      400,
    );
  }

  protected async doParseDocument(
    configuration: ModelConfiguration,
    pages: Array<{ buffer: Buffer; mimeType: string }>,
    _options: { maxOutputTokens?: number },
    signal?: AbortSignal,
  ): Promise<DocumentResult> {
    if (pages.length === 0) {
      throw new AIProviderError('No pages were provided to the OCR endpoint.', 400);
    }

    const form = new FormData();
    const page = pages[0] as { buffer: Buffer; mimeType: string };
    form.append(
      'image',
      new Blob([new Uint8Array(page.buffer)], { type: page.mimeType }),
      `page.${page.mimeType === 'image/png' ? 'png' : 'jpg'}`,
    );

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), configuration.timeoutMs);
    signal?.addEventListener('abort', () => controller.abort(), { once: true });

    try {
      const response = await fetch(
        `${configuration.baseUrl.replace(/\/+$/, '')}/v1/ocr`,
        {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${configuration.apiKey}`,
            Accept: 'application/json',
          },
          body: form,
          signal: controller.signal,
        },
      );

      if (!response.ok) {
        const text = await response.text().catch(() => '');
        throw new AIProviderError(
          `The OCR endpoint rejected the request (HTTP ${response.status}).`,
          response.status,
          text.slice(0, 2000),
        );
      }

      const payload = (await response.json()) as {
        text?: Array<{ text?: string; confidence?: number }>;
        result?: { text?: string };
      };

      const lines = (payload.text ?? [])
        .map((entry) => entry.text ?? '')
        .filter((line) => line.trim().length > 0);

      const content = lines.length > 0 ? lines.join('\n') : (payload.result?.text ?? '');

      return { content, raw: payload };
    } catch (error) {
      if (error instanceof AIProviderError) throw error;
      if ((error as Error).name === 'AbortError') {
        throw new AIProviderError(
          `The OCR endpoint did not respond within ${configuration.timeoutMs}ms.`,
          504,
        );
      }
      throw new AIProviderError(
        `The OCR endpoint could not be reached: ${(error as Error).message}`,
        502,
      );
    } finally {
      clearTimeout(timer);
    }
  }
}

/** The adapters the application knows about, keyed by kind. */
export const ADAPTERS: Record<AdapterKind, () => AIAdapter> = {
  'openai-chat': () => new OpenAIChatAdapter(),
  'nim-parse': () => new NemotronParseAdapter(),
  'nim-ocr': () => new NvidiaOcrAdapter(),
};

/** Creates the adapter for a kind. */
export function createAdapter(kind: AdapterKind): AIAdapter {
  const factory = ADAPTERS[kind];
  if (!factory) {
    throw new AIProviderError(`Unknown AI adapter: ${kind}`, 400);
  }
  return factory();
}
