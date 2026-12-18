import { fail, type Result } from '@/core/result/Result';
import type { HostService } from '../entities/HostService';
import type { CallCoordinator } from '../services/CallCoordinator';
import type { RequestCallPermissionsUseCase } from './RequestCallPermissionsUseCase';

export class JoinHostUseCase {
  constructor(
    private readonly requestPermissions: RequestCallPermissionsUseCase,
    private readonly coordinator: CallCoordinator,
  ) {}

  async execute(host: HostService, deviceName: string): Promise<Result<void>> {
    const permissions = await this.requestPermissions.execute();
    if (!permissions.ok) {
      return fail(permissions.error);
    }
    return this.coordinator.joinHost({ address: host.address, port: host.port }, deviceName);
  }
}
