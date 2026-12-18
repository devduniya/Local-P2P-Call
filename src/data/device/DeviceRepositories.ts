import { activateKeepAwakeAsync, deactivateKeepAwake } from 'expo-keep-awake';
import { PermissionsAndroid, Platform } from 'react-native';
import type { Logger } from '@/core/logging/Logger';
import type { Result } from '@/core/result/Result';
import type { Unsubscribe } from '@/core/types/Subscription';
import type { PermissionStatus } from '../../domain/entities/PermissionStatus';
import type {
  AudioRouteRepository,
  CallServiceRepository,
  NetworkRepository,
  NetworkState,
  PermissionRepository,
  ScreenAwakeRepository,
} from '../../domain/repositories/DeviceRepositories';
import { callNative, NativeModule, subscribeNative } from '../native/nativeBridge';

export class AndroidPermissionRepository implements PermissionRepository {
  async request(): Promise<PermissionStatus> {
    if (Platform.OS !== 'android') {
      return { camera: false, microphone: false, notifications: false, blockedPermanently: false };
    }
    const required = await PermissionsAndroid.requestMultiple([
      PermissionsAndroid.PERMISSIONS.CAMERA,
      PermissionsAndroid.PERMISSIONS.RECORD_AUDIO,
    ]);
    const cameraStatus = required[PermissionsAndroid.PERMISSIONS.CAMERA];
    const microphoneStatus = required[PermissionsAndroid.PERMISSIONS.RECORD_AUDIO];

    let notifications = true;
    if (Platform.Version >= 33) {
      const status = await PermissionsAndroid.request(PermissionsAndroid.PERMISSIONS.POST_NOTIFICATIONS);
      notifications = status === 'granted';
    }

    return {
      camera: cameraStatus === 'granted',
      microphone: microphoneStatus === 'granted',
      notifications,
      blockedPermanently: cameraStatus === 'never_ask_again' || microphoneStatus === 'never_ask_again',
    };
  }
}

export class NativeNetworkRepository implements NetworkRepository {
  private readonly listeners = new Set<(state: NetworkState) => void>();
  private unsubscribeNative: (() => void) | null = null;

  async current(): Promise<NetworkState> {
    try {
      const state = await NativeModule.getNetworkState();
      return { online: state.online, ipv4: state.ipv4 };
    } catch {
      return { online: false, ipv4: null };
    }
  }

  observe(listener: (state: NetworkState) => void): Unsubscribe {
    this.listeners.add(listener);
    if (this.listeners.size === 1) {
      this.startMonitoring();
    }
    return () => {
      if (this.listeners.delete(listener) && this.listeners.size === 0) {
        this.stopMonitoring();
      }
    };
  }

  private startMonitoring(): void {
    this.unsubscribeNative = subscribeNative('onNetworkChanged', (event) => {
      const state: NetworkState = { online: event.online, ipv4: event.ipv4 };
      for (const listener of [...this.listeners]) {
        listener(state);
      }
    });
    void callNative(() => NativeModule.startNetworkMonitor(), 'NETWORK_UNAVAILABLE');
  }

  private stopMonitoring(): void {
    this.unsubscribeNative?.();
    this.unsubscribeNative = null;
    void callNative(() => NativeModule.stopNetworkMonitor(), 'NETWORK_UNAVAILABLE');
  }
}

export class NativeCallServiceRepository implements CallServiceRepository {
  start(): Promise<Result<void>> {
    return callNative(() => NativeModule.startCallService(), 'UNKNOWN');
  }

  async stop(): Promise<void> {
    await callNative(() => NativeModule.stopCallService(), 'UNKNOWN');
  }
}

export class NativeAudioRouteRepository implements AudioRouteRepository {
  constructor(private readonly logger: Logger) {}

  async activate(): Promise<void> {
    this.report('activate', await callNative(() => NativeModule.activateAudio(), 'MEDIA_ERROR'));
  }

  async setSpeakerphone(enabled: boolean): Promise<void> {
    this.report('setSpeakerphone', await callNative(() => NativeModule.setSpeakerphone(enabled), 'MEDIA_ERROR'));
  }

  async deactivate(): Promise<void> {
    this.report('deactivate', await callNative(() => NativeModule.deactivateAudio(), 'MEDIA_ERROR'));
  }

  private report(operation: string, result: Result<void>): void {
    if (!result.ok) {
      this.logger.warn(`Audio route ${operation} failed`, result.error);
    }
  }
}

const KEEP_AWAKE_TAG = 'p2p-call';

export class ExpoScreenAwakeRepository implements ScreenAwakeRepository {
  keepAwake(): void {
    activateKeepAwakeAsync(KEEP_AWAKE_TAG).catch(() => undefined);
  }

  release(): void {
    deactivateKeepAwake(KEEP_AWAKE_TAG).catch(() => undefined);
  }
}
