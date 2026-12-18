import { AppError } from '@/core/errors/AppError';
import { silentLogger } from '@/core/logging/Logger';
import { fail, ok, type Result } from '@/core/result/Result';
import type { CancelTimer, Scheduler } from '@/core/timing/Scheduler';
import type { PeerLinkState } from '../entities/CallSession';
import type { SignalMessage } from '../entities/SignalMessage';
import type { HostAdvertisement, DiscoveryListener, DiscoveryRepository } from '../repositories/DiscoveryRepository';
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
import { CallCoordinator } from '../services/CallCoordinator';

interface ScheduledTask {
  readonly due: number;
  readonly seq: number;
  readonly run: () => void;
  cancelled: boolean;
}

export class FakeScheduler implements Scheduler {
  private time = 0;
  private seq = 0;
  private tasks: ScheduledTask[] = [];

  now(): number {
    return this.time;
  }

  setTimeout(callback: () => void, delayMs: number): CancelTimer {
    const task: ScheduledTask = { due: this.time + delayMs, seq: this.seq++, run: callback, cancelled: false };
    this.tasks.push(task);
    return () => {
      task.cancelled = true;
    };
  }

  advance(ms: number): void {
    const target = this.time + ms;
    for (;;) {
      const next = this.nextDue(target);
      if (!next) {
        break;
      }
      this.tasks = this.tasks.filter((task) => task !== next);
      this.time = next.due;
      next.run();
    }
    this.time = target;
  }

  pendingCount(): number {
    return this.tasks.filter((task) => !task.cancelled).length;
  }

  private nextDue(limit: number): ScheduledTask | undefined {
    let best: ScheduledTask | undefined;
    for (const task of this.tasks) {
      if (task.cancelled || task.due > limit) {
        continue;
      }
      if (!best || task.due < best.due || (task.due === best.due && task.seq < best.seq)) {
        best = task;
      }
    }
    return best;
  }
}

export async function flush(): Promise<void> {
  for (let i = 0; i < 5; i += 1) {
    await new Promise<void>((resolve) => setTimeout(resolve, 0));
  }
}

export class FakeHostSignaling implements HostSignalingRepository {
  listener: HostSignalingListener | null = null;
  port = 45123;
  listenFailure: AppError | null = null;
  readonly sent: { peerId: string; message: SignalMessage }[] = [];
  readonly disconnected: string[] = [];
  stopCount = 0;

  async listen(listener: HostSignalingListener): Promise<Result<{ readonly port: number }>> {
    if (this.listenFailure) {
      return fail(this.listenFailure);
    }
    this.listener = listener;
    return ok({ port: this.port });
  }

  async send(peerId: string, message: SignalMessage): Promise<Result<void>> {
    this.sent.push({ peerId, message });
    return ok();
  }

  async disconnect(peerId: string): Promise<void> {
    this.disconnected.push(peerId);
  }

  async stop(): Promise<void> {
    this.stopCount += 1;
    this.listener = null;
  }

  connect(peerId: string): void {
    this.listener?.onPeerConnected(peerId, '192.168.1.50');
  }

  receive(peerId: string, message: SignalMessage): void {
    this.listener?.onPeerMessage(peerId, message);
  }

  drop(peerId: string): void {
    this.listener?.onPeerDisconnected(peerId, 'closed');
  }

  serverError(error: AppError): void {
    this.listener?.onServerError(error);
  }

  messagesTo(peerId: string): SignalMessage[] {
    return this.sent.filter((entry) => entry.peerId === peerId).map((entry) => entry.message);
  }
}

export class FakeClientSignaling implements ClientSignalingRepository {
  listener: ClientSignalingListener | null = null;
  connectResults: Result<void>[] = [];
  readonly connectTargets: SignalingTarget[] = [];
  readonly sent: SignalMessage[] = [];
  closeCount = 0;

  async connect(target: SignalingTarget, listener: ClientSignalingListener): Promise<Result<void>> {
    this.connectTargets.push(target);
    const result = this.connectResults.shift() ?? ok();
    this.listener = result.ok ? listener : null;
    return result;
  }

  async send(message: SignalMessage): Promise<Result<void>> {
    this.sent.push(message);
    return ok();
  }

  async close(): Promise<void> {
    this.closeCount += 1;
    this.listener = null;
  }

  receive(message: SignalMessage): void {
    this.listener?.onMessage(message);
  }

  drop(): void {
    const listener = this.listener;
    this.listener = null;
    listener?.onClosed('closed');
  }
}

export class FakeRtcSession implements RtcSession {
  readonly localStreamUrl = 'local://camera';
  readonly offers: { sdp: string; iceRestart: boolean }[] = [];
  readonly remoteOffers: string[] = [];
  readonly remoteAnswers: string[] = [];
  readonly remoteCandidates: IceCandidatePayload[] = [];
  readonly micCalls: boolean[] = [];
  readonly cameraCalls: boolean[] = [];
  switchCount = 0;
  closed = false;

  constructor(
    private readonly listener: RtcSessionListener,
    readonly videoAvailable: boolean,
  ) {}

  async createOffer(options: { readonly iceRestart: boolean }): Promise<string> {
    const sdp = `offer-${this.offers.length + 1}`;
    this.offers.push({ sdp, iceRestart: options.iceRestart });
    return sdp;
  }

  async acceptOffer(sdp: string): Promise<string> {
    this.remoteOffers.push(sdp);
    return 'answer-sdp';
  }

  async acceptAnswer(sdp: string): Promise<void> {
    this.remoteAnswers.push(sdp);
  }

  async addRemoteCandidate(candidate: IceCandidatePayload): Promise<void> {
    this.remoteCandidates.push(candidate);
  }

  setMicEnabled(enabled: boolean): void {
    this.micCalls.push(enabled);
  }

  setCameraEnabled(enabled: boolean): void {
    this.cameraCalls.push(enabled);
  }

  async switchCamera(): Promise<void> {
    this.switchCount += 1;
  }

  close(): void {
    this.closed = true;
  }

  setState(state: PeerLinkState): void {
    this.listener.onConnectionState(state);
  }

  gatherCandidate(candidate: IceCandidatePayload): void {
    this.listener.onLocalCandidate(candidate);
  }
}

export class FakeRtcRepository implements RtcSessionRepository {
  readonly sessions: FakeRtcSession[] = [];
  createFailure: AppError | null = null;
  cameraAvailable = true;

  async create(options: { readonly video: boolean; readonly listener: RtcSessionListener }): Promise<Result<RtcSession>> {
    if (this.createFailure) {
      return fail(this.createFailure);
    }
    const session = new FakeRtcSession(options.listener, options.video && this.cameraAvailable);
    this.sessions.push(session);
    return ok(session);
  }

  get latest(): FakeRtcSession {
    const session = this.sessions[this.sessions.length - 1];
    if (!session) {
      throw new Error('No peer connection has been created yet');
    }
    return session;
  }
}

export class FakeNetwork implements NetworkRepository {
  state: NetworkState = { online: true, ipv4: '192.168.1.8' };
  private readonly listeners = new Set<(state: NetworkState) => void>();

  async current(): Promise<NetworkState> {
    return this.state;
  }

  observe(listener: (state: NetworkState) => void): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  setOnline(online: boolean): void {
    this.state = { online, ipv4: online ? '192.168.1.8' : null };
    for (const listener of this.listeners) {
      listener(this.state);
    }
  }
}

export class FakeDiscovery implements DiscoveryRepository {
  readonly advertised: HostAdvertisement[] = [];
  advertiseResult: Result<void> = ok();
  stopAdvertisingCount = 0;
  discoveryListener: DiscoveryListener | null = null;

  async advertise(advertisement: HostAdvertisement): Promise<Result<void>> {
    this.advertised.push(advertisement);
    return this.advertiseResult;
  }

  async stopAdvertising(): Promise<void> {
    this.stopAdvertisingCount += 1;
  }

  async startDiscovery(listener: DiscoveryListener): Promise<Result<void>> {
    this.discoveryListener = listener;
    return ok();
  }

  async stopDiscovery(): Promise<void> {
    this.discoveryListener = null;
  }
}

export class FakeCallService implements CallServiceRepository {
  running = false;
  startCount = 0;

  async start(): Promise<Result<void>> {
    this.startCount += 1;
    this.running = true;
    return ok();
  }

  async stop(): Promise<void> {
    this.running = false;
  }
}

export class FakeAudio implements AudioRouteRepository {
  active = false;
  speakerCalls: boolean[] = [];

  async activate(): Promise<void> {
    this.active = true;
  }

  async setSpeakerphone(enabled: boolean): Promise<void> {
    this.speakerCalls.push(enabled);
  }

  async deactivate(): Promise<void> {
    this.active = false;
  }
}

export class FakeScreen implements ScreenAwakeRepository {
  awake = false;

  keepAwake(): void {
    this.awake = true;
  }

  release(): void {
    this.awake = false;
  }
}

export interface CallHarness {
  readonly coordinator: CallCoordinator;
  readonly scheduler: FakeScheduler;
  readonly hostSignaling: FakeHostSignaling;
  readonly clientSignaling: FakeClientSignaling;
  readonly rtc: FakeRtcRepository;
  readonly network: FakeNetwork;
  readonly discovery: FakeDiscovery;
  readonly callService: FakeCallService;
  readonly audio: FakeAudio;
  readonly screen: FakeScreen;
}

export function createCallHarness(): CallHarness {
  const scheduler = new FakeScheduler();
  const hostSignaling = new FakeHostSignaling();
  const clientSignaling = new FakeClientSignaling();
  const rtc = new FakeRtcRepository();
  const network = new FakeNetwork();
  const discovery = new FakeDiscovery();
  const callService = new FakeCallService();
  const audio = new FakeAudio();
  const screen = new FakeScreen();
  let nextId = 0;

  const coordinator = new CallCoordinator({
    discovery,
    hostSignaling,
    clientSignaling,
    rtc,
    network,
    callService,
    audio,
    screen,
    scheduler,
    logger: silentLogger,
    createId: () => {
      nextId += 1;
      return `id-${nextId}`;
    },
  });

  return { coordinator, scheduler, hostSignaling, clientSignaling, rtc, network, discovery, callService, audio, screen };
}
