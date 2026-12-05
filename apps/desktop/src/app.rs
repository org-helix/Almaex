//! The window: title bar, side menu, and the section on screen. Until the user is signed in
//! (and has answered the profile questions), the arrival screens take the whole window.

use crate::api::{self, Client, Pending};
use crate::i18n::{self, Lang, tr};
use crate::model::User;
use crate::onboarding::{Arrival, Outcome};
use crate::theme::{self, pal};
use crate::ui::Toast;
use crate::{cache, graph, motion, notes, planning, secrets, settings, systems, titlebar};
use eframe::egui::{self, CornerRadius, Margin, Sense, vec2};
use lucide_icons::Icon;
use serde::{Deserialize, Serialize};

#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(try_from = "SavedNoteFont", into = "&'static str")]
pub enum NoteFont {
    #[default]
    Sans,
    Serif,
    Mono,
}

impl NoteFont {
    pub fn family(self) -> egui::FontFamily {
        match self {
            Self::Sans => egui::FontFamily::Proportional,
            Self::Serif => theme::serif(),
            Self::Mono => egui::FontFamily::Monospace,
        }
    }
}

#[derive(Deserialize)]
#[serde(untagged)]
enum SavedNoteFont {
    Name(String),
    Legacy(bool),
}

impl TryFrom<SavedNoteFont> for NoteFont {
    type Error = &'static str;

    fn try_from(saved: SavedNoteFont) -> Result<Self, Self::Error> {
        match saved {
            SavedNoteFont::Legacy(true) => Ok(Self::Serif),
            SavedNoteFont::Legacy(false) => Ok(Self::Sans),
            SavedNoteFont::Name(name) => match name.as_str() {
                "sans" => Ok(Self::Sans),
                "serif" => Ok(Self::Serif),
                "mono" => Ok(Self::Mono),
                _ => Err("unknown note font"),
            },
        }
    }
}

impl From<NoteFont> for &'static str {
    fn from(font: NoteFont) -> Self {
        match font {
            NoteFont::Sans => "sans",
            NoteFont::Serif => "serif",
            NoteFont::Mono => "mono",
        }
    }
}

/// What is remembered between sessions (the token itself is in the system keychain).
#[derive(Serialize, Deserialize)]
#[serde(default)]
pub struct Settings {
    pub server: Option<String>,
    pub lang: Lang,
    pub dark: bool,
    /// None: follow the system's animation setting.
    pub motion: Option<bool>,
    pub notes_grid: bool,
    /// The sunset behind the welcome and empty screens: opacity 0 → 1, blur in its pixels.
    pub backdrop_opacity: f32,
    pub backdrop_blur: f32,
    pub tint: theme::Tint,
    /// Ask GitHub for a newer release at launch.
    pub check_updates: bool,
    #[serde(alias = "note_serif")]
    pub note_font: NoteFont,
    /// The side menu: its width, and on the right of the window rather than the left.
    pub sidebar_width: f32,
    pub sidebar_right: bool,
    /// The Notes columns from left to right (0 folders, 1 list, 2 open note), and the width
    /// of the folders and the list (the open note takes the rest).
    pub notes_order: [u8; 3],
    pub notes_widths: [f32; 2],
}

impl Default for Settings {
    fn default() -> Self {
        Settings {
            server: None,
            lang: i18n::system_lang(),
            dark: true,
            motion: None,
            notes_grid: false,
            backdrop_opacity: 0.5,
            backdrop_blur: 0.0,
            tint: theme::Tint::Sunset,
            check_updates: true,
            note_font: NoteFont::default(),
            sidebar_width: 232.0,
            sidebar_right: false,
            notes_order: [0, 1, 2],
            notes_widths: [220.0, 300.0],
        }
    }
}

#[cfg(test)]
#[test]
fn loads_legacy_note_font_from_eframe_storage() {
    struct Storage(String);

    impl eframe::Storage for Storage {
        fn get_string(&self, _: &str) -> Option<String> {
            Some(self.0.clone())
        }
        fn set_string(&mut self, _: &str, value: String) {
            self.0 = value;
        }
        fn remove_string(&mut self, _: &str) {
            self.0.clear();
        }
        fn flush(&mut self) {}
    }

    for (saved, font) in [
        ("(dark:false,note_serif:true)", NoteFont::Serif),
        ("(dark:false,note_serif:false)", NoteFont::Sans),
        ("(dark:false)", NoteFont::Sans),
        (r#"(dark:false,note_font:"mono")"#, NoteFont::Mono),
    ] {
        let mut storage = Storage(saved.into());
        let settings: Settings = eframe::get_value(&storage, "settings").unwrap();
        assert!(!settings.dark);
        assert_eq!(settings.note_font, font);
        eframe::set_value(&mut storage, "settings", &settings);
        let restored: Settings = eframe::get_value(&storage, "settings").unwrap();
        assert_eq!(restored.note_font, font);
    }
}

#[derive(Clone, Copy, PartialEq, Eq)]
pub enum Section {
    Notes,
    Graph,
    Planning,
    Tasks,
    Systems,
    Settings,
}

impl Section {
    fn label(self) -> &'static str {
        match self {
            Section::Notes => tr("Notes", "Notes"),
            Section::Graph => tr("Graphe", "Graph"),
            Section::Planning => tr("Planning", "Planning"),
            Section::Tasks => tr("Tâches", "Tasks"),
            Section::Systems => tr("Méthodes", "Methods"),
            Section::Settings => tr("Réglages", "Settings"),
        }
    }
    fn icon(self) -> Icon {
        match self {
            Section::Notes => Icon::FileText,
            Section::Graph => Icon::Waypoints,
            Section::Planning => Icon::CalendarDays,
            Section::Tasks => Icon::ListTodo,
            Section::Systems => Icon::BookOpen,
            Section::Settings => Icon::Settings,
        }
    }
}

enum Stage {
    /// Reading the account behind the saved session; no cached account was available.
    Starting,
    Offline(String),
    Arrival(Box<Arrival>),
    Ready,
}

/// What a toast's Undo button runs (on a worker thread).
pub type Undo = Box<dyn FnOnce(&Client) + Send>;
/// A toast and its Undo.
pub type ToastSlot = Option<(Toast, Option<Undo>)>;

/// What every section gets to work with.
pub struct Env<'a> {
    pub client: &'a Client,
    pub user: &'a mut User,
    pub settings: &'a mut Settings,
    pub toast: &'a mut ToastSlot,
    pub signed_out: &'a mut bool,
    pub updates: &'a mut crate::update::Updater,
}

impl Env<'_> {
    /// Shows a message; `undo` runs (on a worker thread) if its button is clicked.
    pub fn toast(&mut self, ctx: &egui::Context, text: String, undo: Option<Undo>) {
        let action = undo.is_some().then(|| tr("Annuler", "Undo").to_owned());
        *self.toast = Some((Toast::new(ctx, text, action), undo));
    }
}

pub struct App {
    settings: Settings,
    client: Option<Client>,
    cache: Option<cache::Cache>,
    cache_root: Option<std::path::PathBuf>,
    user: Option<User>,
    /// `/api/me` also runs behind Ready when a cached account let the window open offline.
    me: Option<Pending<User>>,
    undo: Option<Pending<()>>,
    stage: Stage,
    section: Section,
    notes: notes::Notes,
    graph: graph::Graph,
    planning: planning::Planning,
    systems: systems::Systems,
    settings_page: settings::SettingsPage,
    toast: ToastSlot,
    frames: u32,
    splash: crate::brand::Splash,
    updates: crate::update::Updater,
    script: Option<crate::devscript::Script>,
}

impl App {
    pub fn new(cc: &eframe::CreationContext<'_>) -> Self {
        let mut settings: Settings = cc
            .storage
            .and_then(|s| eframe::get_value(s, "settings"))
            .unwrap_or_default();
        let mut order = settings.notes_order;
        order.sort();
        if order != [0, 1, 2] {
            settings.notes_order = [0, 1, 2];
        }
        i18n::set_lang(settings.lang);
        theme::set_tint(&cc.egui_ctx, settings.tint);
        theme::install(&cc.egui_ctx, settings.dark);
        motion::set_enabled(
            &cc.egui_ctx,
            settings.motion.unwrap_or_else(motion::system_allows_motion),
        );

        // Development: HELIX_SERVER and HELIX_TOKEN open a session without the keychain.
        let dev = std::env::var("HELIX_SERVER")
            .ok()
            .zip(std::env::var("HELIX_TOKEN").ok());
        let session = dev.or_else(|| {
            settings
                .server
                .as_deref()
                .and_then(|s| secrets::load(s).map(|t| (s.to_owned(), t)))
        });
        let cache_root = cache::app_dir();
        let (client, session_cache, user, me, stage) = match session {
            Some((server, token)) => {
                let mut client = Client::new(&server, Some(token));
                let user = cache::restore_user(cache_root.as_deref(), &client.server);
                let session_cache = user
                    .as_ref()
                    .map(|user| cache::Cache::new(cache_root.clone(), &client.server, &user.id));
                if let Some(cache) = session_cache.clone() {
                    client = client.with_cache(cache);
                }
                let c = client.clone();
                let me = api::spawn(&cc.egui_ctx, move || c.get("/api/me"));
                // A persisted account opens its cached sections even while `/api/me` is offline.
                let stage = if user.is_some() {
                    Stage::Ready
                } else {
                    Stage::Starting
                };
                (Some(client), session_cache, user, Some(me), stage)
            }
            None => (
                None,
                None,
                None,
                None,
                Stage::Arrival(Box::new(Arrival::new(settings.server.clone()))),
            ),
        };
        let mut updates = crate::update::Updater::default();
        // Development builds stay off the network unless HELIX_UPDATE_FROM asks for a check.
        let dev_quiet = cfg!(debug_assertions) && std::env::var_os("HELIX_UPDATE_FROM").is_none();
        if settings.check_updates && !dev_quiet {
            updates.check(&cc.egui_ctx);
        }
        App {
            settings,
            client,
            cache: session_cache,
            cache_root,
            user,
            me,
            undo: None,
            stage,
            section: Section::Notes,
            notes: Default::default(),
            graph: Default::default(),
            planning: Default::default(),
            systems: Default::default(),
            settings_page: Default::default(),
            toast: None,
            frames: 0,
            splash: Default::default(),
            updates,
            script: crate::devscript::Script::from_env(),
        }
    }

    fn reset_sections(&mut self) {
        self.notes = Default::default();
        self.graph = Default::default();
        self.planning = Default::default();
        self.systems = Default::default();
        self.settings_page = Default::default();
        self.toast = None;
    }

    fn adopt_user(&mut self, user: User) {
        let Some(server) = self.client.as_ref().map(|client| client.server.clone()) else {
            return;
        };
        let same_scope = self
            .cache
            .as_ref()
            .is_some_and(|cache| cache.belongs(&server, &user.id));
        if !same_scope {
            if let Some(old) = self.cache.take() {
                old.deactivate();
            }
            if self.user.is_some() {
                self.reset_sections();
            }
            self.cache = Some(cache::Cache::new(
                self.cache_root.clone(),
                &server,
                &user.id,
            ));
        }
        if let Some(cache) = &self.cache {
            cache.remember_user(&user);
            if let Some(client) = self.client.take() {
                self.client = Some(client.with_cache(cache.clone()));
            }
        }
        self.user = Some(user);
    }

    fn sign_out(&mut self, forget_token: bool) {
        if let (Some(server), true) = (&self.settings.server, forget_token) {
            if let Some(client) = self.client.clone() {
                // Ends the session on the server too; the window doesn't wait for it.
                std::thread::spawn(move || {
                    let _ = client
                        .post::<serde_json::Value>("/api/auth/logout", &serde_json::json!({}));
                });
            }
            secrets::forget(server);
        }
        self.me = None;
        self.undo = None;
        if let Some(cache) = self.cache.take() {
            cache.clear();
        }
        self.client = None;
        self.user = None;
        self.reset_sections();
        self.stage = Stage::Arrival(Box::new(Arrival::new(self.settings.server.clone())));
    }

    fn sidebar(&mut self, ui: &mut egui::Ui) {
        let c = pal();
        egui::Frame::new()
            .fill(c.panel)
            .corner_radius(CornerRadius::same(16))
            .inner_margin(Margin::same(12))
            .show(ui, |ui| {
                ui.set_width(ui.available_width());
                ui.set_min_height(ui.available_height());
                // The liquid goes under the entries; it is drawn once their hover is known.
                let water = ui.painter().add(egui::Shape::Noop);
                self.sidebar_grip(ui);
                let mut active = None;
                for section in [
                    Section::Notes,
                    Section::Graph,
                    Section::Planning,
                    Section::Tasks,
                    Section::Systems,
                    Section::Settings,
                ] {
                    if section == Section::Settings {
                        // Settings at the very bottom, the update card just above it (its
                        // height is the one of the last frame).
                        let id = egui::Id::unique("update-card-height");
                        let card: f32 = ui.data(|d| d.get_temp(id)).unwrap_or(0.0);
                        ui.add_space((ui.available_height() - 44.0 - card).max(8.0));
                        let top = ui.cursor().top();
                        self.updates.banner(ui);
                        let height = ui.cursor().top() - top;
                        ui.data_mut(|d| d.insert_temp(id, height));
                    }
                    active = self.nav_item(ui, section).or(active);
                }
                // A little liquid rests at the bottom of the menu, and rises while the pointer is
                // anywhere over it (HELIX_HOVER, in development, shows it so).
                let panel = ui.min_rect().expand(12.0);
                let hovered =
                    ui.rect_contains_pointer(panel) || std::env::var_os("HELIX_HOVER").is_some();
                let rise = motion::fade(ui.ctx(), egui::Id::unique("nav-water"), hovered, 0.6);
                let level = 0.05 + 0.13 * rise;
                let t = if motion::enabled() {
                    ui.ctx()
                        .request_repaint_after(std::time::Duration::from_millis(33));
                    ui.input(|i| i.time) as f32
                } else {
                    0.0
                };
                // Hovered, the water catches the light: lighter, with a bright crest, like the sunset.
                let c = pal();
                let deep = c.accent;
                let lit = c.highlight;
                let back = deep
                    .gamma_multiply(0.1)
                    .lerp_to_gamma(lit.gamma_multiply(0.2), rise);
                let front = deep
                    .gamma_multiply(0.2)
                    .lerp_to_gamma(lit.gamma_multiply(0.32), rise);
                let crest = lit.gamma_multiply(0.15 + 0.45 * rise);
                let none = egui::Color32::TRANSPARENT;
                ui.painter().set(
                    water,
                    egui::Shape::Vec(vec![
                        crate::brand::liquid(
                            panel,
                            16.0,
                            level + 0.012,
                            t * 0.8 + 1.7,
                            5.0,
                            back,
                            none,
                        ),
                        crate::brand::liquid(panel, 16.0, level, t, 5.0, front, crest),
                    ]),
                );
                // The red mark glides to the open section.
                if let Some(rect) = active {
                    let y = motion::glide(
                        ui.ctx(),
                        egui::Id::unique("nav-mark"),
                        rect.center().y,
                        0.2,
                        false,
                    );
                    ui.painter().rect_filled(
                        egui::Rect::from_center_size(
                            egui::pos2(rect.left() + 1.5, y),
                            vec2(3.0, 18.0),
                        ),
                        CornerRadius::same(2),
                        theme::ink_of("accent"),
                    );
                }
            });
    }

    /// The grip on top of the side menu: dragged to the other half of the window, it moves
    /// the menu to that side.
    fn sidebar_grip(&mut self, ui: &mut egui::Ui) {
        let c = pal();
        let (rect, resp) = ui.allocate_exact_size(vec2(ui.available_width(), 16.0), Sense::drag());
        let resp = resp.on_hover_text(tr(
            "Glissez pour placer le menu de l’autre côté",
            "Drag to move the menu to the other side",
        ));
        let hot = resp.hovered() || resp.dragged();
        ui.painter().text(
            rect.center(),
            egui::Align2::CENTER_CENTER,
            Icon::GripHorizontal.unicode().to_string(),
            egui::FontId::new(14.0, theme::icons()),
            if hot { c.text } else { c.faint },
        );
        if hot {
            ui.ctx().set_cursor_icon(if resp.dragged() {
                egui::CursorIcon::Grabbing
            } else {
                egui::CursorIcon::Grab
            });
        }
        let Some(pointer) = ui.ctx().pointer_latest_pos() else {
            return;
        };
        let screen = ui.ctx().content_rect();
        let right = pointer.x > screen.center().x;
        if resp.dragged() && right != self.settings.sidebar_right {
            // Where the menu will go.
            let w = self.settings.sidebar_width;
            let zone = if right {
                egui::Rect::from_min_max(
                    egui::pos2(screen.right() - w, titlebar::HEIGHT),
                    screen.max,
                )
            } else {
                egui::Rect::from_min_max(
                    egui::pos2(screen.left(), titlebar::HEIGHT),
                    egui::pos2(screen.left() + w, screen.bottom()),
                )
            };
            ui.ctx()
                .layer_painter(egui::LayerId::new(
                    egui::Order::Foreground,
                    egui::Id::unique("nav-drop"),
                ))
                .rect(
                    zone.shrink(8.0),
                    CornerRadius::same(16),
                    c.accent.gamma_multiply(0.12),
                    egui::Stroke::new(1.5, c.accent),
                    egui::StrokeKind::Inside,
                );
        }
        if resp.drag_stopped() {
            self.settings.sidebar_right = right;
        }
    }

    /// One entry of the side menu: its rect when it is the open section, and whether it is hovered.
    fn nav_item(&mut self, ui: &mut egui::Ui, section: Section) -> Option<egui::Rect> {
        let c = pal();
        let on = self.section == section;
        let (rect, resp) = ui.allocate_exact_size(vec2(ui.available_width(), 40.0), Sense::click());
        let p = ui.painter();
        let fill = if on {
            c.selected
        } else if resp.hovered() {
            c.fill
        } else {
            egui::Color32::TRANSPARENT
        };
        p.rect_filled(rect, CornerRadius::same(10), fill);
        let color = if on { c.text } else { c.muted };
        p.text(
            rect.left_center() + vec2(14.0, 0.0),
            egui::Align2::LEFT_CENTER,
            section.icon().unicode().to_string(),
            egui::FontId::new(17.0, theme::icons()),
            color,
        );
        p.text(
            rect.left_center() + vec2(42.0, 0.0),
            egui::Align2::LEFT_CENTER,
            section.label(),
            egui::FontId::new(14.0, theme::medium()),
            color,
        );
        if resp.clicked() {
            self.section = section;
        }
        ui.add_space(4.0);
        on.then_some(rect)
    }
}

impl eframe::App for App {
    fn raw_input_hook(&mut self, ctx: &egui::Context, input: &mut egui::RawInput) {
        if let Some(script) = &mut self.script {
            script.play(ctx, input);
        }
    }

    fn on_exit(&mut self) {
        if let Some(client) = &self.client {
            self.notes.save_before_exit(client);
        }
        // An update downloaded: its installer, or the new app, takes over from here.
        if let Some(mut next) = self.updates.on_exit.take() {
            let _ = next.spawn();
        }
    }

    fn save(&mut self, storage: &mut dyn eframe::Storage) {
        eframe::set_value(storage, "settings", &self.settings);
    }

    fn ui(&mut self, ui: &mut egui::Ui, _frame: &mut eframe::Frame) {
        let ctx = ui.ctx().clone();
        i18n::set_lang(self.settings.lang);
        crate::brand::set_backdrop(self.settings.backdrop_opacity, self.settings.backdrop_blur);
        self.dev_screenshot(&ctx);

        if self.undo.as_ref().and_then(Pending::poll).is_some() {
            self.undo = None;
            // The undo mutation has finished: no older GET can bring the deleted note back.
            self.notes.reload_all();
        }
        if let Some(result) = self.me.as_ref().and_then(Pending::poll) {
            self.me = None;
            match result {
                Ok(user) => {
                    let waiting = matches!(&self.stage, Stage::Starting | Stage::Offline(_));
                    let has_profile = user.profile.is_some();
                    self.adopt_user(user);
                    if waiting {
                        self.stage = if has_profile {
                            Stage::Ready
                        } else {
                            Stage::Arrival(Box::new(Arrival::profile(None)))
                        };
                    }
                }
                Err(api::ApiError::Status(401, _)) => self.sign_out(true),
                Err(e) => {
                    if matches!(&self.stage, Stage::Starting | Stage::Offline(_)) {
                        self.stage = Stage::Offline(e.message());
                    }
                    // Ready keeps showing its cached account and data, without an offline modal.
                }
            }
        }

        let window = ui.max_rect();
        let title = match &self.stage {
            Stage::Ready => self.section.label(),
            _ => "",
        };
        egui::Panel::top("titlebar")
            .exact_size(titlebar::HEIGHT)
            .show_separator_line(pal().dark)
            .frame(egui::Frame::new().fill(pal().canvas))
            .show(ui, |ui| titlebar::show(ui, title));

        let ready = matches!(self.stage, Stage::Ready);
        let writing_fullscreen = self.section == Section::Notes && self.notes.note_fullscreen(&ctx);
        if ready && !writing_fullscreen {
            // Drag its inner edge to resize it, its grip to move it to the other side.
            let right = self.settings.sidebar_right;
            let panel = if right {
                egui::Panel::right("nav-right")
            } else {
                egui::Panel::left("nav-left")
            };
            let (outer, inner) = if right { (12, 0) } else { (0, 12) };
            let nav = panel
                .resizable(true)
                .size_range(180.0..=360.0)
                .default_size(self.settings.sidebar_width)
                .show_separator_line(false)
                .frame(egui::Frame::new().fill(pal().canvas).inner_margin(Margin {
                    left: inner,
                    right: outer,
                    top: 4,
                    bottom: 12,
                }))
                .show(ui, |ui| self.sidebar(ui));
            self.settings.sidebar_width = nav.response.rect.width();
        }

        let mut signed_out = false;
        egui::CentralPanel::no_frame().show(ui, |ui| {
            egui::Frame::new()
                .fill(pal().canvas)
                .inner_margin(Margin::same(12))
                .show(ui, |ui| {
                    ui.set_min_size(ui.available_size());
                    self.section_or_arrival(ui, &ctx, &mut signed_out);
                });
        });
        titlebar::resize_edges(ui, window);
        let below_titlebar = ctx.content_rect().with_min_y(titlebar::HEIGHT);
        let loading = matches!(self.stage, Stage::Starting);
        self.splash.show(&ctx, below_titlebar, loading);

        if let Some((toast, _)) = &self.toast {
            match toast.show(&ctx) {
                Some(true) => {
                    if let (Some((_, Some(undo))), Some(client)) =
                        (self.toast.take(), self.client.clone())
                    {
                        self.undo = Some(api::spawn(&ctx, move || {
                            undo(&client);
                            Ok(())
                        }));
                    }
                }
                Some(false) => self.toast = None,
                None => {}
            }
        }
        if signed_out {
            self.sign_out(true);
        }
    }
}

impl App {
    /// Development only: `HELIX_SCREENSHOT=out.png` saves the window after it has settled
    /// and quits; `HELIX_SECTION=planning` (notes, systems, settings) opens that section.
    fn dev_screenshot(&mut self, ctx: &egui::Context) {
        let Ok(path) = std::env::var("HELIX_SCREENSHOT") else {
            return;
        };
        self.frames += 1;
        if self.frames == 1 {
            self.section = match std::env::var("HELIX_SECTION").as_deref() {
                Ok("planning") => Section::Planning,
                Ok("tasks") => Section::Tasks,
                Ok("graph") => Section::Graph,
                Ok("systems") => Section::Systems,
                Ok("settings") => Section::Settings,
                _ => Section::Notes,
            };
            // HELIX_TINT=2 shows the third colour theme.
            if let Some(tint) = std::env::var("HELIX_TINT")
                .ok()
                .and_then(|t| t.parse::<usize>().ok())
            {
                self.settings.tint = theme::Tint::ALL[tint % theme::Tint::ALL.len()];
                theme::set_tint(ctx, self.settings.tint);
            }
        }
        let wait: u32 = std::env::var("HELIX_FRAMES")
            .ok()
            .and_then(|f| f.parse().ok())
            .unwrap_or(90);
        if self.frames == wait {
            ctx.request_screenshot(move |image| {
                let bytes: Vec<u8> = image.pixels.iter().flat_map(|p| p.to_array()).collect();
                let [w, h] = image.size;
                let _ = image::save_buffer(
                    &path,
                    &bytes,
                    w as u32,
                    h as u32,
                    image::ExtendedColorType::Rgba8,
                );
                std::process::exit(0);
            });
        }
        std::thread::sleep(std::time::Duration::from_millis(16));
        ctx.request_repaint();
    }

    fn section_or_arrival(
        &mut self,
        ui: &mut egui::Ui,
        ctx: &egui::Context,
        signed_out: &mut bool,
    ) {
        match &mut self.stage {
            Stage::Starting => {
                ui.centered_and_justified(|ui| ui.spinner());
            }
            Stage::Offline(message) => {
                let message = message.clone();
                ui.vertical_centered(|ui| {
                    ui.add_space(ui.available_height() / 3.0);
                    ui.label(theme::title(tr(
                        "Pas de connexion au serveur",
                        "No connection to the server",
                    )));
                    ui.label(theme::muted(message));
                    ui.add_space(12.0);
                    if theme::primary_button(ui, tr("Réessayer", "Try again")).clicked()
                        && let Some(client) = self.client.clone()
                    {
                        self.me = Some(api::spawn(ctx, move || client.get("/api/me")));
                        self.stage = Stage::Starting;
                    }
                    if theme::ghost_button(ui, tr("Se déconnecter", "Sign out")).clicked() {
                        *signed_out = true;
                    }
                });
            }
            Stage::Arrival(arrival) => match arrival.show(ui, self.client.as_ref()) {
                Some(Outcome::SignedIn(server, session)) => {
                    secrets::save(&server, &session.token);
                    self.settings.server = Some(server.clone());
                    self.me = None;
                    self.client = Some(Client::new(&server, Some(session.token)));
                    let has_profile = session.user.profile.is_some();
                    self.adopt_user(session.user);
                    self.stage = if has_profile {
                        Stage::Ready
                    } else {
                        Stage::Arrival(Box::new(Arrival::profile(None)))
                    };
                }
                Some(Outcome::Profile(user)) => {
                    self.adopt_user(user);
                    self.stage = Stage::Ready;
                }
                None => {}
            },
            Stage::Ready => {
                let (Some(client), Some(user)) = (self.client.clone(), self.user.as_mut()) else {
                    return;
                };
                let mut env = Env {
                    client: &client,
                    user,
                    settings: &mut self.settings,
                    toast: &mut self.toast,
                    signed_out,
                    updates: &mut self.updates,
                };
                crate::focus::tick(ctx);
                if self.section != Section::Notes {
                    // A note being written keeps saving while another section is open.
                    self.notes.autosave(ctx, &client);
                }
                match self.section {
                    Section::Notes => self.notes.show(ui, &mut env),
                    Section::Graph => {
                        if let Some(id) = self.graph.show(ui, &mut env) {
                            self.notes.open_note(ctx, &client, &id);
                            self.section = Section::Notes;
                        }
                    }
                    Section::Planning => self.planning.show(ui, &mut env),
                    Section::Tasks => self.planning.show_tasks(ui, &mut env),
                    Section::Systems => self.systems.show(
                        ui,
                        env.user
                            .profile
                            .as_ref()
                            .map_or(&[], |profile| profile.goals.as_slice()),
                    ),
                    Section::Settings => self.settings_page.show(ui, &mut env),
                }
            }
        }
    }
}
