import type { AppError } from '@/core/errors/AppError';
import type { Result } from '@/core/result/Result';
import type { SignalMessage } from '../entities/SignalMessage';

export interface HostSignalingListener {
  onPeerConnected(peerId: string, remoteAddress: string): void;
  onPeerMessage(peerId: string, message: SignalMessage): void;
  onPeerDisconnected(peerId: string, reason: string): void;
  onServerError(error: AppError): void;
}

export interface HostSignalingRepository {
  listen(listener: HostSignalingListener): Promise<Result<{ readonly port: number }>>;
  send(peerId: string, message: SignalMessage): Promise<Result<void>>;
  disconnect(peerId: string): Promise<void>;
  stop(): Promise<void>;
}
