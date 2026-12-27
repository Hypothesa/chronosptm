// The atlas's one colour theme, Muted Pastels on dark grey (the user's choice, 2026-12-26; Design A's greys, 2026-12-27; atlas.css). atlas.css
// declares each as --atlas-<name>; tests/unit/theme.test.ts checks the two against each other. The pages read atlas.css
// alone, so this is the tests' copy (the e2e tests read it too).
export type TokenName =
  | 'bg' | 'surface' | 'surface-2' | 'border' | 'border-strong' | 'ink' | 'ink-2' | 'ink-3' | 'accent' | 'accent-ink' | 'accent-soft' | 'change' | 'change-soft' | 'change-border' | 'up' | 'down' | 'net-bg' | 'glyph' | 'level-1' | 'level-2' | 'ring' | 'halo-up' | 'halo-down' | 'grid' | 'scrim' | 'meas' | 'fit' | 'axis' | 'mint' | 'lane-kinase' | 'lane-site' | 'lane-tf' | 'lane-mrna' | 'lane-protein' | 'popover' | 'popover-border'

export const PASTEL: Record<TokenName, string> = {
  bg: '#282828',
  surface: '#303030',
  'surface-2': '#393939',
  border: '#3b3b3b',
  'border-strong': '#444444',
  ink: '#e4e4e4',
  'ink-2': '#c4c4c4',
  'ink-3': '#a4a4a4',
  accent: '#b39cd0',
  'accent-ink': '#282828',
  'accent-soft': '#3d3745',
  change: '#ffadad',
  'change-soft': '#3f362b',
  'change-border': '#6b5a44',
  up: '#ffd6a5',
  down: '#a0c4ff',
  'net-bg': '#282828',
  glyph: '#e4e4e4',
  'level-1': '#b39cd0',
  'level-2': '#a8dadc',
  ring: '#b39cd0',
  'halo-up': '#ffd6a5',
  'halo-down': '#a0c4ff',
  grid: '#393939',
  scrim: 'rgba(0, 0, 0, 0.5)',
  meas: '#a8dadc',
  fit: '#ffc1cc',
  axis: '#888888',
  mint: '#b9e4c9',
  'lane-kinase': '#a0c4ff',
  'lane-site': '#ffc1cc',
  'lane-tf': '#ffd6a5',
  'lane-mrna': '#a8dadc',
  'lane-protein': '#b39cd0',
  popover: '#363636',
  'popover-border': '#555555',
}
