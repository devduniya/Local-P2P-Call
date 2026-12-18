import type { AppError } from '@/core/errors/AppError';

export type Result<T, E = AppError> =
  | { readonly ok: true; readonly value: T }
  | { readonly ok: false; readonly error: E };

export function ok(): Result<void, never>;
export function ok<T>(value: T): Result<T, never>;
export function ok<T>(value?: T): Result<T | void, never> {
  return { ok: true, value: value as T };
}

export function fail<E = AppError>(error: E): Result<never, E> {
  return { ok: false, error };
}
