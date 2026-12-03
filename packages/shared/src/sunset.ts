/**
 * The Helix pixel-art sunset of openhelix.dev (helix-website/src/scripts/pixel-sunset.ts,
 * itself from Dusk DS), as a pure function: it returns the pixels, each app draws them.
 * The desktop app has the same algorithm in Rust (apps/desktop/src/sunset.rs).
 */

export type RGB = readonly [number, number, number];

/** The website's `--color-sunset-*` palette (helix-website/src/styles/theme.css). */
const hex = (h: string): RGB => [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)];
const SKY = ['#322921', '#5c3223', '#863b24', '#9c452a', '#b24e30', '#dcafa2'].map(hex);
const SUN = ['#faf6ed', '#faf6ed', '#ecd3cb', '#dcafa2'].map(hex);
const HILLS = ['#583122', '#432d22', '#322921'].map(hex);
const STARS = ['#918f89', '#faf6ed'].map(hex);

export interface SunsetOptions {
  /** Horizon height, 0 (top) to 1 (bottom). */
  horizon?: number;
  /** Sun centre, 0 (left) to 1 (right). */
  sunX?: number;
  /** Sun radius as a ratio of the shortest side. */
  sunR?: number;
  /** Star density. */
  stars?: number;
  seed?: number;
}

const BAYER = [
  [0, 8, 2, 10],
  [12, 4, 14, 6],
  [3, 11, 1, 9],
  [15, 7, 13, 5],
];
const CLOUDS = [
  [0.18, 0.7, 0.16],
  [0.32, 0.74, 0.12],
  [0.8, 0.72, 0.2],
  [0.5, 0.77, 0.08],
] as const;

const mix = (a: RGB, b: RGB, t: number): RGB => [
  Math.round(a[0] + (b[0] - a[0]) * t),
  Math.round(a[1] + (b[1] - a[1]) * t),
  Math.round(a[2] + (b[2] - a[2]) * t),
];
const at = <T>(list: readonly T[], i: number): T => list[Math.min(list.length - 1, Math.max(0, i))]!;

function noise1(x: number, seed: number): number {
  const i = Math.floor(x);
  const f = x - i;
  const hash = (n: number) => {
    const v = Math.sin((n + seed) * 127.1) * 43758.5453;
    return v - Math.floor(v);
  };
  const u = f * f * (3 - 2 * f);
  return hash(i) * (1 - u) + hash(i + 1) * u;
}

/** The scene, `w` × `h` logical pixels, as RGB triples row by row. */
export function sunsetPixels(w: number, h: number, options: SunsetOptions = {}): Uint8Array {
  const data = new Uint8Array(w * h * 3);
  if (!w || !h) return data;
  const horizon = Math.floor(h * (options.horizon ?? 0.8));
  const sunX = Math.floor(w * (options.sunX ?? 0.63));
  const sunR = Math.max(4, Math.floor(Math.min(w, h) * (options.sunR ?? 0.13)));
  const put = (x: number, y: number, c: RGB) => {
    if (x < 0 || y < 0 || x >= w || y >= h) return;
    const k = (y * w + x) * 3;
    data[k] = c[0];
    data[k + 1] = c[1];
    data[k + 2] = c[2];
  };

  // 1. Sky: a gradient in 4 quantised steps per band, Bayer-dithered.
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const t = Math.min(1, Math.max(0, (y / horizon - 0.32) / 0.68)) * (SKY.length - 1);
      const i = Math.min(SKY.length - 2, Math.floor(t));
      const f = t - i;
      const dither = (BAYER[y % 4]![x % 4]! + 0.5) / 16;
      const q = Math.min(4, Math.max(0, Math.floor(f * 4 + dither))) / 4;
      put(x, y, mix(at(SKY, i), at(SKY, i + 1), q));
    }
  }
  // 2. Stars: sparse, mostly dim, a few warm.
  let s = options.seed ?? 3;
  const random = () => (s = (s * 48271) % 2147483647) / 2147483647;
  const starCount = w * h * (options.stars ?? 0.0006);
  for (let k = 0; k < starCount; k++) {
    const x = Math.floor(random() * w);
    const y = Math.floor(random() * horizon * 0.6);
    put(x, y, at(STARS, random() > 0.9 ? 1 : 0));
  }
  // 3. Sun: a half disc, its horizontal cuts thickening toward the bottom.
  for (let y = horizon - sunR; y < horizon + Math.floor(sunR * 0.35); y++) {
    const dy = y - horizon;
    const rr = Math.sqrt(Math.max(0, sunR * sunR - (dy < 0 ? dy * dy : (dy * 0.6) ** 2)));
    const rel = (y - (horizon - sunR)) / (sunR * 1.35);
    if (rel > 0.55 && y % Math.max(3, Math.round(6 - rel * 4)) === 0) continue;
    const color = at(SUN, Math.floor(rel * 4));
    for (let x = Math.floor(sunX - rr); x <= sunX + rr; x++) put(x, y, color);
  }
  // 4. Cloud strips.
  for (const [cx, cy, cw] of CLOUDS) {
    const y0 = Math.floor(h * cy);
    const x0 = Math.floor(w * (cx - cw / 2));
    const x1 = Math.floor(w * (cx + cw / 2));
    for (let x = x0; x < x1; x++) {
      put(x, y0, mix(at(SKY, 3), at(SUN, 2), 0.55));
      if (x > x0 + 4 && x < x1 - 6) put(x, y0 - 1, mix(at(SKY, 2), at(SKY, 3), 0.6));
    }
  }
  // 5. Hills: three stepped-noise silhouettes, small trees on the nearest one.
  HILLS.forEach((color, layer) => {
    const base = horizon + Math.floor(h * (0.02 + layer * 0.07));
    const amplitude = h * (0.06 + layer * 0.03);
    for (let x = 0; x < w; x++) {
      const step = Math.floor(x / (3 + layer)) * (3 + layer);
      const top = Math.floor(base - noise1(step / (14 + layer * 6), layer * 11) * amplitude);
      for (let y = Math.max(0, top); y < h; y++) put(x, y, color);
      if (layer === 2 && noise1(x / 3, 99) > 0.92) {
        for (let y = top - 6; y < top; y++) put(x, y, color);
        put(x - 1, top - 4, color);
        put(x + 1, top - 4, color);
      }
    }
  });
  return data;
}

/**
 * Where the sun sits for a local hour: rising on the left at 6:00, setting on the right at
 * 20:00, low and to the right at night (with more stars).
 */
export function sunForHour(hour: number): Pick<SunsetOptions, 'sunX' | 'stars'> {
  const day = Math.min(1, Math.max(0, (hour - 6) / 14));
  const night = hour < 6 || hour >= 20;
  return { sunX: 0.12 + day * 0.76, stars: night ? 0.003 : 0.0006 };
}
