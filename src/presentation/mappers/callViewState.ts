import type { ByeReason } from '../../domain/entities/SignalMessage';
import type { CallPhase, CallRole, CallSnapshot } from '../../domain/entities/CallSession';
import { describeError } from './errorMessages';

export interface CallViewState {
  readonly phase: CallPhase;
  readonly role: CallRole | null;
  readonly title: string;
  readonly subtitle: string | null;
  readonly isLive: boolean;
  readonly isEnded: boolean;
  readonly endMessage: string | null;
  readonly localStreamUrl: string | null;
  readonly remoteStreamUrl: string | null;
  readonly cameraAvailable: boolean;
  readonly micOn: boolean;
  readonly cameraOn: boolean;
  readonly speakerOn: boolean;
  readonly frontCamera: boolean;
  readonly pausedByBackground: boolean;
  readonly remoteMicOn: boolean;
  readonly remoteCameraOn: boolean;
  readonly reconnecting: boolean;
  readonly reconnectAttempt: number;
}

const LIVE_PHASES: ReadonlySet<CallPhase> = new Set<CallPhase>(['negotiating', 'connected', 'reconnecting']);

const END_REASON_MESSAGES: Readonly<Record<ByeReason, string | null>> = {
  hangup: 'The call ended.',
  'host-stopped': 'The host stopped hosting.',
  'session-expired': 'The session expired.',
  timeout: 'The connection timed out.',
  error: null,
};

export function isCallEnded(snapshot: CallSnapshot): boolean {
  if (snapshot.phase === 'ended' || snapshot.phase === 'failed') {
    return true;
  }
  return snapshot.phase === 'hosting' && snapshot.lastEndReason !== null;
}

export function describeCall(snapshot: CallSnapshot): CallViewState {
  const { phase, role, media, remoteMedia } = snapshot;
  const isEnded = isCallEnded(snapshot);
  const copy = isEnded ? endedTitle(snapshot) : titleFor(snapshot);
  const errorMessage = describeError(snapshot.error);
  const reasonMessage = snapshot.lastEndReason ? END_REASON_MESSAGES[snapshot.lastEndReason] : null;

  return {
    phase,
    role,
    title: copy.title,
    subtitle: copy.subtitle,
    isLive: LIVE_PHASES.has(phase),
    isEnded,
    endMessage: isEnded ? (errorMessage ?? reasonMessage ?? 'The call ended.') : null,
    localStreamUrl: snapshot.localStreamUrl,
    remoteStreamUrl: snapshot.remoteStreamUrl,
    cameraAvailable: snapshot.localStreamUrl !== null,
    micOn: media.micOn,
    cameraOn: media.cameraOn,
    speakerOn: media.speakerOn,
    frontCamera: media.frontCamera,
    pausedByBackground: media.pausedByBackground,
    remoteMicOn: remoteMedia.micOn,
    remoteCameraOn: remoteMedia.cameraOn,
    reconnecting: phase === 'reconnecting',
    reconnectAttempt: snapshot.reconnectAttempt,
  };
}

function endedTitle(snapshot: CallSnapshot): { title: string; subtitle: null } {
  return { title: snapshot.phase === 'failed' ? 'Call failed' : 'Call ended', subtitle: null };
}

function titleFor(snapshot: CallSnapshot): { title: string; subtitle: string | null } {
  switch (snapshot.phase) {
    case 'idle':
      return { title: 'Not connected', subtitle: null };
    case 'hosting':
      return {
        title: 'Waiting for a caller',
        subtitle: snapshot.advertised ? 'Visible to nearby phones' : 'Not visible to nearby phones. Join by address instead.',
      };
    case 'joining':
      return { title: 'Connecting…', subtitle: snapshot.hostAddress ? `Reaching ${snapshot.hostAddress}` : null };
    case 'negotiating':
      return { title: 'Setting up the call…', subtitle: snapshot.peerName };
    case 'connected':
      return { title: snapshot.peerName ?? 'Connected', subtitle: null };
    case 'reconnecting':
      return {
        title: 'Reconnecting…',
        subtitle: snapshot.reconnectAttempt > 0 ? `Attempt ${snapshot.reconnectAttempt}` : 'Hold on, the call is recovering',
      };
    case 'ended':
      return { title: 'Call ended', subtitle: null };
    case 'failed':
      return { title: 'Call failed', subtitle: null };
  }
}
