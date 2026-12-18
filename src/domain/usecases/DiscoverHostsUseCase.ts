import type { AppError } from '@/core/errors/AppError';
import { type Result } from '@/core/result/Result';
import type { HostService } from '../entities/HostService';
import type { DiscoveryRepository } from '../repositories/DiscoveryRepository';

export class DiscoverHostsUseCase {
  private readonly hosts = new Map<string, HostService>();

  constructor(private readonly discovery: DiscoveryRepository) {}

  async start(
    onChange: (hosts: readonly HostService[]) => void,
    onError: (error: AppError) => void,
  ): Promise<Result<void>> {
    this.hosts.clear();
    return this.discovery.startDiscovery({
      onHostFound: (host) => {
        this.hosts.set(host.hostId, host);
        onChange(this.sortedHosts());
      },
      onHostLost: (hostId) => {
        if (this.hosts.delete(hostId)) {
          onChange(this.sortedHosts());
        }
      },
      onError,
    });
  }

  async stop(): Promise<void> {
    this.hosts.clear();
    await this.discovery.stopDiscovery();
  }

  private sortedHosts(): HostService[] {
    return [...this.hosts.values()].sort((a, b) => a.name.localeCompare(b.name));
  }
}
