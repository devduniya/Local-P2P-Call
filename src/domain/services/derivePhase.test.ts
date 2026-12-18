import { derivePhase, type PhaseInputs } from './derivePhase';

const IDLE: PhaseInputs = {
  terminal: null,
  hostListening: false,
  hasSession: false,
  handshakeDone: false,
  signalingUp: false,
  mediaConnected: false,
  everConnected: false,
};

const IN_SESSION: PhaseInputs = {
  ...IDLE,
  hasSession: true,
  handshakeDone: true,
  signalingUp: true,
};

describe('derivePhase', () => {
  it.each<[string, PhaseInputs, string]>([
    ['nothing running', IDLE, 'idle'],
    ['host listening with no call', { ...IDLE, hostListening: true }, 'hosting'],
    ['client joining, no welcome yet', { ...IDLE, hasSession: true, signalingUp: true }, 'joining'],
    ['handshake done, media not connected', IN_SESSION, 'negotiating'],
    ['media connected', { ...IN_SESSION, mediaConnected: true, everConnected: true }, 'connected'],
    ['signaling dropped before media connected', { ...IN_SESSION, signalingUp: false }, 'reconnecting'],
    ['signaling dropped while connected', { ...IN_SESSION, signalingUp: false, mediaConnected: true, everConnected: true }, 'reconnecting'],
    ['media lost after having been connected', { ...IN_SESSION, everConnected: true }, 'reconnecting'],
    ['ended terminal state wins', { ...IN_SESSION, terminal: 'ended' }, 'ended'],
    ['failed terminal state wins', { ...IDLE, terminal: 'failed' }, 'failed'],
  ])('%s -> %s', (_label, inputs, expected) => {
    expect(derivePhase(inputs)).toBe(expected);
  });
});
