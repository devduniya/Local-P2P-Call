import { CALL_TIMING } from '@/core/config/networkConfig';
import { AppError } from '@/core/errors/AppError';
import { fail } from '@/core/result/Result';
import type { SignalMessage } from '../entities/SignalMessage';
import { createCallHarness, flush, type CallHarness } from '../testing/fakes';

const HOST_SESSION = 'session-A';

function hello(sessionId: string, resume = false, deviceName = 'Galaxy'): SignalMessage {
  return { type: 'hello', deviceName, sessionId, resume };
}

function candidate(id: string): SignalMessage {
  return { type: 'candidate', candidate: `candidate:${id}`, sdpMid: '0', sdpMLineIndex: 0 };
}

const LOCAL_CANDIDATE = { candidate: 'candidate:local-1', sdpMid: '0', sdpMLineIndex: 0 };
const CLIENT_TARGET = { address: '192.168.1.50', port: 45123 };

function types(messages: readonly SignalMessage[]): string[] {
  return messages.map((message) => message.type);
}

async function connectedHost(h: CallHarness): Promise<void> {
  const started = await h.coordinator.startHosting('Pixel 8');
  if (!started.ok) {
    throw started.error;
  }
  h.hostSignaling.connect('peer-1');
  h.hostSignaling.receive('peer-1', hello(HOST_SESSION));
  await flush();
  h.hostSignaling.receive('peer-1', { type: 'answer', sdp: 'client-answer' });
  await flush();
  h.rtc.latest.setState('connected');
}

async function connectedClient(h: CallHarness): Promise<void> {
  const joined = await h.coordinator.joinHost(CLIENT_TARGET, 'Pixel 7');
  if (!joined.ok) {
    throw joined.error;
  }
  h.clientSignaling.receive({ type: 'welcome', hostName: 'Pixel 8', sessionId: 'id-1' });
  await flush();
  h.clientSignaling.receive({ type: 'offer', sdp: 'host-offer', iceRestart: false });
  await flush();
  h.rtc.latest.setState('connected');
}

describe('CallCoordinator: host role', () => {
  it('starts listening, advertises the service and enters the hosting phase', async () => {
    const h = createCallHarness();

    const result = await h.coordinator.startHosting('Pixel 8');

    expect(result.ok).toBe(true);
    expect(h.discovery.advertised).toEqual([{ hostId: 'id-1', name: 'Pixel 8', port: 45123 }]);
    const snapshot = h.coordinator.getSnapshot();
    expect(snapshot.phase).toBe('hosting');
    expect(snapshot.role).toBe('host');
    expect(snapshot.listenPort).toBe(45123);
    expect(snapshot.advertised).toBe(true);
    expect(h.callService.running).toBe(true);
    expect(h.screen.awake).toBe(true);
  });

  it('still hosts when discovery is unavailable, and reports it as not advertised', async () => {
    const h = createCallHarness();
    h.discovery.advertiseResult = fail(new AppError('UNKNOWN', 'NSD unavailable'));

    await h.coordinator.startHosting('Pixel 8');

    expect(h.coordinator.getSnapshot().phase).toBe('hosting');
    expect(h.coordinator.getSnapshot().advertised).toBe(false);
  });

  it('refuses to host without a network and leaves nothing running', async () => {
    const h = createCallHarness();
    h.network.setOnline(false);

    const result = await h.coordinator.startHosting('Pixel 8');

    expect(result.ok).toBe(false);
    expect(h.coordinator.getSnapshot().phase).toBe('idle');
    expect(h.callService.running).toBe(false);
  });

  it('reports a listen failure and rolls back the foreground service', async () => {
    const h = createCallHarness();
    h.hostSignaling.listenFailure = new AppError('UNKNOWN', 'bind failed');

    const result = await h.coordinator.startHosting('Pixel 8');

    expect(result.ok).toBe(false);
    expect(h.coordinator.getSnapshot().phase).toBe('idle');
    expect(h.callService.running).toBe(false);
  });

  it('completes the handshake: welcome, offer, answer, then connected', async () => {
    const h = createCallHarness();
    await h.coordinator.startHosting('Pixel 8');

    h.hostSignaling.connect('peer-1');
    h.hostSignaling.receive('peer-1', hello(HOST_SESSION, false, 'Galaxy'));
    await flush();

    expect(types(h.hostSignaling.messagesTo('peer-1'))).toEqual(['welcome', 'offer']);
    expect(h.rtc.latest.offers).toEqual([{ sdp: 'offer-1', iceRestart: false }]);
    expect(h.coordinator.getSnapshot().phase).toBe('negotiating');
    expect(h.coordinator.getSnapshot().peerName).toBe('Galaxy');

    h.hostSignaling.receive('peer-1', { type: 'answer', sdp: 'client-answer' });
    await flush();
    h.rtc.latest.setState('connected');

    expect(h.rtc.latest.remoteAnswers).toEqual(['client-answer']);
    expect(h.coordinator.getSnapshot().phase).toBe('connected');
  });

  it('queues remote candidates that arrive before the answer and applies them afterwards', async () => {
    const h = createCallHarness();
    await h.coordinator.startHosting('Pixel 8');
    h.hostSignaling.connect('peer-1');
    h.hostSignaling.receive('peer-1', hello(HOST_SESSION));
    await flush();

    h.hostSignaling.receive('peer-1', candidate('early'));
    await flush();
    expect(h.rtc.latest.remoteCandidates).toHaveLength(0);

    h.hostSignaling.receive('peer-1', { type: 'answer', sdp: 'client-answer' });
    await flush();
    expect(h.rtc.latest.remoteCandidates.map((c) => c.candidate)).toEqual(['candidate:early']);
  });

  it('forwards locally gathered ICE candidates to the connected client', async () => {
    const h = createCallHarness();
    await connectedHost(h);

    h.rtc.latest.gatherCandidate(LOCAL_CANDIDATE);
    await flush();

    expect(h.hostSignaling.messagesTo('peer-1').at(-1)).toEqual({
      type: 'candidate',
      candidate: 'candidate:local-1',
      sdpMid: '0',
      sdpMLineIndex: 0,
    });
  });

  it('rejects a second device with "busy" while the first call is active', async () => {
    const h = createCallHarness();
    await connectedHost(h);

    h.hostSignaling.connect('peer-2');
    h.hostSignaling.receive('peer-2', hello('other-session', false, 'Tablet'));
    await flush();

    expect(h.hostSignaling.messagesTo('peer-2')).toEqual([{ type: 'busy' }]);
    expect(h.hostSignaling.disconnected).toContain('peer-2');
    expect(h.coordinator.getSnapshot().phase).toBe('connected');
    expect(h.coordinator.getSnapshot().peerName).toBe('Galaxy');
  });

  it('drops a socket that never sends hello within the handshake timeout', async () => {
    const h = createCallHarness();
    await h.coordinator.startHosting('Pixel 8');
    h.hostSignaling.connect('silent-peer');
    await flush();

    h.scheduler.advance(CALL_TIMING.handshakeTimeoutMs);
    await flush();

    expect(h.hostSignaling.disconnected).toContain('silent-peer');
    expect(h.coordinator.getSnapshot().phase).toBe('hosting');
  });

  it('keeps the call through a client socket drop and resumes it with an ICE restart', async () => {
    const h = createCallHarness();
    await connectedHost(h);

    h.hostSignaling.drop('peer-1');
    await flush();
    expect(h.coordinator.getSnapshot().phase).toBe('reconnecting');

    h.hostSignaling.connect('peer-2');
    h.hostSignaling.receive('peer-2', hello(HOST_SESSION, true));
    await flush();

    expect(types(h.hostSignaling.messagesTo('peer-2'))).toEqual(['welcome', 'offer']);
    expect(h.rtc.latest.offers.at(-1)).toEqual({ sdp: 'offer-2', iceRestart: true });
    expect(h.coordinator.getSnapshot().phase).toBe('connected');
  });

  it('ends the call and returns to hosting when the client does not resume within the grace window', async () => {
    const h = createCallHarness();
    await connectedHost(h);
    h.hostSignaling.drop('peer-1');
    await flush();

    h.scheduler.advance(CALL_TIMING.resumeGraceMs);
    await flush();

    const snapshot = h.coordinator.getSnapshot();
    expect(snapshot.phase).toBe('hosting');
    expect(snapshot.lastEndReason).toBe('timeout');
    expect(h.rtc.latest.closed).toBe(true);
  });

  it('rejects a resume for a session it no longer has, telling the client it expired', async () => {
    const h = createCallHarness();
    await h.coordinator.startHosting('Pixel 8');
    h.hostSignaling.connect('peer-9');
    h.hostSignaling.receive('peer-9', hello('stale-session', true));
    await flush();

    expect(h.hostSignaling.messagesTo('peer-9')).toEqual([{ type: 'bye', reason: 'session-expired' }]);
    expect(h.hostSignaling.disconnected).toContain('peer-9');
    expect(h.coordinator.getSnapshot().phase).toBe('hosting');
  });

  it('tolerates a transient ICE "disconnected" that recovers, without restarting ICE', async () => {
    const h = createCallHarness();
    await connectedHost(h);

    h.rtc.latest.setState('disconnected');
    await flush();
    h.scheduler.advance(2_000);
    h.rtc.latest.setState('connected');
    h.scheduler.advance(CALL_TIMING.iceDisconnectGraceMs * 2);
    await flush();

    expect(h.rtc.latest.offers).toHaveLength(1);
    expect(h.coordinator.getSnapshot().phase).toBe('connected');
  });

  it('restarts ICE with a new offer when the connection fails', async () => {
    const h = createCallHarness();
    await connectedHost(h);

    h.rtc.latest.setState('failed');
    await flush();

    expect(h.rtc.latest.offers.at(-1)).toEqual({ sdp: 'offer-2', iceRestart: true });
    expect(h.hostSignaling.messagesTo('peer-1').at(-1)).toEqual({
      type: 'offer',
      sdp: 'offer-2',
      iceRestart: true,
    });
  });

  it('gives up after the maximum number of ICE restarts and reports a lost connection', async () => {
    const h = createCallHarness();
    await connectedHost(h);

    for (let i = 0; i <= CALL_TIMING.maxIceRestarts; i += 1) {
      h.rtc.latest.setState('failed');
      await flush();
    }

    const snapshot = h.coordinator.getSnapshot();
    expect(snapshot.phase).toBe('hosting');
    expect(snapshot.error?.code).toBe('CONNECTION_LOST');
    expect(h.rtc.latest.offers).toHaveLength(1 + CALL_TIMING.maxIceRestarts);
  });

  it('fails the call when media never connects after the handshake', async () => {
    const h = createCallHarness();
    await h.coordinator.startHosting('Pixel 8');
    h.hostSignaling.connect('peer-1');
    h.hostSignaling.receive('peer-1', hello(HOST_SESSION));
    await flush();

    h.scheduler.advance(CALL_TIMING.negotiationTimeoutMs);
    await flush();

    expect(h.coordinator.getSnapshot().error?.code).toBe('TIMEOUT');
    expect(h.coordinator.getSnapshot().phase).toBe('hosting');
  });

  it('handles a fatal server error by ending the call and stopping hosting', async () => {
    const h = createCallHarness();
    await connectedHost(h);

    h.hostSignaling.serverError(new AppError('UNKNOWN', 'server died'));
    await flush();

    const snapshot = h.coordinator.getSnapshot();
    expect(snapshot.phase).toBe('idle');
    expect(snapshot.error?.message).toBe('server died');
    expect(h.hostSignaling.stopCount).toBe(1);
    expect(h.discovery.stopAdvertisingCount).toBe(1);
  });

  it('stops hosting and releases every resource', async () => {
    const h = createCallHarness();
    await h.coordinator.startHosting('Pixel 8');

    await h.coordinator.stopHosting();

    expect(h.coordinator.getSnapshot().phase).toBe('idle');
    expect(h.discovery.stopAdvertisingCount).toBe(1);
    expect(h.hostSignaling.stopCount).toBe(1);
    expect(h.callService.running).toBe(false);
    expect(h.screen.awake).toBe(false);
  });

  it('stopping while in a call tells the client the host stopped', async () => {
    const h = createCallHarness();
    await connectedHost(h);

    await h.coordinator.stopHosting();

    expect(h.hostSignaling.messagesTo('peer-1')).toContainEqual({ type: 'bye', reason: 'host-stopped' });
    expect(h.rtc.latest.closed).toBe(true);
    expect(h.coordinator.getSnapshot().phase).toBe('idle');
  });
});

describe('CallCoordinator: client role', () => {
  it('sends hello on join, then answers the host offer and connects', async () => {
    const h = createCallHarness();

    const result = await h.coordinator.joinHost(CLIENT_TARGET, 'Pixel 7');

    expect(result.ok).toBe(true);
    expect(h.clientSignaling.sent).toEqual([
      { type: 'hello', deviceName: 'Pixel 7', sessionId: 'id-1', resume: false },
    ]);
    expect(h.coordinator.getSnapshot().phase).toBe('joining');
    expect(h.audio.active).toBe(true);

    h.clientSignaling.receive({ type: 'welcome', hostName: 'Pixel 8', sessionId: 'id-1' });
    await flush();
    expect(h.coordinator.getSnapshot().phase).toBe('negotiating');
    expect(h.coordinator.getSnapshot().peerName).toBe('Pixel 8');

    h.clientSignaling.receive({ type: 'offer', sdp: 'host-offer', iceRestart: false });
    await flush();
    expect(h.rtc.latest.remoteOffers).toEqual(['host-offer']);
    expect(h.clientSignaling.sent.at(-1)).toEqual({ type: 'answer', sdp: 'answer-sdp' });

    h.rtc.latest.setState('connected');
    expect(h.coordinator.getSnapshot().phase).toBe('connected');
  });

  it('reports a connection failure without leaving a call running', async () => {
    const h = createCallHarness();
    h.clientSignaling.connectResults = [fail(new AppError('HOST_NOT_FOUND', 'refused'))];

    const result = await h.coordinator.joinHost(CLIENT_TARGET, 'Pixel 7');

    expect(result.ok).toBe(false);
    const snapshot = h.coordinator.getSnapshot();
    expect(snapshot.phase).toBe('failed');
    expect(snapshot.error?.code).toBe('HOST_NOT_FOUND');
    expect(h.callService.running).toBe(false);
    expect(h.audio.active).toBe(false);
  });

  it('treats a double-tapped join as a no-op: only one connection is attempted', async () => {
    const h = createCallHarness();

    const first = h.coordinator.joinHost(CLIENT_TARGET, 'Pixel 7');
    const second = await h.coordinator.joinHost(CLIENT_TARGET, 'Pixel 7');

    expect((await first).ok).toBe(true);
    expect(second.ok).toBe(false);
    expect(h.clientSignaling.connectTargets).toHaveLength(1);
  });

  it('refuses to join without a network', async () => {
    const h = createCallHarness();
    h.network.setOnline(false);

    const result = await h.coordinator.joinHost(CLIENT_TARGET, 'Pixel 7');

    expect(result.ok).toBe(false);
    expect(h.clientSignaling.connectTargets).toHaveLength(0);
  });

  it('shows "busy" as a failed call when the host is already serving someone else', async () => {
    const h = createCallHarness();
    await h.coordinator.joinHost(CLIENT_TARGET, 'Pixel 7');

    h.clientSignaling.receive({ type: 'busy' });
    await flush();

    const snapshot = h.coordinator.getSnapshot();
    expect(snapshot.phase).toBe('failed');
    expect(snapshot.error?.code).toBe('HOST_BUSY');
  });

  it('times out a handshake that the host never answers', async () => {
    const h = createCallHarness();
    await h.coordinator.joinHost(CLIENT_TARGET, 'Pixel 7');

    h.scheduler.advance(CALL_TIMING.handshakeTimeoutMs);
    await flush();

    expect(h.coordinator.getSnapshot().phase).toBe('failed');
    expect(h.coordinator.getSnapshot().error?.code).toBe('TIMEOUT');
  });

  it('reconnects after a socket drop, resumes the same session and waits for the host re-offer', async () => {
    const h = createCallHarness();
    await connectedClient(h);

    h.clientSignaling.drop();
    await flush();
    expect(h.coordinator.getSnapshot().phase).toBe('reconnecting');

    h.scheduler.advance(0);
    await flush();
    expect(h.clientSignaling.connectTargets).toHaveLength(2);
    expect(h.clientSignaling.sent.at(-1)).toEqual({
      type: 'hello',
      deviceName: 'Pixel 7',
      sessionId: 'id-1',
      resume: true,
    });

    h.clientSignaling.receive({ type: 'welcome', hostName: 'Pixel 8', sessionId: 'id-1' });
    await flush();
    expect(h.coordinator.getSnapshot().reconnectAttempt).toBe(0);
    expect(h.coordinator.getSnapshot().phase).toBe('connected');

    h.clientSignaling.receive({ type: 'offer', sdp: 'restart-offer', iceRestart: true });
    await flush();
    expect(h.rtc.latest.remoteOffers).toEqual(['host-offer', 'restart-offer']);
  });

  it('gives up reconnecting after the reconnect budget and fails the call', async () => {
    const h = createCallHarness();
    await connectedClient(h);
    h.clientSignaling.connectResults = Array.from({ length: 100 }, () =>
      fail(new AppError('CONNECTION_FAILED', 'refused')),
    );

    h.clientSignaling.drop();
    for (let step = 0; step < 60; step += 1) {
      h.scheduler.advance(1_000);
      await flush();
    }

    const snapshot = h.coordinator.getSnapshot();
    expect(snapshot.phase).toBe('failed');
    expect(snapshot.error?.code).toBe('CONNECTION_LOST');
  });

  it('retries immediately when the network comes back during a reconnect', async () => {
    const h = createCallHarness();
    await connectedClient(h);
    h.clientSignaling.connectResults = [fail(new AppError('CONNECTION_FAILED', 'refused'))];

    h.clientSignaling.drop();
    await flush();
    h.scheduler.advance(0);
    await flush();
    expect(h.clientSignaling.connectTargets).toHaveLength(2);

    h.network.setOnline(false);
    h.network.setOnline(true);
    await flush();

    expect(h.clientSignaling.connectTargets).toHaveLength(3);
  });

  it('forces a signaling reconnect when the media connection fails', async () => {
    const h = createCallHarness();
    await connectedClient(h);

    h.rtc.latest.setState('failed');
    await flush();
    h.scheduler.advance(0);
    await flush();

    expect(h.clientSignaling.closeCount).toBeGreaterThan(0);
    expect(h.clientSignaling.connectTargets).toHaveLength(2);
    expect(h.coordinator.getSnapshot().phase).toBe('reconnecting');
  });

  it('hangs up gracefully: says bye, releases resources and ends', async () => {
    const h = createCallHarness();
    await connectedClient(h);

    h.coordinator.hangUp();
    await flush();

    expect(h.clientSignaling.sent.at(-1)).toEqual({ type: 'bye', reason: 'hangup' });
    const snapshot = h.coordinator.getSnapshot();
    expect(snapshot.phase).toBe('ended');
    expect(snapshot.lastEndReason).toBe('hangup');
    expect(snapshot.error).toBeNull();
    expect(h.rtc.latest.closed).toBe(true);
    expect(h.callService.running).toBe(false);
    expect(h.screen.awake).toBe(false);
    expect(h.audio.active).toBe(false);
  });

  it('treats a double hang-up as one hang-up', async () => {
    const h = createCallHarness();
    await connectedClient(h);

    h.coordinator.hangUp();
    h.coordinator.hangUp();
    await flush();

    expect(h.clientSignaling.sent.filter((m) => m.type === 'bye')).toHaveLength(1);
  });

  it('ends gracefully when the host stops hosting', async () => {
    const h = createCallHarness();
    await connectedClient(h);

    h.clientSignaling.receive({ type: 'bye', reason: 'host-stopped' });
    await flush();

    expect(h.coordinator.getSnapshot().phase).toBe('ended');
    expect(h.coordinator.getSnapshot().error).toBeNull();
  });

  it('fails with a readable error when the host says the session expired', async () => {
    const h = createCallHarness();
    await connectedClient(h);

    h.clientSignaling.receive({ type: 'bye', reason: 'session-expired' });
    await flush();

    expect(h.coordinator.getSnapshot().phase).toBe('failed');
    expect(h.coordinator.getSnapshot().error?.code).toBe('CONNECTION_LOST');
  });

  it('fails the call when media does not connect within the negotiation timeout', async () => {
    const h = createCallHarness();
    await h.coordinator.joinHost(CLIENT_TARGET, 'Pixel 7');
    h.clientSignaling.receive({ type: 'welcome', hostName: 'Pixel 8', sessionId: 'id-1' });
    await flush();

    h.scheduler.advance(CALL_TIMING.negotiationTimeoutMs);
    await flush();

    expect(h.coordinator.getSnapshot().phase).toBe('failed');
    expect(h.coordinator.getSnapshot().error?.code).toBe('TIMEOUT');
  });

  it('turns the camera off in the background and back on in the foreground', async () => {
    const h = createCallHarness();
    await connectedClient(h);

    h.coordinator.setAppInBackground(true);
    await flush();
    expect(h.rtc.latest.cameraCalls).toEqual([false]);
    expect(h.coordinator.getSnapshot().media).toMatchObject({ cameraOn: false, pausedByBackground: true });
    expect(h.clientSignaling.sent.at(-1)).toEqual({ type: 'media-state', micOn: true, cameraOn: false });

    h.coordinator.setAppInBackground(false);
    await flush();
    expect(h.rtc.latest.cameraCalls).toEqual([false, true]);
    expect(h.coordinator.getSnapshot().media).toMatchObject({ cameraOn: true, pausedByBackground: false });
  });

  it('does not re-enable a camera the user had switched off before backgrounding', async () => {
    const h = createCallHarness();
    await connectedClient(h);
    h.coordinator.toggleCamera();

    h.coordinator.setAppInBackground(true);
    h.coordinator.setAppInBackground(false);
    await flush();

    expect(h.coordinator.getSnapshot().media.cameraOn).toBe(false);
    expect(h.rtc.latest.cameraCalls).toEqual([false]);
  });

  it('mutes the microphone locally and tells the host', async () => {
    const h = createCallHarness();
    await connectedClient(h);

    h.coordinator.toggleMic();
    await flush();

    expect(h.rtc.latest.micCalls).toEqual([false]);
    expect(h.coordinator.getSnapshot().media.micOn).toBe(false);
    expect(h.clientSignaling.sent.at(-1)).toEqual({ type: 'media-state', micOn: false, cameraOn: true });
  });

  it('switches camera and flips the front/back flag', async () => {
    const h = createCallHarness();
    await connectedClient(h);

    await h.coordinator.switchCamera();

    expect(h.rtc.latest.switchCount).toBe(1);
    expect(h.coordinator.getSnapshot().media.frontCamera).toBe(false);
  });

  it('starts audio-only when the camera is unavailable, and ignores camera controls', async () => {
    const h = createCallHarness();
    h.rtc.cameraAvailable = false;
    await connectedClient(h);

    expect(h.coordinator.getSnapshot().media.cameraOn).toBe(false);
    h.coordinator.toggleCamera();
    expect(h.rtc.latest.cameraCalls).toEqual([]);
  });

  it('toggles the speakerphone route through the audio port', async () => {
    const h = createCallHarness();
    await connectedClient(h);

    await h.coordinator.toggleSpeaker();

    expect(h.audio.speakerCalls).toEqual([false]);
    expect(h.coordinator.getSnapshot().media.speakerOn).toBe(false);
  });

  it('acknowledging an ended call returns the coordinator to idle so it can join again', async () => {
    const h = createCallHarness();
    await connectedClient(h);
    h.coordinator.hangUp();
    await flush();

    h.coordinator.reset();
    expect(h.coordinator.getSnapshot().phase).toBe('idle');

    const rejoined = await h.coordinator.joinHost(CLIENT_TARGET, 'Pixel 7');
    expect(rejoined.ok).toBe(true);
    expect(h.coordinator.getSnapshot().phase).toBe('joining');
  });
});

describe('CallCoordinator: subscriptions', () => {
  it('notifies listeners of every snapshot change and stops after unsubscribing', async () => {
    const h = createCallHarness();
    const phases: string[] = [];
    const unsubscribe = h.coordinator.subscribe((snapshot) => phases.push(snapshot.phase));

    await h.coordinator.startHosting('Pixel 8');
    const recordedWhileHosting = phases.length;
    unsubscribe();
    await h.coordinator.stopHosting();

    expect(phases.slice(0, recordedWhileHosting)).toContain('hosting');
    expect(phases.at(-1)).toBe('hosting');
    expect(phases).toHaveLength(recordedWhileHosting);
  });

  it('dispose releases an active call and hosting in one go', async () => {
    const h = createCallHarness();
    await connectedHost(h);

    await h.coordinator.dispose();

    expect(h.rtc.latest.closed).toBe(true);
    expect(h.hostSignaling.stopCount).toBe(1);
    expect(h.callService.running).toBe(false);
    expect(h.coordinator.getSnapshot().phase).toBe('idle');
  });
});
