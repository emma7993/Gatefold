// Gatefold: dark, cover-first. Surfaces read like the inside of a record
// sleeve (warm card stock), accents like a record label.
export const colors = {
  bg: '#0B0B0C',
  surface: '#151517',
  surfaceAlt: '#1E1E21',
  border: '#2A2A2E',
  text: '#F4EFE6', // warm "paper" white
  textMuted: '#A39E94',
  textFaint: '#6E695F',
  accent: '#FF5A36', // record-label orange
  accentText: '#0B0B0C',
  star: '#F5B83D',
  success: '#3DD68C',
  danger: '#E5484D',
  // sleeve materials
  sleeve: '#141210', // front cover stock
  inner: '#1C1814', // inside panels (liner notes)
  innerLine: '#2E2720',
  spineDark: 'rgba(0,0,0,0.55)',
  spineLight: 'rgba(255,240,220,0.06)',
  vinyl: '#0E0E10',
  groove: '#1D1D21',
} as const;

export const space = { xs: 4, sm: 8, md: 12, lg: 16, xl: 24, xxl: 32 } as const;
export const radius = { sm: 6, md: 10, lg: 16, pill: 999 } as const;

export const type = {
  display: { fontSize: 34, fontWeight: '800' as const, letterSpacing: -1, color: colors.text },
  title: { fontSize: 22, fontWeight: '700' as const, letterSpacing: -0.4, color: colors.text },
  body: { fontSize: 16, color: colors.text },
  small: { fontSize: 13, color: colors.textMuted },
  label: { fontSize: 12, fontWeight: '600' as const, letterSpacing: 0.8, textTransform: 'uppercase' as const, color: colors.textMuted },
};
