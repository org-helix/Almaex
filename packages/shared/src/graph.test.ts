import { describe, expect, it } from 'vitest';
import { layoutGraph } from './graph';

describe('layoutGraph', () => {
  it('keeps linked notes near a link length and the others further', () => {
    const at = layoutGraph({
      notes: ['a', 'b', 'c'].map((id) => ({ id, title: id })),
      links: [{ sourceId: 'a', targetId: 'b' }],
    });
    const d = (p: string, q: string) => Math.hypot(at[p]!.x - at[q]!.x, at[p]!.y - at[q]!.y);
    expect(d('a', 'b')).toBeGreaterThan(60);
    expect(d('a', 'b')).toBeLessThan(160);
    expect(Math.min(d('a', 'c'), d('b', 'c'))).toBeGreaterThan(d('a', 'b'));
  });

  it('ignores links to notes it does not have', () => {
    const at = layoutGraph({ notes: [{ id: 'a', title: 'A' }], links: [{ sourceId: 'a', targetId: 'gone' }] });
    expect(Object.keys(at)).toEqual(['a']);
  });
});
