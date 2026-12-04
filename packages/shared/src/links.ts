/** Writing a [[link]]: what is being typed, the titles to offer for it, and the completed text. */

/** The [[link]] being written before `cursor` on its line: where its title starts and what is typed so far. */
export function linkQuery(text: string, cursor: number): { from: number; typed: string } | null {
  const lineStart = text.lastIndexOf('\n', cursor - 1) + 1;
  const before = text.slice(lineStart, cursor);
  const open = before.lastIndexOf('[[');
  if (open < 0) return null;
  const typed = before.slice(open + 2);
  return /[[\]]/.test(typed) || typed.length > 100 ? null : { from: lineStart + open + 2, typed };
}

/** Titles for what is typed, best first: starting with it, holding it, then holding its letters in order. */
export function suggestTitles(titles: string[], typed: string, max = 8): string[] {
  const q = typed.trim().toLowerCase();
  const rank = (title: string) => {
    const low = title.toLowerCase();
    if (low.startsWith(q)) return 0;
    if (low.includes(q)) return 1;
    let at = 0;
    for (const c of q) {
      at = low.indexOf(c, at) + 1;
      if (at === 0) return -1;
    }
    return 2;
  };
  const seen = new Set<string>();
  return titles
    .filter((t) => t.trim())
    .map((t) => ({ t, r: rank(t) }))
    .filter(({ r }) => r >= 0)
    .sort((a, b) => a.r - b.r || a.t.length - b.t.length)
    .filter(({ t }) => !seen.has(t.toLowerCase()) && seen.add(t.toLowerCase()))
    .slice(0, max)
    .map(({ t }) => t);
}

/** `title` in place of what was typed from `from` to `cursor`, the link closed: the text and the cursor after it. */
export function completeLink(text: string, from: number, cursor: number, title: string): { text: string; cursor: number } {
  const closed = text.startsWith(']]', cursor);
  return { text: text.slice(0, from) + title + (closed ? '' : ']]') + text.slice(cursor), cursor: from + title.length + 2 };
}
