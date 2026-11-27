/**
 * Application error types.
 *
 * Every error that reaches the client carries a stable machine-readable
 * code so the mobile app can react without parsing prose.
 */
export class AppError extends Error {
  readonly statusCode: number;
  readonly code: string;
  readonly details: unknown;

  constructor(
    message: string,
    statusCode = 500,
    code = 'internal_error',
    details?: unknown,
  ) {
    super(message);
    this.name = 'AppError';
    this.statusCode = statusCode;
    this.code = code;
    this.details = details;
  }
}

export class ValidationError extends AppError {
  constructor(message: string, details?: unknown) {
    super(message, 400, 'validation_error', details);
    this.name = 'ValidationError';
  }
}

export class AuthenticationError extends AppError {
  constructor(message = 'Authentication required.') {
    super(message, 401, 'authentication_error');
    this.name = 'AuthenticationError';
  }
}

export class AuthorizationError extends AppError {
  constructor(message = 'You do not have access to this resource.') {
    super(message, 403, 'authorization_error');
    this.name = 'AuthorizationError';
  }
}

export class NotFoundError extends AppError {
  constructor(message = 'The requested resource was not found.') {
    super(message, 404, 'not_found');
    this.name = 'NotFoundError';
  }
}

export class ConflictError extends AppError {
  constructor(message: string, details?: unknown) {
    super(message, 409, 'conflict', details);
    this.name = 'ConflictError';
  }
}

export class RateLimitError extends AppError {
  constructor(message = 'Too many requests. Please slow down.') {
    super(message, 429, 'rate_limited');
    this.name = 'RateLimitError';
  }
}

/** Raised when an AI provider call fails after exhausting its retries. */
export class AIProviderError extends AppError {
  readonly providerStatus: number | undefined;

  constructor(
    message: string,
    providerStatus?: number,
    details?: unknown,
  ) {
    super(message, 502, 'ai_provider_error', details);
    this.name = 'AIProviderError';
    this.providerStatus = providerStatus;
  }
}

/** Raised when an uploaded file fails validation. */
export class UploadError extends AppError {
  constructor(message: string, code = 'invalid_upload') {
    super(message, 400, code);
    this.name = 'UploadError';
  }
}

export function isAppError(error: unknown): error is AppError {
  return error instanceof AppError;
}
