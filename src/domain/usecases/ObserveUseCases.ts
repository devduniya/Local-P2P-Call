import type { Unsubscribe } from '@/core/types/Subscription';
import type { CallSnapshot } from '../entities/CallSession';
import type { NetworkRepository, NetworkState } from '../repositories/DeviceRepositories';
import type { CallCoordinator } from '../services/CallCoordinator';

export class ObserveCallStateUseCase {
  constructor(private readonly coordinator: CallCoordinator) {}

  getCurrent(): CallSnapshot {
    return this.coordinator.getSnapshot();
  }

  subscribe(listener: (snapshot: CallSnapshot) => void): Unsubscribe {
    return this.coordinator.subscribe(listener);
  }
}

export class ObserveNetworkUseCase {
  constructor(private readonly network: NetworkRepository) {}

  current(): Promise<NetworkState> {
    return this.network.current();
  }

  subscribe(listener: (state: NetworkState) => void): Unsubscribe {
    return this.network.observe(listener);
  }
}
