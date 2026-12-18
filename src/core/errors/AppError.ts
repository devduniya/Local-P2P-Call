export type AppErrorCode =
  | 'PERMISSION_DENIED'
  | 'NETWORK_UNAVAILABLE'
  | 'HOST_NOT_FOUND'
  | 'HOST_BUSY'
  | 'CONNECTION_FAILED'
  | 'CONNECTION_LOST'
  | 'TIMEOUT'
  | 'PROTOCOL_ERROR'
  | 'MEDIA_ERROR'
  | 'NATIVE_UNAVAILABLE'
  | 'INVALID_INPUT'
  | 'UNKNOWN';

export class AppError extends Error {
  readonly code: AppErrorCode;
  readonly details?: unknown;

  constructor(code: AppErrorCode, message: string, details?: unknown) {
    super(message);
    this.name = 'AppError';
    this.code = code;
    this.details = details;
    Object.setPrototypeOf(this, AppError.prototype);
  }
}

export function toAppError(error: unknown, fallbackCode: AppErrorCode = 'UNKNOWN'): AppError {
  if (error instanceof AppError) {
    return error;
  }
  const message = error instanceof Error ? error.message : String(error);
  return new AppError(fallbackCode, message, error);
}
