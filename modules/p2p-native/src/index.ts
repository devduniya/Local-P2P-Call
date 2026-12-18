import { EventEmitter, requireNativeModule, type EventSubscription } from 'expo-modules-core';

export type P2PNativeEvents = {
  onHostFound: (event: { hostId: string; name: string; address: string; port: number }) => void;
  onHostLost: (event: { hostId: string }) => void;
  onDiscoveryError: (event: { message: string }) => void;
  onServerPeerConnected: (event: { peerId: string; remoteAddress: string }) => void;
  onServerPeerMessage: (event: { peerId: string; line: string }) => void;
  onServerPeerDisconnected: (event: { peerId: string; reason: string }) => void;
  onServerError: (event: { message: string }) => void;
  onClientMessage: (event: { socketId: number; line: string }) => void;
  onClientClosed: (event: { socketId: number; reason: string }) => void;
  onNetworkChanged: (event: { online: boolean; ipv4: string | null }) => void;
};

export interface NetworkSnapshot {
  online: boolean;
  ipv4: string | null;
}

export interface P2PNativeMethods {
  startAdvertising(serviceName: string, port: number, hostId: string): Promise<void>;
  stopAdvertising(): Promise<void>;
  startDiscovery(): Promise<void>;
  stopDiscovery(): Promise<void>;
  startServer(maxPeers: number): Promise<number>;
  sendToPeer(peerId: string, line: string): Promise<void>;
  disconnectPeer(peerId: string): Promise<void>;
  stopServer(): Promise<void>;
  connectToHost(address: string, port: number, timeoutMs: number): Promise<number>;
  sendToHost(socketId: number, line: string): Promise<void>;
  disconnectHost(socketId: number): Promise<void>;
  getNetworkState(): Promise<NetworkSnapshot>;
  startNetworkMonitor(): Promise<void>;
  stopNetworkMonitor(): Promise<void>;
  startCallService(): Promise<void>;
  stopCallService(): Promise<void>;
  activateAudio(): Promise<void>;
  setSpeakerphone(enabled: boolean): Promise<void>;
  deactivateAudio(): Promise<void>;
}

const rawNativeModule = requireNativeModule('P2PNative');
const emitter = new EventEmitter<P2PNativeEvents>(rawNativeModule);
const NativeModule = rawNativeModule as P2PNativeMethods;

export function addP2PListener<K extends keyof P2PNativeEvents>(
  event: K,
  listener: P2PNativeEvents[K],
): EventSubscription {
  return emitter.addListener(event, listener);
}

export default NativeModule;
