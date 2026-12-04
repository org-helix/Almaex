//! Notes, in three columns like Obsidian: folders (with Recent and the trash), the notes of
//! the selected place (list or cards), and the open note. Right-click for actions; drag a
//! note onto a folder to move it.

use crate::api::{self, Client, Pending};
use crate::app::Env;
use crate::drawing;
use crate::editor::{self, Segment};
use crate::i18n::tr;
use crate::media;
use crate::model::{Folder, FolderContent, Note, NoteGraph, NoteSummary, TrashedNote};
use crate::rules;
use crate::tf;
use crate::theme::{self, pal};
use crate::ui::{self, Action, Load};
use eframe::egui::{self, CornerRadius, Margin, RichText, Sense, vec2};
use lucide_icons::Icon;
use serde_json::{Value, json};

/// A change sent to the server once confirmed.
type Work = Box<dyn FnOnce(&Client) -> api::Result<Value> + Send>;

#[derive(Clone, PartialEq)]
enum Place {
    Folder(Option<String>),
    Recent,
    Trash,
}

enum Prompt {
    NewFolder(Option<String>),
    RenameFolder(String),
    RenameNote(String),
}

struct Open {
    id: String,
    title: String,
    segments: Vec<Segment>,
    load: Load<Note>,
    /// When the last unsaved change was made.
    dirty_since: Option<f64>,
    /// When the last local change was made, and when the last check for changes made
    /// elsewhere (another device) was sent.
    edited: f64,
    checked: f64,
    saving: Action,
    failed: bool,
    canvas: Option<drawing::Canvas>,
    /// An image being chosen and sent, to go after text segment n (None: the choice was cancelled).
    adding_image: Option<(usize, Pending<Option<String>>)>,
}

pub struct Notes {
    started: bool,
    place: Place,
    folders: Load<Vec<Folder>>,
    content: Load<FolderContent>,
    recent: Load<Vec<NoteSummary>>,
    trash: Load<Vec<TrashedNote>>,
    open: Option<Open>,
    action: Action,
    created: Option<Pending<Note>>,
    prompt: Option<(Prompt, String)>,
    confirm: Option<(String, Work)>,
    /// A [[link]] clicked: its title, and the note it names once found.
    following: Option<(String, Pending<Value>)>,
    images: media::Images,
    /// Every note's title, read again each time a [[link]] is started, to suggest them.
    titles: Load<NoteGraph>,
    linking: bool,
    /// Where the three columns were last drawn, to drop a column dragged onto another.
    column_rects: [egui::Rect; 3],
}

impl Default for Notes {
    fn default() -> Self {
        Notes {
            started: false,
            place: Place::Folder(None),
            folders: Load::default(),
            content: Load::default(),
            recent: Load::default(),
            trash: Load::default(),
            open: None,
            action: Action::default(),
            created: None,
            prompt: None,
            confirm: None,
            following: None,
            images: media::Images::default(),
            titles: Load::default(),
            linking: false,
            column_rects: [egui::Rect::NOTHING; 3],
        }
    }
}

impl Notes {
    /// Everything is read again on the next frame (after an Undo, for instance).
    pub fn reload_all(&mut self) {
        self.started = false;
    }

    fn reload(&mut self, ctx: &egui::Context, client: &Client) {
        let c = client.clone();
        self.folders
            .start(api::spawn(ctx, move || c.get("/api/folders")));
        match &self.place {
            Place::Folder(id) => {
                let c = client.clone();
                let path = format!("/api/folders/{}", id.as_deref().unwrap_or("root"));
                self.content.start(api::spawn(ctx, move || c.get(&path)));
            }
            Place::Recent => {
                let c = client.clone();
                self.recent
                    .start(api::spawn(ctx, move || c.get("/api/notes/recent")));
            }
            Place::Trash => {
                let c = client.clone();
                self.trash
                    .start(api::spawn(ctx, move || c.get("/api/trash")));
            }
        }
    }

    fn run(
        &mut self,
        ctx: &egui::Context,
        client: &Client,
        work: impl FnOnce(&Client) -> api::Result<Value> + Send + 'static,
    ) {
        let c = client.clone();
        self.action.start(api::spawn(ctx, move || work(&c)));
    }

    pub fn open_note(&mut self, ctx: &egui::Context, client: &Client, id: &str) {
        if self.open.as_ref().is_some_and(|o| o.id == id) {
            return;
        }
        self.flush(ctx, client);
        let c = client.clone();
        let path = format!("/api/notes/{id}");
        let mut load = Load::default();
        load.start(api::spawn(ctx, move || c.get(&path)));
        self.open = Some(Open {
            id: id.to_owned(),
            title: String::new(),
            segments: Vec::new(),
            load,
            dirty_since: None,
            edited: f64::NEG_INFINITY,
            checked: 0.0,
            saving: Action::default(),
            failed: false,
            canvas: None,
            adding_image: None,
        });
    }

    /// Sends the open note's unsaved changes now (before switching note or section).
    fn flush(&mut self, ctx: &egui::Context, client: &Client) {
        let Some(open) = &mut self.open else { return };
        if open.dirty_since.take().is_some() {
            let body = json!({ "title": open.title, "blocks": editor::blocks(&open.segments) });
            let c = client.clone();
            let path = format!("/api/notes/{}", open.id);
            open.saving
                .start(api::spawn(ctx, move || c.patch(&path, &body)));
        }
    }

    /// When the window closes: the last changes are sent, and waited for.
    pub fn save_before_exit(&mut self, client: &Client) {
        let Some(open) = &mut self.open else { return };
        if open.dirty_since.take().is_some() {
            let body = json!({ "title": open.title, "blocks": editor::blocks(&open.segments) });
            let _ = client.patch::<Value>(&format!("/api/notes/{}", open.id), &body);
        }
    }

    pub fn show(&mut self, ui: &mut egui::Ui, env: &mut Env) {
        let ctx = ui.ctx().clone();
        let client = env.client.clone();
        if !self.started {
            self.started = true;
            self.reload(&ctx, &client);
            // Development: HELIX_NOTE opens that note (for screenshots).
            if self.open.is_none()
                && let Ok(id) = std::env::var("HELIX_NOTE")
            {
                self.open_note(&ctx, &client, &id);
            }
        }
        self.folders.poll();
        self.content.poll();
        self.recent.poll();
        self.trash.poll();
        if let Some(result) = self.action.poll() {
            if let Err(e) = result {
                env.toast(&ctx, e.message(), None);
            }
            self.reload(&ctx, &client);
        }
        if let Some(Ok(note)) = self.created.as_ref().and_then(Pending::poll) {
            self.created = None;
            self.reload(&ctx, &client);
            self.open_note(&ctx, &client, &note.id);
        }
        self.autosave(&ctx, &client);
        if let Some((title, pending)) = &self.following
            && let Some(result) = pending.poll()
        {
            let title = title.clone();
            self.following = None;
            match result.map(|v| v["id"].as_str().map(str::to_owned)) {
                Ok(Some(id)) => self.open_note(&ctx, &client, &id),
                Ok(None) | Err(api::ApiError::Status(404, _)) => env.toast(
                    &ctx,
                    tf!("Aucune note « {} »", "No note titled “{}”", title),
                    None,
                ),
                Err(e) => env.toast(&ctx, e.message(), None),
            }
        }

        crate::brand::section_hero(
            ui,
            tr("Notes", "Notes"),
            tr("Vos notes,", "Your notes,"),
            tr("bien rangées.", "neatly kept."),
        );
        // The columns in the user's order; drag a gap to resize them, a grip to move one.
        let height = ui.available_height();
        let order = env.settings.notes_order;
        let mut widths = env.settings.notes_widths;
        let mut swap = None;
        ui.horizontal_top(|ui| {
            ui.spacing_mut().item_spacing.x = 0.0;
            let total = ui.available_width() - 24.0;
            let fixed: f32 = order
                .iter()
                .filter(|&&p| p != 2)
                .map(|&p| widths[p as usize])
                .sum();
            // A narrow window narrows the folders and the list; the note keeps room to write.
            let k = ((total - 320.0) / fixed).clamp(0.4, 1.0);
            for (slot, &pane) in order.iter().enumerate() {
                let width = if pane == 2 {
                    (total - fixed * k).max(200.0)
                } else {
                    widths[pane as usize] * k
                };
                let (rect, grip) = column(ui, width, height, pane, |ui| match pane {
                    0 => self.places(ui, env),
                    1 => self.list(ui, env),
                    _ => self.editor(ui, env),
                });
                if let Some(to) = self.drag_column(&grip, slot, pane) {
                    swap = Some((slot, to));
                }
                self.column_rects[slot] = rect;
                if let Some(&next) = order.get(slot + 1) {
                    let delta = ui::splitter(ui, height) / k;
                    // The folders or the list next to the gap change; the note takes the rest.
                    if pane != 2 {
                        widths[pane as usize] += delta;
                    } else {
                        widths[next as usize] -= delta;
                    }
                }
            }
        });
        env.settings.notes_widths = [widths[0].clamp(160.0, 420.0), widths[1].clamp(220.0, 520.0)];
        if let Some((a, b)) = swap {
            env.settings.notes_order.swap(a, b);
        }
        self.dialogs(&ctx, &client);
    }

    /// A column's grip being dragged: its name follows the pointer and the column under it
    /// lights up; dropped there, the slot to swap with.
    fn drag_column(&self, grip: &egui::Response, slot: usize, pane: u8) -> Option<usize> {
        let ctx = &grip.ctx;
        let target = ctx.pointer_latest_pos().and_then(|pos| {
            self.column_rects
                .iter()
                .position(|r| r.contains(pos))
                .filter(|&s| s != slot)
        });
        if grip.dragged() {
            ctx.set_cursor_icon(egui::CursorIcon::Grabbing);
            if let Some(t) = target {
                ctx.layer_painter(egui::LayerId::new(
                    egui::Order::Foreground,
                    egui::Id::unique("column-drop"),
                ))
                .rect(
                    self.column_rects[t].shrink(2.0),
                    CornerRadius::same(16),
                    pal().accent.gamma_multiply(0.08),
                    egui::Stroke::new(1.5, pal().accent),
                    egui::StrokeKind::Inside,
                );
            }
            if let Some(pos) = ctx.pointer_interact_pos() {
                egui::Area::new(egui::Id::unique("column-drag"))
                    .order(egui::Order::Tooltip)
                    .fixed_pos(pos + vec2(12.0, 8.0))
                    .interactable(false)
                    .show(ctx, |ui| {
                        egui::Frame::new()
                            .fill(pal().selected)
                            .corner_radius(CornerRadius::same(8))
                            .inner_margin(Margin::symmetric(10, 6))
                            .show(ui, |ui| {
                                ui.label(RichText::new(pane_name(pane)).color(pal().text))
                            });
                    });
            }
        } else if grip.hovered() {
            ctx.set_cursor_icon(egui::CursorIcon::Grab);
        }
        grip.drag_stopped().then_some(target).flatten()
    }

    /// Saves the open note 0.8 s after its last change; runs on every frame, whatever the
    /// section on screen.
    pub fn autosave(&mut self, ctx: &egui::Context, client: &Client) {
        let now = ctx.input(|i| i.time);
        let Some(open) = &mut self.open else { return };
        if let Some(result) = open.saving.poll() {
            open.failed = result.is_err();
            if result.is_ok() && open.dirty_since.is_none() {
                // The list shows the new title and preview.
                self.reload(ctx, client);
                return;
            }
        }
        if let Some(since) = open.dirty_since {
            if now - since > 0.8 && !open.saving.busy() {
                self.flush(ctx, client);
            } else {
                ctx.request_repaint_after(std::time::Duration::from_millis(300));
            }
        }
    }

    // ── Column 1: places ────────────────────────────────────────────────────

    fn places(&mut self, ui: &mut egui::Ui, env: &mut Env) {
        let ctx = ui.ctx().clone();
        let client = env.client.clone();
        ui.horizontal(|ui| {
            ui.label(theme::eyebrow(tr("Dossiers", "Folders")));
            ui.with_layout(egui::Layout::right_to_left(egui::Align::Center), |ui| {
                if theme::icon_button(ui, Icon::FolderPlus, tr("Nouveau dossier", "New folder"))
                    .clicked()
                {
                    let parent = match &self.place {
                        Place::Folder(id) => id.clone(),
                        _ => None,
                    };
                    self.prompt = Some((Prompt::NewFolder(parent), String::new()));
                }
            });
        });
        let mut go = None;
        if ui::row(
            ui,
            Icon::Clock,
            tr("Récentes", "Recent"),
            "",
            self.place == Place::Recent,
        )
        .clicked()
        {
            go = Some(Place::Recent);
        }
        let root = ui::row(
            ui,
            Icon::Inbox,
            tr("Notes", "Notes"),
            "",
            self.place == Place::Folder(None),
        );
        if root.clicked() {
            go = Some(Place::Folder(None));
        }
        self.drop_target(&ctx, &client, &root, None);
        let folders = self.folders.data.clone().unwrap_or_default();
        egui::ScrollArea::vertical().id_salt("folders").max_height(ui.available_height() - 48.0).show(ui, |ui| {
            for (folder, depth) in tree(&folders) {
                ui.horizontal(|ui| {
                    ui.add_space(depth as f32 * 14.0);
                    let selected = self.place == Place::Folder(Some(folder.id.clone()));
                    let resp = ui::row(ui, Icon::Folder, &folder.name, "", selected);
                    if resp.clicked() {
                        go = Some(Place::Folder(Some(folder.id.clone())));
                    }
                    self.drop_target(&ctx, &client, &resp, Some(folder.id.clone()));
                    resp.context_menu(|ui| {
                        if ui.button(tr("Renommer", "Rename")).clicked() {
                            self.prompt = Some((Prompt::RenameFolder(folder.id.clone()), folder.name.clone()));
                            ui.close();
                        }
                        if ui.button(tr("Nouveau sous-dossier", "New subfolder")).clicked() {
                            self.prompt = Some((Prompt::NewFolder(Some(folder.id.clone())), String::new()));
                            ui.close();
                        }
                        if ui.button(tr("Supprimer", "Delete")).clicked() {
                            let id = folder.id.clone();
                            self.confirm = Some((
                                tf!("Supprimer le dossier « {} » ? Ses notes iront dans la corbeille.", "Delete the folder “{}”? Its notes go to the trash.", folder.name),
                                Box::new(move |c: &Client| c.delete(&format!("/api/folders/{id}"))),
                            ));
                            ui.close();
                        }
                    });
                });
            }
        });
        ui.add_space(8.0);
        if ui::row(
            ui,
            Icon::Trash,
            tr("Corbeille", "Trash"),
            "",
            self.place == Place::Trash,
        )
        .clicked()
        {
            go = Some(Place::Trash);
        }
        if let Some(place) = go {
            self.place = place;
            self.reload(&ctx, &client);
        }
    }

    /// A folder row takes notes dragged onto it.
    fn drop_target(
        &mut self,
        ctx: &egui::Context,
        client: &Client,
        resp: &egui::Response,
        folder: Option<String>,
    ) {
        if let Some(note) = resp.dnd_release_payload::<String>() {
            let id = (*note).clone();
            let body = json!({ "folderId": folder });
            self.run(ctx, client, move |c| {
                c.patch(&format!("/api/notes/{id}"), &body)
            });
        }
        if resp.dnd_hover_payload::<String>().is_some() {
            resp.ctx.layer_painter(resp.layer_id).rect_stroke(
                resp.rect,
                CornerRadius::same(8),
                egui::Stroke::new(2.0, pal().ring),
                egui::StrokeKind::Inside,
            );
        }
    }

    // ── Column 2: notes ─────────────────────────────────────────────────────

    fn list(&mut self, ui: &mut egui::Ui, env: &mut Env) {
        let ctx = ui.ctx().clone();
        let client = env.client.clone();
        let (title, loading, error) = match &self.place {
            Place::Recent => (
                tr("Récentes", "Recent").to_owned(),
                self.recent.loading(),
                self.recent.error.clone(),
            ),
            Place::Trash => (
                tr("Corbeille", "Trash").to_owned(),
                self.trash.loading(),
                self.trash.error.clone(),
            ),
            Place::Folder(None) => (
                tr("Notes", "Notes").to_owned(),
                self.content.loading(),
                self.content.error.clone(),
            ),
            Place::Folder(Some(_)) => (
                self.content
                    .data
                    .as_ref()
                    .and_then(|c| c.folder.as_ref())
                    .map(|f| f.name.clone())
                    .unwrap_or_default(),
                self.content.loading(),
                self.content.error.clone(),
            ),
        };
        let notes_empty_before = match &self.place {
            Place::Recent => self.recent.data.is_none(),
            Place::Trash => self.trash.data.is_none(),
            Place::Folder(_) => self.content.data.is_none(),
        };
        ui.horizontal(|ui| {
            ui.label(theme::title(&title));
            // Only the first load shows; a refresh after a save stays quiet.
            if loading && notes_empty_before {
                ui.spinner();
            }
            ui.with_layout(egui::Layout::right_to_left(egui::Align::Center), |ui| {
                if !matches!(self.place, Place::Trash) {
                    if theme::icon_button(ui, Icon::Plus, tr("Nouvelle note", "New note")).clicked()
                    {
                        let folder = match &self.place {
                            Place::Folder(id) => id.clone(),
                            _ => None,
                        };
                        let c = client.clone();
                        self.created = Some(api::spawn(&ctx, move || {
                            c.post("/api/notes", &json!({ "folderId": folder }))
                        }));
                    }
                    let grid = env.settings.notes_grid;
                    let (glyph, tip) = if grid {
                        (Icon::List, tr("Liste", "List"))
                    } else {
                        (Icon::LayoutGrid, tr("Grille", "Grid"))
                    };
                    if theme::icon_button(ui, glyph, tip).clicked() {
                        env.settings.notes_grid = !grid;
                    }
                }
            });
        });
        ui::error(ui, &error);
        ui.add_space(4.0);

        if self.place == Place::Trash {
            self.trash_list(ui, &ctx, &client);
            return;
        }
        let notes: Vec<NoteSummary> = match &self.place {
            Place::Recent => self.recent.data.clone().unwrap_or_default(),
            _ => self
                .content
                .data
                .as_ref()
                .map(|c| c.notes.clone())
                .unwrap_or_default(),
        };
        let open_id = self.open.as_ref().map(|o| o.id.clone());
        let grid = env.settings.notes_grid;
        let mut open = None;
        egui::ScrollArea::vertical()
            .id_salt("notes")
            .show(ui, |ui| {
                if notes.is_empty() && !loading {
                    ui.add_space(24.0);
                    ui.label(theme::muted(tr(
                        "Rien ici pour l’instant. Créez une note avec +.",
                        "Nothing here yet. Create a note with +.",
                    )));
                }
                if grid {
                    ui.horizontal_wrapped(|ui| {
                        for note in &notes {
                            if self.note_card(ui, env, note, open_id.as_deref() == Some(&note.id)) {
                                open = Some(note.id.clone());
                            }
                        }
                    });
                } else {
                    for note in &notes {
                        if self.note_row(ui, env, note, open_id.as_deref() == Some(&note.id)) {
                            open = Some(note.id.clone());
                        }
                    }
                }
            });
        if let Some(id) = open {
            self.open_note(&ctx, &client, &id);
        }
    }

    fn note_row(
        &mut self,
        ui: &mut egui::Ui,
        env: &mut Env,
        note: &NoteSummary,
        selected: bool,
    ) -> bool {
        let title = if note.title.is_empty() {
            tr("Sans titre", "Untitled").to_owned()
        } else {
            note.title.clone()
        };
        let subtitle = [
            note.folder_name.clone().unwrap_or_default(),
            note.preview.clone(),
        ]
        .into_iter()
        .filter(|s| !s.is_empty())
        .collect::<Vec<_>>()
        .join(" · ");
        let glyph = if note.pinned {
            Icon::Pin
        } else {
            Icon::FileText
        };
        let resp = ui::row_sensing(
            ui,
            glyph,
            &title,
            &subtitle,
            selected,
            Sense::click_and_drag(),
        );
        drag_note(&resp, note, &title);
        let clicked = resp.clicked();
        self.note_menu(&resp, env, note);
        clicked
    }

    fn note_card(
        &mut self,
        ui: &mut egui::Ui,
        env: &mut Env,
        note: &NoteSummary,
        selected: bool,
    ) -> bool {
        let c = pal();
        let width = ((ui.available_width() - 8.0) / 2.0).max(120.0);
        let resp = ui
            .scope(|ui| {
                let (rect, resp) =
                    ui.allocate_exact_size(vec2(width, 132.0), Sense::click_and_drag());
                let p = ui.painter_at(rect);
                p.rect_filled(
                    rect,
                    CornerRadius::same(12),
                    if selected {
                        c.selected
                    } else if resp.hovered() {
                        c.fill_hover
                    } else {
                        c.panel
                    },
                );
                let inner = rect.shrink(12.0);
                let title = if note.title.is_empty() {
                    tr("Sans titre", "Untitled").to_owned()
                } else {
                    note.title.clone()
                };
                let t = p.layout(
                    title,
                    egui::FontId::new(14.0, theme::medium()),
                    c.text,
                    inner.width(),
                );
                let th = t.size().y.min(40.0);
                p.galley(inner.min, t, c.text);
                let preview = p.layout(
                    ui::truncate(&note.preview, 110),
                    egui::FontId::proportional(12.5),
                    c.muted,
                    inner.width(),
                );
                p.galley(inner.min + vec2(0.0, th + 6.0), preview, c.muted);
                if note.pinned {
                    p.text(
                        inner.right_top(),
                        egui::Align2::RIGHT_TOP,
                        Icon::Pin.unicode().to_string(),
                        egui::FontId::new(13.0, theme::icons()),
                        c.accent,
                    );
                }
                resp
            })
            .inner;
        drag_note(&resp, note, &note.title);
        let clicked = resp.clicked();
        self.note_menu(&resp, env, note);
        clicked
    }

    fn note_menu(&mut self, resp: &egui::Response, env: &mut Env, note: &NoteSummary) {
        let ctx = resp.ctx.clone();
        let client = env.client.clone();
        resp.context_menu(|ui| {
            if ui.button(tr("Renommer", "Rename")).clicked() {
                self.prompt = Some((Prompt::RenameNote(note.id.clone()), note.title.clone()));
                ui.close();
            }
            let pin = if note.pinned {
                tr("Ne plus épingler", "Unpin")
            } else {
                tr("Épingler en haut", "Pin to the top")
            };
            if ui.button(pin).clicked() {
                let (id, pinned) = (note.id.clone(), !note.pinned);
                self.run(&ctx, &client, move |c| {
                    c.patch(&format!("/api/notes/{id}"), &json!({ "pinned": pinned }))
                });
                ui.close();
            }
            ui.menu_button(tr("Déplacer vers", "Move to"), |ui| {
                let mut targets = vec![(
                    None,
                    tr("Notes (sans dossier)", "Notes (no folder)").to_owned(),
                    0,
                )];
                let folders = self.folders.data.clone().unwrap_or_default();
                targets.extend(
                    tree(&folders)
                        .into_iter()
                        .map(|(f, d)| (Some(f.id.clone()), f.name.clone(), d)),
                );
                for (target, name, depth) in targets {
                    let label = format!("{}{}", "   ".repeat(depth), name);
                    if ui
                        .add_enabled(target != note.folder_id, egui::Button::new(label))
                        .clicked()
                    {
                        let id = note.id.clone();
                        self.run(&ctx, &client, move |c| {
                            c.patch(&format!("/api/notes/{id}"), &json!({ "folderId": target }))
                        });
                        ui.close();
                    }
                }
            });
            if ui
                .button(tr("Exporter en Markdown…", "Export as Markdown…"))
                .clicked()
            {
                self.export(&client, &note.id);
                ui.close();
            }
            if ui
                .button(tr("Exporter en PDF…", "Export as PDF…"))
                .clicked()
            {
                self.export_pdf(&ctx, &client, &note.id);
                ui.close();
            }
            ui.separator();
            if ui.button(tr("Supprimer", "Delete")).clicked() {
                let id = note.id.clone();
                if self.open.as_ref().is_some_and(|o| o.id == id) {
                    self.open = None;
                }
                self.run(&ctx, &client, {
                    let id = id.clone();
                    move |c| c.delete(&format!("/api/notes/{id}"))
                });
                env.toast(
                    &ctx,
                    tr("Mise à la corbeille", "Moved to the trash").into(),
                    Some(Box::new(move |c: &Client| {
                        let _ = c.post::<Value>(&format!("/api/notes/{id}/restore"), &json!({}));
                    })),
                );
                ui.close();
            }
        });
    }

    /// Saves the note as a Markdown file, chosen with the system's dialog.
    fn export(&self, client: &Client, id: &str) {
        let client = client.clone();
        let id = id.to_owned();
        std::thread::spawn(move || {
            let Ok(note) = client.get::<Note>(&format!("/api/notes/{id}")) else {
                return;
            };
            let name = if note.title.trim().is_empty() {
                "note".to_owned()
            } else {
                note.title.replace(['/', '\\', ':'], "-")
            };
            let Some(path) = rfd::FileDialog::new()
                .set_file_name(format!("{name}.md"))
                .add_filter("Markdown", &["md"])
                .save_file()
            else {
                return;
            };
            let title = if note.title.is_empty() {
                String::new()
            } else {
                format!("# {}\n\n", note.title)
            };
            let _ = std::fs::write(path, title + &rules::blocks_to_markdown(&note.blocks));
        });
    }

    /// Saves the note as a PDF, with its images and drawings, chosen with the system's dialog.
    fn export_pdf(&mut self, ctx: &egui::Context, client: &Client, id: &str) {
        let id = id.to_owned();
        self.run(ctx, client, move |c| {
            let note: Note = c.get(&format!("/api/notes/{id}"))?;
            let name = if note.title.trim().is_empty() {
                "note".to_owned()
            } else {
                note.title.replace(['/', '\\', ':'], "-")
            };
            let Some(path) = rfd::FileDialog::new()
                .set_file_name(format!("{name}.pdf"))
                .add_filter("PDF", &["pdf"])
                .save_file()
            else {
                return Ok(Value::Null);
            };
            let pdf = crate::pdf::render(&note.title, &note.blocks, |b| match b.kind.as_str() {
                "image" => c
                    .get_bytes(&format!("/api/attachments/{}", b.text))
                    .ok()
                    .and_then(|bytes| media::paper_picture(&bytes)),
                _ => media::drawing_picture(&drawing::parse(&b.text), 1600),
            })
            .map_err(|e| api::ApiError::Status(0, e))?;
            std::fs::write(path, pdf).map_err(|e| api::ApiError::Status(0, e.to_string()))?;
            Ok(Value::Null)
        });
    }

    fn trash_list(&mut self, ui: &mut egui::Ui, ctx: &egui::Context, client: &Client) {
        let notes = self.trash.data.clone().unwrap_or_default();
        ui.label(theme::muted(tr(
            "Les notes restent 30 jours dans la corbeille.",
            "Notes stay 30 days in the trash.",
        )));
        ui.add_space(6.0);
        egui::ScrollArea::vertical()
            .id_salt("trash")
            .max_height(ui.available_height() - 48.0)
            .show(ui, |ui| {
                if notes.is_empty() && !self.trash.loading() {
                    ui.label(theme::muted(tr(
                        "La corbeille est vide.",
                        "The trash is empty.",
                    )));
                }
                for note in &notes {
                    let title = if note.title.is_empty() {
                        tr("Sans titre", "Untitled")
                    } else {
                        &note.title
                    };
                    let resp = ui::row(ui, Icon::Trash, title, &note.preview, false);
                    resp.context_menu(|ui| {
                        if ui.button(tr("Restaurer", "Restore")).clicked() {
                            let id = note.id.clone();
                            self.run(ctx, client, move |c| {
                                c.post(&format!("/api/notes/{id}/restore"), &json!({}))
                            });
                            ui.close();
                        }
                        if ui
                            .button(tr("Supprimer définitivement", "Delete for good"))
                            .clicked()
                        {
                            let id = note.id.clone();
                            self.confirm = Some((
                                tf!(
                                    "Supprimer définitivement « {} » ?",
                                    "Delete “{}” for good?",
                                    title
                                ),
                                Box::new(move |c: &Client| c.delete(&format!("/api/trash/{id}"))),
                            ));
                            ui.close();
                        }
                    });
                    if resp.clicked() {
                        let id = note.id.clone();
                        self.run(ctx, client, move |c| {
                            c.post(&format!("/api/notes/{id}/restore"), &json!({}))
                        });
                    }
                }
            });
        if !notes.is_empty()
            && theme::ghost_button(
                ui,
                RichText::new(tr("Vider la corbeille", "Empty the trash")).color(pal().error),
            )
            .clicked()
        {
            self.confirm = Some((
                tr(
                    "Supprimer définitivement toutes les notes de la corbeille ?",
                    "Delete every note in the trash for good?",
                )
                .into(),
                Box::new(|c: &Client| c.delete("/api/trash")),
            ));
        }
    }

    // ── Column 3: the open note ─────────────────────────────────────────────

    fn editor(&mut self, ui: &mut egui::Ui, env: &mut Env) {
        let ctx = ui.ctx().clone();
        let Some(open) = &mut self.open else {
            crate::brand::backdrop(ui, ui.max_rect());
            ui.vertical_centered(|ui| {
                ui.add_space(ui.available_height() / 3.0);
                ui.label(theme::icon(Icon::NotebookPen, 36.0, pal().accent));
                ui.label(theme::muted(tr(
                    "Choisissez une note, ou créez-en une avec +.",
                    "Pick a note, or create one with +.",
                )));
            });
            return;
        };
        let now = ctx.input(|i| i.time);
        // The note as the server has it, unless it was changed here in the meantime (the
        // local text wins, and is saved over it).
        if open.load.poll()
            && let Some(note) = &open.load.data
            && open.dirty_since.is_none()
            && !open.saving.busy()
            && open.canvas.is_none()
            && open.edited < open.checked
        {
            // Block ids are made anew on each save: the text is what's compared.
            let segments = editor::segments(&note.blocks);
            if note.title != open.title || segments != open.segments {
                open.title = note.title.clone();
                open.segments = segments;
            }
        }
        // Every 30 s, and when the window comes back to the front, while nothing is waiting
        // to be saved: has another device changed it? Not more often: on the shared server
        // each check counts.
        // shortcut: fetches the whole note each time, fine for text; a "changed since"
        // route would spare big drawings.
        let refocused = ctx.input(|i| {
            i.events
                .iter()
                .any(|e| matches!(e, egui::Event::WindowFocused(true)))
        });
        if open.load.data.is_some()
            && !open.load.loading()
            && open.dirty_since.is_none()
            && !open.saving.busy()
            && open.canvas.is_none()
            && ctx.input(|i| i.focused)
        {
            if now - open.checked >= 30.0 || refocused {
                open.checked = now;
                let c = env.client.clone();
                let path = format!("/api/notes/{}", open.id);
                open.load.start(api::spawn(&ctx, move || c.get(&path)));
            }
            ctx.request_repaint_after(std::time::Duration::from_millis(500));
        }
        if open.load.data.is_none() {
            ui::error(ui, &open.load.error);
            if open.load.error.is_none() {
                ui.spinner();
            }
            return;
        }
        ui.horizontal(|ui| {
            // The note's typeface, for every note.
            let serif = &mut env.settings.note_serif;
            for (on, label) in [
                (false, tr("Sans serif", "Sans serif")),
                (true, tr("Serif", "Serif")),
            ] {
                let text = RichText::new(label).size(12.0).family(if on {
                    theme::serif()
                } else {
                    egui::FontFamily::Proportional
                });
                if ui.selectable_label(*serif == on, text).clicked() {
                    *serif = on;
                }
            }
            let status = if open.failed {
                RichText::new(tr("Non enregistré", "Not saved")).color(pal().error)
            } else if open.dirty_since.is_some() || open.saving.busy() {
                theme::muted(tr("Enregistrement…", "Saving…"))
            } else {
                theme::muted(tr("Enregistré", "Saved"))
            };
            ui.with_layout(egui::Layout::right_to_left(egui::Align::Center), |ui| {
                ui.label(status.size(12.0))
            });
        });
        ui.add_space(4.0);
        let serif = env.settings.note_serif;
        let mut link = None;
        // The page: a panel set off from the canvas, the text at a reading width inside.
        egui::Frame::new()
            .fill(pal().panel)
            .stroke(egui::Stroke::new(1.0, pal().hairline))
            .corner_radius(16)
            .inner_margin(Margin::symmetric(32, 24))
            .show(ui, |ui| {
                ui.set_min_size(ui.available_size());
                egui::ScrollArea::vertical()
                    .id_salt("editor")
                    .show(ui, |ui| {
                        // A reading width, never wider than the column.
                        ui.set_max_width(ui.available_width().min(720.0));
                        let title = ui.add(
                            egui::TextEdit::singleline(&mut open.title)
                                .font(egui::FontId::new(30.0, theme::display()))
                                .hint_text(tr("Titre", "Title"))
                                .frame(egui::Frame::NONE)
                                .desired_width(f32::INFINITY),
                        );
                        // Enter or ↓ in the title goes on to the text.
                        // (A single line lets go of the focus on Enter.)
                        let enter =
                            title.lost_focus() && ui.input(|i| i.key_pressed(egui::Key::Enter));
                        let down =
                            title.has_focus() && ui.input(|i| i.key_pressed(egui::Key::ArrowDown));
                        if (enter || down)
                            && let Some(i) = open
                                .segments
                                .iter()
                                .position(|s| matches!(s, Segment::Text(_)))
                        {
                            editor::focus(ui, i, 0);
                        }
                        ui.add_space(8.0);
                        self.titles.poll();
                        let titles: Vec<&str> = self
                            .titles
                            .data
                            .iter()
                            .flat_map(|g| &g.notes)
                            .filter(|n| n.id != open.id)
                            .map(|n| n.title.as_str())
                            .collect();
                        let out = editor::show(
                            ui,
                            &mut open.segments,
                            &mut open.canvas,
                            serif,
                            &mut self.images,
                            env.client,
                            &titles,
                        );
                        if out.linking && !self.linking {
                            let c = env.client.clone();
                            self.titles
                                .start(api::spawn(&ctx, move || c.get("/api/notes/graph")));
                        }
                        self.linking = out.linking;
                        link = out.open;
                        if let Some(after) = out.add_image_after
                            && open.adding_image.is_none()
                        {
                            open.adding_image =
                                Some((after, pick_image(&ctx, env.client, &open.id)));
                        }
                        if open.adding_image.is_some() {
                            media::sending(ui);
                        }
                        if title.changed() || out.changed {
                            open.dirty_since = Some(now);
                            open.edited = now;
                        }
                    });
            });
        if let Some(canvas) = &mut open.canvas
            && let Some(result) = canvas.show(&ctx)
        {
            if let (Some(d), Some(Segment::Drawing(json))) =
                (result, open.segments.get_mut(canvas.index))
            {
                *json = serde_json::to_string(&d).unwrap_or_default();
                open.dirty_since = Some(now);
                open.edited = now;
            }
            open.canvas = None;
        }
        if let Some((after, pending)) = &open.adding_image
            && let Some(result) = pending.poll()
        {
            let after = *after;
            open.adding_image = None;
            match result {
                Ok(Some(id)) => {
                    editor::insert_image(&mut open.segments, after, id);
                    open.dirty_since = Some(now);
                    open.edited = now;
                }
                Ok(None) => {}
                Err(e) => env.toast(&ctx, e.message(), None),
            }
        }
        if let Some(title) = link {
            self.follow_link(&ctx, env.client, title);
        }
    }

    /// Opens the note a [[link]] names (found by the server, by its title).
    fn follow_link(&mut self, ctx: &egui::Context, client: &Client, title: String) {
        let c = client.clone();
        let path = format!("/api/notes/by-title?title={}", api::encode(&title));
        self.following = Some((title, api::spawn(ctx, move || c.get(&path))));
    }

    // ── Dialogs ─────────────────────────────────────────────────────────────

    fn dialogs(&mut self, ctx: &egui::Context, client: &Client) {
        if let Some((prompt, value)) = &mut self.prompt {
            let title = match prompt {
                Prompt::NewFolder(_) => tr("Nouveau dossier", "New folder"),
                Prompt::RenameFolder(_) | Prompt::RenameNote(_) => tr("Renommer", "Rename"),
            };
            let mut done = None;
            egui::Modal::new(egui::Id::unique("notes-prompt")).show(ctx, |ui| {
                ui.set_width(360.0);
                ui.label(theme::title(title));
                let r = ui.add(
                    egui::TextEdit::singleline(value)
                        .desired_width(f32::INFINITY)
                        .margin(vec2(10.0, 8.0)),
                );
                r.request_focus();
                ui.add_space(8.0);
                ui.horizontal(|ui| {
                    if theme::primary_button(ui, "OK").clicked()
                        || ui.input(|i| i.key_pressed(egui::Key::Enter))
                    {
                        done = Some(true);
                    }
                    if theme::ghost_button(ui, tr("Annuler", "Cancel")).clicked()
                        || ui.input(|i| i.key_pressed(egui::Key::Escape))
                    {
                        done = Some(false);
                    }
                });
            });
            if let Some(ok) = done {
                let (prompt, value) = self.prompt.take().unwrap();
                let name = value.trim().to_owned();
                if ok && !name.is_empty() {
                    match prompt {
                        Prompt::NewFolder(parent) => self.run(ctx, client, move |c| {
                            c.post("/api/folders", &json!({ "name": name, "parentId": parent }))
                        }),
                        Prompt::RenameFolder(id) => self.run(ctx, client, move |c| {
                            c.patch(&format!("/api/folders/{id}"), &json!({ "name": name }))
                        }),
                        Prompt::RenameNote(id) => {
                            if let Some(open) = self.open.as_mut().filter(|o| o.id == id) {
                                open.title = name.clone();
                            }
                            self.run(ctx, client, move |c| {
                                c.patch(&format!("/api/notes/{id}"), &json!({ "title": name }))
                            });
                        }
                    }
                }
            }
        }
        if let Some((message, _)) = &self.confirm {
            let mut done = None;
            egui::Modal::new(egui::Id::unique("notes-confirm")).show(ctx, |ui| {
                ui.set_width(380.0);
                ui.label(RichText::new(message).size(15.0).color(pal().text));
                ui.label(theme::muted(tr(
                    "C’est définitif.",
                    "This can’t be undone.",
                )));
                ui.add_space(8.0);
                ui.horizontal(|ui| {
                    if theme::primary_button(ui, tr("Supprimer", "Delete")).clicked() {
                        done = Some(true);
                    }
                    if theme::ghost_button(ui, tr("Annuler", "Cancel")).clicked()
                        || ui.input(|i| i.key_pressed(egui::Key::Escape))
                    {
                        done = Some(false);
                    }
                });
            });
            if let Some(ok) = done {
                let (_, work) = self.confirm.take().unwrap();
                if ok {
                    self.open = None;
                    self.run(ctx, client, work);
                }
            }
        }
    }
}

/// A fixed-width column with its own scrolling.
/// A note dragged toward a folder: the payload, and its title following the pointer.
fn drag_note(resp: &egui::Response, note: &NoteSummary, title: &str) {
    if !resp.dragged() {
        return;
    }
    resp.dnd_set_drag_payload(note.id.clone());
    resp.ctx.set_cursor_icon(egui::CursorIcon::Grabbing);
    if let Some(pos) = resp.ctx.pointer_interact_pos() {
        egui::Area::new(egui::Id::unique("note-drag"))
            .order(egui::Order::Tooltip)
            .fixed_pos(pos + vec2(12.0, 8.0))
            .interactable(false)
            .show(&resp.ctx, |ui| {
                egui::Frame::new()
                    .fill(pal().selected)
                    .corner_radius(CornerRadius::same(8))
                    .inner_margin(Margin::symmetric(10, 6))
                    .show(ui, |ui| {
                        ui.label(theme::icon(Icon::FileText, 14.0, pal().text));
                        ui.label(RichText::new(title).color(pal().text));
                    });
            });
    }
}

/// Asks for an image file and sends it (scaled down first if it is a big photo); its
/// attachment id, or None when no file was chosen.
fn pick_image(ctx: &egui::Context, client: &Client, note_id: &str) -> Pending<Option<String>> {
    let c = client.clone();
    let note_id = note_id.to_owned();
    api::spawn(ctx, move || {
        let Some(path) = rfd::FileDialog::new()
            .add_filter("Image", &["png", "jpg", "jpeg", "svg"])
            .pick_file()
        else {
            return Ok(None);
        };
        let (bytes, mime) = media::prepare(&path).map_err(|e| api::ApiError::Status(0, e))?;
        let name = path.file_name().and_then(|n| n.to_str()).unwrap_or("image");
        let query = format!(
            "/api/attachments?noteId={note_id}&filename={}",
            api::encode(name)
        );
        let attachment: Value = c.upload(&query, mime, &bytes)?;
        Ok(attachment["id"].as_str().map(str::to_owned))
    })
}

fn pane_name(pane: u8) -> &'static str {
    match pane {
        0 => tr("Dossiers", "Folders"),
        1 => tr("Liste des notes", "Note list"),
        _ => tr("Note ouverte", "Open note"),
    }
}

/// A fixed-width column with its own scrolling, under a grip to drag it elsewhere: its rect
/// and the grip's response.
fn column(
    ui: &mut egui::Ui,
    width: f32,
    height: f32,
    pane: u8,
    add: impl FnOnce(&mut egui::Ui),
) -> (egui::Rect, egui::Response) {
    let r = ui.allocate_ui_with_layout(
        vec2(width, height),
        egui::Layout::top_down(egui::Align::Min),
        |ui| {
            ui.set_width(width);
            ui.set_min_height(height);
            let (rect, grip) = ui.allocate_exact_size(vec2(width, 12.0), Sense::drag());
            let grip = grip.on_hover_text(tf!(
                "Glissez pour déplacer « {} »",
                "Drag to move “{}”",
                pane_name(pane)
            ));
            ui.painter().text(
                rect.center(),
                egui::Align2::CENTER_CENTER,
                Icon::GripHorizontal.unicode().to_string(),
                egui::FontId::new(12.0, theme::icons()),
                if grip.hovered() || grip.dragged() {
                    pal().text
                } else {
                    pal().faint
                },
            );
            egui::Frame::new()
                .inner_margin(Margin::symmetric(4, 0))
                .show(ui, add);
            grip
        },
    );
    (r.response.rect, r.inner)
}

/// Folders in tree order, with their depth.
fn tree(folders: &[Folder]) -> Vec<(&Folder, usize)> {
    fn walk<'a>(
        all: &'a [Folder],
        parent: Option<&str>,
        depth: usize,
        out: &mut Vec<(&'a Folder, usize)>,
    ) {
        for f in all.iter().filter(|f| f.parent_id.as_deref() == parent) {
            out.push((f, depth));
            walk(all, Some(&f.id), depth + 1, out);
        }
    }
    let mut out = Vec::new();
    walk(folders, None, 0, &mut out);
    out
}
