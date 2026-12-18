import type { Unsubscribe } from '@/core/types/Subscription';
import type { CallPhase, CallSnapshot } from '../../domain/entities/CallSession';
import { ObserveCallStateUseCase } from '../../domain/usecases/ObserveUseCases';
import { StartHostingUseCase } from '../../domain/usecases/StartHostingUseCase';
import { StopHostingUseCase } from '../../domain/usecases/StopHostingUseCase';
import { describeError } from '../mappers/errorMessages';
import type { DeviceProfile } from './DeviceProfile';
import { ViewModel } from './ViewModel';

export interface HostViewState {
  readonly phase: CallPhase;
  readonly starting: boolean;
  readonly listenPort: number | null;
  readonly localAddress: string | null;
  readonly advertised: boolean;
  readonly error: string | null;
}

export class HostViewModel extends ViewModel<HostViewState> {
  private unobserve: Unsubscribe | null = null;
  private active = false;
  private startPending = false;

  constructor(
    private readonly startHosting: StartHostingUseCase,
    private readonly stopHosting: StopHostingUseCase,
    private readonly observeCall: ObserveCallStateUseCase,
    private readonly profile: DeviceProfile,
  ) {
    super({
      phase: 'idle',
      starting: false,
      listenPort: null,
      localAddress: null,
      advertised: false,
      error: null,
    });
  }

  activate(): void {
    if (this.active) {
      return;
    }
    this.active = true;
    this.unobserve = this.observeCall.subscribe((snapshot) => this.applySnapshot(snapshot));
    const current = this.observeCall.getCurrent();
    this.applySnapshot(current);

    if (current.phase === 'idle' && !this.startPending) {
      void this.start();
    }
  }

  deactivate(): void {
    this.active = false;
    this.unobserve?.();
    this.unobserve = null;
    const phase = this.observeCall.getCurrent().phase;
    if (phase === 'hosting') {
      void this.stopHosting.execute();
    }
  }

  async stop(): Promise<void> {
    await this.stopHosting.execute();
  }

  private async start(): Promise<void> {
    this.startPending = true;
    this.update({ starting: true, error: null });
    const result = await this.startHosting.execute(this.profile.getName());
    this.startPending = false;
    this.update({ starting: false, error: result.ok ? null : describeError(result.error) });

    if (!this.active && this.observeCall.getCurrent().phase === 'hosting') {
      await this.stopHosting.execute();
    }
  }

  private applySnapshot(snapshot: CallSnapshot): void {
    this.update({
      phase: snapshot.phase,
      listenPort: snapshot.listenPort,
      localAddress: snapshot.localAddress,
      advertised: snapshot.advertised,
    });
  }
}
