/** Helix palette, the same values as the desktop apps (codix/src/theme.rs). */
export interface Palette {
  dark: boolean;
  canvas: string;
  panel: string;
  tile: string;
  text: string;
  body: string;
  muted: string;
  hairline: string;
  accent: string;
  onAccent: string;
  danger: string;
}

export const dark: Palette = {
  dark: true,
  canvas: '#1E1914',
  panel: '#28201A',
  tile: '#3C332B',
  text: '#FAF6ED',
  body: 'rgba(250,246,237,0.8)',
  muted: 'rgba(250,246,237,0.65)',
  hairline: 'rgba(250,246,237,0.08)',
  accent: '#B24E30',
  onAccent: '#FFFFFF',
  danger: '#E07A5F',
};

export const light: Palette = {
  dark: false,
  canvas: '#FAF6ED',
  panel: '#FFFFFF',
  tile: '#F3EBDD',
  text: '#322921',
  body: 'rgba(50,41,33,0.85)',
  muted: '#635242',
  hairline: 'rgba(50,41,33,0.12)',
  accent: '#B24E30',
  onAccent: '#FFFFFF',
  danger: '#B24E30',
};

export const space = (n: number) => n * 4;
export const radius = { sm: 8, md: 12, lg: 16 };
