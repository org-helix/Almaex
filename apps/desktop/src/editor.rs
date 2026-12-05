//! A note, edited as Markdown: headings grow, **bold** and _italic_ show as styled text, and
//! their Markdown signs show only on the line being edited (dimmed there). List markers stay,
//! dimmed; `- [ ]` boxes tick with a click or Ctrl+Enter. Ctrl+B, I, E, K, Shift+S and 0–3
//! format the selection or the line (also in the right-click menu).
//! Code blocks, drawings and images split the note into independently editable segments.
//! Saving turns the text back into the blocks the mobile app edits (rules.rs).

use crate::api::Client;
use crate::app::NoteFont;
use crate::drawing;
use crate::i18n::tr;
use crate::media;
use crate::model::{Block, ImageLayout};
use crate::rules;
use crate::theme::{self, pal};
use eframe::egui::{self, Color32, FontFamily, FontId, TextFormat, text::LayoutJob, vec2};
use lucide_icons::Icon;

#[derive(PartialEq)]
pub enum Segment {
    Text(String),
    Code(String),
    /// The drawing's JSON, as stored in its block.
    Drawing(String),
    /// The image's attachment id.
    Image(String, ImageLayout),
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
        if b.kind == "code" {
            flush(&mut run, &mut out);
            out.push(Segment::Code(b.text.clone()));
        } else if b.kind == "drawing" {
            flush(&mut run, &mut out);
            out.push(Segment::Drawing(b.text.clone()));
        } else if b.kind == "image" {
            flush(&mut run, &mut out);
            out.push(Segment::Image(
                b.text.clone(),
                b.image_layout.unwrap_or_default(),
            ));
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
            Segment::Code(code) => vec![rules::block("code", code)],
            Segment::Drawing(json) => vec![rules::block("drawing", json)],
            Segment::Image(id, layout) => {
                let mut block = rules::block("image", id);
                block.image_layout = (*layout != ImageLayout::default()).then_some(*layout);
                vec![block]
            }
        })
        .collect()
}

/// Split typed or pasted Markdown without reformatting the surrounding draft.
fn split_code_fences(text: &str, caret: Option<usize>) -> Option<(Vec<Segment>, usize, usize)> {
    let lines: Vec<_> = text.split('\n').collect();
    let mut segments = Vec::new();
    let mut start = 0;
    let mut line = 0;
    while line < lines.len() {
        let fence = lines[line].trim();
        if fence == "```helix-drawing" {
            line += 1;
            while line < lines.len() && lines[line].trim() != "```" {
                line += 1;
            }
            line += 1;
            continue;
        }
        if !fence.starts_with("```") || (line + 1 == lines.len() && fence != "```") {
            line += 1;
            continue;
        }
        segments.push(Segment::Text(lines[start..line].join("\n")));
        let first = line + 1;
        // A fence typed above existing text opens a fresh block, leaving the text below it.
        if fence == "```"
            && segments.len() == 1
            && caret.is_some_and(|at| line_of(text, at) == line)
        {
            segments.push(Segment::Code(String::new()));
            segments.push(Segment::Text(lines[first..].join("\n")));
            return Some((segments, 1, 0));
        }
        line = first;
        while line < lines.len() && lines[line].trim() != "```" {
            line += 1;
        }
        let code = lines[first..line].join("\n");
        let end = code.chars().count();
        segments.push(Segment::Code(code));
        if line == lines.len() {
            let focus = segments.len() - 1;
            segments.push(Segment::Text(String::new()));
            return Some((segments, focus, end));
        }
        line += 1;
        start = line;
    }
    if segments.is_empty() {
        return None;
    }
    let tail = lines[start..].join("\n");
    let end = tail.chars().count();
    let focus = segments.len();
    segments.push(Segment::Text(tail));
    Some((segments, focus, end))
}

fn strip_closing_fence(text: &str) -> Option<&str> {
    if !text.contains('\n') && text.trim() == "```" {
        return Some("");
    }
    let (code, last) = text.rsplit_once('\n')?;
    (last.trim() == "```").then_some(code)
}

/// What happened in the editor this frame.
#[derive(Default)]
pub struct Output {
    pub changed: bool,
    /// The title of the [[link]] clicked, to open that note.
    pub open: Option<String>,
    /// "Insert an image" was chosen in text segment n: an image goes after it.
    pub pasted_image: Option<(usize, std::sync::Arc<egui::ColorImage>)>,
    pub add_image_after: Option<usize>,
    /// A [[link]] is being written at the caret: titles to suggest are wanted.
    pub linking: bool,
}

/// The note titles offered while a [[link]] is written, as last left: the one picked with
/// the arrows, and the link they were closed for (Escape).
#[derive(Clone, Copy, Default)]
struct Suggest {
    selected: usize,
    closed_at: Option<usize>,
    /// Drawn last frame.
    shown: bool,
}

#[derive(Default)]
pub struct Editor {
    pub canvas: Option<drawing::Canvas>,
    last_selection: Option<(usize, egui::text::CCursorRange)>,
    toolbar_action: Option<Action>,
}

impl Editor {
    pub fn toolbar(&mut self, ui: &mut egui::Ui) {
        for group in MENU {
            ui.separator();
            for &(action, icon, label, keys) in group {
                let tip = format!("{} ({keys})", label());
                if theme::icon_button(ui, icon, &tip).clicked() {
                    self.toolbar_action = Some(action);
                }
            }
        }
    }

    pub fn reset_selection(&mut self) {
        self.last_selection = None;
    }
}

/// Draws the segments. `titles`: the notes a [[link]] can point to, offered as it is written.
pub fn show(
    ui: &mut egui::Ui,
    segments: &mut Vec<Segment>,
    editor: &mut Editor,
    note_font: NoteFont,
    images: &mut media::Images,
    client: &Client,
    titles: &[&str],
) -> Output {
    apply_focus(ui);
    let mut changed = false;
    if let Some(action) = editor.toolbar_action.take()
        && let Some((i, range)) = editor.last_selection
        && let Some(Segment::Text(text)) = segments.get_mut(i)
    {
        let id = ui.make_persistent_id(egui::IdSalt::new(("segment", i)));
        let mut state = egui::text_edit::TextEditState::load(ui.ctx(), id).unwrap_or_default();
        state.cursor.set_char_range(Some(range));
        state.store(ui.ctx(), id);
        changed |= apply(ui.ctx(), id, text, action);
        ui.memory_mut(|m| m.request_focus(id));
    }
    let mut linking = false;
    let mut open = None;
    let mut add_image_after = None;
    let mut pasted_image = None;
    let mut remove = None;
    let mut add_drawing_after = None;
    let mut split_code = None;
    let mut leave_code = None;
    // A note without drawings gets room to write; text around drawings takes what it needs.
    let rows = if segments.len() == 1 { 12 } else { 1 };
    for (i, segment) in segments.iter_mut().enumerate() {
        match segment {
            Segment::Text(text) => {
                let id = ui.make_persistent_id(egui::IdSalt::new(("segment", i)));
                let focused = ui.memory(|m| m.has_focus(id));
                if focused
                    && let Some(image) = ui.input(|input| {
                        input.events.iter().find_map(|event| match event {
                            egui::Event::PasteImage(image) => Some(image.clone()),
                            _ => None,
                        })
                    })
                {
                    pasted_image = Some((i, image));
                }
                if focused && let Some(action) = shortcut(ui) {
                    changed |= apply(ui.ctx(), id, text, action);
                }
                // Titles for the [[link]] at the caret: the arrows, Enter or Tab and Escape
                // go to the list before the text sees them.
                let key = id.with("suggest");
                let mut sug: Suggest = ui.data(|d| d.get_temp(key)).unwrap_or_default();
                let query = |text: &str, at: Option<(usize, usize)>| {
                    at.filter(|(a, b)| a == b)
                        .and_then(|(a, _)| link_query(text, a).map(|(from, q)| (from, a, q)))
                };
                if focused
                    && let Some((from, at, q)) = query(text, selection(ui.ctx(), id))
                    && sug.closed_at != Some(from)
                {
                    let found = suggest(titles, &q);
                    if !found.is_empty() {
                        use egui::{Key, Modifiers};
                        let n = found.len();
                        let mut pick = None;
                        ui.input_mut(|i| {
                            if i.consume_key(Modifiers::NONE, Key::ArrowDown) {
                                sug.selected = (sug.selected + 1) % n;
                            }
                            if i.consume_key(Modifiers::NONE, Key::ArrowUp) {
                                sug.selected = (sug.selected + n - 1) % n;
                            }
                            if i.consume_key(Modifiers::NONE, Key::Escape) {
                                sug.closed_at = Some(from);
                            }
                            if i.consume_key(Modifiers::NONE, Key::Enter)
                                || (!i.modifiers.shift && i.consume_key(Modifiers::NONE, Key::Tab))
                            {
                                pick = Some(found[sug.selected.min(n - 1)]);
                            }
                        });
                        if let Some(title) = pick {
                            let caret = complete(text, from, at, title);
                            set_caret(ui.ctx(), id, caret);
                            changed = true;
                        }
                    }
                }
                if focused {
                    use egui::{Key, Modifiers};
                    let delta = ui.input_mut(|i| {
                        if i.consume_key(Modifiers::SHIFT, Key::Tab) {
                            Some(-1)
                        } else if i.consume_key(Modifiers::NONE, Key::Tab) {
                            Some(1)
                        } else {
                            None
                        }
                    });
                    if let Some(delta) = delta {
                        let at = selection(ui.ctx(), id)
                            .map(|(a, _)| a)
                            .unwrap_or_else(|| text.chars().count());
                        let (next, caret) = indent_line(text, at, delta);
                        if next != *text {
                            *text = next;
                            set_caret(ui.ctx(), id, caret);
                            changed = true;
                        }
                    }
                }
                // The lines under the caret (or the selection) show their Markdown signs.
                let active = focused
                    .then(|| selection(ui.ctx(), id))
                    .flatten()
                    .map(|(a, b)| (line_of(text, a), line_of(text, b)));
                let mut layouter = |ui: &egui::Ui, buf: &dyn egui::TextBuffer, wrap: f32| {
                    let mut job = format_markdown(buf.as_str(), active, note_font);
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
                if output.response.changed() {
                    changed = true;
                    let caret = output.cursor_range.map(|range| range.primary.index.0);
                    if let Some(split) = split_code_fences(text, caret) {
                        split_code = Some((i, split));
                    }
                }
                // The list of titles under the caret, filtered by what is typed. A click on it
                // takes the focus from the text first: the list stays for that click.
                let clicking =
                    sug.shown && ui.input(|i| i.pointer.any_down() || i.pointer.any_released());
                let caret_at = (focused || clicking)
                    .then(|| {
                        output
                            .cursor_range
                            .map(|r| (r.primary.index.0, r.secondary.index.0))
                            .or_else(|| selection(ui.ctx(), id))
                    })
                    .flatten();
                sug.shown = false;
                if let Some((from, at, q)) = query(text, caret_at) {
                    linking = true;
                    if sug.closed_at.is_some_and(|c| c != from) {
                        sug.closed_at = None;
                    }
                    let found = suggest(titles, &q);
                    sug.selected = sug.selected.min(found.len().saturating_sub(1));
                    if sug.closed_at.is_none() && !found.is_empty() {
                        sug.shown = true;
                        let caret = output.galley.pos_from_cursor(egui::text::CCursor::new(at));
                        let below = output.galley_pos + caret.left_bottom().to_vec2();
                        if let Some(title) = suggestions(ui, id, below, &found, sug.selected) {
                            // The caret comes back once this click is over.
                            focus(ui, i, complete(text, from, at, title));
                            sug.shown = false;
                            changed = true;
                        }
                    }
                } else {
                    sug = Suggest::default();
                }
                ui.data_mut(|d| d.insert_temp(key, sug));
                // The caret moved to another line: lay the text out again for it.
                let now = output
                    .response
                    .has_focus()
                    .then_some(output.cursor_range)
                    .flatten()
                    .map(|r| {
                        let (a, b) = (r.primary.index.0, r.secondary.index.0);
                        (line_of(text, a.min(b)), line_of(text, a.max(b)))
                    });
                if now != active {
                    ui.ctx().request_repaint();
                }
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
                // A link opens its note, except on the line being edited (Ctrl: always).
                let ctrl = ui.input(|i| i.modifiers.command);
                let follows = |at: usize| {
                    let line = line_of(text, at);
                    (ctrl || !active.is_some_and(|(a, b)| (a..=b).contains(&line)))
                        .then(|| link_at(text, at))
                        .flatten()
                };
                if output.response.clicked()
                    && let Some(at) = cursor
                {
                    open = open.or(follows(at));
                }
                if let Some(pos) = output.response.hover_pos()
                    && follows(
                        output
                            .galley
                            .cursor_from_pos(pos - output.galley_pos)
                            .index
                            .0,
                    )
                    .is_some()
                {
                    ui.ctx().set_cursor_icon(egui::CursorIcon::PointingHand);
                }
                let mut menu_action = None;
                output.response.context_menu(|ui| {
                    for &(action, _, label, keys) in MENU.into_iter().flatten() {
                        if ui
                            .add(egui::Button::new(label()).shortcut_text(keys))
                            .clicked()
                        {
                            menu_action = Some(action);
                            ui.close();
                        }
                    }
                    ui.separator();
                    if ui
                        .button(tr("Insérer un dessin ici", "Insert a drawing here"))
                        .clicked()
                    {
                        add_drawing_after = Some(i);
                        ui.close();
                    }
                    if ui
                        .button(tr("Insérer une image…", "Insert an image…"))
                        .clicked()
                    {
                        add_image_after = Some(i);
                        ui.close();
                    }
                });
                if let Some(action) = menu_action {
                    changed |= apply(ui.ctx(), id, text, action);
                    ui.memory_mut(|m| m.request_focus(id));
                }
                if output.response.has_focus()
                    && let Some(range) = egui::text_edit::TextEditState::load(ui.ctx(), id)
                        .and_then(|state| state.cursor.char_range())
                {
                    editor.last_selection = Some((i, range));
                }
            }
            Segment::Code(code) => {
                let id = ui.make_persistent_id(egui::IdSalt::new(("segment", i)));
                ui.add_space(6.0);
                egui::Frame::new()
                    .fill(pal().field)
                    .stroke(egui::Stroke::new(1.0, pal().hairline))
                    .corner_radius(10)
                    .inner_margin(egui::Margin::same(12))
                    .show(ui, |ui| {
                        ui.label(theme::eyebrow("Code"));
                        let response = ui.add(
                            egui::TextEdit::multiline(code)
                                .id(id)
                                .font(FontId::monospace(14.0))
                                .frame(egui::Frame::NONE)
                                .desired_width(f32::INFINITY)
                                .desired_rows(3)
                                .lock_focus(true)
                                .hint_text(tr("Écrivez votre code…", "Write your code…")),
                        );
                        if response.changed() {
                            changed = true;
                            if let Some(content) = strip_closing_fence(code) {
                                code.truncate(content.len());
                                leave_code = Some(i + 1);
                            }
                        }
                        response.context_menu(|ui| {
                            if ui
                                .button(tr("Supprimer le bloc de code", "Delete code block"))
                                .clicked()
                            {
                                remove = Some(i);
                                ui.close();
                            }
                        });
                    });
                ui.add_space(6.0);
            }
            Segment::Drawing(json) => {
                let d = drawing::parse(json);
                let resp = drawing::preview(ui, &d);
                if resp.clicked() {
                    editor.canvas = Some(drawing::Canvas::open(i, d));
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
            Segment::Image(id, layout) => {
                let before = *layout;
                let response = ui
                    .push_id((i, id.as_str()), |ui| images.show(ui, client, id, layout))
                    .inner;
                changed |= before != *layout;
                response.context_menu(|ui| {
                    if ui
                        .button(tr("Supprimer l’image", "Delete the image"))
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
        editor.reset_selection();
        changed = true;
    }
    if let Some(i) = add_drawing_after {
        let d = drawing::Drawing::default();
        segments.insert(
            i + 1,
            Segment::Drawing(serde_json::to_string(&d).unwrap_or_default()),
        );
        segments.insert(i + 2, Segment::Text(String::new()));
        editor.canvas = Some(drawing::Canvas::open(i + 1, d));
        editor.reset_selection();
        changed = true;
    }
    if let Some((i, (parts, target, caret))) = split_code {
        segments.splice(i..=i, parts);
        editor.reset_selection();
        focus(ui, i + target, caret);
        ui.ctx().request_repaint();
    }
    if let Some(i) = leave_code {
        if !matches!(segments.get(i), Some(Segment::Text(_))) {
            segments.insert(i, Segment::Text(String::new()));
            editor.reset_selection();
        }
        focus(ui, i, 0);
        ui.ctx().request_repaint();
    }
    Output {
        changed,
        open,
        add_image_after,
        pasted_image,
        linking,
    }
}

/// The [[link]] being written at char `at`, on its line and not closed before the caret:
/// the char where its title starts, and the title typed so far.
fn link_query(text: &str, at: usize) -> Option<(usize, String)> {
    let (start, _) = line_at(text, at);
    let before: Vec<char> = text.chars().skip(start).take(at - start).collect();
    let open = (0..before.len().saturating_sub(1))
        .rev()
        .find(|&k| before[k] == '[' && before[k + 1] == '[')?;
    let typed: String = before[open + 2..].iter().collect();
    (!typed.contains(['[', ']']) && typed.chars().count() <= 100)
        .then_some((start + open + 2, typed))
}

/// Titles for what is typed, best first: those that start with it, then those that hold it,
/// then those that hold its letters in order (case ignored). Eight at most.
fn suggest<'a>(titles: &[&'a str], typed: &str) -> Vec<&'a str> {
    let typed = typed.trim().to_lowercase();
    let mut found: Vec<(u8, &str)> = titles
        .iter()
        .filter(|t| !t.trim().is_empty())
        .filter_map(|&t| {
            let low = t.to_lowercase();
            let rank = if low.starts_with(&typed) {
                0
            } else if low.contains(&typed) {
                1
            } else {
                let mut rest = low.chars();
                if !typed.chars().all(|c| rest.any(|x| x == c)) {
                    return None;
                }
                2
            };
            Some((rank, t))
        })
        .collect();
    found.sort_by(|a, b| a.0.cmp(&b.0).then(a.1.len().cmp(&b.1.len())));
    found.dedup_by(|a, b| a.1.eq_ignore_ascii_case(b.1));
    found.into_iter().take(8).map(|(_, t)| t).collect()
}

/// The title typed from char `from` to the caret `at` replaced by `title`, the link closed
/// (unless `]]` already follows): where the caret goes, after the link.
fn complete(text: &mut String, from: usize, at: usize, title: &str) -> usize {
    let chars: Vec<char> = text.chars().collect();
    let closed = chars[at..].starts_with(&[']', ']']);
    let rest: String = chars[at..].iter().collect();
    *text =
        chars[..from].iter().collect::<String>() + title + if closed { "" } else { "]]" } + &rest;
    from + title.chars().count() + 2
}

fn set_caret(ctx: &egui::Context, id: egui::Id, at: usize) {
    let mut state = egui::text_edit::TextEditState::load(ctx, id).unwrap_or_default();
    let at = egui::text::CCursor::new(at);
    state
        .cursor
        .set_char_range(Some(egui::text::CCursorRange::one(at)));
    state.store(ctx, id);
}

/// The titles offered, in a list under the caret at `at`: the one clicked.
fn suggestions<'a>(
    ui: &egui::Ui,
    id: egui::Id,
    at: egui::Pos2,
    found: &[&'a str],
    selected: usize,
) -> Option<&'a str> {
    let mut picked = None;
    egui::Area::new(id.with("suggestions"))
        .order(egui::Order::Foreground)
        .fixed_pos(at + vec2(0.0, 4.0))
        .show(ui.ctx(), |ui| {
            egui::Frame::menu(ui.style()).show(ui, |ui| {
                ui.set_width(280.0);
                for (k, &title) in found.iter().enumerate() {
                    let row = egui::Button::selectable(k == selected, title)
                        .truncate()
                        .min_size(vec2(280.0, 0.0));
                    if ui.add(row).clicked() {
                        picked = Some(title);
                    }
                }
            });
        });
    picked
}

/// The title of the [[link]] at char `at`, if there is one (its brackets included).
fn link_at(text: &str, at: usize) -> Option<String> {
    let (start, end) = line_at(text, at);
    let line: String = text.chars().skip(start).take(end - start).collect();
    let mut pos = start;
    for (span, style) in inline_spans(&line) {
        let n = span.chars().count();
        if style == Inline::Link && (pos - 2..=pos + n + 2).contains(&at) {
            return Some(span.trim().to_owned()).filter(|t| !t.is_empty());
        }
        pos += n;
    }
    None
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

/// Image `id` after text segment `after`, with text to write in after it.
pub fn insert_image(segments: &mut Vec<Segment>, after: usize, id: String) {
    let at = (after + 1).min(segments.len());
    segments.insert(at, Segment::Image(id, ImageLayout::default()));
    segments.insert(at + 1, Segment::Text(String::new()));
    merge_texts(segments);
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

/// Tab nests the caret's list line by two spaces; Shift+Tab removes them. Plain text is unchanged.
fn indent_line(text: &str, at: usize, delta: i32) -> (String, usize) {
    let chars: Vec<char> = text.chars().collect();
    let (start, end) = line_at(text, at);
    let line: String = chars[start..end].iter().collect();
    let indent = line.chars().take_while(|&c| c == ' ').count();
    let body = &line[indent..];
    let digits = body.bytes().take_while(u8::is_ascii_digit).count();
    let numbered =
        digits > 0 && (body[digits..].starts_with(". ") || body[digits..].starts_with(") "));
    let list = ["- ", "* ", "+ "].iter().any(|p| body.starts_with(p)) || numbered;
    if !list || (delta > 0 && indent >= 200) {
        return (text.to_owned(), at);
    }
    let (new_line, caret) = if delta > 0 {
        (format!("  {line}"), at + 2)
    } else {
        let removed = indent.min(2);
        (
            line[removed..].to_owned(),
            at.saturating_sub(removed).max(start),
        )
    };
    (
        chars[..start].iter().collect::<String>()
            + &new_line
            + &chars[end..].iter().collect::<String>(),
        caret,
    )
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

/// The text as styled runs: every character stays, so the editor's cursor maps 1:1. Signs
/// (`#`, `**`, `_`, `` ` ``, `~~`) outside the `active` lines (first, last) are laid out
/// invisible and almost without width.
pub fn format_markdown(
    text: &str,
    active: Option<(usize, usize)>,
    note_font: NoteFont,
) -> LayoutJob {
    let c = pal();
    let mut job = LayoutJob::default();
    let family = note_font.family();
    let (strong, headline, base) = match note_font {
        NoteFont::Sans => (theme::semibold(), theme::display(), 15.0),
        NoteFont::Serif => (theme::serif_semibold(), theme::serif_semibold(), 16.0),
        NoteFont::Mono => (family.clone(), family.clone(), 15.0),
    };
    let body = FontId::new(base, family.clone());
    let hidden = TextFormat {
        font_id: FontId::new(1.0, family.clone()),
        color: Color32::TRANSPARENT,
        ..Default::default()
    };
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
        let shown = active.is_some_and(|(a, b)| (a..=b).contains(&n));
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
        let heading = ["### ", "## ", "# "]
            .iter()
            .position(|p| line.starts_with(p));
        let (prefix, size, family, color) = if let Some(level) = heading {
            let size = [18.0, 22.0, 28.0][level];
            (
                ["### ", "## ", "# "][level].len(),
                size,
                headline.clone(),
                c.text,
            )
        } else if let Some(p) = ["- [ ] ", "- [x] ", "- [X] ", "- ", "* ", "+ ", "> "]
            .iter()
            .find(|p| trimmed.starts_with(*p))
        {
            (
                line.len() - trimmed.len() + p.len(),
                base,
                family.clone(),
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
                base,
                family.clone(),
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
        if heading.is_some() && !shown {
            job.append(&line[..prefix], 0.0, hidden.clone());
        } else {
            job.append(&line[..prefix], 0.0, plain(font.clone(), marker_color));
        }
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
                Inline::Mark if !shown => format = hidden.clone(),
                Inline::Mark => format.color = c.muted,
                Inline::Bold => {
                    if note_font == NoteFont::Mono && !done {
                        format.color = c.text;
                    }
                    format.font_id = FontId::new(
                        size,
                        if heading.is_some() {
                            family.clone()
                        } else {
                            strong.clone()
                        },
                    )
                }
                Inline::Italic => format.italics = true,
                Inline::Code => {
                    format.font_id = FontId::new(size * 0.9, FontFamily::Monospace);
                    format.background = c.fill;
                }
                Inline::Strike => format.strikethrough = egui::Stroke::new(1.0, color),
                Inline::Link => {
                    format.color = c.link;
                    format.underline = egui::Stroke::new(1.0, c.link);
                }
            }
            job.append(span, 0.0, format);
        }
        job.append(newline, 0.0, plain(body.clone(), c.body));
    }
    job
}

// ── Formatting shortcuts ─────────────────────────────────────────────────────

#[derive(Clone, Copy, Debug, PartialEq)]
enum Action {
    /// Puts the sign around the selection, or takes it away.
    Wrap(&'static str),
    Link,
    /// Makes the caret's line a heading of this level; 0 (or the same level) a paragraph.
    Heading(usize),
    LinePrefix(&'static str),
}

type Label = fn() -> &'static str;
type MenuItem = (Action, Icon, Label, &'static str);

/// The formatting groups shared by the toolbar and right-click menu.
const MENU: [&[MenuItem]; 3] = [
    &[
        (
            Action::Wrap("**"),
            Icon::Bold,
            || tr("Gras", "Bold"),
            "Ctrl+B",
        ),
        (
            Action::Wrap("_"),
            Icon::Italic,
            || tr("Italique", "Italic"),
            "Ctrl+I",
        ),
        (
            Action::Wrap("~~"),
            Icon::Strikethrough,
            || tr("Barré", "Strikethrough"),
            "Ctrl+Shift+S",
        ),
        (
            Action::Wrap("`"),
            Icon::Code,
            || tr("Code", "Code"),
            "Ctrl+E",
        ),
        (Action::Link, Icon::Link, || tr("Lien", "Link"), "Ctrl+K"),
    ],
    &[
        (
            Action::Heading(1),
            Icon::Heading1,
            || tr("Titre 1", "Heading 1"),
            "Ctrl+1",
        ),
        (
            Action::Heading(2),
            Icon::Heading2,
            || tr("Titre 2", "Heading 2"),
            "Ctrl+2",
        ),
        (
            Action::Heading(0),
            Icon::Pilcrow,
            || tr("Texte", "Text"),
            "Ctrl+0",
        ),
    ],
    &[
        (
            Action::LinePrefix("- "),
            Icon::List,
            || tr("Liste à puces", "Bulleted list"),
            "Ctrl+Shift+8",
        ),
        (
            Action::LinePrefix("1. "),
            Icon::ListOrdered,
            || tr("Liste numérotée", "Numbered list"),
            "Ctrl+Shift+7",
        ),
        (
            Action::LinePrefix("- [ ] "),
            Icon::ListTodo,
            || tr("Case à cocher", "Checkbox"),
            "Ctrl+Shift+9",
        ),
        (
            Action::LinePrefix("> "),
            Icon::Quote,
            || tr("Citation", "Quote"),
            "Ctrl+Shift+Q",
        ),
    ],
];

/// The formatting shortcut pressed this frame, taken out of the input so nothing else acts
/// on it. Digits by their place on the keyboard, so Ctrl+1 works on AZERTY too.
fn shortcut(ui: &egui::Ui) -> Option<Action> {
    use egui::Key;
    ui.ctx().input_mut(|i| {
        let mut found = None;
        i.events.retain(|e| {
            let egui::Event::Key {
                key,
                physical_key,
                pressed: true,
                modifiers,
                ..
            } = e
            else {
                return true;
            };
            if found.is_some() || !modifiers.command {
                return true;
            }
            let digit = physical_key.unwrap_or(*key);
            found = match (key, modifiers.shift) {
                (Key::B, false) => Some(Action::Wrap("**")),
                (Key::I, false) => Some(Action::Wrap("_")),
                (Key::E, false) => Some(Action::Wrap("`")),
                (Key::S, true) => Some(Action::Wrap("~~")),
                (Key::K, false) => Some(Action::Link),
                (Key::Q, true) => Some(Action::LinePrefix("> ")),
                _ => match digit {
                    Key::Num0 => Some(Action::Heading(0)),
                    Key::Num1 => Some(Action::Heading(1)),
                    Key::Num2 => Some(Action::Heading(2)),
                    Key::Num3 => Some(Action::Heading(3)),
                    Key::Num7 if modifiers.shift => Some(Action::LinePrefix("1. ")),
                    Key::Num8 if modifiers.shift => Some(Action::LinePrefix("- ")),
                    Key::Num9 if modifiers.shift => Some(Action::LinePrefix("- [ ] ")),
                    _ => None,
                },
            };
            found.is_none()
        });
        found
    })
}

/// The selection of the text edit `id`, in chars (start, end).
fn selection(ctx: &egui::Context, id: egui::Id) -> Option<(usize, usize)> {
    let range = egui::text_edit::TextEditState::load(ctx, id)?
        .cursor
        .char_range()?;
    let (a, b) = (range.primary.index.0, range.secondary.index.0);
    Some((a.min(b), a.max(b)))
}

/// The line number of char `at`.
fn line_of(text: &str, at: usize) -> usize {
    text.chars().take(at).filter(|&c| c == '\n').count()
}

/// Runs `action` on the text edit `id`'s text and selection; true when the text changed.
fn apply(ctx: &egui::Context, id: egui::Id, text: &mut String, action: Action) -> bool {
    let len = text.chars().count();
    let (a, b) = selection(ctx, id).unwrap_or((len, len));
    let (a, b) = (a.min(len), b.min(len));
    let (new, (from, to)) = match action {
        Action::Wrap(sign) => wrap(text, a, b, sign),
        Action::Link => link(text, a, b),
        Action::Heading(level) => heading(text, a, level),
        Action::LinePrefix(prefix) => toggle_line_prefix(text, a, b, prefix),
    };
    if new == *text {
        return false;
    }
    *text = new;
    let mut state = egui::text_edit::TextEditState::load(ctx, id).unwrap_or_default();
    state
        .cursor
        .set_char_range(Some(egui::text::CCursorRange::two(
            egui::text::CCursor::new(from),
            egui::text::CCursor::new(to),
        )));
    state.store(ctx, id);
    true
}

fn join(parts: &[&[char]]) -> String {
    parts.iter().flat_map(|p| p.iter()).collect()
}

/// `sign` around chars a..b, or taken away if it is already there; the new selection.
fn wrap(text: &str, a: usize, b: usize, sign: &str) -> (String, (usize, usize)) {
    let t: Vec<char> = text.chars().collect();
    let m: Vec<char> = sign.chars().collect();
    let n = m.len();
    // The signs just outside the selection…
    if a >= n && b + n <= t.len() && t[a - n..a] == m[..] && t[b..b + n] == m[..] {
        return (join(&[&t[..a - n], &t[a..b], &t[b + n..]]), (a - n, b - n));
    }
    // …or selected with it.
    if b - a >= 2 * n && t[a..a + n] == m[..] && t[b - n..b] == m[..] {
        return (join(&[&t[..a], &t[a + n..b - n], &t[b..]]), (a, b - 2 * n));
    }
    (join(&[&t[..a], &m, &t[a..b], &m, &t[b..]]), (a + n, b + n))
}

/// `[selection]()`, the caret between the parentheses (or the brackets, with no selection).
fn link(text: &str, a: usize, b: usize) -> (String, (usize, usize)) {
    let t: Vec<char> = text.chars().collect();
    let new = join(&[&t[..a], &['['], &t[a..b], &[']', '(', ')'], &t[b..]]);
    let at = if a == b { a + 1 } else { b + 3 };
    (new, (at, at))
}

/// The line of `at` as a heading of `level` (0, or its own level again: a paragraph).
fn heading(text: &str, at: usize, level: usize) -> (String, (usize, usize)) {
    let t: Vec<char> = text.chars().collect();
    let (start, end) = line_at(text, at);
    let line: String = t[start..end].iter().collect();
    let hashes = line.chars().take_while(|&c| c == '#').count();
    let old = if (1..=3).contains(&hashes) && line[hashes..].starts_with(' ') {
        hashes
    } else {
        0
    };
    let body: String = line
        .chars()
        .skip(if old > 0 { old + 1 } else { 0 })
        .collect();
    let level = if level == old { 0 } else { level };
    let prefix = if level > 0 {
        format!("{} ", "#".repeat(level))
    } else {
        String::new()
    };
    let new_line = format!("{prefix}{body}");
    let old_prefix = line.chars().count() - body.chars().count();
    let at = (at - start).saturating_sub(old_prefix) + start + prefix.len();
    let new =
        t[..start].iter().collect::<String>() + &new_line + &t[end..].iter().collect::<String>();
    (new, (at, at))
}

/// The marker on a line, as a canonical prefix and the original spelling.
fn line_marker(line: &str) -> (&str, &str) {
    for (markers, prefix) in [
        (
            &[
                "- [ ] ", "- [x] ", "- [X] ", "* [ ] ", "* [x] ", "* [X] ", "+ [ ] ", "+ [x] ",
                "+ [X] ", "[] ", "[ ] ", "[x] ", "[X] ",
            ][..],
            "- [ ] ",
        ),
        (&["- ", "* ", "+ "][..], "- "),
        (&["> "][..], "> "),
        (&["# ", "## ", "### "][..], "# "),
    ] {
        if let Some(&marker) = markers.iter().find(|&&m| line.starts_with(m)) {
            return (prefix, marker);
        }
    }
    let digits = line.bytes().take_while(u8::is_ascii_digit).count();
    if digits > 0 && (line[digits..].starts_with(". ") || line[digits..].starts_with(") ")) {
        return ("1. ", &line[..digits + 2]);
    }
    ("", "")
}

fn toggle_line_prefix(text: &str, a: usize, b: usize, prefix: &str) -> (String, (usize, usize)) {
    let chars: Vec<_> = text.chars().collect();
    let (start, _) = line_at(text, a);
    // A selection ending at the beginning of the next line does not include that line.
    let (_, end) = line_at(text, b.saturating_sub(1).max(a));
    let selected: String = chars[start..end].iter().collect();
    let remove = selected
        .split('\n')
        .all(|line| line_marker(line.trim_start()).0 == prefix);
    let mut result: String = chars[..start].iter().collect();
    let (mut from, mut to) = (a, b);
    let mut line_start = start;
    for (i, line) in selected.split('\n').enumerate() {
        if i > 0 {
            result.push('\n');
        }
        let body = line.trim_start();
        let indent = &line[..line.len() - body.len()];
        let (kind, old) = line_marker(body);
        let new = if remove {
            ""
        } else if kind == prefix {
            old
        } else {
            prefix
        };
        let marker_start = line_start + indent.chars().count();
        let move_cursor = |at: usize| {
            if at < marker_start || old == new {
                at
            } else {
                marker_start + (at - marker_start).saturating_sub(old.len()) + new.len()
            }
        };
        from = move_cursor(from);
        to = move_cursor(to);
        result.push_str(indent);
        result.push_str(new);
        result.push_str(&body[old.len()..]);
        line_start += line.chars().count() - old.len() + new.len() + 1;
    }
    result.extend(&chars[end..]);
    (result, (from, to))
}

#[derive(Clone, Copy, Debug, PartialEq)]
pub enum Inline {
    Plain,
    Mark,
    Bold,
    Italic,
    Code,
    Strike,
    /// `[[Title]]`: a link to another note.
    Link,
}

/// `inlineSpans` of the shared package: **bold**, *italic* / _italic_, `code`, ~~strike~~, [[link]],
/// with the markers kept as their own spans so the spans join back to the text.
pub fn inline_spans(text: &str) -> Vec<(&str, Inline)> {
    let mut out = Vec::new();
    let mut plain_from = 0;
    let mut i = 0;
    let bytes = text.as_bytes();
    while i < bytes.len() {
        let rest = &text[i..];
        // Opening and closing signs have the same length.
        let found = [
            ("**", "**", Inline::Bold),
            ("~~", "~~", Inline::Strike),
            ("`", "`", Inline::Code),
            ("*", "*", Inline::Italic),
            ("_", "_", Inline::Italic),
            ("[[", "]]", Inline::Link),
        ]
        .into_iter()
        .find_map(|(m, end, style)| {
            let inner = rest.strip_prefix(m)?;
            let close = inner.find(end)?;
            let content = &inner[..close];
            let ok = !content.is_empty()
                && match style {
                    Inline::Italic => {
                        !content.starts_with(char::is_whitespace) && !content.contains(['*', '_'])
                    }
                    Inline::Bold => !content.contains('*'),
                    Inline::Strike => !content.contains('~'),
                    Inline::Code => !content.contains('`'),
                    Inline::Link => !content.contains(['[', ']']),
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
    fn typed_fence_opens_its_own_editor() {
        let (parts, focus, caret) = split_code_fences("Avant\n```\nAprès", Some(9)).unwrap();
        assert!(
            matches!(&parts[..], [Segment::Text(a), Segment::Code(b), Segment::Text(c)]
            if a == "Avant" && b.is_empty() && c == "Après")
        );
        assert_eq!((focus, caret), (1, 0));
        assert_eq!(
            strip_closing_fence("  let x = 1;\n\n```"),
            Some("  let x = 1;\n")
        );
    }

    #[test]
    fn pasted_code_keeps_its_whitespace_and_the_text_that_follows() {
        let (parts, focus, caret) =
            split_code_fences("Avant\n```rust\n  let x = 1;\n\n```\nAprès", None).unwrap();
        assert_eq!((focus, caret), (2, 5));
        let saved = blocks(&parts);
        assert_eq!(saved[1].kind, "code");
        assert_eq!(saved[1].text, "  let x = 1;\n");
        assert_eq!(saved[2].text, "Après");
        assert!(matches!(&segments(&saved)[1], Segment::Code(code) if code == &saved[1].text));
    }

    #[test]
    fn spans_join_back_to_the_text() {
        let text = "a **b** *c* `d` ~~e~~ _f_ [[g h]] 2 * 3, **open [[x";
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
                &("f", Inline::Italic),
                &("g h", Inline::Link)
            ]
        );
    }

    #[test]
    fn formatting_keeps_every_character() {
        let text = "# Titre\n- [ ] **à faire**\n```\ncode\n```\n> cité";
        for active in [None, Some((0, 0)), Some((1, 3))] {
            for font in [NoteFont::Sans, NoteFont::Serif, NoteFont::Mono] {
                assert_eq!(format_markdown(text, active, font).text, text);
            }
        }
    }

    #[test]
    fn signs_hide_off_the_caret_line() {
        let text = "# Titre\n**gras**";
        let hidden = |job: &LayoutJob, s: &str| {
            let at = job.text.find(s).unwrap();
            job.sections
                .iter()
                .find(|sec| (sec.byte_range.start.0..sec.byte_range.end.0).contains(&at))
                .unwrap()
                .format
                .color
                == Color32::TRANSPARENT
        };
        let off = format_markdown(text, None, NoteFont::Sans);
        assert!(hidden(&off, "# ") && hidden(&off, "**"));
        let on = format_markdown(text, Some((1, 1)), NoteFont::Sans);
        assert!(hidden(&on, "# ") && !hidden(&on, "**"));
    }

    #[test]
    fn shortcuts_format_and_unformat() {
        // Bold around "b", then away again (selection just inside the signs).
        let (t, sel) = wrap("a b c", 2, 3, "**");
        assert_eq!((t.as_str(), sel), ("a **b** c", (4, 5)));
        assert_eq!(wrap(&t, 4, 5, "**"), ("a b c".to_owned(), (2, 3)));
        // Selected with its signs.
        assert_eq!(wrap("x _y_", 2, 5, "_"), ("x y".to_owned(), (2, 3)));
        // Nothing selected: the signs, the caret between them.
        assert_eq!(wrap("é", 1, 1, "`"), ("é``".to_owned(), (2, 2)));
        assert_eq!(
            link("voir ici", 5, 8),
            ("voir [ici]()".to_owned(), (11, 11))
        );
        assert_eq!(heading("a\nb", 2, 2), ("a\n## b".to_owned(), (5, 5)));
        assert_eq!(heading("a\n## b", 5, 2), ("a\nb".to_owned(), (2, 2)));
        assert_eq!(heading("# b", 3, 3), ("### b".to_owned(), (5, 5)));
    }

    #[test]
    fn toggles_line_formats_and_keeps_the_selection() {
        let text = "é\n  b\nc";
        for prefix in ["- ", "1. ", "- [ ] ", "> "] {
            let (formatted, (a, b)) = toggle_line_prefix(text, 0, 6, prefix);
            assert_eq!(formatted, format!("{prefix}é\n  {prefix}b\nc"));
            assert_eq!((a, b), (prefix.len(), 6 + 2 * prefix.len()));
            assert_eq!(
                toggle_line_prefix(&formatted, a, b, prefix),
                (text.to_owned(), (0, 6))
            );
        }
        assert_eq!(
            toggle_line_prefix("  12) é", 7, 7, "1. "),
            ("  é".to_owned(), (3, 3))
        );
        assert_eq!(
            toggle_line_prefix("- [x] done", 8, 8, "- "),
            ("- done".to_owned(), (4, 4))
        );
    }

    #[test]
    fn finds_the_link_under_the_caret() {
        let t = "a\nvoir [[Chapitre 2]] ici";
        assert_eq!(link_at(t, 9).as_deref(), Some("Chapitre 2"));
        assert_eq!(link_at(t, 3), None);
        assert_eq!(link_at(t, 0), None);
    }

    #[test]
    fn indents_list_lines_and_keeps_the_caret_on_the_same_text() {
        let (nested, caret) = indent_line("- a\n- éb", 5, 1);
        assert_eq!(nested, "- a\n  - éb");
        assert_eq!(caret, 7);
        assert_eq!(indent_line(&nested, caret, -1), ("- a\n- éb".into(), 5));
        assert_eq!(indent_line("- [x] done", 4, 1).0, "  - [x] done");
        assert_eq!(indent_line("12) twelve", 3, 1).0, "  12) twelve");
        assert_eq!(indent_line("plain", 3, 1), ("plain".into(), 3));
        assert_eq!(indent_line("- root", 2, -1), ("- root".into(), 2));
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

    #[test]
    fn keeps_images_between_text() {
        let blocks = rules::markdown_to_blocks("a\n\n![](attachment:0b8f-12)\n\nb");
        let mut segs = segments(&blocks);
        assert!(
            matches!(&segs[..], [Segment::Text(_), Segment::Image(id, _), Segment::Text(_)] if id == "0b8f-12")
        );
        insert_image(&mut segs, 2, "ff".into());
        assert_eq!(
            self::blocks(&segs)
                .iter()
                .map(|b| b.kind.as_str())
                .collect::<Vec<_>>(),
            ["paragraph", "image", "paragraph", "image"]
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

    #[test]
    fn suggests_titles_for_the_link_being_written() {
        // The caret right after "[[Ch": the title starts at 7.
        assert_eq!(link_query("Voir [[Ch", 9), Some((7, "Ch".into())));
        assert_eq!(link_query("a\n[[", 4), Some((4, String::new())));
        assert_eq!(
            link_query("[[Fin]] et", 10),
            None,
            "closed before the caret"
        );
        assert_eq!(link_query("[[a\nb", 5), None, "on another line");

        let titles = [
            "Physique",
            "Chapitre 2",
            "Révisions chapitre",
            "chapitre 2",
            "Maths",
        ];
        assert_eq!(
            suggest(&titles, "chap"),
            ["Chapitre 2", "Révisions chapitre"],
            "starts with first, the same title once"
        );
        assert_eq!(suggest(&titles, "pq"), ["Physique"], "letters in order");
        assert_eq!(suggest(&titles, "").len(), 4);

        let mut text = "Voir [[Ch".to_owned();
        assert_eq!(complete(&mut text, 7, 9, "Chapitre 2"), 19);
        assert_eq!(text, "Voir [[Chapitre 2]]");
        let mut text = "[[Ch]] ok".to_owned();
        assert_eq!(complete(&mut text, 2, 4, "Chapitre 2"), 14);
        assert_eq!(text, "[[Chapitre 2]] ok", "]] already there");
    }
}
