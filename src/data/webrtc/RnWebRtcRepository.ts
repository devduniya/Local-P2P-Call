import {
  mediaDevices,
  MediaStream,
  RTCIceCandidate,
  RTCPeerConnection,
  RTCSessionDescription,
} from 'react-native-webrtc';
import { AppError } from '@/core/errors/AppError';
import type { Logger } from '@/core/logging/Logger';
import { fail, ok, type Result } from '@/core/result/Result';
import type { PeerLinkState } from '../../domain/entities/CallSession';
import type {
  IceCandidatePayload,
  RtcSession,
  RtcSessionListener,
  RtcSessionRepository,
} from '../../domain/repositories/RtcSessionRepository';

const PEER_CONFIGURATION = { iceServers: [], bundlePolicy: 'max-bundle' as const };

const FRONT_CAMERA_CONSTRAINTS = {
  facingMode: 'user',
  width: { ideal: 640 },
  height: { ideal: 480 },
  frameRate: { ideal: 24, max: 30 },
};

interface AcquiredMedia {
  readonly stream: MediaStream;
  readonly videoAvailable: boolean;
}

interface IceCandidateEvent {
  readonly candidate: { readonly candidate: string; readonly sdpMid?: string | null; readonly sdpMLineIndex?: number | null } | null;
}

interface TrackEvent {
  readonly streams?: readonly MediaStream[];
}

export class RnWebRtcRepository implements RtcSessionRepository {
  constructor(private readonly logger: Logger) {}

  async create(options: { readonly video: boolean; readonly listener: RtcSessionListener }): Promise<Result<RtcSession>> {
    const media = await this.acquireMedia(options.video);
    if (!media) {
      return fail(new AppError('MEDIA_ERROR', 'The microphone could not be started. Close other apps that use it and try again.'));
    }
    const connection = new RTCPeerConnection(PEER_CONFIGURATION);
    for (const track of media.stream.getTracks()) {
      connection.addTrack(track, media.stream);
    }
    return ok(new RnRtcSession(connection, media, options.listener));
  }

  private async acquireMedia(video: boolean): Promise<AcquiredMedia | null> {
    if (video) {
      try {
        const stream = await mediaDevices.getUserMedia({ audio: true, video: FRONT_CAMERA_CONSTRAINTS });
        return { stream, videoAvailable: true };
      } catch (error) {
        this.logger.warn('Camera unavailable; continuing with audio only', error);
      }
    }
    try {
      const stream = await mediaDevices.getUserMedia({ audio: true, video: false });
      return { stream, videoAvailable: false };
    } catch (error) {
      this.logger.error('Microphone unavailable', error);
      return null;
    }
  }
}

class RnRtcSession implements RtcSession {
  readonly localStreamUrl: string | null;
  readonly videoAvailable: boolean;
  private closed = false;
  private readonly stream: MediaStream;

  constructor(
    private readonly connection: RTCPeerConnection,
    media: AcquiredMedia,
    private readonly listener: RtcSessionListener,
  ) {
    this.stream = media.stream;
    this.videoAvailable = media.videoAvailable;
    this.localStreamUrl = media.videoAvailable ? media.stream.toURL() : null;

    connection.onicecandidate = (event: IceCandidateEvent) => {
      const candidate = event.candidate;
      if (this.closed || !candidate) {
        return;
      }
      this.listener.onLocalCandidate({
        candidate: candidate.candidate,
        sdpMid: candidate.sdpMid ?? null,
        sdpMLineIndex: candidate.sdpMLineIndex ?? null,
      } satisfies IceCandidatePayload);
    };
    connection.onconnectionstatechange = () => {
      if (!this.closed) {
        this.listener.onConnectionState(connection.connectionState as PeerLinkState);
      }
    };
    connection.ontrack = (event: TrackEvent) => {
      const remote = event.streams?.[0];
      if (!this.closed && remote) {
        this.listener.onRemoteStream(remote.toURL());
      }
    };
  }

  async createOffer(options: { readonly iceRestart: boolean }): Promise<string> {
    const offer = await this.connection.createOffer({ iceRestart: options.iceRestart });
    await this.connection.setLocalDescription(offer);
    return offer.sdp;
  }

  async acceptOffer(sdp: string): Promise<string> {
    await this.connection.setRemoteDescription(new RTCSessionDescription({ type: 'offer', sdp }));
    const answer = await this.connection.createAnswer();
    await this.connection.setLocalDescription(answer);
    return answer.sdp;
  }

  async acceptAnswer(sdp: string): Promise<void> {
    await this.connection.setRemoteDescription(new RTCSessionDescription({ type: 'answer', sdp }));
  }

  async addRemoteCandidate(candidate: IceCandidatePayload): Promise<void> {
    try {
      await this.connection.addIceCandidate(
        new RTCIceCandidate({
          candidate: candidate.candidate,
          sdpMid: candidate.sdpMid,
          sdpMLineIndex: candidate.sdpMLineIndex,
        }),
      );
    } catch {
    }
  }

  setMicEnabled(enabled: boolean): void {
    for (const track of this.stream.getAudioTracks()) {
      track.enabled = enabled;
    }
  }

  setCameraEnabled(enabled: boolean): void {
    for (const track of this.stream.getVideoTracks()) {
      track.enabled = enabled;
    }
  }

  async switchCamera(): Promise<void> {
    if (!this.videoAvailable) {
      return;
    }
    this.stream.getVideoTracks()[0]?._switchCamera();
  }

  close(): void {
    if (this.closed) {
      return;
    }
    this.closed = true;
    this.connection.close();
    for (const track of this.stream.getTracks()) {
      track.stop();
    }
  }
}
