export type ByeReason = 'hangup' | 'host-stopped' | 'session-expired' | 'timeout' | 'error';

export type SignalMessage =
  | { readonly type: 'hello'; readonly deviceName: string; readonly sessionId: string; readonly resume: boolean }
  | { readonly type: 'welcome'; readonly hostName: string; readonly sessionId: string }
  | { readonly type: 'busy' }
  | { readonly type: 'offer'; readonly sdp: string; readonly iceRestart: boolean }
  | { readonly type: 'answer'; readonly sdp: string }
  | {
      readonly type: 'candidate';
      readonly candidate: string;
      readonly sdpMid: string | null;
      readonly sdpMLineIndex: number | null;
    }
  | { readonly type: 'media-state'; readonly micOn: boolean; readonly cameraOn: boolean }
  | { readonly type: 'bye'; readonly reason: ByeReason };

export type SignalType = SignalMessage['type'];
