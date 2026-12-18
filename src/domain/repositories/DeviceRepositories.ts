import type { Result } from '@/core/result/Result';
import type { Unsubscribe } from '@/core/types/Subscription';
import type { PermissionStatus } from '../entities/PermissionStatus';

export interface PermissionRepository {
  request(): Promise<PermissionStatus>;
}

export interface NetworkState {
  readonly online: boolean;
  readonly ipv4: string | null;
}

export interface NetworkRepository {
  current(): Promise<NetworkState>;
  observe(listener: (state: NetworkState) => void): Unsubscribe;
}

export interface CallServiceRepository {
  start(): Promise<Result<void>>;
  stop(): Promise<void>;
}

export interface AudioRouteRepository {
  activate(): Promise<void>;
  setSpeakerphone(enabled: boolean): Promise<void>;
  deactivate(): Promise<void>;
}

export interface ScreenAwakeRepository {
  keepAwake(): void;
  release(): void;
}
