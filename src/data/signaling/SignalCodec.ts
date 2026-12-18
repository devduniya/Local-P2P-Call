import { AppError } from '@/core/errors/AppError';
import { MAX_MESSAGE_BYTES, PROTOCOL_VERSION } from '@/core/config/networkConfig';
import { fail, ok, type Result } from '@/core/result/Result';
import type { ByeReason, SignalMessage } from '../../domain/entities/SignalMessage';

const BYE_REASONS: readonly ByeReason[] = ['hangup', 'host-stopped', 'session-expired', 'timeout', 'error'];
const MAX_NAME_LENGTH = 64;
const MAX_ID_LENGTH = 128;
const MAX_SDP_LENGTH = MAX_MESSAGE_BYTES;
const MAX_CANDIDATE_LENGTH = 2048;

export function encodeSignal(message: SignalMessage): string {
  return JSON.stringify({ v: PROTOCOL_VERSION, ...message });
}

export function decodeSignal(line: string): Result<SignalMessage> {
  if (line.length > MAX_MESSAGE_BYTES) {
    return fail(protocolError('The message is too large.'));
  }
  let raw: unknown;
  try {
    raw = JSON.parse(line);
  } catch {
    return fail(protocolError('The message is not valid JSON.'));
  }
  if (!isRecord(raw)) {
    return fail(protocolError('The message must be a JSON object.'));
  }
  if (raw.v !== PROTOCOL_VERSION) {
    return fail(protocolError(`Unsupported protocol version: ${String(raw.v)}.`));
  }
  try {
    return ok(parseMessage(raw));
  } catch (error) {
    if (error instanceof FieldError) {
      return fail(protocolError(error.message));
    }
    throw error;
  }
}

function parseMessage(raw: Record<string, unknown>): SignalMessage {
  switch (raw.type) {
    case 'hello':
      return {
        type: 'hello',
        deviceName: requireString(raw, 'deviceName', MAX_NAME_LENGTH),
        sessionId: requireString(raw, 'sessionId', MAX_ID_LENGTH),
        resume: requireBoolean(raw, 'resume'),
      };
    case 'welcome':
      return {
        type: 'welcome',
        hostName: requireString(raw, 'hostName', MAX_NAME_LENGTH),
        sessionId: requireString(raw, 'sessionId', MAX_ID_LENGTH),
      };
    case 'busy':
      return { type: 'busy' };
    case 'offer':
      return {
        type: 'offer',
        sdp: requireString(raw, 'sdp', MAX_SDP_LENGTH),
        iceRestart: requireBoolean(raw, 'iceRestart'),
      };
    case 'answer':
      return { type: 'answer', sdp: requireString(raw, 'sdp', MAX_SDP_LENGTH) };
    case 'candidate':
      return {
        type: 'candidate',
        candidate: requireString(raw, 'candidate', MAX_CANDIDATE_LENGTH),
        sdpMid: nullableString(raw, 'sdpMid', MAX_ID_LENGTH),
        sdpMLineIndex: nullableInteger(raw, 'sdpMLineIndex'),
      };
    case 'media-state':
      return {
        type: 'media-state',
        micOn: requireBoolean(raw, 'micOn'),
        cameraOn: requireBoolean(raw, 'cameraOn'),
      };
    case 'bye': {
      const reason = raw.reason;
      if (typeof reason !== 'string' || !(BYE_REASONS as readonly string[]).includes(reason)) {
        throw new FieldError(`Unknown bye reason: ${String(reason)}.`);
      }
      return { type: 'bye', reason: reason as ByeReason };
    }
    default:
      throw new FieldError(`Unknown message type: ${String(raw.type)}.`);
  }
}

class FieldError extends Error {}

function protocolError(message: string): AppError {
  return new AppError('PROTOCOL_ERROR', message);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function requireString(source: Record<string, unknown>, key: string, maxLength: number): string {
  const value = source[key];
  if (typeof value !== 'string' || value.length === 0 || value.length > maxLength) {
    throw new FieldError(`Field "${key}" must be a non-empty string of at most ${maxLength} characters.`);
  }
  return value;
}

function nullableString(source: Record<string, unknown>, key: string, maxLength: number): string | null {
  const value = source[key];
  if (value === null) {
    return null;
  }
  if (typeof value !== 'string' || value.length > maxLength) {
    throw new FieldError(`Field "${key}" must be a string or null.`);
  }
  return value;
}

function requireBoolean(source: Record<string, unknown>, key: string): boolean {
  const value = source[key];
  if (typeof value !== 'boolean') {
    throw new FieldError(`Field "${key}" must be a boolean.`);
  }
  return value;
}

function nullableInteger(source: Record<string, unknown>, key: string): number | null {
  const value = source[key];
  if (value === null) {
    return null;
  }
  if (typeof value !== 'number' || !Number.isInteger(value) || value < 0) {
    throw new FieldError(`Field "${key}" must be a non-negative integer or null.`);
  }
  return value;
}
