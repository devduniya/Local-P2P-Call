import type { Result } from '@/core/result/Result';
import type { PeerLinkState } from '../entities/CallSession';

export interface IceCandidatePayload {
  readonly candidate: string;
  readonly sdpMid: string | null;
  readonly sdpMLineIndex: number | null;
}

export interface RtcSessionListener {
  onLocalCandidate(candidate: IceCandidatePayload): void;
  onConnectionState(state: PeerLinkState): void;
  onRemoteStream(streamUrl: string | null): void;
}

export interface RtcSession {
  readonly localStreamUrl: string | null;
  readonly videoAvailable: boolean;
  createOffer(options: { readonly iceRestart: boolean }): Promise<string>;
  acceptOffer(sdp: string): Promise<string>;
  acceptAnswer(sdp: string): Promise<void>;
  addRemoteCandidate(candidate: IceCandidatePayload): Promise<void>;
  setMicEnabled(enabled: boolean): void;
  setCameraEnabled(enabled: boolean): void;
  switchCamera(): Promise<void>;
  close(): void;
}

export interface RtcSessionRepository {
  create(options: { readonly video: boolean; readonly listener: RtcSessionListener }): Promise<Result<RtcSession>>;
}
