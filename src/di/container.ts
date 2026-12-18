import { consoleLogger } from '@/core/logging/Logger';
import { systemScheduler } from '@/core/timing/Scheduler';
import { createId } from '@/core/utils/id';
import { CallCoordinator } from '../domain/services/CallCoordinator';
import {
  AcknowledgeCallEndUseCase,
  EndCallUseCase,
  SetAppBackgroundStateUseCase,
  SwitchCameraUseCase,
  ToggleCameraUseCase,
  ToggleMicUseCase,
  ToggleSpeakerUseCase,
} from '../domain/usecases/CallControlUseCases';
import { DiscoverHostsUseCase } from '../domain/usecases/DiscoverHostsUseCase';
import { JoinHostByAddressUseCase } from '../domain/usecases/JoinHostByAddressUseCase';
import { JoinHostUseCase } from '../domain/usecases/JoinHostUseCase';
import { ObserveCallStateUseCase, ObserveNetworkUseCase } from '../domain/usecases/ObserveUseCases';
import { RequestCallPermissionsUseCase } from '../domain/usecases/RequestCallPermissionsUseCase';
import { StartHostingUseCase } from '../domain/usecases/StartHostingUseCase';
import { StopHostingUseCase } from '../domain/usecases/StopHostingUseCase';
import {
  AndroidPermissionRepository,
  ExpoScreenAwakeRepository,
  NativeAudioRouteRepository,
  NativeCallServiceRepository,
  NativeNetworkRepository,
} from '../data/device/DeviceRepositories';
import { NativeDiscoveryRepository } from '../data/discovery/NativeDiscoveryRepository';
import { NativeClientSignalingRepository } from '../data/signaling/NativeClientSignalingRepository';
import { NativeHostSignalingRepository } from '../data/signaling/NativeHostSignalingRepository';
import { RnWebRtcRepository } from '../data/webrtc/RnWebRtcRepository';
import { CallViewModel } from '../presentation/viewmodels/CallViewModel';
import { ClientViewModel } from '../presentation/viewmodels/ClientViewModel';
import { DeviceProfile } from '../presentation/viewmodels/DeviceProfile';
import { HomeViewModel } from '../presentation/viewmodels/HomeViewModel';
import { HostViewModel } from '../presentation/viewmodels/HostViewModel';

export interface AppContainer {
  readonly createHomeViewModel: () => HomeViewModel;
  readonly createHostViewModel: () => HostViewModel;
  readonly createClientViewModel: () => ClientViewModel;
  readonly createCallViewModel: () => CallViewModel;
}

function buildContainer(): AppContainer {
  const logger = consoleLogger;
  const profile = new DeviceProfile();

  const discovery = new NativeDiscoveryRepository();
  const hostSignaling = new NativeHostSignalingRepository(logger);
  const clientSignaling = new NativeClientSignalingRepository(logger);
  const rtc = new RnWebRtcRepository(logger);
  const network = new NativeNetworkRepository();
  const callService = new NativeCallServiceRepository();
  const audio = new NativeAudioRouteRepository(logger);
  const screen = new ExpoScreenAwakeRepository();
  const permissions = new AndroidPermissionRepository();

  const coordinator = new CallCoordinator({
    discovery,
    hostSignaling,
    clientSignaling,
    rtc,
    network,
    callService,
    audio,
    screen,
    scheduler: systemScheduler,
    logger,
    createId,
  });

  const requestPermissions = new RequestCallPermissionsUseCase(permissions);
  const startHosting = new StartHostingUseCase(requestPermissions, coordinator);
  const stopHosting = new StopHostingUseCase(coordinator);
  const discoverHosts = new DiscoverHostsUseCase(discovery);
  const joinHost = new JoinHostUseCase(requestPermissions, coordinator);
  const joinHostByAddress = new JoinHostByAddressUseCase(requestPermissions, coordinator);
  const observeCall = new ObserveCallStateUseCase(coordinator);
  const observeNetwork = new ObserveNetworkUseCase(network);
  const endCall = new EndCallUseCase(coordinator);
  const toggleMic = new ToggleMicUseCase(coordinator);
  const toggleCamera = new ToggleCameraUseCase(coordinator);
  const switchCamera = new SwitchCameraUseCase(coordinator);
  const toggleSpeaker = new ToggleSpeakerUseCase(coordinator);
  const setBackground = new SetAppBackgroundStateUseCase(coordinator);
  const acknowledgeEnd = new AcknowledgeCallEndUseCase(coordinator);

  return {
    createHomeViewModel: () => new HomeViewModel(observeNetwork, observeCall, profile),
    createHostViewModel: () => new HostViewModel(startHosting, stopHosting, observeCall, profile),
    createClientViewModel: () =>
      new ClientViewModel(discoverHosts, joinHost, joinHostByAddress, endCall, observeCall, profile),
    createCallViewModel: () =>
      new CallViewModel(
        observeCall,
        endCall,
        toggleMic,
        toggleCamera,
        switchCamera,
        toggleSpeaker,
        setBackground,
        acknowledgeEnd,
      ),
  };
}

let container: AppContainer | null = null;

export function getContainer(): AppContainer {
  container ??= buildContainer();
  return container;
}
