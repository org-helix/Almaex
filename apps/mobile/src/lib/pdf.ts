/**
 * A note as a PDF (as on the computer): the blocks as HTML on white, printed to a file by the
 * system and handed to the share sheet.
 */
import { inlineSpans, parseDrawing, type Block } from '@helix-study/shared';
import * as Print from 'expo-print';
import * as Sharing from 'expo-sharing';
import { loadImage } from '../components/NoteImage';
import { pathOf } from '../components/Drawing';
import { light } from './theme';

const escape = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

const tags = { bold: 'strong', italic: 'em', code: 'code', strike: 's', link: 'u' } as const;

/** Text with its **bold**, *italic*… as HTML, without the markers. */
function inline(text: string): string {
  return inlineSpans(text)
    .filter((s) => s.style !== 'mark')
    .map((s) => (s.style && s.style !== 'mark' ? `<${tags[s.style]}>${escape(s.text)}</${tags[s.style]}>` : escape(s.text)))
    .join('');
}

function drawingSvg(text: string): string {
  const d = parseDrawing(text);
  const k = 600 / 1000;
  const paths = d.strokes
    .map((s) => {
      const path = s.points.length === 2 ? `M${s.points[0]! * k} ${s.points[1]! * k} l0.1 0` : pathOf(s.points, k);
      return `<path d="${path}" stroke="${light.ink[s.color] ?? light.text}" stroke-width="${s.width * k}" stroke-linecap="round" stroke-linejoin="round" fill="none"/>`;
    })
    .join('');
  return `<svg width="600" height="${Math.round(600 * d.aspect)}" viewBox="0 0 600 ${Math.round(600 * d.aspect)}">${paths}</svg>`;
}

/** The whole note as an HTML page; images are fetched and put in it. */
export async function noteHtml(title: string, blocks: Block[], fetchRaw: Parameters<typeof loadImage>[0]): Promise<string> {
  const body: string[] = [];
  let list: 'ul' | 'ol' | null = null;
  for (const b of blocks) {
    const want = b.type === 'bullet' ? 'ul' : b.type === 'numbered' ? 'ol' : null;
    if (list !== want) {
      if (list) body.push(`</${list}>`);
      if (want) body.push(`<${want}>`);
      list = want;
    }
    switch (b.type) {
      case 'h1':
      case 'h2':
      case 'h3':
        body.push(`<${b.type}>${inline(b.text)}</${b.type}>`);
        break;
      case 'bullet':
      case 'numbered':
        body.push(`<li>${inline(b.text)}</li>`);
        break;
      case 'todo':
        body.push(`<p class="todo">${b.checked ? '☑' : '☐'} ${b.checked ? `<s>${inline(b.text)}</s>` : inline(b.text)}</p>`);
        break;
      case 'quote':
        body.push(`<blockquote>${inline(b.text)}</blockquote>`);
        break;
      case 'code':
        body.push(`<pre>${escape(b.text)}</pre>`);
        break;
      case 'divider':
        body.push('<hr/>');
        break;
      case 'drawing':
        body.push(`<div class="art">${drawingSvg(b.text)}</div>`);
        break;
      case 'image': {
        const shown = await loadImage(fetchRaw, b.text);
        if (shown !== 'failed') {
          const art = 'svg' in shown ? shown.svg : `<img src="${shown.uri}"/>`;
          const layout = b.imageLayout;
          if (layout) {
            const crop = layout.crop ?? { left: 0, top: 0, right: 1, bottom: 1 };
            const w = crop.right - crop.left;
            const h = crop.bottom - crop.top;
            const width = layout.width ? `${Number(layout.width)}px` : '100%';
            body.push(`<div class="crop" style="width:${width};aspect-ratio:${w / (h * shown.aspect)}"><div style="position:absolute;width:${100/w}%;height:${100/h}%;left:${-100*crop.left/w}%;top:${-100*crop.top/h}%">${art}</div></div>`);
          } else {
            body.push(`<div class="art">${art}</div>`);
          }
        }
        break;
      }
      default:
        body.push(b.text ? `<p>${inline(b.text)}</p>` : '<p>&nbsp;</p>');
    }
  }
  if (list) body.push(`</${list}>`);
  return `<!DOCTYPE html><html><head><meta charset="utf-8"/><style>
body{font-family:-apple-system,Roboto,sans-serif;color:#222;line-height:1.5;margin:40px;font-size:12pt}
h1{font-size:22pt}h2{font-size:17pt}h3{font-size:14pt}
blockquote{border-left:3px solid ${light.accent};margin:8px 0;padding-left:12px;font-style:italic}
pre{background:#f3f1ec;padding:10px;border-radius:6px;white-space:pre-wrap}
code{background:#f3f1ec;padding:0 3px}
.crop{position:relative;overflow:hidden;max-width:100%}.crop img,.crop svg{width:100%;height:100%}
.art img,.art svg{max-width:100%;height:auto}
.todo{margin:4px 0}
</style></head><body>${title ? `<h1>${escape(title)}</h1>` : ''}${body.join('\n')}</body></html>`;
}

/** Prints the note to a PDF and opens the share sheet with it. */
export async function shareNotePdf(title: string, blocks: Block[], fetchRaw: Parameters<typeof loadImage>[0]) {
  const html = await noteHtml(title, blocks, fetchRaw);
  const { uri } = await Print.printToFileAsync({ html });
  await Sharing.shareAsync(uri, { mimeType: 'application/pdf', UTI: 'com.adobe.pdf', dialogTitle: title });
}
