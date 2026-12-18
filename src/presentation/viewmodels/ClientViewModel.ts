import type { Result } from '@/core/result/Result';
import type { Unsubscribe } from '@/core/types/Subscription';
import type { CallPhase, CallSnapshot } from '../../domain/entities/CallSession';
import type { HostService } from '../../domain/entities/HostService';
import { EndCallUseCase } from '../../domain/usecases/CallControlUseCases';
import { DiscoverHostsUseCase } from '../../domain/usecases/DiscoverHostsUseCase';
import { JoinHostByAddressUseCase } from '../../domain/usecases/JoinHostByAddressUseCase';
import { JoinHostUseCase } from '../../domain/usecases/JoinHostUseCase';
import { ObserveCallStateUseCase } from '../../domain/usecases/ObserveUseCases';
import { describeError } from '../mappers/errorMessages';
import type { DeviceProfile } from './DeviceProfile';
import { ViewModel } from './ViewModel';

export interface ClientViewState {
  readonly hosts: readonly HostService[];
  readonly discoveryError: string | null;
  readonly busy: boolean;
  readonly phase: CallPhase;
  readonly joiningAddress: string | null;
  readonly error: string | null;
}

const JOINING_PHASES: ReadonlySet<CallPhase> = new Set<CallPhase>(['joining', 'negotiating']);

export class ClientViewModel extends ViewModel<ClientViewState> {
  private unobserve: Unsubscribe | null = null;
  private active = false;
  private discoveryStarting = false;
  private discoveryRunning = false;
  private joinInFlight = false;

  constructor(
    private readonly discoverHosts: DiscoverHostsUseCase,
    private readonly joinHost: JoinHostUseCase,
    private readonly joinHostByAddress: JoinHostByAddressUseCase,
    private readonly endCall: EndCallUseCase,
    private readonly observeCall: ObserveCallStateUseCase,
    private readonly profile: DeviceProfile,
  ) {
    super({
      hosts: [],
      discoveryError: null,
      busy: false,
      phase: 'idle',
      joiningAddress: null,
      error: null,
    });
  }

  activate(): void {
    if (this.active) {
      return;
    }
    this.active = true;
    this.unobserve = this.observeCall.subscribe((snapshot) => this.applySnapshot(snapshot));
    this.applySnapshot(this.observeCall.getCurrent());
    if (!this.discoveryStarting && !this.discoveryRunning) {
      void this.startDiscovery();
    }
  }

  deactivate(): void {
    this.active = false;
    this.unobserve?.();
    this.unobserve = null;
    void this.stopDiscovery();
    if (this.observeCall.getCurrent().phase === 'joining') {
      this.endCall.execute();
    }
  }

  async join(host: HostService): Promise<void> {
    await this.runJoin(() => this.joinHost.execute(host, this.profile.getName()));
  }

  async joinByAddress(address: string, port: string): Promise<void> {
    await this.runJoin(() => this.joinHostByAddress.execute(address, port, this.profile.getName()));
  }

  cancel(): void {
    this.endCall.execute();
  }

  private async startDiscovery(): Promise<void> {
    this.discoveryStarting = true;
    const started = await this.discoverHosts.start(
      (hosts) => this.update({ hosts, discoveryError: null }),
      (error) => this.update({ discoveryError: describeError(error) }),
    );
    this.discoveryStarting = false;
    if (!started.ok) {
      this.update({ discoveryError: describeError(started.error) });
      return;
    }
    this.discoveryRunning = true;
    if (!this.active) {
      await this.stopDiscovery();
    }
  }

  private async stopDiscovery(): Promise<void> {
    if (!this.discoveryRunning) {
      return;
    }
    this.discoveryRunning = false;
    await this.discoverHosts.stop();
  }

  private async runJoin(join: () => Promise<Result<void>>): Promise<void> {
    if (this.joinInFlight) {
      return;
    }
    this.joinInFlight = true;
    this.update({ busy: true, error: null });
    const result = await join();
    this.joinInFlight = false;
    this.update({ busy: false, error: result.ok ? null : describeError(result.error) });

    if (!this.active && this.observeCall.getCurrent().phase === 'joining') {
      this.endCall.execute();
    }
  }

  private applySnapshot(snapshot: CallSnapshot): void {
    this.update({
      phase: snapshot.phase,
      joiningAddress: JOINING_PHASES.has(snapshot.phase) ? snapshot.hostAddress : null,
      error: snapshot.phase === 'failed' ? describeError(snapshot.error) : this.getState().error,
    });
  }
}
