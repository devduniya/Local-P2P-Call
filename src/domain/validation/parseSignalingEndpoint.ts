import { AppError } from '@/core/errors/AppError';
import { fail, ok, type Result } from '@/core/result/Result';
import type { SignalingTarget } from '../repositories/ClientSignalingRepository';

const IPV4_PATTERN = /^(25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)(\.(25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)){3}$/;
const MIN_PORT = 1024;
const MAX_PORT = 65535;

export function parseSignalingEndpoint(address: string, portText: string): Result<SignalingTarget> {
  const trimmedAddress = address.trim();
  if (!IPV4_PATTERN.test(trimmedAddress)) {
    return fail(new AppError('INVALID_INPUT', 'Enter an IPv4 address such as 192.168.1.20.'));
  }
  const port = Number(portText.trim());
  if (!Number.isInteger(port) || port < MIN_PORT || port > MAX_PORT) {
    return fail(new AppError('INVALID_INPUT', `Port must be a number between ${MIN_PORT} and ${MAX_PORT}.`));
  }
  return ok({ address: trimmedAddress, port });
}
