import { fail, type Result } from '@/core/result/Result';
import type { CallCoordinator } from '../services/CallCoordinator';
import type { RequestCallPermissionsUseCase } from './RequestCallPermissionsUseCase';

export class StartHostingUseCase {
  constructor(
    private readonly requestPermissions: RequestCallPermissionsUseCase,
    private readonly coordinator: CallCoordinator,
  ) {}

  async execute(deviceName: string): Promise<Result<void>> {
    const permissions = await this.requestPermissions.execute();
    if (!permissions.ok) {
      return fail(permissions.error);
    }
    return this.coordinator.startHosting(deviceName);
  }
}
