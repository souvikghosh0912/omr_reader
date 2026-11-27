/**
 * The AI provider abstraction.
 *
 * Business logic never talks to a model directly: it asks for a *role*
 * (vision, document extraction, interpretation) and the registry resolves
 * that role to a configured adapter and model. Swapping models — or swapping
 * the whole provider — is therefore a configuration change, not a code
 * change.
 */

/** The jobs the application needs an AI model for. */
export type AIRole = 'vision' | 'document' | 'interpretation';

/** The wire protocols the application knows how to speak. */
export type AdapterKind =
  /** OpenAI-compatible `/v1/chat/completions`, used for vision and text. */
  | 'openai-chat'
  /** NVIDIA Nemotron Parse `/v1/parse`, a multipart document endpoint. */
  | 'nim-parse'
  /** NVIDIA NIM OCR `/v1/ocr`, a multipart image endpoint. */
  | 'nim-ocr';

/** A resolved configuration for one AI role. */
export interface ModelConfiguration {
  role: AIRole;
  adapterKind: AdapterKind;
  /** Base URL of the provider, without a trailing slash. */
  baseUrl: string;
  /** The provider's model identifier. */
  model: string;
  /** The bearer token. Never logged, never returned to the client. */
  apiKey: string;
  temperature: number;
  maxTokens: number;
  timeoutMs: number;
  maxRetries: number;
}

/** A single text part of a prompt. */
export interface TextPart {
  type: 'text';
  text: string;
}

/** A single image part of a prompt. */
export interface ImagePart {
  type: 'image_url';
  image_url: {
    /** A data URI or a remote URL. */
    url: string;
    /** Optional detail hint understood by some vision models. */
    detail?: 'low' | 'high' | 'auto';
  };
}

export type ContentPart = TextPart | ImagePart;

export interface ChatMessage {
  role: 'system' | 'user' | 'assistant';
  content: string | ContentPart[];
}

/** The result of a chat-style completion. */
export interface ChatResult {
  /** The assistant's text. */
  text: string;
  /** Token usage reported by the provider, when available. */
  usage?: {
    promptTokens?: number;
    completionTokens?: number;
    totalTokens?: number;
  };
  /** The raw provider response, for debugging and structured output parsing. */
  raw: unknown;
}

/** The result of a document parsing call. */
export interface DocumentResult {
  /** The extracted document content. */
  content: string;
  /** Token usage reported by the provider, when available. */
  usage?: {
    outputTokens?: number;
    promptTokens?: number;
    completionTokens?: number;
    totalTokens?: number;
  };
  /** The raw provider response. */
  raw: unknown;
}

/**
 * The contract every AI adapter implements.
 *
 * Adapters are deliberately dumb: they send a request and return what the
 * provider said. All interpretation of the result happens in the
 * orchestration layer.
 */
export interface AIAdapter {
  readonly kind: AdapterKind;
  /** Runs a chat-style completion (text and/or images). */
  chat(
    configuration: ModelConfiguration,
    messages: ChatMessage[],
    signal?: AbortSignal,
  ): Promise<ChatResult>;
  /** Runs a document parsing call over one or more page images. */
  parseDocument(
    configuration: ModelConfiguration,
    pages: Array<{ buffer: Buffer; mimeType: string }>,
    options: { maxOutputTokens?: number },
    signal?: AbortSignal,
  ): Promise<DocumentResult>;
}
