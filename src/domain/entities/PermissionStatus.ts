export interface PermissionStatus {
  readonly camera: boolean;
  readonly microphone: boolean;
  readonly notifications: boolean;
  readonly blockedPermanently: boolean;
}

export function hasCallPermissions(status: PermissionStatus): boolean {
  return status.camera && status.microphone;
}
