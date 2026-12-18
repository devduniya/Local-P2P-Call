import { MAX_MESSAGE_BYTES } from '@/core/config/networkConfig';
import type { SignalMessage } from '../../domain/entities/SignalMessage';
import { decodeSignal, encodeSignal } from './SignalCodec';

const SAMPLES: readonly SignalMessage[] = [
  { type: 'hello', deviceName: 'Pixel 7', sessionId: 'session-1', resume: false },
  { type: 'welcome', hostName: 'Living room', sessionId: 'session-1' },
  { type: 'busy' },
  { type: 'offer', sdp: 'v=0\r\no=- 1 2 IN IP4 127.0.0.1\r\n', iceRestart: true },
  { type: 'answer', sdp: 'v=0\r\n' },
  { type: 'candidate', candidate: 'candidate:1 1 udp 2122260223 192.168.1.5 50000 typ host', sdpMid: '0', sdpMLineIndex: 0 },
  { type: 'candidate', candidate: 'candidate:2 1 udp 1 10.0.0.2 1 typ host', sdpMid: null, sdpMLineIndex: null },
  { type: 'media-state', micOn: false, cameraOn: true },
  { type: 'bye', reason: 'hangup' },
];

describe('SignalCodec', () => {
  it.each(SAMPLES)('round-trips $type messages', (message) => {
    const line = encodeSignal(message);
    expect(line).not.toContain('\n');
    expect(JSON.parse(line)).toMatchObject({ v: 1, type: message.type });

    const decoded = decodeSignal(line);
    expect(decoded).toEqual({ ok: true, value: message });
  });

  it('rejects text that is not JSON', () => {
    const result = decodeSignal('{not json');
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error.code).toBe('PROTOCOL_ERROR');
    }
  });

  it('rejects JSON that is not an object', () => {
    expect(decodeSignal('[1,2,3]').ok).toBe(false);
    expect(decodeSignal('"hello"').ok).toBe(false);
    expect(decodeSignal('null').ok).toBe(false);
  });

  it('rejects a different protocol version', () => {
    const result = decodeSignal('{"v":2,"type":"busy"}');
    expect(result.ok).toBe(false);
  });

  it('rejects an unknown message type', () => {
    const result = decodeSignal('{"v":1,"type":"teleport"}');
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error.message).toContain('teleport');
    }
  });

  it('rejects a bye with an unknown reason', () => {
    expect(decodeSignal('{"v":1,"type":"bye","reason":"because"}').ok).toBe(false);
  });

  it.each([
    ['hello without a session id', '{"v":1,"type":"hello","deviceName":"A","resume":false}'],
    ['hello with a non-boolean resume', '{"v":1,"type":"hello","deviceName":"A","sessionId":"s","resume":"yes"}'],
    ['offer with an empty sdp', '{"v":1,"type":"offer","sdp":"","iceRestart":false}'],
    ['candidate with a fractional index', '{"v":1,"type":"candidate","candidate":"c","sdpMid":"0","sdpMLineIndex":1.5}'],
    ['candidate with a string index', '{"v":1,"type":"candidate","candidate":"c","sdpMid":"0","sdpMLineIndex":"0"}'],
    ['media-state with string flags', '{"v":1,"type":"media-state","micOn":"true","cameraOn":true}'],
  ])('rejects %s', (_label, line) => {
    expect(decodeSignal(line).ok).toBe(false);
  });

  it('rejects a line larger than the protocol limit', () => {
    const padding = 'x'.repeat(MAX_MESSAGE_BYTES);
    const result = decodeSignal(`{"v":1,"type":"answer","sdp":"${padding}"}`);
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error.message).toContain('too large');
    }
  });

  it('ignores extra fields it does not know about', () => {
    const result = decodeSignal('{"v":1,"type":"busy","future":"field"}');
    expect(result).toEqual({ ok: true, value: { type: 'busy' } });
  });
});
