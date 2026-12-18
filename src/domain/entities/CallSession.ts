import type { AppError } from '@/core/errors/AppError';
import type { ByeReason } from './SignalMessage';

export type CallRole = 'host' | 'client';

export type CallPhase =
  | 'idle'
  | 'hosting'
  | 'joining'
  | 'negotiating'
  | 'connected'
  | 'reconnecting'
  | 'ended'
  | 'failed';

export type PeerLinkState = 'new' | 'connecting' | 'connected' | 'disconnected' | 'failed' | 'closed';

export interface MediaState {
  readonly micOn: boolean;
  readonly cameraOn: boolean;
  readonly speakerOn: boolean;
  readonly frontCamera: boolean;
  readonly pausedByBackground: boolean;
}

export interface RemoteMediaState {
  readonly micOn: boolean;
  readonly cameraOn: boolean;
}

export interface CallSnapshot {
  readonly phase: CallPhase;
  readonly role: CallRole | null;
  readonly peerName: string | null;
  readonly localAddress: string | null;
  readonly hostAddress: string | null;
  readonly listenPort: number | null;
  readonly advertised: boolean;
  readonly networkOnline: boolean;
  readonly media: MediaState;
  readonly remoteMedia: RemoteMediaState;
  readonly localStreamUrl: string | null;
  readonly remoteStreamUrl: string | null;
  readonly reconnectAttempt: number;
  readonly lastEndReason: ByeReason | null;
  readonly error: AppError | null;
}

export const INITIAL_MEDIA_STATE: MediaState = {
  micOn: true,
  cameraOn: true,
  speakerOn: true,
  frontCamera: true,
  pausedByBackground: false,
};

export const NO_REMOTE_MEDIA: RemoteMediaState = { micOn: false, cameraOn: false };

export const INITIAL_CALL_SNAPSHOT: CallSnapshot = {
  phase: 'idle',
  role: null,
  peerName: null,
  localAddress: null,
  hostAddress: null,
  listenPort: null,
  advertised: false,
  networkOnline: true,
  media: INITIAL_MEDIA_STATE,
  remoteMedia: NO_REMOTE_MEDIA,
  localStreamUrl: null,
  remoteStreamUrl: null,
  reconnectAttempt: 0,
  lastEndReason: null,
  error: null,
};
