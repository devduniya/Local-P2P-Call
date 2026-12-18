import type { AppError } from '@/core/errors/AppError';
import type { Result } from '@/core/result/Result';
import type { HostService } from '../entities/HostService';

export interface HostAdvertisement {
  readonly hostId: string;
  readonly name: string;
  readonly port: number;
}

export interface DiscoveryListener {
  onHostFound(host: HostService): void;
  onHostLost(hostId: string): void;
  onError(error: AppError): void;
}

export interface DiscoveryRepository {
  advertise(advertisement: HostAdvertisement): Promise<Result<void>>;
  stopAdvertising(): Promise<void>;
  startDiscovery(listener: DiscoveryListener): Promise<Result<void>>;
  stopDiscovery(): Promise<void>;
}
