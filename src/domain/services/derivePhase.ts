import type { CallPhase } from '../entities/CallSession';

export interface PhaseInputs {
  readonly terminal: 'ended' | 'failed' | null;
  readonly hostListening: boolean;
  readonly hasSession: boolean;
  readonly handshakeDone: boolean;
  readonly signalingUp: boolean;
  readonly mediaConnected: boolean;
  readonly everConnected: boolean;
}

export function derivePhase(inputs: PhaseInputs): CallPhase {
  if (inputs.terminal !== null) {
    return inputs.terminal;
  }
  if (!inputs.hasSession) {
    return inputs.hostListening ? 'hosting' : 'idle';
  }
  if (!inputs.handshakeDone) {
    return 'joining';
  }
  if (!inputs.signalingUp) {
    return 'reconnecting';
  }
  if (inputs.mediaConnected) {
    return 'connected';
  }
  return inputs.everConnected ? 'reconnecting' : 'negotiating';
}
