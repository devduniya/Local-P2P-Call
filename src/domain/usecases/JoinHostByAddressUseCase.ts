import { fail, type Result } from '@/core/result/Result';
import type { CallCoordinator } from '../services/CallCoordinator';
import { parseSignalingEndpoint } from '../validation/parseSignalingEndpoint';
import type { RequestCallPermissionsUseCase } from './RequestCallPermissionsUseCase';

export class JoinHostByAddressUseCase {
  constructor(
    private readonly requestPermissions: RequestCallPermissionsUseCase,
    private readonly coordinator: CallCoordinator,
  ) {}

  async execute(address: string, port: string, deviceName: string): Promise<Result<void>> {
    const target = parseSignalingEndpoint(address, port);
    if (!target.ok) {
      return fail(target.error);
    }
    const permissions = await this.requestPermissions.execute();
    if (!permissions.ok) {
      return fail(permissions.error);
    }
    return this.coordinator.joinHost(target.value, deviceName);
  }
}
