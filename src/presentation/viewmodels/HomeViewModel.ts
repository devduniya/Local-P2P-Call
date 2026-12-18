import type { Unsubscribe } from '@/core/types/Subscription';
import type { CallSnapshot } from '../../domain/entities/CallSession';
import { ObserveCallStateUseCase, ObserveNetworkUseCase } from '../../domain/usecases/ObserveUseCases';
import { describeCall } from '../mappers/callViewState';
import type { DeviceProfile } from './DeviceProfile';
import { ViewModel } from './ViewModel';

export type ActiveSession = 'call' | 'hosting' | null;

export interface HomeViewState {
  readonly online: boolean;
  readonly deviceName: string;
  readonly activeSession: ActiveSession;
  readonly activeLabel: string | null;
}

const LIVE_PHASES = new Set(['negotiating', 'connected', 'reconnecting']);

export class HomeViewModel extends ViewModel<HomeViewState> {
  private unobserveCall: Unsubscribe | null = null;
  private unobserveNetwork: Unsubscribe | null = null;

  constructor(
    private readonly observeNetwork: ObserveNetworkUseCase,
    private readonly observeCall: ObserveCallStateUseCase,
    private readonly profile: DeviceProfile,
  ) {
    super({ online: true, deviceName: profile.getName(), activeSession: null, activeLabel: null });
  }

  activate(): void {
    if (this.unobserveCall) {
      return;
    }
    this.unobserveCall = this.observeCall.subscribe((snapshot) => this.applyCall(snapshot));
    this.applyCall(this.observeCall.getCurrent());

    this.unobserveNetwork = this.observeNetwork.subscribe((state) => this.update({ online: state.online }));
    void this.observeNetwork.current().then((state) => this.update({ online: state.online }));
  }

  deactivate(): void {
    this.unobserveCall?.();
    this.unobserveNetwork?.();
    this.unobserveCall = null;
    this.unobserveNetwork = null;
  }

  setDeviceName(name: string): void {
    this.profile.setName(name);
    this.update({ deviceName: this.profile.getName() });
  }

  private applyCall(snapshot: CallSnapshot): void {
    if (LIVE_PHASES.has(snapshot.phase)) {
      this.update({ activeSession: 'call', activeLabel: describeCall(snapshot).title });
    } else if (snapshot.phase === 'hosting') {
      this.update({ activeSession: 'hosting', activeLabel: 'Hosting' });
    } else {
      this.update({ activeSession: null, activeLabel: null });
    }
  }
}
