import { parseSignalingEndpoint } from './parseSignalingEndpoint';

describe('parseSignalingEndpoint', () => {
  it('accepts a valid IPv4 address and port, trimming whitespace', () => {
    expect(parseSignalingEndpoint(' 192.168.1.20 ', ' 45123 ')).toEqual({
      ok: true,
      value: { address: '192.168.1.20', port: 45123 },
    });
  });

  it.each(['', '192.168.1', '192.168.1.256', 'example.com', '::1', '192.168.1.20.5'])(
    'rejects the address %p',
    (address) => {
      const result = parseSignalingEndpoint(address, '45123');
      expect(result.ok).toBe(false);
    },
  );

  it.each(['', 'abc', '80', '70000', '45.5'])('rejects the port %p', (port) => {
    const result = parseSignalingEndpoint('192.168.1.20', port);
    expect(result.ok).toBe(false);
  });
});
