import { AppError, type AppErrorCode } from '@/core/errors/AppError';

const DOMAIN_MESSAGE_CODES: ReadonlySet<AppErrorCode> = new Set<AppErrorCode>([
  'PERMISSION_DENIED',
  'NETWORK_UNAVAILABLE',
  'INVALID_INPUT',
]);

const FRIENDLY_MESSAGES: Readonly<Record<AppErrorCode, string>> = {
  PERMISSION_DENIED: 'Camera and microphone access is needed for a call.',
  NETWORK_UNAVAILABLE: 'Connect this phone to Wi-Fi, then try again.',
  HOST_NOT_FOUND: 'Could not reach that host. Check the address and that both phones are on the same Wi-Fi.',
  HOST_BUSY: 'That host is already in a call.',
  CONNECTION_FAILED: 'Could not connect. Check that both phones are on the same network.',
  CONNECTION_LOST: 'The connection was lost.',
  TIMEOUT: 'The other device took too long to respond.',
  PROTOCOL_ERROR: 'The other device sent something unexpected. Try again.',
  MEDIA_ERROR: 'The camera or microphone could not be started.',
  NATIVE_UNAVAILABLE: 'This feature is not available on this device.',
  INVALID_INPUT: 'Please check what you entered.',
  UNKNOWN: 'Something went wrong. Please try again.',
};

export function describeError(error: AppError | null | undefined): string | null {
  if (!error) {
    return null;
  }
  if (DOMAIN_MESSAGE_CODES.has(error.code) && error.message) {
    return error.message;
  }
  return FRIENDLY_MESSAGES[error.code];
}
