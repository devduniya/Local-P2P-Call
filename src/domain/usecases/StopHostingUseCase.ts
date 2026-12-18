import type { CallCoordinator } from '../services/CallCoordinator';

export class StopHostingUseCase {
  constructor(private readonly coordinator: CallCoordinator) {}

  execute(): Promise<void> {
    return this.coordinator.stopHosting();
  }
}
