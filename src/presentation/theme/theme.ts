// Visual system for the app.
//
// Graphite neutrals with a faint cool bias, one teal "signal" accent, and
// semantic colors (success, warning, danger) that never double as the accent.
// Components read these tokens only; no screen hard-codes a color.

export const colors = {
  background: '#0E1215',
  surface: '#161C20',
  surfaceRaised: '#20282E',
  border: '#2C3640',
  text: '#EAF0F2',
  textMuted: '#8D9AA2',
  accent: '#2EC4B0',
  accentPressed: '#22A796',
  accentInk: '#031614',
  success: '#3FB950',
  warning: '#E3A008',
  danger: '#D93B38',
  dangerPressed: '#B92F2C',
  overlay: 'rgba(8, 11, 13, 0.82)',
  scrim: 'rgba(8, 11, 13, 0.5)',
} as const;

/** Blend two hex colors into a solid hex color. Keeps tints opaque, so they stay legible over video. */
export function mix(from: string, to: string, amount: number): string {
  const a = parseHex(from);
  const b = parseHex(to);
  const channels = a.map((value, index) => Math.round(value + (b[index] - value) * amount));
  return `#${channels.map((value) => value.toString(16).padStart(2, '0')).join('')}`;
}

function parseHex(hex: string): [number, number, number] {
  const value = parseInt(hex.slice(1), 16);
  return [(value >> 16) & 255, (value >> 8) & 255, value & 255];
}

export const spacing = {
  xs: 4,
  sm: 8,
  md: 12,
  lg: 16,
  xl: 24,
  xxl: 32,
} as const;

export const radius = {
  sm: 10,
  md: 16,
  lg: 24,
  pill: 999,
} as const;

// Android system faces only, so no font files ship with the app.
// A condensed face sets the display line; the default sans carries text; monospace shows addresses.
export const fonts = {
  display: 'sans-serif-condensed',
  heading: 'sans-serif-medium',
  body: 'sans-serif',
  mono: 'monospace',
} as const;

export const typography = {
  display: {
    fontFamily: fonts.display,
    fontSize: 34,
    lineHeight: 38,
    fontWeight: '700' as const,
    color: colors.text,
  },
  title: {
    fontFamily: fonts.heading,
    fontSize: 24,
    lineHeight: 30,
    color: colors.text,
  },
  heading: {
    fontFamily: fonts.heading,
    fontSize: 17,
    lineHeight: 22,
    color: colors.text,
  },
  body: {
    fontFamily: fonts.body,
    fontSize: 16,
    lineHeight: 23,
    color: colors.text,
  },
  caption: {
    fontFamily: fonts.body,
    fontSize: 13,
    lineHeight: 18,
    color: colors.textMuted,
  },
  label: {
    fontFamily: fonts.heading,
    fontSize: 12,
    lineHeight: 16,
    letterSpacing: 0.8,
    textTransform: 'uppercase' as const,
    color: colors.textMuted,
  },
  address: {
    fontFamily: fonts.mono,
    fontSize: 24,
    lineHeight: 30,
    fontWeight: '700' as const,
    color: colors.text,
  },
} as const;
