/**
 * Notes are a list of blocks, one per line of Markdown. Inline formatting (**bold**,
 * *italic*, `code`, ~~strike~~) stays as Markdown inside the text, so a note converts to
 * and from Markdown without loss. Every editing rule lives here, as pure functions, so
 * the mobile editor and a future desktop client behave the same and are tested once.
 */

export const blockTypes = [
  'paragraph',
  'h1',
  'h2',
  'h3',
  'bullet',
  'numbered',
  'todo',
  'quote',
  'code',
  'divider',
  'drawing',
  'image',
] as const;
export type BlockType = (typeof blockTypes)[number];

export interface ImageCrop {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

export interface ImageLayout {
  /** Width in logical pixels, clamped to the available space when rendered. */
  width?: number;
  /** Normalized edges of the visible rectangle in the original image. */
  crop?: ImageCrop;
}

export interface Block {
  id: string;
  type: BlockType;
  text: string;
  checked?: boolean;
  /** Nesting level for list items; two spaces per level in Markdown. */
  depth?: number;
  imageLayout?: ImageLayout;
}

/** After an edit: the new blocks, the block to focus and where to put the cursor in it. */
export interface Edit {
  blocks: Block[];
  focus: number;
  cursor?: number;
}

let counter = 0;
/** Ids only need to be unique within a note (React keys, focus). */
export const newId = () => `${Date.now().toString(36)}${(counter++).toString(36)}`;

export const newBlock = (type: BlockType = 'paragraph', text = ''): Block => {
  if (type === 'todo') return { id: newId(), type, text, checked: false };
  if (type === 'drawing') return { id: newId(), type, text: text || JSON.stringify(emptyDrawing) };
  return { id: newId(), type, text };
};

// ── Drawings ─────────────────────────────────────────────────────────────────

/** Ink colours by role, so a drawing reads on the dark and the light theme. */
export const inkColors = ['text', 'accent', 'blush', 'green', 'blue'] as const;
export type InkColor = (typeof inkColors)[number];

export interface Stroke {
  color: InkColor;
  width: number;
  /** x0, y0, x1, y1… in thousandths of the drawing's width, so it scales to any screen. */
  points: number[];
}

/** A drawing block keeps this, as JSON, in its text. */
export interface Drawing {
  /** Height over width. */
  aspect: number;
  strokes: Stroke[];
}

export const emptyDrawing: Drawing = { aspect: 0.6, strokes: [] };

export function parseDrawing(text: string): Drawing {
  try {
    const d = JSON.parse(text) as Drawing;
    if (typeof d.aspect === 'number' && Array.isArray(d.strokes)) return d;
  } catch {
    // Not a drawing: show an empty one rather than fail.
  }
  return emptyDrawing;
}

const lists: BlockType[] = ['bullet', 'numbered', 'todo'];
export const maxBlockDepth = 100;

/** Tab / Shift+Tab nests a list item, leaving every other block untouched. */
export function indentBlock(blocks: Block[], index: number, delta: 1 | -1): Edit {
  const block = blocks[index]!;
  const depth = block.depth ?? 0;
  if (!lists.includes(block.type) || (delta === -1 && depth === 0) || (delta === 1 && depth === maxBlockDepth)) {
    return { blocks, focus: index };
  }
  const nextDepth = depth + delta;
  const next = blocks.slice();
  const changed = { ...block };
  if (nextDepth === 0) delete changed.depth;
  else changed.depth = nextDepth;
  next[index] = changed;
  return { blocks: next, focus: index };
}

/** Typed at the start of a paragraph, these turn it into another kind of block. */
const shortcuts: [RegExp, BlockType][] = [
  [/^### /, 'h3'],
  [/^## /, 'h2'],
  [/^# /, 'h1'],
  [/^\[[ xX]?\] /, 'todo'],
  [/^[-*+] /, 'bullet'],
  [/^\d+[.)] /, 'numbered'],
  [/^> /, 'quote'],
  [/^```$/, 'code'],
  [/^(---|\*\*\*)$/, 'divider'],
];

export function applyShortcut(block: Block): Block {
  if (block.type !== 'paragraph') return block;
  for (const [pattern, type] of shortcuts) {
    const match = pattern.exec(block.text);
    if (!match) continue;
    const text = block.text.slice(match[0].length);
    if (type === 'todo') return { id: block.id, type, text, checked: /x/i.test(match[0]) };
    return { id: block.id, type, text };
  }
  return block;
}

/** The block Enter creates after `block`: lists continue, everything else is a paragraph. */
const continueBlock = (block: Block, text: string): Block => {
  const continued = newBlock(lists.includes(block.type) ? block.type : 'paragraph', text);
  if (lists.includes(block.type) && block.depth) continued.depth = block.depth;
  return continued;
};

/**
 * The text of block `index` changed to `text`. Handles the Markdown shortcuts, Enter
 * (a line break splits the block) and pasted Markdown (several lines become blocks).
 */
export function editText(blocks: Block[], index: number, text: string): Edit {
  const block = blocks[index]!;
  const next = blocks.slice();

  if (block.type === 'code') {
    // Typing ``` on a new line closes the code block, as in Markdown.
    if (text.endsWith('\n```')) {
      next[index] = { ...block, text: text.slice(0, -4) };
      next.splice(index + 1, 0, newBlock());
      return { blocks: next, focus: index + 1, cursor: 0 };
    }
    next[index] = { ...block, text };
    return { blocks: next, focus: index };
  }

  const nl = text.indexOf('\n');
  if (nl < 0) {
    const changed = applyShortcut({ ...block, text });
    next[index] = changed;
    if (changed.type === 'divider') {
      next.splice(index + 1, 0, newBlock());
      return { blocks: next, focus: index + 1, cursor: 0 };
    }
    return { blocks: next, focus: index, cursor: changed.type === block.type ? undefined : 0 };
  }

  const head = text.slice(0, nl);
  const rest = text.slice(nl + 1);
  // Enter on an empty list item leaves the list, as in Notion.
  if (head === '' && rest === '' && lists.includes(block.type)) {
    next[index] = { id: block.id, type: 'paragraph', text: '' };
    return { blocks: next, focus: index, cursor: 0 };
  }
  next[index] = applyShortcut({ ...block, text: head });
  const added = rest.includes('\n') ? markdownToBlocks(rest) : [continueBlock(next[index]!, rest)];
  if (added.length === 0) added.push(continueBlock(next[index]!, ''));
  next.splice(index + 1, 0, ...added);
  const last = added.length === 1 && !rest.includes('\n') ? 0 : added[added.length - 1]!.text.length;
  return { blocks: next, focus: index + added.length, cursor: last };
}

/** Backspace with the cursor at the very start of block `index`. */
export function backspaceAtStart(blocks: Block[], index: number): Edit {
  const block = blocks[index]!;
  const next = blocks.slice();
  // A heading, list item or quote first goes back to plain text, as in Notion.
  if (block.type !== 'paragraph') {
    next[index] = { id: block.id, type: 'paragraph', text: block.text };
    return { blocks: next, focus: index, cursor: 0 };
  }
  if (index === 0) return { blocks, focus: 0, cursor: 0 };
  const prev = blocks[index - 1]!;
  if (prev.type === 'divider') {
    next.splice(index - 1, 1);
    return { blocks: next, focus: index - 1, cursor: 0 };
  }
  // A drawing is never merged into, nor deleted by Backspace: it is deleted on purpose.
  if (prev.type === 'drawing' || prev.type === 'image') return { blocks, focus: index, cursor: 0 };
  next.splice(index - 1, 2, { ...prev, text: prev.text + block.text });
  return { blocks: next, focus: index - 1, cursor: prev.text.length };
}

/** Changes the type of block `index` (from the `/` menu); the typed `/query` is removed. */
export function setType(blocks: Block[], index: number, type: BlockType): Edit {
  const next = blocks.slice();
  const previous = blocks[index]!;
  next[index] = { ...newBlock(type), id: previous.id };
  if (lists.includes(previous.type) && lists.includes(type) && previous.depth) next[index]!.depth = previous.depth;
  // Something to type in after a block that has no text of its own.
  if (type === 'divider' || type === 'drawing') {
    next.splice(index + 1, 0, newBlock());
    return { blocks: next, focus: index + 1, cursor: 0 };
  }
  return { blocks: next, focus: index, cursor: 0 };
}

export function toggleChecked(blocks: Block[], index: number): Block[] {
  const next = blocks.slice();
  const block = next[index]!;
  next[index] = { ...block, checked: !block.checked };
  return next;
}

export function removeBlock(blocks: Block[], index: number): Block[] {
  const next = blocks.filter((_, i) => i !== index);
  return next.length ? next : [newBlock()];
}

// ── The `/` menu ─────────────────────────────────────────────────────────────

/** The query of a block whose whole text is `/something`, or null when no menu is open. */
export function slashQuery(text: string): string | null {
  const match = /^\/([^\s/]*)$/.exec(text);
  return match ? fold(match[1]!) : null;
}

/** Words that find each block type in the `/` menu, in French and English. */
export const slashKeywords: Record<BlockType, string[]> = {
  paragraph: ['texte', 'text', 'paragraphe', 'paragraph'],
  h1: ['titre1', 'h1', 'heading1', 'titre'],
  h2: ['titre2', 'h2', 'heading2', 'soustitre'],
  h3: ['titre3', 'h3', 'heading3'],
  bullet: ['liste', 'puces', 'bullet', 'list'],
  numbered: ['numerotee', 'numbered', 'liste', 'list'],
  todo: ['tache', 'todo', 'case', 'checkbox', 'task'],
  quote: ['citation', 'quote'],
  code: ['code'],
  divider: ['separateur', 'divider', 'ligne', 'line'],
  drawing: ['dessin', 'drawing', 'croquis', 'sketch', 'schema'],
  // Images come from a file, not from the `/` menu.
  image: [],
};

const fold = (s: string) =>
  s
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase();

export function slashMatches(query: string): BlockType[] {
  const q = fold(query);
  return blockTypes.filter((type) => slashKeywords[type].some((k) => k.startsWith(q)));
}

// ── Inline formatting ────────────────────────────────────────────────────────

export type InlineStyle = 'bold' | 'italic' | 'code' | 'strike' | 'link' | 'mark';
export interface Span {
  text: string;
  style?: InlineStyle;
}

const inline = /(\*\*)([^*]+)\*\*|(~~)([^~]+)~~|(`)([^`]+)`|(\*|_)([^*_\s][^*_]*)\7|(\[\[)([^\[\]]+)\]\]/g;
const inlineStyle: Record<string, InlineStyle> = { '**': 'bold', '~~': 'strike', '`': 'code', '*': 'italic', _: 'italic', '[[': 'link' };

/**
 * Splits text into styled spans for display while editing. The markers stay, as `mark`
 * spans, so the spans always join back to exactly `text` (what the text field holds).
 */
export function inlineSpans(text: string): Span[] {
  const spans: Span[] = [];
  let last = 0;
  for (const m of text.matchAll(inline)) {
    const marker = m[1] ?? m[3] ?? m[5] ?? m[7] ?? m[9]!;
    const inner = m[2] ?? m[4] ?? m[6] ?? m[8] ?? m[10]!;
    const close = marker === '[[' ? ']]' : marker;
    if (m.index > last) spans.push({ text: text.slice(last, m.index) });
    spans.push({ text: marker, style: 'mark' }, { text: inner, style: inlineStyle[marker] }, { text: close, style: 'mark' });
    last = m.index + m[0].length;
  }
  if (last < text.length) spans.push({ text: text.slice(last) });
  return spans;
}

/** The titles a note links to with [[Title]], once each, in order. */
export function noteLinks(blocks: Block[]): string[] {
  const titles = blocks
    .filter((b) => b.type !== 'code' && b.type !== 'drawing' && b.type !== 'image')
    .flatMap((b) => inlineSpans(b.text).filter((s) => s.style === 'link').map((s) => s.text.trim()))
    .filter(Boolean);
  return [...new Set(titles)];
}

/** The start of a note's text, without Markdown, for cards and lists. Drawings and code are left out. */
export function notePreview(blocks: Block[], max = 160): string {
  const text = blocks
    .filter((b) => b.type !== 'drawing' && b.type !== 'image' && b.type !== 'divider' && b.type !== 'code')
    .map((b) => inlineSpans(b.text).filter((s) => s.style !== 'mark').map((s) => s.text).join(''))
    .join(' ')
    .replace(/\s+/g, ' ')
    .trim();
  return text.length > max ? `${text.slice(0, max - 1).trimEnd()}…` : text;
}

// ── Markdown ─────────────────────────────────────────────────────────────────

const prefix: Record<BlockType, string> = {
  paragraph: '',
  h1: '# ',
  h2: '## ',
  h3: '### ',
  bullet: '- ',
  numbered: '',
  todo: '',
  quote: '> ',
  code: '',
  divider: '',
  drawing: '',
  image: '',
};

/** Numbers each nested list independently, and restarts after another kind of block. */
export function blockNumbers(blocks: Block[]): number[] {
  const counters: number[] = [];
  return blocks.map((block) => {
    if (block.type !== 'numbered') {
      counters.length = 0;
      return 1;
    }
    const depth = Math.min(maxBlockDepth, block.depth ?? 0);
    counters[depth] = (counters[depth] ?? 0) + 1;
    counters.length = depth + 1;
    return counters[depth]!;
  });
}

export function blocksToMarkdown(blocks: Block[]): string {
  let out = '';
  const numbers = blockNumbers(blocks);
  blocks.forEach((block, i) => {
    const prev = blocks[i - 1];
    // List items of one list sit on consecutive lines; everything else is a paragraph.
    if (i > 0) out += prev?.type === block.type && lists.includes(block.type) ? '\n' : '\n\n';
    if (lists.includes(block.type)) out += '  '.repeat(Math.min(maxBlockDepth, block.depth ?? 0));
    if (block.type === 'code') out += '```\n' + block.text + '\n```';
    else if (block.type === 'drawing') out += '```helix-drawing\n' + block.text + '\n```';
    else if (block.type === 'divider') out += '---';
    else if (block.type === 'image') out += `![](attachment:${block.text})`;
    else if (block.type === 'numbered') out += `${numbers[i]}. ${block.text}`;
    else if (block.type === 'todo') out += `- [${block.checked ? 'x' : ' '}] ${block.text}`;
    else out += prefix[block.type] + block.text;
  });
  return out + '\n';
}

/** One block per line of Markdown; blank lines are dropped (outside code). */
export function markdownToBlocks(markdown: string): Block[] {
  const blocks: Block[] = [];
  const lines = markdown.replace(/\r\n?/g, '\n').split('\n');
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]!;
    if (line.trimStart().startsWith('```')) {
      const drawing = line.trim() === '```helix-drawing';
      const code: string[] = [];
      while (++i < lines.length && !lines[i]!.trimStart().startsWith('```')) code.push(lines[i]!);
      blocks.push(newBlock(drawing ? 'drawing' : 'code', code.join('\n')));
      continue;
    }
    if (line.trim() === '') continue;
    const image = /^!\[\]\(attachment:([0-9a-f-]+)\)$/.exec(line.trim());
    if (image) {
      blocks.push(newBlock('image', image[1]!));
      continue;
    }
    // Two spaces per nesting level; odd indentation is rounded down on import.
    const spaces = /^ */.exec(line)![0].length;
    const depth = Math.min(maxBlockDepth, Math.floor(spaces / 2));
    // GitHub task lists: "- [ ] task".
    const task = /^\s*[-*+] \[([ xX])\] (.*)$/.exec(line);
    if (task) {
      blocks.push({ ...newBlock('todo', task[2]!), checked: task[1] !== ' ', ...(depth ? { depth } : {}) });
      continue;
    }
    const block = applyShortcut(newBlock('paragraph', line.trim()));
    if (depth && lists.includes(block.type)) block.depth = depth;
    blocks.push(block);
  }
  return blocks;
}
