import { AppError } from '@/core/errors/AppError';
import { fail, type Result } from '@/core/result/Result';
import type {
  DiscoveryListener,
  DiscoveryRepository,
  HostAdvertisement,
} from '../../domain/repositories/DiscoveryRepository';
import { callNative, NativeModule, subscribeNative } from '../native/nativeBridge';

export class NativeDiscoveryRepository implements DiscoveryRepository {
  private unsubscribers: Array<() => void> = [];

  advertise(advertisement: HostAdvertisement): Promise<Result<void>> {
    return callNative(
      () => NativeModule.startAdvertising(advertisement.name, advertisement.port, advertisement.hostId),
      'NETWORK_UNAVAILABLE',
    );
  }

  async stopAdvertising(): Promise<void> {
    await callNative(() => NativeModule.stopAdvertising(), 'NETWORK_UNAVAILABLE');
  }

  async startDiscovery(listener: DiscoveryListener): Promise<Result<void>> {
    this.releaseSubscriptions();
    this.unsubscribers = [
      subscribeNative('onHostFound', (event) => {
        listener.onHostFound({ hostId: event.hostId, name: event.name, address: event.address, port: event.port });
      }),
      subscribeNative('onHostLost', (event) => {
        listener.onHostLost(event.hostId);
      }),
      subscribeNative('onDiscoveryError', (event) => {
        listener.onError(new AppError('NETWORK_UNAVAILABLE', event.message));
      }),
    ];

    const started = await callNative(() => NativeModule.startDiscovery(), 'NETWORK_UNAVAILABLE');
    if (!started.ok) {
      this.releaseSubscriptions();
      return fail(started.error);
    }
    return started;
  }

  async stopDiscovery(): Promise<void> {
    this.releaseSubscriptions();
    await callNative(() => NativeModule.stopDiscovery(), 'NETWORK_UNAVAILABLE');
  }

  private releaseSubscriptions(): void {
    for (const unsubscribe of this.unsubscribers) {
      unsubscribe();
    }
    this.unsubscribers = [];
  }
}
