import { createId } from '@/core/utils/id';

const MAX_NAME_LENGTH = 40;

export class DeviceProfile {
  private name: string;

  constructor(initialName: string = defaultDeviceName()) {
    this.name = initialName;
  }

  getName(): string {
    return this.name;
  }

  setName(value: string): void {
    const trimmed = value.trim().slice(0, MAX_NAME_LENGTH);
    this.name = trimmed.length > 0 ? trimmed : defaultDeviceName();
  }
}

function defaultDeviceName(): string {
  return `Phone ${createId().slice(-4).toUpperCase()}`;
}
