// Central palette + font tokens, lifted verbatim from the original design export.
export const C = {
  greenDeep: '#0a4034',
  green: '#0f5c4a',
  gold: '#c9a227',
  goldSoft: '#e8cf82',
  goldInk: '#b8912e',
  cream: '#f6f0e2',
  card: '#fffdf6',
  ink: '#26271f',
  ink2: '#3a3c30',
  muted: '#8a8c7c',
  muted2: '#9a9c8c',
  danger: '#a4442e',
  bkash: '#e2007a',
} as const

// Font families. Bangla UI text uses Hind Siliguri; Arabic keeps its calligraphic faces.
export const F = {
  ui: "'SolaimanLipi', 'Hind Siliguri', system-ui, sans-serif",
  arabicHead: "'Scheherazade New', serif",
  arabic: "'Amiri', serif",
} as const
