import { AppError } from '@/core/errors/AppError';
import { fail, ok, type Result } from '@/core/result/Result';
import { hasCallPermissions, type PermissionStatus } from '../entities/PermissionStatus';
import type { PermissionRepository } from '../repositories/DeviceRepositories';

export class RequestCallPermissionsUseCase {
  constructor(private readonly permissions: PermissionRepository) {}

  async execute(): Promise<Result<PermissionStatus>> {
    const status = await this.permissions.request();
    if (hasCallPermissions(status)) {
      return ok(status);
    }
    const message = status.blockedPermanently
      ? 'Camera and microphone are blocked. Enable them in the app settings to make a call.'
      : 'Camera and microphone access is needed for a video call.';
    return fail(new AppError('PERMISSION_DENIED', message, status));
  }
}
