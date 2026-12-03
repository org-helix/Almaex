import { describe, expect, it } from 'vitest';
import {
  calendarCreateSchema,
  layoutDay,
  rangeSchema,
  taskSection,
  timeblockCreateSchema,
  type Task,
} from './planning';
import {
  fromTemplate,
  runScore,
  streak,
  suggestedTemplates,
  systemCreateSchema,
  templates,
} from './systems';
import { blocksToMarkdown, editText, markdownToBlocks, newBlock, parseDrawing, setType, backspaceAtStart } from './blocks';

const at = (h: number, m = 0) => `2026-12-01T${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:00Z`;
const item = (id: string, from: number, to: number) => ({ id, start: at(from), end: at(to) });

describe('layoutDay', () => {
  it('gives separate items the full width', () => {
    const placed = layoutDay([item('a', 8, 9), item('b', 9, 10)]);
    expect(placed.map((p) => [p.item.id, p.column, p.columns])).toEqual([
      ['a', 0, 1],
      ['b', 0, 1],
    ]);
  });

  it('puts overlapping items side by side and reuses free columns', () => {
    const placed = layoutDay([item('long', 8, 12), item('a', 9, 10), item('b', 9, 11), item('c', 10, 11), item('next', 13, 14)]);
    const byId = Object.fromEntries(placed.map((p) => [p.item.id, [p.column, p.columns]]));
    expect(byId).toEqual({ long: [0, 3], b: [1, 3], a: [2, 3], c: [2, 3], next: [0, 1] });
  });
});

describe('planning schemas', () => {
  it('checks time blocks', () => {
    expect(timeblockCreateSchema.safeParse({ title: 'Maths', start: at(9), end: at(10) }).success).toBe(true);
    expect(timeblockCreateSchema.safeParse({ title: 'Maths', start: at(10), end: at(9) }).success).toBe(false);
    expect(rangeSchema.safeParse({ from: at(0), to: '2027-03-01T00:00:00Z' }).success).toBe(false);
  });

  it('accepts webcal addresses and only http(s)', () => {
    const ok = calendarCreateSchema.parse({ name: 'Cours', url: 'webcal://example.com/a.ics' });
    expect(ok.url).toBe('https://example.com/a.ics');
    expect(calendarCreateSchema.safeParse({ name: 'x', url: 'file:///etc/passwd' }).success).toBe(false);
  });

  it('sorts tasks by due date', () => {
    const task = (due: string | null, done = false): Task => ({ id: '', title: '', due, goalId: null, done, doneAt: null });
    expect(taskSection(task('2026-11-30'), '2026-12-01')).toBe('late');
    expect(taskSection(task('2026-12-01'), '2026-12-01')).toBe('today');
    expect(taskSection(task('2026-12-05'), '2026-12-01')).toBe('upcoming');
    expect(taskSection(task(null), '2026-12-01')).toBe('someday');
    expect(taskSection(task('2026-11-30', true), '2026-12-01')).toBe('done');
  });
});

describe('systems', () => {
  it('turns every template into a valid system, in both languages', () => {
    for (const template of templates) {
      for (const lang of ['fr', 'en'] as const) {
        expect(systemCreateSchema.safeParse(fromTemplate(template, lang)).success, `${template.id} ${lang}`).toBe(true);
      }
    }
  });

  it('suggests the templates of the user’s goals first', () => {
    const order = suggestedTemplates(['focus']);
    expect(order[0]).toMatchObject({ template: { id: 'pomodoro' }, suggested: true });
    expect(order.filter((o) => o.suggested)).toHaveLength(1);
  });

  it('scores a run from its ratings', () => {
    const steps = [
      { id: 'a', title: 'A', detail: '', kind: 'rating' as const },
      { id: 'b', title: 'B', detail: '', kind: 'rating' as const },
      { id: 'c', title: 'C', detail: '', kind: 'note' as const },
    ];
    expect(runScore({ steps }, { answers: { a: { value: 4 }, b: { value: 5 } } })).toBe(4.5);
    expect(runScore({ steps }, { answers: {} })).toBeNull();
  });

  it('counts days in a row', () => {
    expect(streak(['2026-11-29', '2026-11-30', '2026-12-01'], '2026-12-01')).toBe(3);
    expect(streak(['2026-11-29', '2026-11-30'], '2026-12-01')).toBe(2);
    expect(streak(['2026-11-28'], '2026-12-01')).toBe(0);
  });
});

describe('drawing blocks', () => {
  it('round-trip through Markdown', () => {
    const drawing = { aspect: 0.5, strokes: [{ color: 'accent', width: 3, points: [0, 0, 500, 250] }] };
    const blocks = [newBlock('paragraph', 'Schéma :'), newBlock('drawing', JSON.stringify(drawing))];
    const back = markdownToBlocks(blocksToMarkdown(blocks));
    expect(back.map((b) => b.type)).toEqual(['paragraph', 'drawing']);
    expect(parseDrawing(back[1]!.text)).toEqual(drawing);
  });

  it('come from the / menu with a line to write after them', () => {
    const edit = setType([newBlock('paragraph', '/dessin')], 0, 'drawing');
    expect(edit.blocks.map((b) => b.type)).toEqual(['drawing', 'paragraph']);
    expect(parseDrawing(edit.blocks[0]!.text).strokes).toEqual([]);
  });

  it('are never merged into by Backspace', () => {
    const blocks = [newBlock('drawing'), newBlock('paragraph', 'x')];
    expect(backspaceAtStart(blocks, 1).blocks).toBe(blocks);
  });

  it('read bad JSON as an empty drawing', () => {
    expect(parseDrawing('nope').strokes).toEqual([]);
    expect(editText([newBlock()], 0, '/dess').blocks[0]!.type).toBe('paragraph');
  });
});

describe('pixel sunset', () => {
  it('paints the scene: sky on top, the sun near the horizon, hills below', async () => {
    const { sunsetPixels, sunForHour } = await import('./sunset');
    const [w, h] = [80, 40];
    const px = sunsetPixels(w, h, { sunX: 0.5 });
    const rgb = (x: number, y: number) => Array.from(px.slice((y * w + x) * 3, (y * w + x) * 3 + 3));
    expect(rgb(0, 0)).toEqual([0x32, 0x29, 0x21]);
    // The top of the Pale Amber sun (radius 5), in the middle, above the hills.
    expect(rgb(40, Math.floor(h * 0.8) - 4)).toEqual([0xfa, 0xf6, 0xed]);
    expect(rgb(0, h - 1)).toEqual([0x32, 0x29, 0x21]);
    expect(sunForHour(6).sunX).toBeCloseTo(0.12);
    expect(sunForHour(20).sunX).toBeCloseTo(0.88);
    expect(sunForHour(23).stars).toBeGreaterThan(sunForHour(12).stars!);
  });
});
