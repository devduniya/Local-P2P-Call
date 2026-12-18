import { AppError } from '@/core/errors/AppError';
import { INITIAL_CALL_SNAPSHOT, type CallSnapshot } from '../../domain/entities/CallSession';
import { describeCall } from './callViewState';
import { describeError } from './errorMessages';

function snapshot(patch: Partial<CallSnapshot>): CallSnapshot {
  return { ...INITIAL_CALL_SNAPSHOT, ...patch };
}

describe('describeCall', () => {
  it('marks negotiating, connected and reconnecting as live', () => {
    expect(describeCall(snapshot({ phase: 'negotiating' })).isLive).toBe(true);
    expect(describeCall(snapshot({ phase: 'connected' })).isLive).toBe(true);
    expect(describeCall(snapshot({ phase: 'reconnecting' })).isLive).toBe(true);
    expect(describeCall(snapshot({ phase: 'hosting' })).isLive).toBe(false);
    expect(describeCall(snapshot({ phase: 'joining' })).isLive).toBe(false);
  });

  it('shows the peer name as the title once connected', () => {
    const view = describeCall(snapshot({ phase: 'connected', peerName: 'Kitchen tablet' }));
    expect(view.title).toBe('Kitchen tablet');
  });

  it('shows the attempt number while reconnecting', () => {
    const view = describeCall(snapshot({ phase: 'reconnecting', reconnectAttempt: 2 }));
    expect(view.reconnecting).toBe(true);
    expect(view.subtitle).toBe('Attempt 2');
  });

  it('explains a graceful end using the reason the other side gave', () => {
    const view = describeCall(snapshot({ phase: 'ended', lastEndReason: 'host-stopped' }));
    expect(view.isEnded).toBe(true);
    expect(view.endMessage).toBe('The host stopped hosting.');
  });

  it('shows a host the end of a call it was in, until the call is acknowledged', () => {
    const afterHangUp = describeCall(snapshot({ phase: 'hosting', role: 'host', lastEndReason: 'hangup' }));
    expect(afterHangUp.isEnded).toBe(true);
    expect(afterHangUp.title).toBe('Call ended');
    expect(afterHangUp.endMessage).toBe('The call ended.');

    const acknowledged = describeCall(snapshot({ phase: 'hosting', role: 'host', lastEndReason: null }));
    expect(acknowledged.isEnded).toBe(false);
    expect(acknowledged.title).toBe('Waiting for a caller');
  });

  it('prefers the error message when a call failed', () => {
    const view = describeCall(
      snapshot({ phase: 'failed', error: new AppError('CONNECTION_LOST', 'lost'), lastEndReason: 'error' }),
    );
    expect(view.endMessage).toBe('The connection was lost.');
  });

  it('reports camera availability from the local stream', () => {
    expect(describeCall(snapshot({ localStreamUrl: null })).cameraAvailable).toBe(false);
    expect(describeCall(snapshot({ localStreamUrl: 'stream://1' })).cameraAvailable).toBe(true);
  });
});

describe('describeError', () => {
  it('returns null when there is no error', () => {
    expect(describeError(null)).toBeNull();
  });

  it('keeps domain messages that are already written for the user', () => {
    expect(describeError(new AppError('NETWORK_UNAVAILABLE', 'Connect to Wi-Fi first.'))).toBe('Connect to Wi-Fi first.');
  });

  it('replaces internal messages with a friendly sentence', () => {
    const message = describeError(new AppError('PROTOCOL_ERROR', 'Field "sdp" must be a string'));
    expect(message).not.toContain('Field');
    expect(message).toBeTruthy();
  });
});
