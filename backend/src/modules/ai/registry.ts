import { prisma } from '../../db/prisma.js';
import { decryptSecret } from '../../lib/crypto.js';
import { AIProviderError } from '../../lib/errors.js';
import type { Env } from '../../config/env.js';
import type { AIRole, AdapterKind, ModelConfiguration } from './types.js';

/**
 * The default model configuration.
 *
 * It works out of the box against NVIDIA's hosted NIM catalog: a user only
 * has to configure a key if they want to use a different model or bring their
 * own credentials.
 */
export const DEFAULT_MODELS: Record<AIRole, { adapterKind: AdapterKind; model: string }> = {
  // Reads the printed details on a scanned sheet (roll number, exam name).
  vision: { adapterKind: 'openai-chat', model: 'nvidia/nemotron-3.5-super-vl-120b-a12b' },
  // Extracts the raw content of an uploaded answer-key document.
  document: { adapterKind: 'openai-chat', model: 'nvidia/nemotron-3.5-super-vl-120b-a12b' },
  // Turns that raw content into a normalised answer key.
  interpretation: { adapterKind: 'openai-chat', model: 'nvidia/nemotron-3.5-lightning-30b-a3b' },
};

/** The models shown to the user in the settings screen. */
export const AVAILABLE_MODELS: Record<AIRole, Array<{ model: string; label: string }>> = {
  vision: [
    { model: 'nvidia/nemotron-3.5-super-vl-120b-a12b', label: 'Nemotron 3.5 Super VL 120B' },
    { model: 'moonshotai/kimi-k3.1-pro', label: 'Kimi K3.1 Pro (VLM)' },
    { model: 'google/gemma-3-12b-it', label: 'Gemma 3 12B' },
  ],
  document: [
    { model: 'nvidia/nemotron-3.5-super-vl-120b-a12b', label: 'Nemotron 3.5 Super VL 120B' },
    { model: 'moonshotai/kimi-k3.1-pro', label: 'Kimi K3.1 Pro (VLM)' },
    { model: 'google/gemma-3-12b-it', label: 'Gemma 3 12B' },
  ],
  interpretation: [
    { model: 'nvidia/nemotron-3.5-lightning-30b-a3b', label: 'Nemotron 3.5 Lightning 30B' },
    { model: 'nvidia/nemotron-3-ultra-550b-a55b', label: 'Nemotron 3 Ultra 550B' },
    { model: 'mistralai/mistral-large-4-1t-a52b', label: 'Mistral Large 4' },
  ],
};

/** The adapter kinds a role may use. */
export const ROLE_ADAPTERS: Record<AIRole, AdapterKind[]> = {
  vision: ['openai-chat'],
  document: ['openai-chat', 'nim-parse', 'nim-ocr'],
  interpretation: ['openai-chat'],
};

/**
 * Resolves the model configuration to use for a role.
 *
 * A user's own configuration wins; otherwise the server-side default is
 * used. The API key never leaves the server: it is either read from the
 * environment or decrypted from the user's encrypted secret store.
 */
export async function resolveModelConfiguration(
  userId: string | null,
  role: AIRole,
  env: Env,
): Promise<ModelConfiguration> {
  if (userId) {
    const stored = await prisma.aIModelConfiguration.findFirst({
      where: { userId, role, enabled: true },
      orderBy: [{ isDefault: 'desc' }, { createdAt: 'asc' }],
      include: { secret: true },
    });

    if (stored) {
      let apiKey = '';

      if (stored.secret) {
        if (!env.SECRET_ENCRYPTION_KEY) {
          throw new AIProviderError(
            'This account stores its own AI credentials, but the server is not configured to decrypt them.',
            400,
          );
        }
        apiKey = decryptSecret(
          {
            ciphertext: stored.secret.ciphertext,
            iv: stored.secret.iv,
            authTag: stored.secret.authTag,
          },
          env.SECRET_ENCRYPTION_KEY,
        );
      } else {
        apiKey = env.NVIDIA_NIM_API_KEY ?? '';
      }

      if (apiKey.length === 0) {
        throw new AIProviderError(
          'No API key is configured for the selected model. Add one in Settings.',
          400,
        );
      }

      return {
        role,
        adapterKind: stored.adapterKind as AdapterKind,
        baseUrl: stored.baseUrl,
        model: stored.model,
        apiKey,
        temperature: stored.temperature,
        maxTokens: stored.maxTokens,
        timeoutMs: stored.timeoutMs,
        maxRetries: stored.maxRetries,
      };
    }
  }

  const fallback = DEFAULT_MODELS[role];
  const apiKey = env.NVIDIA_NIM_API_KEY ?? '';

  if (apiKey.length === 0) {
    throw new AIProviderError(
      'No NVIDIA NIM API key is configured on the server. Add one in Settings or set NVIDIA_NIM_API_KEY.',
      400,
    );
  }

  return {
    role,
    adapterKind: fallback.adapterKind,
    baseUrl: env.NVIDIA_NIM_BASE_URL,
    model: fallback.model,
    apiKey,
    temperature: 0.1,
    maxTokens: 8192,
    timeoutMs: env.AI_TIMEOUT_MS,
    maxRetries: env.AI_MAX_RETRIES,
  };
}

/**
 * Checks that a model is reachable and reports what it can do.
 *
 * The credentials are used from the server side; the client never sees them.
 */
export async function testModelConnection(
  configuration: ModelConfiguration,
): Promise<{ ok: boolean; message: string; latencyMs: number }> {
  const { createAdapter } = await import('./adapters.js');
  const adapter = createAdapter(configuration.adapterKind);
  const started = Date.now();

  try {
    const result = await adapter.chat(
      configuration,
      [
        {
          role: 'user',
          content: 'Reply with the single word: ok',
        },
      ],
    );

    return {
      ok: true,
      message: `Connected. The model replied with "${result.text.slice(0, 60)}".`,
      latencyMs: Date.now() - started,
    };
  } catch (error) {
    return {
      ok: false,
      message: error instanceof Error ? error.message : 'The connection test failed.',
      latencyMs: Date.now() - started,
    };
  }
}
