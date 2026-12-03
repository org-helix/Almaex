/**
 * Helix look: the Helix palette on Dusk DS structure, the same values as the desktop apps
 * (codix/src/theme.rs): Bricolage Grotesque titles, Geist text, Geist Mono code, 4 px grid,
 * radii 8/12/16, no shadows, depth from translucent fills. Two variants that differ only in
 * colour: dark (default, the "dark Helix sky") and light (Pale Amber canvas).
 * This is the only place colours and type are defined.
 */
import type { TextStyle } from 'react-native';

export interface Palette {
  dark: boolean;
  /** Behind everything. */
  canvas: string;
  /** Raised plates: cards, sheets, tab bar, menus. */
  panel: string;
  /** Code blocks and inline code. */
  tile: string;
  /** Controls and rows at rest, on the canvas or a panel (translucent). */
  fill: string;
  fillHover: string;
  /** The selected row or chip, when it isn't an accent. */
  selected: string;
  /** Titles, labels, icons. */
  text: string;
  /** Running text. */
  body: string;
  muted: string;
  hairline: string;
  /** Focus ring. */
  ring: string;
  /** The only action accent. */
  accent: string;
  accentPressed: string;
  onAccent: string;
  accentSoft: string;
  link: string;
  /** Toasts: the opposite of the canvas, with its own accent. */
  inverse: string;
  onInverse: string;
  inverseAccent: string;
  /** The blocks of the Systems tab: their three faces, the light on their edges, their shadow. */
  cubeTop: string;
  cubeLeft: string;
  cubeRight: string;
  cubeEdge: string;
  shadow: string;
  danger: string;
  success: string;
  /** Strokes of drawings, by name, so a drawing reads in both variants. */
  ink: Record<InkColor, string>;
}

export type InkColor = 'text' | 'accent' | 'blush' | 'green' | 'blue';

const RED = '#B24E30';
const RUST = '#863B24';
const INK = '#322921';
const AMBER = '#FAF6ED';
const PAPER = '#FFFFFF';
const DUSTY = '#635242';
const BLUSH = '#DCAFA2';

const amber = (a: number) => `rgba(250,246,237,${a})`;
const ink = (a: number) => `rgba(50,41,33,${a})`;

export const dark: Palette = {
  dark: true,
  canvas: '#1E1914',
  panel: '#28201A',
  tile: '#3C332B',
  fill: amber(0.08),
  fillHover: amber(0.14),
  selected: '#5C3223',
  text: AMBER,
  body: amber(0.8),
  muted: amber(0.65),
  hairline: amber(0.08),
  ring: BLUSH,
  accent: RED,
  accentPressed: RUST,
  onAccent: PAPER,
  accentSoft: 'rgba(178,78,48,0.22)',
  link: BLUSH,
  inverse: AMBER,
  onInverse: INK,
  inverseAccent: RED,
  cubeTop: '#3C332B',
  cubeLeft: '#302821',
  cubeRight: '#28201A',
  cubeEdge: amber(0.14),
  shadow: '#000000',
  danger: '#FF8A8A',
  success: '#4ADE80',
  ink: { text: AMBER, accent: '#E0805F', blush: BLUSH, green: '#4ADE80', blue: '#7FB2E5' },
};

export const light: Palette = {
  dark: false,
  canvas: AMBER,
  panel: PAPER,
  tile: ink(0.06),
  fill: ink(0.06),
  fillHover: ink(0.1),
  selected: '#ECD3CB',
  text: INK,
  body: ink(0.85),
  muted: DUSTY,
  hairline: ink(0.12),
  ring: INK,
  accent: RED,
  accentPressed: RUST,
  onAccent: PAPER,
  accentSoft: 'rgba(178,78,48,0.12)',
  link: RED,
  inverse: INK,
  onInverse: AMBER,
  inverseAccent: BLUSH,
  cubeTop: PAPER,
  cubeLeft: '#F1E9DB',
  cubeRight: '#E4D9C7',
  cubeEdge: PAPER,
  shadow: INK,
  danger: RUST,
  success: '#3E6B48',
  ink: { text: INK, accent: RED, blush: '#B07A6A', green: '#3E6B48', blue: '#2F5D8C' },
};

/**
 * The brand colours themselves, for what keeps its look in both themes: the sunset's card,
 * the dark horizon panels and their gradient (openhelix.dev's `--gradient-horizon`).
 */
export const brand = { ink: INK, rust: RUST, red: RED, blush: BLUSH, amber: AMBER, amberMuted: amber(0.7), amberLine: amber(0.15) };

/** Font families, as loaded in app/_layout.tsx (one per weight: custom fonts can't be bolded). */
export const fonts = {
  display: 'BricolageGrotesque-SemiBold',
  regular: 'Geist-Regular',
  medium: 'Geist-Medium',
  semibold: 'Geist-SemiBold',
  mono: 'GeistMono-Regular',
};

/** Dusk type scale (sizes, line heights and tracking of tokens.css). */
export const type = {
  display: { fontFamily: fonts.display, fontSize: 32, lineHeight: 36, letterSpacing: -0.64 },
  title: { fontFamily: fonts.display, fontSize: 26, lineHeight: 31, letterSpacing: -0.52 },
  titleS: { fontFamily: fonts.display, fontSize: 19, lineHeight: 25, letterSpacing: -0.19 },
  bodyL: { fontFamily: fonts.regular, fontSize: 18, lineHeight: 27 },
  body: { fontFamily: fonts.regular, fontSize: 16, lineHeight: 24 },
  bodyS: { fontFamily: fonts.regular, fontSize: 15, lineHeight: 22 },
  label: { fontFamily: fonts.medium, fontSize: 14, lineHeight: 20 },
  labelS: { fontFamily: fonts.medium, fontSize: 13, lineHeight: 18 },
  caption: { fontFamily: fonts.regular, fontSize: 12, lineHeight: 16 },
  eyebrow: { fontFamily: fonts.medium, fontSize: 12, lineHeight: 16, letterSpacing: 0.3 },
  button: { fontFamily: fonts.medium, fontSize: 16, lineHeight: 22 },
  mono: { fontFamily: fonts.mono, fontSize: 14, lineHeight: 20 },
} satisfies Record<string, TextStyle>;

/** 4 px grid. */
export const space = (n: number) => n * 4;
export const radius = { sm: 8, md: 12, lg: 16, full: 999 };
/** Dusk tempos: states, then panels and sheets. */
export const motion = { fast: 150, panel: 200 };
