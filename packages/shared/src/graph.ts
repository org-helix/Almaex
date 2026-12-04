import type { NoteLink } from './api';

/** Every note (id and title) and every [[link]] between two of them: GET /api/notes/graph. */
export interface NoteGraph {
  notes: { id: string; title: string }[];
  links: NoteLink[];
}

/** Length of a link at rest. */
export const LINK_LENGTH = 90;

/**
 * Where to draw each note: the spring layout of the desktop graph (notes push each other away,
 * links pull like springs, a weak pull keeps them near the middle), run until it rests.
 * Starts from a spiral, so the same graph always lands the same way.
 */
export function layoutGraph(graph: NoteGraph, steps = 400): Record<string, { x: number; y: number }> {
  const ids = graph.notes.map((n) => n.id);
  const index = new Map(ids.map((id, i) => [id, i]));
  const x = ids.map((_, i) => LINK_LENGTH * 0.6 * Math.sqrt(i + 1) * Math.cos(i * 2.4));
  const y = ids.map((_, i) => LINK_LENGTH * 0.6 * Math.sqrt(i + 1) * Math.sin(i * 2.4));
  const vx = ids.map(() => 0);
  const vy = ids.map(() => 0);
  const edges = graph.links.flatMap((l) => {
    const a = index.get(l.sourceId);
    const b = index.get(l.targetId);
    return a === undefined || b === undefined ? [] : [[a, b] as const];
  });
  const clamp = (v: number) => Math.max(-30, Math.min(30, v));
  for (let step = 0; step < steps; step++) {
    const fx = ids.map(() => 0);
    const fy = ids.map(() => 0);
    // shortcut: every pair, O(n²) a step; fine for a few hundred notes, a grid past that.
    for (let i = 0; i < ids.length; i++) {
      for (let j = i + 1; j < ids.length; j++) {
        const dx = x[i]! - x[j]!;
        const dy = y[i]! - y[j]!;
        const len2 = Math.max(25, dx * dx + dy * dy);
        const push = 6000 / len2 / Math.sqrt(len2);
        fx[i]! += dx * push;
        fy[i]! += dy * push;
        fx[j]! -= dx * push;
        fy[j]! -= dy * push;
      }
    }
    for (const [a, b] of edges) {
      const dx = x[b]! - x[a]!;
      const dy = y[b]! - y[a]!;
      const len = Math.max(1, Math.hypot(dx, dy));
      const pull = ((len - LINK_LENGTH) * 0.03) / len;
      fx[a]! += dx * pull;
      fy[a]! += dy * pull;
      fx[b]! -= dx * pull;
      fy[b]! -= dy * pull;
    }
    let energy = 0;
    for (let i = 0; i < ids.length; i++) {
      vx[i] = clamp((vx[i]! + fx[i]! - x[i]! * 0.004) * 0.82);
      vy[i] = clamp((vy[i]! + fy[i]! - y[i]! * 0.004) * 0.82);
      x[i]! += vx[i]!;
      y[i]! += vy[i]!;
      energy += vx[i]! ** 2 + vy[i]! ** 2;
    }
    if (energy < 0.01 * ids.length) break;
  }
  return Object.fromEntries(ids.map((id, i) => [id, { x: x[i]!, y: y[i]! }]));
}
