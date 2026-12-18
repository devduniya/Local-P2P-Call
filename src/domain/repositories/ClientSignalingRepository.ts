import type { Result } from '@/core/result/Result';
import type { SignalMessage } from '../entities/SignalMessage';

export interface SignalingTarget {
  readonly address: string;
  readonly port: number;
}

export interface ClientSignalingListener {
  onMessage(message: SignalMessage): void;
  onClosed(reason: string): void;
}

export interface ClientSignalingRepository {
  connect(target: SignalingTarget, listener: ClientSignalingListener): Promise<Result<void>>;
  send(message: SignalMessage): Promise<Result<void>>;
  close(): Promise<void>;
}
