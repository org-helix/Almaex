//! A note, edited as Markdown: headings grow, **bold** and *italic* show as you type, list
//! markers and Markdown signs are dimmed, `- [ ]` boxes tick with a click or Ctrl+Enter.
//! Drawings split the note into segments: text, a drawing, text…
//! Saving turns the text back into the blocks the mobile app edits (rules.rs).

use crate::drawing;
use crate::i18n::tr;
use crate::model::Block;
use crate::rules;
use crate::theme::{self, pal};
use eframe::egui::{self, Color32, FontFamily, FontId, TextFormat, text::LayoutJob, vec2};

pub enum Segment {
    Text(String),
    /// The drawing's JSON, as stored in its block.
    Drawing(String),
}

/// Text and drawings, from the note's blocks.
pub fn segments(blocks: &[Block]) -> Vec<Segment> {
    let mut out = Vec::new();
    let mut run: Vec<Block> = Vec::new();
    let flush = |run: &mut Vec<Block>, out: &mut Vec<Segment>| {
        let md = if run.is_empty() {
            String::new()
        } else {
            rules::blocks_to_markdown(run)
        };
        out.push(Segment::Text(md.trim_end_matches('\n').to_owned()));
        run.clear();
    };
    for b in blocks {
        if b.kind == "drawing" {
            flush(&mut run, &mut out);
            out.push(Segment::Drawing(b.text.clone()));
        } else {
            run.push(b.clone());
        }
    }
    flush(&mut run, &mut out);
    out
}

/// The note's blocks, from its segments.
pub fn blocks(segments: &[Segment]) -> Vec<Block> {
    segments
        .iter()
        .flat_map(|s| match s {
            Segment::Text(t) => rules::markdown_to_blocks(t),
            Segment::Drawing(json) => vec![rules::block("drawing", json)],
        })
        .collect()
}

/// Draws the segments; true when something changed.
pub fn show(
    ui: &mut egui::Ui,
    segments: &mut Vec<Segment>,
    canvas: &mut Option<drawing::Canvas>,
) -> bool {
    apply_focus(ui);
    let mut changed = false;
    let mut remove = None;
    let mut add_drawing_after = None;
    // A note without drawings gets room to write; text around drawings takes what it needs.
    let rows = if segments.len() == 1 { 12 } else { 1 };
    for (i, segment) in segments.iter_mut().enumerate() {
        match segment {
            Segment::Text(text) => {
                let mut layouter = |ui: &egui::Ui, buf: &dyn egui::TextBuffer, wrap: f32| {
                    let mut job = format_markdown(buf.as_str());
                    job.wrap.max_width = wrap;
                    ui.fonts_mut(|f| f.layout_job(job))
                };
                let output = egui::TextEdit::multiline(text)
                    .id_salt(("segment", i))
                    .frame(egui::Frame::NONE)
                    .desired_width(f32::INFINITY)
                    .desired_rows(rows)
                    .hint_text(tr("Écrivez ici, en Markdown…", "Write here, in Markdown…"))
                    .layouter(&mut layouter)
                    .show(ui);
                changed |= output.response.changed();
                // A click on a box's brackets, or Ctrl+Enter on its line, ticks it.
                let cursor = output.cursor_range.map(|r| r.primary.index.0);
                let ctrl_enter = output.response.has_focus()
                    && ui.input(|i| i.modifiers.command && i.key_pressed(egui::Key::Enter));
                if let Some(at) = cursor
                    && (ctrl_enter || (output.response.clicked() && on_box(text, at)))
                    && toggle_box(text, at, ctrl_enter)
                {
                    changed = true;
                }
                output.response.context_menu(|ui| {
                    if ui
                        .button(tr("Insérer un dessin ici", "Insert a drawing here"))
                        .clicked()
                    {
                        add_drawing_after = Some(i);
                        ui.close();
                    }
                });
            }
            Segment::Drawing(json) => {
                let d = drawing::parse(json);
                let resp = drawing::preview(ui, &d);
                if resp.clicked() {
                    *canvas = Some(drawing::Canvas::open(i, d));
                }
                resp.context_menu(|ui| {
                    if ui
                        .button(tr("Supprimer le dessin", "Delete the drawing"))
                        .clicked()
                    {
                        remove = Some(i);
                        ui.close();
                    }
                });
            }
        }
    }
    // The empty space under the note writes at the end of its last text, like a page.
    let rest = (ui.clip_rect().bottom() - ui.cursor().top()).max(80.0);
    let (_, below) = ui.allocate_exact_size(vec2(ui.available_width(), rest), egui::Sense::click());
    if below.clicked()
        && let Some((i, Segment::Text(text))) = segments
            .iter()
            .enumerate()
            .rfind(|(_, s)| matches!(s, Segment::Text(_)))
    {
        focus(ui, i, text.chars().count());
    }
    if let Some(i) = remove {
        segments.remove(i);
        merge_texts(segments);
        changed = true;
    }
    if let Some(i) = add_drawing_after {
        let d = drawing::Drawing::default();
        segments.insert(
            i + 1,
            Segment::Drawing(serde_json::to_string(&d).unwrap_or_default()),
        );
        segments.insert(i + 2, Segment::Text(String::new()));
        *canvas = Some(drawing::Canvas::open(i + 1, d));
        changed = true;
    }
    changed
}

/// Puts the caret in text segment `i` at char `at`, on the next frame: a click elsewhere
/// first takes the focus away during this one.
pub fn focus(ui: &egui::Ui, i: usize, at: usize) {
    let frame = ui.ctx().cumulative_frame_nr();
    ui.data_mut(|d| d.insert_temp(egui::Id::unique("editor-focus"), (i, at, frame)));
    ui.ctx().request_repaint();
}

fn apply_focus(ui: &egui::Ui) {
    let key = egui::Id::unique("editor-focus");
    let Some((i, at, frame)) = ui.data(|d| d.get_temp::<(usize, usize, u64)>(key)) else {
        return;
    };
    // Not in the frame it was asked: that frame's keys (Enter in the title) aren't for the text.
    if frame == ui.ctx().cumulative_frame_nr() {
        return;
    }
    ui.data_mut(|d| d.remove::<(usize, usize, u64)>(key));
    let id = ui.make_persistent_id(egui::IdSalt::new(("segment", i)));
    let mut state = egui::text_edit::TextEditState::load(ui.ctx(), id).unwrap_or_default();
    let at = egui::text::CCursor::new(at);
    state
        .cursor
        .set_char_range(Some(egui::text::CCursorRange::one(at)));
    state.store(ui.ctx(), id);
    ui.memory_mut(|m| m.request_focus(id));
}

/// Two text segments in a row (after a drawing is deleted) become one.
fn merge_texts(segments: &mut Vec<Segment>) {
    let mut i = 1;
    while i < segments.len() {
        if let (Segment::Text(_), Segment::Text(b)) = (&segments[i - 1], &segments[i]) {
            let b = b.clone();
            if let Segment::Text(a) = &mut segments[i - 1] {
                if !a.is_empty() && !b.is_empty() {
                    a.push_str("\n\n");
                }
                a.push_str(&b);
            }
            segments.remove(i);
        } else {
            i += 1;
        }
    }
}

/// The line around char index `at`: its start and end, in chars.
fn line_at(text: &str, at: usize) -> (usize, usize) {
    let chars: Vec<char> = text.chars().collect();
    let at = at.min(chars.len());
    let start = chars[..at]
        .iter()
        .rposition(|&c| c == '\n')
        .map_or(0, |p| p + 1);
    let end = chars[at..]
        .iter()
        .position(|&c| c == '\n')
        .map_or(chars.len(), |p| at + p);
    (start, end)
}

const BOXES: [&str; 3] = ["- [ ] ", "- [x] ", "- [X] "];

/// True when `at` is on the `[ ]` of a task line.
fn on_box(text: &str, at: usize) -> bool {
    let (start, end) = line_at(text, at);
    let line: String = text.chars().skip(start).take(end - start).collect();
    let indent = line.chars().take_while(|c| *c == ' ').count();
    BOXES.iter().any(|b| line[indent..].starts_with(b))
        && (start + indent + 1..=start + indent + 5).contains(&at)
}

/// Ticks or unticks the box on the line of `at`; with `make`, a plain line becomes a task.
fn toggle_box(text: &mut String, at: usize, make: bool) -> bool {
    let (start, end) = line_at(text, at);
    let chars: Vec<char> = text.chars().collect();
    let line: String = chars[start..end].iter().collect();
    let indent = line.chars().take_while(|c| *c == ' ').count();
    let body = &line[indent..];
    let new = if let Some(rest) = body.strip_prefix("- [ ] ") {
        format!("- [x] {rest}")
    } else if let Some(rest) = body
        .strip_prefix("- [x] ")
        .or_else(|| body.strip_prefix("- [X] "))
    {
        format!("- [ ] {rest}")
    } else if make {
        format!("- [ ] {}", body.strip_prefix("- ").unwrap_or(body))
    } else {
        return false;
    };
    let new_line = format!("{}{new}", " ".repeat(indent));
    *text = chars[..start].iter().collect::<String>()
        + &new_line
        + &chars[end..].iter().collect::<String>();
    true
}

// ── Live formatting ─────────────────────────────────────────────────────────

/// The text as styled runs: every character stays, so the editor's cursor maps 1:1.
pub fn format_markdown(text: &str) -> LayoutJob {
    let c = pal();
    let mut job = LayoutJob::default();
    let body = FontId::new(15.0, FontFamily::Proportional);
    let mono = FontId::new(13.5, FontFamily::Monospace);
    let plain = |font: FontId, color: Color32| TextFormat {
        font_id: font,
        color,
        ..Default::default()
    };
    let mut in_code = false;
    let lines: Vec<&str> = text.split('\n').collect();
    for (n, line) in lines.iter().enumerate() {
        let newline = if n + 1 < lines.len() { "\n" } else { "" };
        let trimmed = line.trim_start();
        if trimmed.starts_with("```") {
            in_code = !in_code;
            job.append(
                &format!("{line}{newline}"),
                0.0,
                plain(mono.clone(), c.muted),
            );
            continue;
        }
        if in_code {
            job.append(
                &format!("{line}{newline}"),
                0.0,
                TextFormat {
                    background: c.fill,
                    ..plain(mono.clone(), c.body)
                },
            );
            continue;
        }
        // Block prefix: dimmed, and the size of the line it starts.
        let (prefix, size, family, color) = if let Some(level) = ["### ", "## ", "# "]
            .iter()
            .position(|p| line.starts_with(p))
        {
            let size = [18.0, 22.0, 28.0][level];
            (
                ["### ", "## ", "# "][level].len(),
                size,
                theme::display(),
                c.text,
            )
        } else if let Some(p) = ["- [ ] ", "- [x] ", "- [X] ", "- ", "* ", "+ ", "> "]
            .iter()
            .find(|p| trimmed.starts_with(*p))
        {
            (
                line.len() - trimmed.len() + p.len(),
                15.0,
                FontFamily::Proportional,
                c.body,
            )
        } else {
            let digits = trimmed.bytes().take_while(u8::is_ascii_digit).count();
            let numbered = digits > 0
                && (trimmed[digits..].starts_with(". ") || trimmed[digits..].starts_with(") "));
            (
                if numbered {
                    line.len() - trimmed.len() + digits + 2
                } else {
                    0
                },
                15.0,
                FontFamily::Proportional,
                c.body,
            )
        };
        let font = FontId::new(size, family.clone());
        let done = trimmed.starts_with("- [x] ") || trimmed.starts_with("- [X] ");
        let marker_color = if trimmed.starts_with("- [") {
            c.accent
        } else {
            c.muted
        };
        job.append(&line[..prefix], 0.0, plain(font.clone(), marker_color));
        let quote = trimmed.starts_with("> ");
        for (span, style) in inline_spans(&line[prefix..]) {
            let mut format = plain(font.clone(), if done { c.muted } else { color });
            if quote {
                format.italics = true;
            }
            if done {
                format.strikethrough = egui::Stroke::new(1.0, c.muted);
            }
            match style {
                Inline::Plain => {}
                Inline::Mark => format.color = c.muted,
                Inline::Bold => {
                    format.font_id = FontId::new(
                        size,
                        if family == theme::display() {
                            family.clone()
                        } else {
                            theme::semibold()
                        },
                    )
                }
                Inline::Italic => format.italics = true,
                Inline::Code => {
                    format.font_id = FontId::new(size * 0.9, FontFamily::Monospace);
                    format.background = c.fill;
                }
                Inline::Strike => format.strikethrough = egui::Stroke::new(1.0, color),
            }
            job.append(span, 0.0, format);
        }
        job.append(newline, 0.0, plain(body.clone(), c.body));
    }
    job
}

#[derive(Clone, Copy, Debug, PartialEq)]
pub enum Inline {
    Plain,
    Mark,
    Bold,
    Italic,
    Code,
    Strike,
}

/// `inlineSpans` of the shared package: **bold**, *italic* / _italic_, `code`, ~~strike~~,
/// with the markers kept as their own spans so the spans join back to the text.
pub fn inline_spans(text: &str) -> Vec<(&str, Inline)> {
    let mut out = Vec::new();
    let mut plain_from = 0;
    let mut i = 0;
    let bytes = text.as_bytes();
    while i < bytes.len() {
        let rest = &text[i..];
        let found = [
            ("**", Inline::Bold),
            ("~~", Inline::Strike),
            ("`", Inline::Code),
            ("*", Inline::Italic),
            ("_", Inline::Italic),
        ]
        .into_iter()
        .find_map(|(m, style)| {
            let inner = rest.strip_prefix(m)?;
            let close = inner.find(m)?;
            let content = &inner[..close];
            let ok = !content.is_empty()
                && match style {
                    Inline::Italic => {
                        !content.starts_with(char::is_whitespace) && !content.contains(['*', '_'])
                    }
                    Inline::Bold => !content.contains('*'),
                    Inline::Strike => !content.contains('~'),
                    Inline::Code => !content.contains('`'),
                    _ => true,
                };
            ok.then_some((m.len(), close, style))
        });
        match found {
            Some((m, len, style)) => {
                if i > plain_from {
                    out.push((&text[plain_from..i], Inline::Plain));
                }
                out.push((&text[i..i + m], Inline::Mark));
                out.push((&text[i + m..i + m + len], style));
                out.push((&text[i + m + len..i + 2 * m + len], Inline::Mark));
                i += 2 * m + len;
                plain_from = i;
            }
            None => i += rest.chars().next().map_or(1, char::len_utf8),
        }
    }
    if plain_from < text.len() {
        out.push((&text[plain_from..], Inline::Plain));
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn spans_join_back_to_the_text() {
        let text = "a **b** *c* `d` ~~e~~ _f_ 2 * 3, **open";
        let spans = inline_spans(text);
        assert_eq!(spans.iter().map(|(s, _)| *s).collect::<String>(), text);
        let styled: Vec<_> = spans
            .iter()
            .filter(|(_, s)| !matches!(s, Inline::Plain | Inline::Mark))
            .collect();
        assert_eq!(
            styled,
            [
                &("b", Inline::Bold),
                &("c", Inline::Italic),
                &("d", Inline::Code),
                &("e", Inline::Strike),
                &("f", Inline::Italic)
            ]
        );
    }

    #[test]
    fn formatting_keeps_every_character() {
        let text = "# Titre\n- [ ] **à faire**\n```\ncode\n```\n> cité";
        assert_eq!(format_markdown(text).text, text);
    }

    #[test]
    fn ticks_boxes() {
        let mut t = "a\n- [ ] lire\nb".to_owned();
        assert!(on_box(&t, 4));
        assert!(toggle_box(&mut t, 4, false));
        assert_eq!(t, "a\n- [x] lire\nb");
        assert!(toggle_box(&mut t, 0, true));
        assert_eq!(t, "- [ ] a\n- [x] lire\nb");
        // The plain line "b" (from char 19) is not a task.
        assert!(!toggle_box(&mut t, 19, false));
    }

    #[test]
    fn keeps_drawings_between_text() {
        let blocks = rules::markdown_to_blocks(
            "# A\n\n```helix-drawing\n{\"aspect\":1,\"strokes\":[]}\n```\n\nfin",
        );
        let segs = segments(&blocks);
        assert!(
            matches!(&segs[..], [Segment::Text(a), Segment::Drawing(_), Segment::Text(b)] if a == "# A" && b == "fin")
        );
        assert_eq!(
            self::blocks(&segs)
                .iter()
                .map(|b| b.kind.as_str())
                .collect::<Vec<_>>(),
            ["h1", "drawing", "paragraph"]
        );
    }
}

/// Against a running server: `HELIX_SERVER=… HELIX_TOKEN=… HELIX_NOTE=… cargo test -- --ignored`.
/// The note goes through the editor and back, is saved, and reads back the same.
#[cfg(test)]
mod server {
    use super::*;
    use crate::api::Client;
    use crate::model::Note;

    #[test]
    #[ignore = "needs a server"]
    fn saves_a_note_unchanged() {
        let var = |k| std::env::var(k).expect(k);
        let client = Client::new(&var("HELIX_SERVER"), Some(var("HELIX_TOKEN")));
        let path = format!("/api/notes/{}", var("HELIX_NOTE"));
        let before: Note = client.get(&path).unwrap();
        let blocks = blocks(&segments(&before.blocks));
        let _: Note = client
            .patch(
                &path,
                &serde_json::json!({ "title": before.title, "blocks": blocks }),
            )
            .unwrap();
        let after: Note = client.get(&path).unwrap();
        assert_eq!(
            rules::blocks_to_markdown(&after.blocks),
            rules::blocks_to_markdown(&before.blocks)
        );
    }
}
