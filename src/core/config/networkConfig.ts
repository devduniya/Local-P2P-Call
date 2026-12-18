export const PROTOCOL_VERSION = 1;

export const NSD_SERVICE_TYPE = '_p2pcall._tcp.';

export const MAX_MESSAGE_BYTES = 256 * 1024;

export const CALL_TIMING = {
  connectTimeoutMs: 8_000,
  handshakeTimeoutMs: 8_000,
  negotiationTimeoutMs: 20_000,
  resumeGraceMs: 20_000,
  reconnectBaseDelayMs: 1_000,
  reconnectMaxDelayMs: 8_000,
  reconnectBudgetMs: 30_000,
  iceDisconnectGraceMs: 5_000,
  maxIceRestarts: 3,
} as const;
