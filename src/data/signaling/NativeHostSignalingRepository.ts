import { AppError } from '@/core/errors/AppError';
import type { Logger } from '@/core/logging/Logger';
import { fail, ok, type Result } from '@/core/result/Result';
import type { SignalMessage } from '../../domain/entities/SignalMessage';
import type { HostSignalingListener, HostSignalingRepository } from '../../domain/repositories/HostSignalingRepository';
import { callNative, NativeModule, subscribeNative } from '../native/nativeBridge';
import { decodeSignal, encodeSignal } from './SignalCodec';

const MAX_OPEN_SOCKETS = 8;

export class NativeHostSignalingRepository implements HostSignalingRepository {
  private unsubscribers: Array<() => void> = [];

  constructor(private readonly logger: Logger) {}

  async listen(listener: HostSignalingListener): Promise<Result<{ readonly port: number }>> {
    this.releaseSubscriptions();
    this.unsubscribers = [
      subscribeNative('onServerPeerConnected', (event) => {
        listener.onPeerConnected(event.peerId, event.remoteAddress);
      }),
      subscribeNative('onServerPeerMessage', (event) => {
        this.deliver(event.peerId, event.line, listener);
      }),
      subscribeNative('onServerPeerDisconnected', (event) => {
        listener.onPeerDisconnected(event.peerId, event.reason);
      }),
      subscribeNative('onServerError', (event) => {
        listener.onServerError(new AppError('CONNECTION_FAILED', event.message));
      }),
    ];

    const started = await callNative(() => NativeModule.startServer(MAX_OPEN_SOCKETS), 'CONNECTION_FAILED');
    if (!started.ok) {
      this.releaseSubscriptions();
      return fail(started.error);
    }
    return ok({ port: started.value });
  }

  async send(peerId: string, message: SignalMessage): Promise<Result<void>> {
    return callNative(() => NativeModule.sendToPeer(peerId, encodeSignal(message)), 'CONNECTION_LOST');
  }

  async disconnect(peerId: string): Promise<void> {
    await callNative(() => NativeModule.disconnectPeer(peerId), 'CONNECTION_LOST');
  }

  async stop(): Promise<void> {
    this.releaseSubscriptions();
    await callNative(() => NativeModule.stopServer(), 'CONNECTION_FAILED');
  }

  private deliver(peerId: string, line: string, listener: HostSignalingListener): void {
    const decoded = decodeSignal(line);
    if (decoded.ok) {
      listener.onPeerMessage(peerId, decoded.value);
    } else {
      this.logger.warn('Dropped an invalid line from a peer', decoded.error.message);
    }
  }

  private releaseSubscriptions(): void {
    for (const unsubscribe of this.unsubscribers) {
      unsubscribe();
    }
    this.unsubscribers = [];
  }
}
