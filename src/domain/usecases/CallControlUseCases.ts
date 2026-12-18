import type { CallCoordinator } from '../services/CallCoordinator';

export class EndCallUseCase {
  constructor(private readonly coordinator: CallCoordinator) {}

  execute(): void {
    this.coordinator.hangUp();
  }
}

export class ToggleMicUseCase {
  constructor(private readonly coordinator: CallCoordinator) {}

  execute(): void {
    this.coordinator.toggleMic();
  }
}

export class ToggleCameraUseCase {
  constructor(private readonly coordinator: CallCoordinator) {}

  execute(): void {
    this.coordinator.toggleCamera();
  }
}

export class SwitchCameraUseCase {
  constructor(private readonly coordinator: CallCoordinator) {}

  execute(): Promise<void> {
    return this.coordinator.switchCamera();
  }
}

export class ToggleSpeakerUseCase {
  constructor(private readonly coordinator: CallCoordinator) {}

  execute(): Promise<void> {
    return this.coordinator.toggleSpeaker();
  }
}

export class SetAppBackgroundStateUseCase {
  constructor(private readonly coordinator: CallCoordinator) {}

  execute(inBackground: boolean): void {
    this.coordinator.setAppInBackground(inBackground);
  }
}

export class AcknowledgeCallEndUseCase {
  constructor(private readonly coordinator: CallCoordinator) {}

  execute(): void {
    this.coordinator.reset();
  }
}
