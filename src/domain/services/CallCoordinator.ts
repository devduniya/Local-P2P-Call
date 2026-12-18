import { CALL_TIMING } from '@/core/config/networkConfig';
import { AppError, toAppError, type AppErrorCode } from '@/core/errors/AppError';
import type { Logger } from '@/core/logging/Logger';
import { fail, ok, type Result } from '@/core/result/Result';
import type { CancelTimer, Scheduler } from '@/core/timing/Scheduler';
import type { Unsubscribe } from '@/core/types/Subscription';
import { backoffDelay } from '@/core/utils/backoff';
import {
  INITIAL_CALL_SNAPSHOT,
  NO_REMOTE_MEDIA,
  type CallRole,
  type CallSnapshot,
  type PeerLinkState,
} from '../entities/CallSession';
import type { ByeReason, SignalMessage } from '../entities/SignalMessage';
import type { DiscoveryRepository } from '../repositories/DiscoveryRepository';
import type {
  AudioRouteRepository,
  CallServiceRepository,
  NetworkRepository,
  NetworkState,
  ScreenAwakeRepository,
} from '../repositories/DeviceRepositories';
import type {
  ClientSignalingListener,
  ClientSignalingRepository,
  SignalingTarget,
} from '../repositories/ClientSignalingRepository';
import type { HostSignalingListener, HostSignalingRepository } from '../repositories/HostSignalingRepository';
import type {
  IceCandidatePayload,
  RtcSession,
  RtcSessionListener,
  RtcSessionRepository,
} from '../repositories/RtcSessionRepository';
import { derivePhase } from './derivePhase';

export interface CallCoordinatorDependencies {
  readonly discovery: DiscoveryRepository;
  readonly hostSignaling: HostSignalingRepository;
  readonly clientSignaling: ClientSignalingRepository;
  readonly rtc: RtcSessionRepository;
  readonly network: NetworkRepository;
  readonly callService: CallServiceRepository;
  readonly audio: AudioRouteRepository;
  readonly screen: ScreenAwakeRepository;
  readonly scheduler: Scheduler;
  readonly logger: Logger;
  readonly createId: () => string;
}

type HelloMessage = Extract<SignalMessage, { type: 'hello' }>;
type CandidateMessage = Extract<SignalMessage, { type: 'candidate' }>;
type SnapshotPatch = Partial<Omit<CallSnapshot, 'phase'>>;

type TimerKey = 'handshake' | 'grace' | 'ice' | 'negotiation' | 'reconnect';

const SESSION_TIMERS: readonly TimerKey[] = ['handshake', 'grace', 'ice', 'negotiation', 'reconnect'];

interface SessionState {
  readonly id: string;
  rtc: RtcSession | null;
  handshakeDone: boolean;
  signalingUp: boolean;
  remoteDescriptionSet: boolean;
  pendingCandidates: IceCandidatePayload[];
  mediaConnected: boolean;
  everConnected: boolean;
  iceRestarts: number;
}

export class CallCoordinator {
  private snapshot: CallSnapshot = INITIAL_CALL_SNAPSHOT;
  private readonly listeners = new Set<(snapshot: CallSnapshot) => void>();
  private readonly timers = new Map<TimerKey, CancelTimer>();
  private readonly helloTimers = new Map<string, CancelTimer>();
  private commandQueue: Promise<unknown> = Promise.resolve();
  private inbox: Promise<void> = Promise.resolve();

  private readonly deps: CallCoordinatorDependencies;

  private role: CallRole | null = null;
  private terminal: 'ended' | 'failed' | null = null;
  private hostListening = false;
  private hostId: string | null = null;
  private hostName = '';
  private hostPort = 0;
  private hostPeerId: string | null = null;
  private session: SessionState | null = null;
  private clientTarget: SignalingTarget | null = null;
  private clientName = '';
  private reconnectActive = false;
  private reconnectStartedAt = 0;
  private networkOnline = true;
  private backgrounded = false;
  private unobserveNetwork: Unsubscribe | null = null;

  private readonly hostListener: HostSignalingListener = {
    onPeerConnected: (peerId) => this.enqueue(() => this.onHostPeerConnected(peerId)),
    onPeerMessage: (peerId, message) => this.enqueue(() => this.onHostPeerMessage(peerId, message)),
    onPeerDisconnected: (peerId) => this.enqueue(() => this.onHostPeerDisconnected(peerId)),
    onServerError: (error) => this.enqueue(() => this.onHostServerError(error)),
  };

  private readonly clientListener: ClientSignalingListener = {
    onMessage: (message) => this.enqueue(() => this.onClientMessage(message)),
    onClosed: (reason) => this.enqueue(() => this.onClientClosed(reason)),
  };

  constructor(deps: CallCoordinatorDependencies) {
    this.deps = deps;
  }

  getSnapshot(): CallSnapshot {
    return this.snapshot;
  }

  subscribe(listener: (snapshot: CallSnapshot) => void): Unsubscribe {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  startHosting(deviceName: string): Promise<Result<void>> {
    return this.serialize(() => this.doStartHosting(deviceName));
  }

  stopHosting(): Promise<void> {
    return this.serialize(async () => {
      await this.finishSession('host-stopped', true, null);
      await this.stopHostingInternal(null);
    });
  }

  joinHost(target: SignalingTarget, deviceName: string): Promise<Result<void>> {
    return this.serialize(() => this.doJoinHost(target, deviceName));
  }

  hangUp(): void {
    void this.finishSession('hangup', true, null);
  }

  reset(): void {
    if (this.session) {
      return;
    }
    this.terminal = null;
    this.publish({
      role: this.hostListening ? 'host' : null,
      error: null,
      lastEndReason: null,
      hostAddress: null,
      peerName: null,
    });
  }

  toggleMic(): void {
    const rtc = this.session?.rtc;
    if (!rtc) {
      return;
    }
    const micOn = !this.snapshot.media.micOn;
    rtc.setMicEnabled(micOn);
    this.publish({ media: { ...this.snapshot.media, micOn } });
    void this.broadcastMediaState();
  }

  toggleCamera(): void {
    const rtc = this.session?.rtc;
    if (!rtc || !rtc.videoAvailable) {
      return;
    }
    const cameraOn = !this.snapshot.media.cameraOn;
    rtc.setCameraEnabled(cameraOn);
    this.publish({ media: { ...this.snapshot.media, cameraOn, pausedByBackground: false } });
    void this.broadcastMediaState();
  }

  async switchCamera(): Promise<void> {
    const rtc = this.session?.rtc;
    if (!rtc || !rtc.videoAvailable || !this.snapshot.media.cameraOn) {
      return;
    }
    try {
      await rtc.switchCamera();
      this.publish({ media: { ...this.snapshot.media, frontCamera: !this.snapshot.media.frontCamera } });
    } catch (error) {
      this.deps.logger.warn('Camera switch failed', error);
    }
  }

  async toggleSpeaker(): Promise<void> {
    const speakerOn = !this.snapshot.media.speakerOn;
    await this.deps.audio.setSpeakerphone(speakerOn);
    this.publish({ media: { ...this.snapshot.media, speakerOn } });
  }

  setAppInBackground(background: boolean): void {
    if (background === this.backgrounded) {
      return;
    }
    this.backgrounded = background;
    const rtc = this.session?.rtc;
    if (!rtc || !rtc.videoAvailable) {
      return;
    }
    const media = this.snapshot.media;
    if (background && media.cameraOn) {
      rtc.setCameraEnabled(false);
      this.publish({ media: { ...media, cameraOn: false, pausedByBackground: true } });
      void this.broadcastMediaState();
    } else if (!background && media.pausedByBackground) {
      rtc.setCameraEnabled(true);
      this.publish({ media: { ...media, cameraOn: true, pausedByBackground: false } });
      void this.broadcastMediaState();
    }
  }

  dispose(): Promise<void> {
    return this.serialize(async () => {
      await this.finishSession('hangup', true, null);
      await this.stopHostingInternal(null);
      for (const key of [...this.timers.keys()]) {
        this.clearTimer(key);
      }
      this.listeners.clear();
    });
  }

  private async doStartHosting(deviceName: string): Promise<Result<void>> {
    if (this.hostListening) {
      return ok();
    }
    if (this.session) {
      return fail(new AppError('INVALID_INPUT', 'Leave the current call before hosting.'));
    }

    const network = await this.deps.network.current();
    this.applyNetwork(network);
    if (!network.online) {
      return fail(new AppError('NETWORK_UNAVAILABLE', 'Connect this phone to a Wi-Fi network first.'));
    }

    this.terminal = null;
    await this.startCallService();
    this.deps.screen.keepAwake();

    const listened = await this.deps.hostSignaling.listen(this.hostListener);
    if (!listened.ok) {
      await this.deps.callService.stop();
      this.deps.screen.release();
      return fail(listened.error);
    }

    this.hostListening = true;
    this.role = 'host';
    this.hostName = deviceName;
    this.hostId = this.deps.createId();
    this.hostPort = listened.value.port;
    this.hostPeerId = null;

    const advertised = await this.deps.discovery.advertise({
      hostId: this.hostId,
      name: deviceName,
      port: this.hostPort,
    });
    if (!advertised.ok) {
      this.deps.logger.warn('Discovery unavailable; host is reachable by address only', advertised.error);
    }

    this.unobserveNetwork = this.deps.network.observe((state) => this.onNetworkChanged(state));
    this.publish({
      role: 'host',
      peerName: null,
      hostAddress: null,
      listenPort: this.hostPort,
      advertised: advertised.ok,
      error: null,
      lastEndReason: null,
    });
    return ok();
  }

  private async stopHostingInternal(error: AppError | null): Promise<void> {
    if (!this.hostListening) {
      return;
    }
    this.hostListening = false;
    this.hostPeerId = null;
    this.hostId = null;
    this.clearAllHelloTimers();
    this.unobserveNetwork?.();
    this.unobserveNetwork = null;
    this.role = null;
    this.publish({ role: null, listenPort: null, advertised: false, peerName: null, error });

    await this.deps.discovery.stopAdvertising();
    await this.deps.hostSignaling.stop();
    await this.deps.callService.stop();
    this.deps.screen.release();
  }

  private onHostServerError(error: AppError): Promise<void> {
    return this.serialize(async () => {
      if (!this.hostListening) {
        return;
      }
      await this.finishSession('error', true, error);
      await this.stopHostingInternal(error);
    });
  }

  private async doJoinHost(target: SignalingTarget, deviceName: string): Promise<Result<void>> {
    if (this.session) {
      return fail(new AppError('INVALID_INPUT', 'A call is already in progress.'));
    }
    if (this.hostListening) {
      return fail(new AppError('INVALID_INPUT', 'Stop hosting before joining a call.'));
    }

    const network = await this.deps.network.current();
    this.applyNetwork(network);
    if (!network.online) {
      return fail(new AppError('NETWORK_UNAVAILABLE', 'Connect this phone to a Wi-Fi network first.'));
    }

    this.terminal = null;
    this.role = 'client';
    this.clientTarget = target;
    this.clientName = deviceName;
    this.reconnectActive = false;
    const session = this.createSession(this.deps.createId());
    this.session = session;
    this.unobserveNetwork = this.deps.network.observe((state) => this.onNetworkChanged(state));

    await this.startCallService();
    this.deps.screen.keepAwake();
    await this.deps.audio.activate();
    this.publish({
      role: 'client',
      hostAddress: target.address,
      peerName: null,
      listenPort: null,
      advertised: false,
      error: null,
      lastEndReason: null,
      reconnectAttempt: 0,
    });

    const connected = await this.deps.clientSignaling.connect(target, this.clientListener);
    if (this.session !== session) {
      if (connected.ok) {
        await this.deps.clientSignaling.close();
      }
      return fail(new AppError('INVALID_INPUT', 'The call was cancelled.'));
    }
    if (!connected.ok) {
      await this.finishSession('error', false, connected.error);
      return fail(connected.error);
    }

    session.signalingUp = true;
    this.publish({});
    await this.sendToRemote('client', { type: 'hello', deviceName, sessionId: session.id, resume: false });
    this.schedule('handshake', CALL_TIMING.handshakeTimeoutMs, () => this.onHandshakeTimeout(session));
    return ok();
  }

  private finishSession(reason: ByeReason, notifyPeer: boolean, error: AppError | null): Promise<void> {
    const session = this.session;
    if (!session) {
      if (error) {
        this.publish({ error });
      }
      return Promise.resolve();
    }

    const role = this.role;
    this.session = null;
    for (const timer of SESSION_TIMERS) {
      this.clearTimer(timer);
    }
    this.reconnectActive = false;

    let effectiveError = error;
    if (role === 'client') {
      const graceful = reason === 'hangup' || reason === 'host-stopped';
      this.terminal = graceful && error === null ? 'ended' : 'failed';
      if (this.terminal === 'failed') {
        effectiveError = error ?? errorForReason(reason);
      }
    }

    this.publish({
      lastEndReason: reason,
      error: effectiveError,
      peerName: null,
      localStreamUrl: null,
      remoteStreamUrl: null,
      remoteMedia: NO_REMOTE_MEDIA,
      reconnectAttempt: 0,
      media: { ...this.snapshot.media, pausedByBackground: false },
    });

    return this.releaseSession(session, role, notifyPeer, reason);
  }

  private async releaseSession(
    session: SessionState,
    role: CallRole | null,
    notifyPeer: boolean,
    reason: ByeReason,
  ): Promise<void> {
    if (notifyPeer) {
      await this.sendToRemote(role, { type: 'bye', reason });
    }
    try {
      session.rtc?.close();
    } catch (error) {
      this.deps.logger.warn('Error while closing the peer connection', error);
    }

    if (role === 'host') {
      const peer = this.hostPeerId;
      this.hostPeerId = null;
      if (peer !== null) {
        await this.deps.hostSignaling.disconnect(peer);
      }
    } else {
      await this.deps.clientSignaling.close();
      this.unobserveNetwork?.();
      this.unobserveNetwork = null;
      await this.deps.callService.stop();
      this.deps.screen.release();
    }
    await this.deps.audio.deactivate();
  }

  private async onHostPeerConnected(peerId: string): Promise<void> {
    if (!this.hostListening) {
      await this.deps.hostSignaling.disconnect(peerId);
      return;
    }
    const cancel = this.deps.scheduler.setTimeout(() => {
      this.helloTimers.delete(peerId);
      void this.deps.hostSignaling.disconnect(peerId);
    }, CALL_TIMING.handshakeTimeoutMs);
    this.helloTimers.set(peerId, cancel);
  }

  private async onHostPeerMessage(peerId: string, message: SignalMessage): Promise<void> {
    if (message.type === 'hello') {
      await this.onHello(peerId, message);
      return;
    }
    if (peerId !== this.hostPeerId) {
      this.deps.logger.debug('Ignoring message from a peer that is not bound to the call');
      return;
    }

    const session = this.session;
    switch (message.type) {
      case 'answer':
        if (session) {
          await this.onAnswer(session, message.sdp);
        }
        return;
      case 'candidate':
        if (session) {
          await this.onRemoteCandidate(session, message);
        }
        return;
      case 'media-state':
        this.publish({ remoteMedia: { micOn: message.micOn, cameraOn: message.cameraOn } });
        return;
      case 'bye':
        await this.finishSession(message.reason, false, null);
        return;
      default:
        this.deps.logger.warn('Unexpected message for host', message.type);
    }
  }

  private onHostPeerDisconnected(peerId: string): void {
    this.clearHelloTimer(peerId);
    if (peerId !== this.hostPeerId) {
      return;
    }
    this.hostPeerId = null;
    const session = this.session;
    if (!session) {
      return;
    }
    session.signalingUp = false;
    this.publish({});
    this.schedule('grace', CALL_TIMING.resumeGraceMs, () => {
      if (this.session === session && !session.signalingUp) {
        void this.finishSession('timeout', false, null);
      }
    });
  }

  private async onHello(peerId: string, hello: HelloMessage): Promise<void> {
    this.clearHelloTimer(peerId);
    const session = this.session;

    if (hello.resume) {
      if (session && session.id === hello.sessionId) {
        const stale = this.hostPeerId;
        if (stale !== null && stale !== peerId) {
          this.hostPeerId = null;
          await this.deps.hostSignaling.disconnect(stale);
        }
        await this.onResume(peerId, session);
      } else {
        await this.rejectPeer(peerId, { type: 'bye', reason: 'session-expired' });
      }
      return;
    }

    if (session) {
      if (this.hostPeerId === peerId) {
        await this.finishSession(
          'error',
          true,
          new AppError('PROTOCOL_ERROR', 'Unexpected second handshake from the connected device.'),
        );
      } else {
        await this.rejectPeer(peerId, { type: 'busy' });
      }
      return;
    }

    await this.startNewSession(peerId, hello);
  }

  private async startNewSession(peerId: string, hello: HelloMessage): Promise<void> {
    const session = this.createSession(hello.sessionId);
    session.handshakeDone = true;
    session.signalingUp = true;
    this.session = session;
    this.hostPeerId = peerId;
    this.terminal = null;
    this.publish({ peerName: hello.deviceName, error: null, lastEndReason: null });

    await this.deps.audio.activate();
    if (!(await this.ensureRtc(session))) {
      return;
    }
    await this.sendToRemote('host', { type: 'welcome', hostName: this.hostName, sessionId: session.id });
    await this.sendOffer(session, false);
  }

  private async onResume(peerId: string, session: SessionState): Promise<void> {
    this.clearTimer('grace');
    this.hostPeerId = peerId;
    session.signalingUp = true;
    this.publish({});
    await this.sendToRemote('host', { type: 'welcome', hostName: this.hostName, sessionId: session.id });
    await this.sendOffer(session, true);
  }

  private async rejectPeer(peerId: string, message: SignalMessage): Promise<void> {
    this.clearHelloTimer(peerId);
    if (this.hostPeerId === peerId) {
      this.hostPeerId = null;
    }
    await this.deps.hostSignaling.send(peerId, message);
    await this.deps.hostSignaling.disconnect(peerId);
  }

  private clearHelloTimer(peerId: string): void {
    const cancel = this.helloTimers.get(peerId);
    if (cancel) {
      cancel();
      this.helloTimers.delete(peerId);
    }
  }

  private clearAllHelloTimers(): void {
    for (const cancel of this.helloTimers.values()) {
      cancel();
    }
    this.helloTimers.clear();
  }

  private async onClientMessage(message: SignalMessage): Promise<void> {
    const session = this.session;
    if (!session) {
      return;
    }
    switch (message.type) {
      case 'welcome':
        await this.onWelcome(session, message.sessionId, message.hostName);
        return;
      case 'offer':
        await this.onOffer(session, message.sdp);
        return;
      case 'candidate':
        await this.onRemoteCandidate(session, message);
        return;
      case 'media-state':
        this.publish({ remoteMedia: { micOn: message.micOn, cameraOn: message.cameraOn } });
        return;
      case 'bye':
        await this.finishSession(message.reason, false, null);
        return;
      case 'busy':
        await this.finishSession(
          'error',
          false,
          new AppError('HOST_BUSY', 'The host is already in a call with another device.'),
        );
        return;
      default:
        this.deps.logger.warn('Unexpected message for client', message.type);
    }
  }

  private async onClientClosed(_reason: string): Promise<void> {
    const session = this.session;
    if (!session || this.role !== 'client') {
      return;
    }
    session.signalingUp = false;
    this.publish({});
    if (!session.handshakeDone) {
      await this.finishSession(
        'error',
        false,
        new AppError('CONNECTION_FAILED', 'The host closed the connection during setup.'),
      );
      return;
    }
    if (this.reconnectActive) {
      this.scheduleReconnect();
    } else {
      this.startReconnect();
    }
  }

  private async onWelcome(session: SessionState, sessionId: string, hostName: string): Promise<void> {
    if (sessionId !== session.id) {
      await this.finishSession(
        'error',
        true,
        new AppError('PROTOCOL_ERROR', 'The host answered for a different call session.'),
      );
      return;
    }
    this.clearTimer('handshake');
    this.clearTimer('reconnect');
    this.reconnectActive = false;
    session.handshakeDone = true;
    session.signalingUp = true;
    this.publish({ peerName: hostName, reconnectAttempt: 0, error: null });
    await this.ensureRtc(session);
  }

  private async onOffer(session: SessionState, sdp: string): Promise<void> {
    if (!(await this.ensureRtc(session))) {
      return;
    }
    const rtc = session.rtc;
    if (!rtc) {
      return;
    }
    try {
      const answer = await rtc.acceptOffer(sdp);
      if (this.session !== session) {
        return;
      }
      session.remoteDescriptionSet = true;
      await this.sendToRemote('client', { type: 'answer', sdp: answer });
      await this.flushCandidates(session);
    } catch (error) {
      await this.finishSession('error', true, toAppError(error, 'MEDIA_ERROR'));
    }
  }

  private async onAnswer(session: SessionState, sdp: string): Promise<void> {
    const rtc = session.rtc;
    if (!rtc) {
      return;
    }
    try {
      await rtc.acceptAnswer(sdp);
      if (this.session !== session) {
        return;
      }
      session.remoteDescriptionSet = true;
      await this.flushCandidates(session);
    } catch (error) {
      this.deps.logger.warn('Ignoring an answer that could not be applied', error);
    }
  }

  private async onRemoteCandidate(session: SessionState, candidate: CandidateMessage): Promise<void> {
    if (!session.remoteDescriptionSet) {
      session.pendingCandidates.push(candidate);
      return;
    }
    await this.applyCandidate(session, candidate);
  }

  private async flushCandidates(session: SessionState): Promise<void> {
    const pending = session.pendingCandidates;
    session.pendingCandidates = [];
    for (const candidate of pending) {
      await this.applyCandidate(session, candidate);
    }
  }

  private async applyCandidate(session: SessionState, candidate: IceCandidatePayload): Promise<void> {
    const rtc = session.rtc;
    if (!rtc) {
      return;
    }
    try {
      await rtc.addRemoteCandidate(candidate);
    } catch (error) {
      this.deps.logger.debug('Skipped a remote ICE candidate that did not apply', error);
    }
  }

  private async sendOffer(session: SessionState, iceRestart: boolean): Promise<void> {
    const rtc = session.rtc;
    if (!rtc) {
      return;
    }
    try {
      const sdp = await rtc.createOffer({ iceRestart });
      if (this.session !== session) {
        return;
      }
      session.remoteDescriptionSet = false;
      session.pendingCandidates = [];
      await this.sendToRemote('host', { type: 'offer', sdp, iceRestart });
    } catch (error) {
      await this.finishSession('error', true, toAppError(error, 'MEDIA_ERROR'));
    }
  }

  private async ensureRtc(session: SessionState): Promise<boolean> {
    if (session.rtc) {
      return true;
    }
    const created = await this.deps.rtc.create({ video: true, listener: this.rtcListener(session.id) });
    if (this.session !== session) {
      if (created.ok) {
        created.value.close();
      }
      return false;
    }
    if (!created.ok) {
      await this.finishSession('error', true, created.error);
      return false;
    }
    session.rtc = created.value;
    this.publish({
      localStreamUrl: created.value.localStreamUrl,
      media: {
        ...this.snapshot.media,
        micOn: true,
        cameraOn: created.value.videoAvailable,
        pausedByBackground: false,
      },
    });
    this.schedule('negotiation', CALL_TIMING.negotiationTimeoutMs, () => this.onNegotiationTimeout(session));
    return true;
  }

  private rtcListener(sessionId: string): RtcSessionListener {
    return {
      onLocalCandidate: (candidate) => {
        void this.sendLocalCandidate(sessionId, candidate);
      },
      onConnectionState: (state) => this.onRtcState(sessionId, state),
      onRemoteStream: (streamUrl) => {
        if (this.session?.id === sessionId) {
          this.publish({ remoteStreamUrl: streamUrl });
        }
      },
    };
  }

  private async sendLocalCandidate(sessionId: string, candidate: IceCandidatePayload): Promise<void> {
    const session = this.session;
    if (!session || session.id !== sessionId || !session.signalingUp) {
      return;
    }
    await this.sendToRemote(this.role, {
      type: 'candidate',
      candidate: candidate.candidate,
      sdpMid: candidate.sdpMid,
      sdpMLineIndex: candidate.sdpMLineIndex,
    });
  }

  private onRtcState(sessionId: string, state: PeerLinkState): void {
    const session = this.session;
    if (!session || session.id !== sessionId) {
      return;
    }
    if (state === 'connected') {
      session.mediaConnected = true;
      session.everConnected = true;
      session.iceRestarts = 0;
      this.clearTimer('ice');
      this.clearTimer('negotiation');
      this.publish({});
      return;
    }

    session.mediaConnected = false;
    if (state === 'disconnected') {
      this.schedule('ice', CALL_TIMING.iceDisconnectGraceMs, () => {
        void this.recoverMedia(session);
      });
    } else if (state === 'failed') {
      this.clearTimer('ice');
      void this.recoverMedia(session);
    }
    this.publish({});
  }

  private async recoverMedia(session: SessionState): Promise<void> {
    if (this.session !== session || session.mediaConnected || !session.rtc) {
      return;
    }
    if (session.iceRestarts >= CALL_TIMING.maxIceRestarts) {
      await this.finishSession('error', true, new AppError('CONNECTION_LOST', 'The media connection could not be recovered.'));
      return;
    }
    session.iceRestarts += 1;
    this.deps.logger.info('Recovering media connection', { attempt: session.iceRestarts });

    if (this.role === 'host') {
      if (session.signalingUp) {
        await this.sendOffer(session, true);
      }
      return;
    }
    if (session.signalingUp) {
      this.forceSignalingReconnect(session);
    }
  }

  private forceSignalingReconnect(session: SessionState): void {
    this.clearTimer('handshake');
    session.signalingUp = false;
    void this.deps.clientSignaling.close();
    this.publish({});
    this.startReconnect();
  }

  private startReconnect(): void {
    this.reconnectActive = true;
    this.reconnectStartedAt = this.deps.scheduler.now();
    this.publish({ reconnectAttempt: 0 });
    this.scheduleReconnect();
  }

  private scheduleReconnect(): void {
    const attempts = this.snapshot.reconnectAttempt;
    const delay =
      attempts === 0
        ? 0
        : backoffDelay(attempts - 1, CALL_TIMING.reconnectBaseDelayMs, CALL_TIMING.reconnectMaxDelayMs);
    this.schedule('reconnect', delay, () => {
      void this.attemptReconnect();
    });
  }

  private async attemptReconnect(): Promise<void> {
    const session = this.session;
    if (!session || this.role !== 'client' || !this.reconnectActive || this.clientTarget === null) {
      return;
    }
    if (this.deps.scheduler.now() - this.reconnectStartedAt > CALL_TIMING.reconnectBudgetMs) {
      await this.finishSession('error', false, new AppError('CONNECTION_LOST', 'Could not reconnect to the host in time.'));
      return;
    }
    if (!this.networkOnline) {
      this.scheduleReconnect();
      return;
    }

    this.publish({ reconnectAttempt: this.snapshot.reconnectAttempt + 1 });
    const connected = await this.deps.clientSignaling.connect(this.clientTarget, this.clientListener);
    if (this.session !== session) {
      if (connected.ok) {
        await this.deps.clientSignaling.close();
      }
      return;
    }
    if (!connected.ok) {
      this.scheduleReconnect();
      return;
    }
    await this.sendToRemote('client', {
      type: 'hello',
      deviceName: this.clientName,
      sessionId: session.id,
      resume: true,
    });
    this.schedule('handshake', CALL_TIMING.handshakeTimeoutMs, () => this.onHandshakeTimeout(session));
  }

  private onHandshakeTimeout(session: SessionState): void {
    if (this.session !== session) {
      return;
    }
    if (!session.handshakeDone) {
      void this.finishSession(
        'timeout',
        false,
        new AppError('TIMEOUT', 'The host did not respond. Check the address and that the host is still hosting.'),
      );
      return;
    }
    session.signalingUp = false;
    this.publish({});
    void this.deps.clientSignaling.close();
    this.scheduleReconnect();
  }

  private onNegotiationTimeout(session: SessionState): void {
    if (this.session !== session || session.everConnected) {
      return;
    }
    void this.finishSession(
      'error',
      true,
      new AppError(
        'TIMEOUT',
        'Video could not connect. Make sure both phones are on the same Wi-Fi network and that client isolation is off.',
      ),
    );
  }

  private onNetworkChanged(state: NetworkState): void {
    const wasOnline = this.networkOnline;
    this.applyNetwork(state);

    if (this.hostListening && this.hostId !== null && state.online) {
      void this.deps.discovery
        .advertise({ hostId: this.hostId, name: this.hostName, port: this.hostPort })
        .then((result) => this.publish({ advertised: result.ok }));
    }
    if (this.role === 'client' && this.reconnectActive && state.online && !wasOnline) {
      this.clearTimer('reconnect');
      void this.attemptReconnect();
    }
  }

  private applyNetwork(state: NetworkState): void {
    this.networkOnline = state.online;
    this.publish({ networkOnline: state.online, localAddress: state.ipv4 });
  }

  private createSession(id: string): SessionState {
    return {
      id,
      rtc: null,
      handshakeDone: false,
      signalingUp: false,
      remoteDescriptionSet: false,
      pendingCandidates: [],
      mediaConnected: false,
      everConnected: false,
      iceRestarts: 0,
    };
  }

  private async broadcastMediaState(): Promise<void> {
    const media = this.snapshot.media;
    await this.sendToRemote(this.role, { type: 'media-state', micOn: media.micOn, cameraOn: media.cameraOn });
  }

  private async sendToRemote(role: CallRole | null, message: SignalMessage): Promise<void> {
    if (role === 'host') {
      if (this.hostPeerId === null) {
        return;
      }
      const result = await this.deps.hostSignaling.send(this.hostPeerId, message);
      if (!result.ok) {
        this.deps.logger.debug('Peer did not accept a message', result.error.code);
      }
      return;
    }
    const result = await this.deps.clientSignaling.send(message);
    if (!result.ok) {
      this.deps.logger.debug('Host did not accept a message', result.error.code);
    }
  }

  private async startCallService(): Promise<void> {
    const started = await this.deps.callService.start();
    if (!started.ok) {
      this.deps.logger.warn('Foreground service unavailable; the call may pause in the background', started.error);
    }
  }

  private serialize<T>(task: () => Promise<T>): Promise<T> {
    const run = this.commandQueue.then(task);
    this.commandQueue = run.catch(() => undefined);
    return run;
  }

  private enqueue(task: () => void | Promise<void>): void {
    this.inbox = this.inbox
      .then(() => task())
      .catch((error: unknown) => this.deps.logger.error('Signaling event failed', error));
  }

  private publish(patch: SnapshotPatch): void {
    const session = this.session;
    const phase = derivePhase({
      terminal: this.terminal,
      hostListening: this.hostListening,
      hasSession: session !== null,
      handshakeDone: session?.handshakeDone ?? false,
      signalingUp: session?.signalingUp ?? false,
      mediaConnected: session?.mediaConnected ?? false,
      everConnected: session?.everConnected ?? false,
    });
    this.snapshot = { ...this.snapshot, ...patch, phase };
    for (const listener of this.listeners) {
      listener(this.snapshot);
    }
  }

  private schedule(key: TimerKey, delayMs: number, callback: () => void): void {
    this.clearTimer(key);
    const cancel = this.deps.scheduler.setTimeout(() => {
      this.timers.delete(key);
      callback();
    }, delayMs);
    this.timers.set(key, cancel);
  }

  private clearTimer(key: TimerKey): void {
    const cancel = this.timers.get(key);
    if (cancel) {
      cancel();
      this.timers.delete(key);
    }
  }
}

function errorForReason(reason: ByeReason): AppError | null {
  const mapping: Record<ByeReason, { code: AppErrorCode; message: string } | null> = {
    hangup: null,
    'host-stopped': null,
    'session-expired': { code: 'CONNECTION_LOST', message: 'The call session expired.' },
    timeout: { code: 'CONNECTION_LOST', message: 'The connection timed out.' },
    error: { code: 'UNKNOWN', message: 'The call ended unexpectedly.' },
  };
  const entry = mapping[reason];
  return entry ? new AppError(entry.code, entry.message) : null;
}
