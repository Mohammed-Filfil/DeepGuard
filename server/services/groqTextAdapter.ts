export const DEFAULT_GROQ_MODEL = 'openai/gpt-oss-20b';
export const GROQ_CHAT_COMPLETIONS_URL = 'https://api.groq.com/openai/v1/chat/completions';
export const DEFAULT_GROQ_TIMEOUT_MS = 15000;
export const MAX_GROQ_TEXT_LENGTH = 5000;

export interface TextInputValidationResult {
  valid: boolean;
  normalizedText?: string;
  httpStatus?: number;
  status?: 'error' | 'unsupported_language';
  errorCode?: string;
  message?: string;
}

export function validateEnglishTextInput(
  rawInput: unknown,
  maxLength: number = MAX_GROQ_TEXT_LENGTH
): TextInputValidationResult {
  if (typeof rawInput !== 'string') {
    return {
      valid: false,
      httpStatus: 400,
      status: 'error',
      errorCode: 'INVALID_INPUT',
      message: 'A text string is required.',
    };
  }

  const trimmed = rawInput.trim();
  if (!trimmed) {
    return {
      valid: false,
      httpStatus: 400,
      status: 'error',
      errorCode: 'EMPTY_TEXT',
      message: 'Please enter text to analyze.',
    };
  }

  if (rawInput.length > maxLength) {
    return {
      valid: false,
      httpStatus: 400,
      status: 'error',
      errorCode: 'TEXT_TOO_LONG',
      message: `Text exceeds the maximum supported length of ${maxLength.toLocaleString()} characters.`,
    };
  }

  // Require at least two readable Unicode letter characters (allows accented words, names, emoji, punctuation)
  const allLetters = trimmed.match(/\p{L}/gu) || [];
  if (allLetters.length < 2) {
    return {
      valid: false,
      httpStatus: 400,
      status: 'error',
      errorCode: 'NO_READABLE_TEXT',
      message:
        'Please enter meaningful readable English text (not only punctuation, numbers, or symbols).',
    };
  }

  // Fast pre-check for predominantly non-Latin scripts without blocking accented English words/names
  const latinLetters = trimmed.match(/\p{Script=Latin}/gu) || [];
  const nonLatinLetters = allLetters.length - latinLetters.length;
  if (nonLatinLetters > 0 && nonLatinLetters >= latinLetters.length) {
    return {
      valid: false,
      httpStatus: 422,
      status: 'unsupported_language',
      errorCode: 'UNSUPPORTED_LANGUAGE',
      message: 'Please enter English text.',
    };
  }

  return {
    valid: true,
    normalizedText: trimmed,
  };
}

export function redactGroqSecret(text: string, apiKey: string): string {
  if (!apiKey) return text;
  return text.split(apiKey).join('[REDACTED]');
}

export function resolveGroqModel(overrideModel?: string): string {
  return (overrideModel ?? process.env.GROQ_MODEL ?? '').trim() || DEFAULT_GROQ_MODEL;
}

export function resolveGroqApiKey(overrideKey?: string): string {
  return (overrideKey ?? process.env.GROQ_API_KEY ?? '').trim();
}

export interface GroqHttpErrorMapping {
  httpStatus: number;
  errorCode: string;
  message: string;
}

export function mapGroqHttpError(
  status: number,
  parsedEnvelope: unknown,
  apiKey: string,
  configuredModel: string
): GroqHttpErrorMapping {
  const errObj =
    typeof parsedEnvelope === 'object' && parsedEnvelope !== null && 'error' in parsedEnvelope
      ? (parsedEnvelope as { error?: { code?: unknown; type?: unknown; message?: unknown } }).error
      : undefined;
  const errCode = typeof errObj?.code === 'string' ? errObj.code.toLowerCase() : '';
  const errType = typeof errObj?.type === 'string' ? errObj.type.toLowerCase() : '';
  const rawMsg =
    typeof errObj?.message === 'string' ? redactGroqSecret(errObj.message.trim(), apiKey) : '';

  if (
    status === 401 ||
    status === 403 ||
    errCode === 'invalid_api_key' ||
    /invalid api key|unauthorized|authentication/i.test(rawMsg)
  ) {
    return {
      httpStatus: 502,
      errorCode: 'INVALID_CREDENTIALS',
      message: 'Groq rejected the configured server API key.',
    };
  }

  if (
    status === 429 ||
    errCode === 'rate_limit_exceeded' ||
    errType === 'tokens' ||
    /rate limit|quota|too many requests/i.test(rawMsg)
  ) {
    return {
      httpStatus: 429,
      errorCode: 'RATE_LIMITED',
      message: 'Groq rate limit or usage quota reached. Please try again shortly.',
    };
  }

  if (
    status === 404 ||
    errCode === 'model_not_found' ||
    errCode === 'model_decommissioned' ||
    /model.*not found|does not exist|decommissioned|unavailable/i.test(rawMsg)
  ) {
    return {
      httpStatus: 502,
      errorCode: 'MODEL_UNAVAILABLE',
      message: `Configured Groq model "${configuredModel}" is unavailable.`,
    };
  }

  return {
    httpStatus: 502,
    errorCode: 'PROVIDER_ERROR',
    message: rawMsg || `Groq returned an error (HTTP ${status}).`,
  };
}

export interface GroqStructuredChatOptions {
  apiKey: string;
  model: string;
  systemPrompt: string;
  userPrompt: string;
  schemaName: string;
  schema: Record<string, unknown>;
  maxCompletionTokens?: number;
  timeoutMs?: number;
  fetchImpl?: typeof fetch;
}

export type GroqStructuredChatResult =
  | {
      ok: true;
      actualModel: string;
      parsedJson: Record<string, unknown>;
    }
  | {
      ok: false;
      httpStatus: number;
      actualModel: string;
      errorCode: string;
      message: string;
    };

export async function callGroqStructuredChat(
  options: GroqStructuredChatOptions
): Promise<GroqStructuredChatResult> {
  const fetchFn = options.fetchImpl ?? fetch;
  const timeoutMs = options.timeoutMs ?? DEFAULT_GROQ_TIMEOUT_MS;
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), timeoutMs);

  const requestBody = {
    model: options.model,
    temperature: 0,
    max_completion_tokens: options.maxCompletionTokens ?? 1024,
    messages: [
      { role: 'system', content: options.systemPrompt },
      { role: 'user', content: options.userPrompt },
    ],
    response_format: {
      type: 'json_schema',
      json_schema: {
        name: options.schemaName,
        strict: true,
        schema: options.schema,
      },
    },
  };

  let response: Response;
  try {
    response = await fetchFn(GROQ_CHAT_COMPLETIONS_URL, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${options.apiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(requestBody),
      signal: controller.signal,
    });
  } catch (err: unknown) {
    clearTimeout(timeoutId);
    const isAbort =
      (err instanceof Error && err.name === 'AbortError') ||
      (typeof err === 'object' &&
        err !== null &&
        'name' in err &&
        (err as { name: string }).name === 'AbortError');

    if (isAbort) {
      return {
        ok: false,
        httpStatus: 504,
        actualModel: options.model,
        errorCode: 'TIMEOUT',
        message: 'Groq analysis timed out before receiving a response.',
      };
    }

    return {
      ok: false,
      httpStatus: 502,
      actualModel: options.model,
      errorCode: 'NETWORK_ERROR',
      message: 'Network error while contacting Groq.',
    };
  } finally {
    clearTimeout(timeoutId);
  }

  let parsedEnvelope: unknown;
  try {
    parsedEnvelope = await response.json();
  } catch {
    return {
      ok: false,
      httpStatus: 502,
      actualModel: options.model,
      errorCode: response.ok ? 'MALFORMED_RESPONSE' : 'PROVIDER_HTTP_ERROR',
      message: response.ok
        ? 'Groq returned a non-JSON response.'
        : `Groq returned HTTP ${response.status} with an unreadable response.`,
    };
  }

  if (!response.ok) {
    const mapped = mapGroqHttpError(response.status, parsedEnvelope, options.apiKey, options.model);
    return {
      ok: false,
      httpStatus: mapped.httpStatus,
      actualModel: options.model,
      errorCode: mapped.errorCode,
      message: mapped.message,
    };
  }

  if (
    typeof parsedEnvelope !== 'object' ||
    parsedEnvelope === null ||
    Array.isArray(parsedEnvelope)
  ) {
    return {
      ok: false,
      httpStatus: 502,
      actualModel: options.model,
      errorCode: 'MALFORMED_RESPONSE',
      message: 'Groq returned an unexpected response structure.',
    };
  }

  const envelope = parsedEnvelope as {
    model?: unknown;
    choices?: Array<{
      finish_reason?: unknown;
      message?: {
        content?: unknown;
        refusal?: unknown;
      };
    }>;
  };

  const actualModel =
    typeof envelope.model === 'string' && envelope.model.trim()
      ? envelope.model.trim()
      : options.model;

  const firstChoice = Array.isArray(envelope.choices) ? envelope.choices[0] : undefined;
  if (!firstChoice || typeof firstChoice !== 'object') {
    return {
      ok: false,
      httpStatus: 502,
      actualModel,
      errorCode: 'MALFORMED_RESPONSE',
      message: 'Groq response did not contain a completion choice.',
    };
  }

  if (firstChoice.finish_reason === 'length') {
    return {
      ok: false,
      httpStatus: 502,
      actualModel,
      errorCode: 'TRUNCATED_RESPONSE',
      message: 'Groq returned a truncated response before finishing analysis.',
    };
  }

  if (typeof firstChoice.message?.refusal === 'string' && firstChoice.message.refusal.trim()) {
    return {
      ok: false,
      httpStatus: 502,
      actualModel,
      errorCode: 'PROVIDER_REFUSAL',
      message: 'Groq declined to analyze the submitted text.',
    };
  }

  const content = firstChoice.message?.content;
  if (typeof content !== 'string' || !content.trim()) {
    return {
      ok: false,
      httpStatus: 502,
      actualModel,
      errorCode: 'MALFORMED_RESPONSE',
      message: 'Groq returned an empty analysis response.',
    };
  }

  let structured: unknown;
  try {
    structured = JSON.parse(content);
  } catch {
    return {
      ok: false,
      httpStatus: 502,
      actualModel,
      errorCode: 'MALFORMED_RESPONSE',
      message: 'Groq returned invalid JSON in the structured output payload.',
    };
  }

  if (typeof structured !== 'object' || structured === null || Array.isArray(structured)) {
    return {
      ok: false,
      httpStatus: 502,
      actualModel,
      errorCode: 'MALFORMED_RESPONSE',
      message: 'Groq returned an invalid structured output object.',
    };
  }

  return {
    ok: true,
    actualModel,
    parsedJson: structured as Record<string, unknown>,
  };
}
