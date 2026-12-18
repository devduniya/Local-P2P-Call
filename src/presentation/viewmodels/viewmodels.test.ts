import { AppError } from '@/core/errors/AppError';
import type { PermissionStatus } from '../../domain/entities/PermissionStatus';
import type { PermissionRepository } from '../../domain/repositories/DeviceRepositories';
import { EndCallUseCase } from '../../domain/usecases/CallControlUseCases';
import { DiscoverHostsUseCase } from '../../domain/usecases/DiscoverHostsUseCase';
import { JoinHostByAddressUseCase } from '../../domain/usecases/JoinHostByAddressUseCase';
import { JoinHostUseCase } from '../../domain/usecases/JoinHostUseCase';
import { ObserveCallStateUseCase } from '../../domain/usecases/ObserveUseCases';
import { RequestCallPermissionsUseCase } from '../../domain/usecases/RequestCallPermissionsUseCase';
import { StartHostingUseCase } from '../../domain/usecases/StartHostingUseCase';
import { StopHostingUseCase } from '../../domain/usecases/StopHostingUseCase';
import { type CallHarness, createCallHarness, flush } from '../../domain/testing/fakes';
import { ClientViewModel } from './ClientViewModel';
import { DeviceProfile } from './DeviceProfile';
import { HostViewModel } from './HostViewModel';

const GRANTED: PermissionStatus = { camera: true, microphone: true, notifications: true, blockedPermanently: false };

function grantedPermissions(): PermissionRepository {
  return { request: async () => GRANTED };
}

function pendingPermissions() {
  let resolve: (status: PermissionStatus) => void = () => undefined;
  const repository: PermissionRepository = {
    request: () => new Promise<PermissionStatus>((done) => (resolve = done)),
  };
  return { repository, grant: () => resolve(GRANTED) };
}

function buildHost(harness: CallHarness, permissions: PermissionRepository = grantedPermissions()): HostViewModel {
  const requestPermissions = new RequestCallPermissionsUseCase(permissions);
  return new HostViewModel(
    new StartHostingUseCase(requestPermissions, harness.coordinator),
    new StopHostingUseCase(harness.coordinator),
    new ObserveCallStateUseCase(harness.coordinator),
    new DeviceProfile('Host phone'),
  );
}

function buildClient(harness: CallHarness): ClientViewModel {
  const requestPermissions = new RequestCallPermissionsUseCase(grantedPermissions());
  return new ClientViewModel(
    new DiscoverHostsUseCase(harness.discovery),
    new JoinHostUseCase(requestPermissions, harness.coordinator),
    new JoinHostByAddressUseCase(requestPermissions, harness.coordinator),
    new EndCallUseCase(harness.coordinator),
    new ObserveCallStateUseCase(harness.coordinator),
    new DeviceProfile('Client phone'),
  );
}

async function connectClientToHost(harness: CallHarness, client: ClientViewModel): Promise<void> {
  client.activate();
  await flush();
  await client.joinByAddress('192.168.1.20', '50000');
  await flush();
  const hello = harness.clientSignaling.sent.find((message) => message.type === 'hello');
  if (!hello || hello.type !== 'hello') {
    throw new Error('the client did not send hello');
  }
  harness.clientSignaling.receive({ type: 'welcome', hostName: 'Host phone', sessionId: hello.sessionId });
  await flush();
}

describe('HostViewModel', () => {
  it('starts hosting when the screen opens and stops when it closes', async () => {
    const harness = createCallHarness();
    const host = buildHost(harness);

    host.activate();
    await flush();
    expect(harness.coordinator.getSnapshot().phase).toBe('hosting');

    host.deactivate();
    await flush();
    expect(harness.coordinator.getSnapshot().phase).toBe('idle');
    expect(harness.hostSignaling.stopCount).toBeGreaterThan(0);
  });

  it('keeps a live call running when its screen closes', async () => {
    const harness = createCallHarness();
    const host = buildHost(harness);
    host.activate();
    await flush();

    harness.hostSignaling.connect('peer-1');
    harness.hostSignaling.receive('peer-1', { type: 'hello', deviceName: 'Tablet', sessionId: 's1', resume: false });
    await flush();
    const liveBefore = harness.coordinator.getSnapshot().phase;
    expect(liveBefore).not.toBe('hosting');
    expect(liveBefore).not.toBe('idle');

    const stopsBefore = harness.hostSignaling.stopCount;
    host.deactivate();
    await flush();

    expect(harness.hostSignaling.stopCount).toBe(stopsBefore);
    expect(harness.coordinator.getSnapshot().phase).toBe(liveBefore);
  });

  it('does not leave hosting running if the screen closed during the permission prompt', async () => {
    const harness = createCallHarness();
    const prompt = pendingPermissions();
    const host = buildHost(harness, prompt.repository);

    host.activate();
    host.deactivate();
    prompt.grant();
    await flush();

    expect(harness.coordinator.getSnapshot().phase).toBe('idle');
  });
});

describe('ClientViewModel', () => {
  it('cancels a join when the screen closes while still joining', async () => {
    const harness = createCallHarness();
    const client = buildClient(harness);
    client.activate();
    await flush();
    await client.joinByAddress('192.168.1.20', '50000');
    await flush();
    expect(harness.coordinator.getSnapshot().phase).toBe('joining');

    client.deactivate();
    await flush();

    expect(harness.coordinator.getSnapshot().phase).not.toBe('joining');
    expect(harness.clientSignaling.closeCount).toBeGreaterThan(0);
  });

  it('does not cancel a call that is already set up when the screen closes', async () => {
    const harness = createCallHarness();
    const client = buildClient(harness);
    await connectClientToHost(harness, client);
    const liveBefore = harness.coordinator.getSnapshot().phase;
    expect(liveBefore).toBe('negotiating');

    client.deactivate();
    await flush();

    expect(harness.coordinator.getSnapshot().phase).toBe(liveBefore);
    expect(harness.clientSignaling.closeCount).toBe(0);
  });

  it('reports a failed join as a sentence, not an error code', async () => {
    const harness = createCallHarness();
    harness.clientSignaling.connectResults.push({
      ok: false,
      error: new AppError('HOST_NOT_FOUND', 'refused'),
    });
    const client = buildClient(harness);
    client.activate();
    await flush();

    await client.joinByAddress('192.168.1.20', '50000');

    expect(client.getState().error).toMatch(/Could not reach that host/);
    expect(client.getState().busy).toBe(false);
  });
});
