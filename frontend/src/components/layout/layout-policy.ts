// Pure layout data and route helpers. Keep React components in TSX modules.

export const iconPaths = {
  home: 'M3 10.5 12 3l9 7.5V21h-6v-7H9v7H3z',
  path: 'M5 6h14M5 12h9M5 18h14M17 9l3 3-3 3',
  book: 'M4 19V5a2 2 0 0 1 2-2h14v18H6a2 2 0 0 1-2-2zm0 0a2 2 0 0 1 2-2h14',
  library: 'M4 5h4v14H4zM10 5h4v14h-4zM16 6l4-1 3 13-4 1z',
  note: 'M6 3h12v18H6zM9 8h6M9 12h6M9 16h4',
  ai: 'M12 2v4M12 18v4M2 12h4M18 12h4M12 6l2 4 4 2-4 2-2 4-2-4-4-2 4-2z',
  quiz: 'M5 4h14v16H5zM8 9l2 2 4-4M8 15h8',
  cards: 'M7 3h13v15H7zM4 6H3v15h13v-1',
  chart: 'M4 20h16M6 16v-5M12 16V4M18 16V8',
  user: 'M16 7a4 4 0 1 1-8 0 4 4 0 0 1 8 0zM4 21v-2a8 8 0 0 1 16 0v2',
  users:
    'M15 7a3 3 0 1 1-6 0 3 3 0 0 1 6 0zM5 20v-2a7 7 0 0 1 14 0v2M19 4a3 3 0 0 1 0 6M5 4a3 3 0 0 0 0 6',
  shield: 'm12 3 8 3v6c0 4-3 7-8 9-5-2-8-5-8-9V6zM8 12l3 3 5-6',
  plus: 'M12 5v14M5 12h14',
  edit: 'm15 5 4 4M4 16 16.5 3.5a2.83 2.83 0 0 1 4 4L8 20l-5 1 1-5Z',
  trash: 'M3 6h18M9 6V3h6v3M5 6l1 13a2 2 0 0 0 2 2h8a2 2 0 0 0 2-2l1-13M10 10v7m4-7v7',
  file: 'M5 3h9l5 5v13H5zM14 3v6h5M9 13h6M9 17h4',
  openLink: 'M14 4h6v6m0-6L10 14M10 5H5a1 1 0 0 0-1 1v13a1 1 0 0 0 1 1h13a1 1 0 0 0 1-1v-5',
  flip: 'M3 11a9 9 0 0 1 15.5-5L21 9m0-6v6h-6M21 13a9 9 0 0 1-15.5 5L3 15m0 6v-6h6',
  tag: 'M3 3h9l9 9-9 9-9-9zM8 7a1 1 0 1 0 0 2 1 1 0 0 0 0-2',
  bulb: 'M9 18c0-4-4-4-4-9a7 7 0 1 1 14 0c0 5-4 5-4 9zM10 21h4',
  switch: 'M4 8h16l-4-4M20 16H4l4 4',
  globe: 'M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20zM2 12h20M12 2a15 15 0 0 1 0 20 15 15 0 0 1 0-20z',
  menu: 'M4 6h16M4 12h16M4 18h16',
  close: 'm6 6 12 12M18 6 6 18',
  chevron: 'm6 9 6 6 6-6',
  settings:
    'M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8zM12 2v3M12 19v3M2 12h3M19 12h3M5 5l2 2M17 17l2 2M5 19l2-2M17 7l2-2',
} as const

export type LayoutIconName = keyof typeof iconPaths

export type AuthMode = 'login' | 'registration' | 'recovery'

export function authExperienceMode(pathname: string): AuthMode | null {
  const path = pathname.toLowerCase().replace(/\/+$/, '')
  if (path === '/login') return 'login'
  if (['/register', '/verify-email', '/resend-verification'].includes(path)) return 'registration'
  if (['/forgot-password', '/reset-password'].includes(path)) return 'recovery'
  return null
}
