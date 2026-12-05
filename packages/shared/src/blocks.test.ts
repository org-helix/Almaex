import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  backspaceAtStart,
  blocksToMarkdown,
  editText,
  indentBlock,
  inlineSpans,
  noteLinks,
  markdownToBlocks,
  newBlock,
  setType,
  slashMatches,
  slashQuery,
  type Block,
} from './blocks';

const shape = (blocks: Block[]) =>
  blocks.map((b) => (b.type === 'todo' ? [b.type, b.text, b.checked] : [b.type, b.text]));

describe('editText', () => {
  it('turns Markdown prefixes into blocks', () => {
    const cases: [string, string][] = [
      ['# ', 'h1'],
      ['## ', 'h2'],
      ['### ', 'h3'],
      ['- ', 'bullet'],
      ['* ', 'bullet'],
      ['1. ', 'numbered'],
      ['[] ', 'todo'],
      ['> ', 'quote'],
      ['```', 'code'],
    ];
    for (const [typed, type] of cases) {
      const edit = editText([newBlock()], 0, typed);
      expect(edit.blocks[0]!.type, typed).toBe(type);
      expect(edit.blocks[0]!.text).toBe('');
    }
  });

  it('only converts paragraphs', () => {
    const edit = editText([newBlock('h1', 'x')], 0, '- x');
    expect(shape(edit.blocks)).toEqual([['h1', '- x']]);
  });

  it('adds a paragraph after a divider', () => {
    const edit = editText([newBlock()], 0, '---');
    expect(shape(edit.blocks)).toEqual([['divider', ''], ['paragraph', '']]);
    expect(edit.focus).toBe(1);
  });

  it('splits on Enter and continues lists', () => {
    const edit = editText([newBlock('bullet', 'ab')], 0, 'a\nb');
    expect(shape(edit.blocks)).toEqual([['bullet', 'a'], ['bullet', 'b']]);
    expect(edit).toMatchObject({ focus: 1, cursor: 0 });
    expect(shape(editText([newBlock('h1', 'T')], 0, 'T\n').blocks)).toEqual([['h1', 'T'], ['paragraph', '']]);
    expect(shape(editText([newBlock('todo', 'a')], 0, 'a\n').blocks)).toEqual([['todo', 'a', false], ['todo', '', false]]);
  });

  it('leaves a list on Enter in an empty item', () => {
    const edit = editText([newBlock('bullet', 'a'), newBlock('bullet')], 1, '\n');
    expect(shape(edit.blocks)).toEqual([['bullet', 'a'], ['paragraph', '']]);
  });

  it('keeps the indentation when a list continues or changes kind', () => {
    const nested = { ...newBlock('todo', 'a'), checked: true, depth: 2 };
    const edit = editText([nested], 0, 'a\nb');
    expect(edit.blocks.map((block) => block.depth)).toEqual([2, 2]);
    expect(setType(edit.blocks, 1, 'numbered').blocks[1]?.depth).toBe(2);
    expect(setType(edit.blocks, 1, 'paragraph').blocks[1]).not.toHaveProperty('depth');
  });

  it('turns pasted Markdown into blocks', () => {
    const edit = editText([newBlock()], 0, 'intro\n# Title\n- one\n- [x] done');
    expect(shape(edit.blocks)).toEqual([
      ['paragraph', 'intro'],
      ['h1', 'Title'],
      ['bullet', 'one'],
      ['todo', 'done', true],
    ]);
    expect(edit).toMatchObject({ focus: 3, cursor: 4 });
  });

  it('keeps line breaks in code and closes it with ```', () => {
    const code = [newBlock('code', 'a')];
    expect(shape(editText(code, 0, 'a\nb').blocks)).toEqual([['code', 'a\nb']]);
    const closed = editText(code, 0, 'a\n```');
    expect(shape(closed.blocks)).toEqual([['code', 'a'], ['paragraph', '']]);
    expect(closed.focus).toBe(1);
  });
});

describe('indentBlock', () => {
  it('indents and outdents every list type without changing its contents', () => {
    for (const type of ['bullet', 'numbered', 'todo'] as const) {
      const original = { ...newBlock(type, 'item'), ...(type === 'todo' ? { checked: true } : {}) };
      const once = indentBlock([original], 0, 1);
      const twice = indentBlock(once.blocks, 0, 1);
      expect(twice.blocks[0]).toMatchObject({ id: original.id, type, text: 'item', depth: 2 });
      expect(twice.blocks[0]?.checked).toBe(original.checked);
      const root = indentBlock(indentBlock(twice.blocks, 0, -1).blocks, 0, -1);
      expect(root.blocks[0]).not.toHaveProperty('depth');
      expect(indentBlock(root.blocks, 0, -1).blocks).toBe(root.blocks);
    }
  });

  it('leaves paragraphs untouched', () => {
    const blocks = [newBlock('paragraph', 'plain')];
    expect(indentBlock(blocks, 0, 1).blocks).toBe(blocks);
  });
});

describe('backspaceAtStart', () => {
  it('turns a block back into text, then merges with the previous one', () => {
    const blocks = [newBlock('paragraph', 'ab'), newBlock('h2', 'cd')];
    const plain = backspaceAtStart(blocks, 1);
    expect(shape(plain.blocks)).toEqual([['paragraph', 'ab'], ['paragraph', 'cd']]);
    const merged = backspaceAtStart(plain.blocks, 1);
    expect(shape(merged.blocks)).toEqual([['paragraph', 'abcd']]);
    expect(merged).toMatchObject({ focus: 0, cursor: 2 });
  });

  it('removes a divider before the block', () => {
    const blocks = [newBlock('divider'), newBlock('paragraph', 'x')];
    expect(shape(backspaceAtStart(blocks, 1).blocks)).toEqual([['paragraph', 'x']]);
  });

  it('does nothing on the first paragraph', () => {
    const blocks = [newBlock('paragraph', 'x')];
    expect(backspaceAtStart(blocks, 0).blocks).toBe(blocks);
  });
});

describe('slash menu', () => {
  it('opens only for a lone /query', () => {
    expect(slashQuery('/')).toBe('');
    expect(slashQuery('/Tâche')).toBe('tache');
    expect(slashQuery('a /b')).toBeNull();
    expect(slashQuery('/a b')).toBeNull();
  });

  it('finds block types in French and English', () => {
    expect(slashMatches('tâ')).toEqual(['todo']);
    expect(slashMatches('quote')).toEqual(['quote']);
    expect(slashMatches('liste')).toEqual(['bullet', 'numbered']);
    expect(slashMatches('')).toHaveLength(11);
  });

  it('replaces the query with an empty block of the chosen type', () => {
    const edit = setType([newBlock('paragraph', '/ta')], 0, 'todo');
    expect(shape(edit.blocks)).toEqual([['todo', '', false]]);
  });
});

describe('inlineSpans', () => {
  it('styles inline Markdown and keeps the markers', () => {
    const text = 'a **b** *c* `d` ~~e~~ _f_';
    const spans = inlineSpans(text);
    expect(spans.map((s) => s.text).join('')).toBe(text);
    expect(spans.filter((s) => s.style && s.style !== 'mark').map((s) => [s.style, s.text])).toEqual([
      ['bold', 'b'],
      ['italic', 'c'],
      ['code', 'd'],
      ['strike', 'e'],
      ['italic', 'f'],
    ]);
  });

  it('leaves unclosed markers alone', () => {
    expect(inlineSpans('2 * 3 = 6, **open')).toEqual([{ text: '2 * 3 = 6, **open' }]);
  });

  it('styles [[links]] between notes', () => {
    const text = 'voir [[Chapitre 2]] puis **fin**';
    const spans = inlineSpans(text);
    expect(spans.map((s) => s.text).join('')).toBe(text);
    expect(spans.filter((s) => s.style === 'link').map((s) => s.text)).toEqual(['Chapitre 2']);
  });

  it('lists the notes a note links to, once each', () => {
    const blocks = [newBlock('paragraph', '[[A]] et [[B]]'), newBlock('bullet', '[[A]]'), newBlock('code', '[[C]]')];
    expect(noteLinks(blocks)).toEqual(['A', 'B']);
  });
});

describe('Markdown', () => {
  // The same file is read by the desktop app's tests (apps/desktop/src/rules.rs): both
  // implementations must give back exactly this text.
  it('round-trips the fixture shared with the desktop app', () => {
    const md = readFileSync(new URL('../fixtures/roundtrip.md', import.meta.url), 'utf8');
    expect(blocksToMarkdown(markdownToBlocks(md))).toBe(md);
    expect(markdownToBlocks(md).map((b) => b.type)).toEqual([
      'h1', 'paragraph', 'h2', 'bullet', 'bullet', 'numbered', 'numbered', 'todo', 'todo', 'quote', 'code', 'divider', 'drawing', 'image', 'h3',
    ]);
  });


  it('round-trips every block type', () => {
    const md = [
      '# Cours',
      'Du **gras** et du `code`.',
      '## Liste',
      '- a\n- b',
      '1. un\n2. deux',
      '- [ ] lire\n- [x] écrire',
      '> citation',
      '```\nlet x = 1;\n\nx += 1;\n```',
      '---',
      '### Fin',
    ].join('\n\n') + '\n';
    expect(blocksToMarkdown(markdownToBlocks(md))).toBe(md);
  });

  it('round-trips nested lists with two spaces and per-level numbering', () => {
    const md = '- a\n  - b\n\n1. parent\n  1. child\n    1. grandchild\n2. next\n\n- [ ] first\n  - [x] second\n';
    const blocks = markdownToBlocks(md);
    expect(blocks.map((block) => block.depth ?? 0)).toEqual([0, 1, 0, 1, 2, 0, 0, 1]);
    expect(blocksToMarkdown(blocks)).toBe(md);
    expect(markdownToBlocks('   - odd')).toMatchObject([{ type: 'bullet', text: 'odd', depth: 1 }]);
  });

  it('reads CRLF and ignores blank lines', () => {
    expect(shape(markdownToBlocks('a\r\n\r\n\r\nb'))).toEqual([['paragraph', 'a'], ['paragraph', 'b']]);
  });
});
