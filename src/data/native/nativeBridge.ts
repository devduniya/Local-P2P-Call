import { AppError, type AppErrorCode } from '@/core/errors/AppError';
import { fail, ok, type Result } from '@/core/result/Result';
import NativeModule, { addP2PListener, type P2PNativeEvents } from '../../../modules/p2p-native/src';

export { NativeModule };

const NATIVE_CODE_MAP: Readonly<Record<string, AppErrorCode>> = {
  ERR_P2P_CONNECT_REFUSED: 'HOST_NOT_FOUND',
  ERR_P2P_CONNECT_TIMEOUT: 'TIMEOUT',
  ERR_P2P_CONNECT_FAILED: 'CONNECTION_FAILED',
  ERR_P2P_NOT_CONNECTED: 'CONNECTION_LOST',
  ERR_P2P_SERVER_START: 'CONNECTION_FAILED',
  ERR_P2P_NSD_REGISTER: 'NETWORK_UNAVAILABLE',
  ERR_P2P_NSD_DISCOVERY: 'NETWORK_UNAVAILABLE',
  ERR_P2P_NO_CONTEXT: 'NATIVE_UNAVAILABLE',
  ERR_P2P_AUDIO: 'MEDIA_ERROR',
};

export function toNativeError(error: unknown, fallback: AppErrorCode): AppError {
  const rawCode = typeof error === 'object' && error !== null && 'code' in error ? (error as { code: unknown }).code : undefined;
  const code = typeof rawCode === 'string' ? (NATIVE_CODE_MAP[rawCode] ?? fallback) : fallback;
  const message = error instanceof Error && error.message ? error.message : 'The native module call failed.';
  return new AppError(code, message, error);
}

export async function callNative<T>(call: () => Promise<T>, fallback: AppErrorCode): Promise<Result<T>> {
  try {
    return ok(await call());
  } catch (error) {
    return fail(toNativeError(error, fallback));
  }
}

export function subscribeNative<K extends keyof P2PNativeEvents>(
  event: K,
  listener: P2PNativeEvents[K],
): () => void {
  const subscription = addP2PListener(event, listener);
  return () => subscription.remove();
}
