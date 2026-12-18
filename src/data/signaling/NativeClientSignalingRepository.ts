import { AppError } from '@/core/errors/AppError';
import { CALL_TIMING } from '@/core/config/networkConfig';
import type { Logger } from '@/core/logging/Logger';
import { fail, ok, type Result } from '@/core/result/Result';
import type { SignalMessage } from '../../domain/entities/SignalMessage';
import type {
  ClientSignalingListener,
  ClientSignalingRepository,
  SignalingTarget,
} from '../../domain/repositories/ClientSignalingRepository';
import { callNative, NativeModule, subscribeNative } from '../native/nativeBridge';
import { decodeSignal, encodeSignal } from './SignalCodec';

export class NativeClientSignalingRepository implements ClientSignalingRepository {
  private socketId: number | null = null;
  private unsubscribers: Array<() => void> = [];

  constructor(private readonly logger: Logger) {}

  async connect(target: SignalingTarget, listener: ClientSignalingListener): Promise<Result<void>> {
    await this.close();

    const connected = await callNative(
      () => NativeModule.connectToHost(target.address, target.port, CALL_TIMING.connectTimeoutMs),
      'CONNECTION_FAILED',
    );
    if (!connected.ok) {
      return fail(connected.error);
    }

    const socketId = connected.value;
    this.socketId = socketId;
    this.unsubscribers = [
      subscribeNative('onClientMessage', (event) => {
        if (event.socketId === socketId) {
          this.deliver(event.line, listener);
        }
      }),
      subscribeNative('onClientClosed', (event) => {
        if (event.socketId !== socketId) {
          return;
        }
        this.releaseSubscriptions();
        this.socketId = null;
        listener.onClosed(event.reason);
      }),
    ];
    return ok(undefined);
  }

  async send(message: SignalMessage): Promise<Result<void>> {
    const socketId = this.socketId;
    if (socketId === null) {
      return fail(new AppError('CONNECTION_LOST', 'Not connected to the host.'));
    }
    return callNative(() => NativeModule.sendToHost(socketId, encodeSignal(message)), 'CONNECTION_LOST');
  }

  async close(): Promise<void> {
    const socketId = this.socketId;
    this.releaseSubscriptions();
    this.socketId = null;
    if (socketId !== null) {
      await callNative(() => NativeModule.disconnectHost(socketId), 'CONNECTION_LOST');
    }
  }

  private deliver(line: string, listener: ClientSignalingListener): void {
    const decoded = decodeSignal(line);
    if (decoded.ok) {
      listener.onMessage(decoded.value);
    } else {
      this.logger.warn('Dropped an invalid line from the host', decoded.error.message);
    }
  }

  private releaseSubscriptions(): void {
    for (const unsubscribe of this.unsubscribers) {
      unsubscribe();
    }
    this.unsubscribers = [];
  }
}
