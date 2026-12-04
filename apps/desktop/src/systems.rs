//! Systems: the user's systems and a shelf of templates (plain blocks in three-quarter view,
//! like the mobile app), a system's results and history, its steps, and a session run step
//! by step (tick, timer, write, rate).

use crate::api::{self, Client, Pending};
use crate::app::Env;
use crate::i18n::tr;
use crate::model::{Answer, Run, Step, System, SystemDetail, Template};
use crate::rules;
use crate::tf;
use crate::theme::{self, pal};
use crate::ui::{self, Action, Load};
use chrono::{DateTime, Local};
use eframe::egui::{
    self, Color32, CornerRadius, Pos2, Rect, RichText, Sense, Shape, Stroke, pos2, vec2,
};
use lucide_icons::Icon;
use serde_json::{Value, json};
use std::collections::BTreeMap;
use std::time::Instant;

fn template_icon(template: Option<&str>) -> Icon {
    match template {
        Some("pomodoro") => Icon::Timer,
        Some("active-recall") => Icon::Brain,
        Some("feynman") => Icon::Lightbulb,
        Some("exam-prep") => Icon::GraduationCap,
        Some("cornell") => Icon::NotebookPen,
        Some("weekly-review") => Icon::CalendarCheck,
        Some("project-kickoff") => Icon::Rocket,
        _ => Icon::Repeat,
    }
}

/// A cube seen from three-quarters, its icon on the front face; `lift` raises it.
fn cuboid(painter: &egui::Painter, rect: Rect, icon: Icon, lift: f32) {
    let [top, left, right, edge] = theme::cube_faces();
    let k = rect.width() / 200.0;
    // A unit edge of 90 (of the 200 wide square): from the top back corner (10) to the
    // bottom front one (190), the cube fills the square.
    let (h, u) = (1.0, 90.0 * k);
    let base = rect.top() + 100.0 * k - 6.0 * lift;
    let iso = |x: f32, y: f32, z: f32| {
        pos2(
            rect.center().x + (x - y) * 0.866 * u,
            base + ((x + y) * 0.5 - z) * u,
        )
    };
    // Ground shadow, smaller when lifted.
    let ground = pos2(rect.center().x, rect.top() + 190.0 * k);
    painter.add(Shape::ellipse_filled(
        ground,
        vec2(70.0 * k * (1.0 - 0.18 * lift), 7.0 * k),
        Color32::from_black_alpha(60),
    ));
    let face = |pts: Vec<Pos2>, fill: Color32| Shape::convex_polygon(pts, fill, Stroke::NONE);
    painter.add(face(
        vec![
            iso(0.0, 0.0, h),
            iso(1.0, 0.0, h),
            iso(1.0, 1.0, h),
            iso(0.0, 1.0, h),
        ],
        top,
    ));
    painter.add(face(
        vec![
            iso(0.0, 1.0, 0.0),
            iso(1.0, 1.0, 0.0),
            iso(1.0, 1.0, h),
            iso(0.0, 1.0, h),
        ],
        left,
    ));
    painter.add(face(
        vec![
            iso(1.0, 1.0, 0.0),
            iso(1.0, 0.0, 0.0),
            iso(1.0, 0.0, h),
            iso(1.0, 1.0, h),
        ],
        right,
    ));
    let stroke = Stroke::new(1.5 * k.max(0.6), edge);
    painter.add(Shape::line(
        vec![iso(0.0, 1.0, h), iso(1.0, 1.0, h), iso(1.0, 0.0, h)],
        stroke,
    ));
    painter.add(Shape::line_segment(
        [iso(1.0, 1.0, h), iso(1.0, 1.0, 0.0)],
        stroke,
    ));
    // The icon, printed on the front face (no shear in egui text: centred on the face).
    painter.text(
        iso(0.5, 1.0, h / 2.0),
        egui::Align2::CENTER_CENTER,
        icon.unicode().to_string(),
        egui::FontId::new(44.0 * k, theme::icons()),
        theme::ink_of("accent"),
    );
}

struct EditForm {
    id: Option<String>,
    title: String,
    description: String,
    steps: Vec<Step>,
}

struct Session {
    system: SystemDetail,
    run: Run,
    answers: BTreeMap<String, Answer>,
    index: usize,
    /// Since when the current step's timer runs.
    since: Option<Instant>,
    dirty: bool,
    save: Action,
    finish: Option<Pending<Run>>,
    /// When the session was finished (for the burst).
    done_at: Option<f64>,
}

#[derive(Default)]
pub struct Systems {
    started: bool,
    systems: Load<Vec<System>>,
    templates: Load<Vec<Template>>,
    detail: Option<(String, Load<SystemDetail>)>,
    session: Option<Session>,
    starting: Option<Pending<Run>>,
    edit: Option<EditForm>,
    preview: Option<Template>,
    action: Action,
    created: Option<Pending<System>>,
}

impl Systems {
    fn reload(&mut self, ctx: &egui::Context, client: &Client) {
        let c = client.clone();
        self.systems
            .start(api::spawn(ctx, move || c.get("/api/systems")));
        if let Some((id, load)) = &mut self.detail {
            let (c, path) = (client.clone(), format!("/api/systems/{id}"));
            load.start(api::spawn(ctx, move || c.get(&path)));
        }
    }

    fn open(&mut self, ctx: &egui::Context, client: &Client, id: &str) {
        let mut load = Load::default();
        let (c, path) = (client.clone(), format!("/api/systems/{id}"));
        load.start(api::spawn(ctx, move || c.get(&path)));
        self.detail = Some((id.to_owned(), load));
    }

    /// Starts a session of the open system, or resumes its unfinished one.
    fn launch(&mut self, ctx: &egui::Context, client: &Client, system: &SystemDetail) {
        let resume = system
            .history
            .iter()
            .find(|r| r.finished_at.is_none())
            .cloned();
        let (c, id) = (client.clone(), system.id.clone());
        self.starting = Some(api::spawn(ctx, move || match resume {
            Some(run) => Ok(run),
            None => c.post(&format!("/api/systems/{id}/runs"), &json!({})),
        }));
    }

    pub fn show(&mut self, ui: &mut egui::Ui, env: &mut Env) {
        let ctx = ui.ctx().clone();
        let client = env.client.clone();
        if !self.started {
            self.started = true;
            self.reload(&ctx, &client);
            let c = client.clone();
            self.templates
                .start(api::spawn(&ctx, move || c.get("/api/templates")));
            // Development: HELIX_SYSTEM opens that system (for screenshots).
            if let Ok(id) = std::env::var("HELIX_SYSTEM") {
                self.open(&ctx, &client, &id);
            }
        }
        self.systems.poll();
        self.templates.poll();
        if let Some((_, load)) = &mut self.detail {
            load.poll();
        }
        if let Some(result) = self.action.poll() {
            if let Err(e) = result {
                env.toast(&ctx, e.message(), None);
            }
            self.reload(&ctx, &client);
        }
        if let Some(result) = self.created.as_ref().and_then(Pending::poll) {
            self.created = None;
            match result {
                Ok(system) => {
                    self.reload(&ctx, &client);
                    self.open(&ctx, &client, &system.id);
                }
                Err(e) => env.toast(&ctx, e.message(), None),
            }
        }
        if let Some(result) = self.starting.as_ref().and_then(Pending::poll) {
            self.starting = None;
            match (
                result,
                self.detail.as_ref().and_then(|(_, l)| l.data.clone()),
            ) {
                (Ok(run), Some(system)) => {
                    let answers = run.answers.clone();
                    let index = system
                        .steps
                        .iter()
                        .position(|s| !answered(s, answers.get(&s.id)))
                        .unwrap_or(0);
                    self.session = Some(Session {
                        system,
                        run,
                        answers,
                        index,
                        since: None,
                        dirty: false,
                        save: Action::default(),
                        finish: None,
                        done_at: None,
                    });
                }
                (Err(e), _) => env.toast(&ctx, e.message(), None),
                _ => {}
            }
        }

        if self.session.is_some() {
            self.session_view(ui, &client);
        } else if self.detail.is_some() {
            self.detail_view(ui, &client);
        } else {
            self.shelf(ui, &client);
        }
        self.dialogs(&ctx, &client);
    }

    // ── The shelf ───────────────────────────────────────────────────────────

    fn shelf(&mut self, ui: &mut egui::Ui, client: &Client) {
        let ctx = ui.ctx().clone();
        let c = pal();
        let systems = self.systems.data.clone().unwrap_or_default();
        egui::ScrollArea::vertical().id_salt("shelf").show(ui, |ui| {
            crate::brand::section_hero(ui, tr("Systèmes", "Systems"), tr("Vos méthodes,", "Your methods,"), tr("qui progressent.", "getting better."));
            ui.label(theme::muted(tr(
                "Des méthodes à suivre étape par étape. Chaque session garde vos réponses, et vos résultats se suivent dans le temps.",
                "Methods to follow step by step. Each session keeps your answers, and your results show over time.",
            )));
            ui.add_space(12.0);
            ui.horizontal(|ui| {
                ui.label(theme::eyebrow(tr("Mes systèmes", "My systems")));
                ui.with_layout(egui::Layout::right_to_left(egui::Align::Center), |ui| {
                    if theme::ghost_button(ui, tr("+ Nouveau système", "+ New system")).clicked() {
                        self.edit = Some(EditForm { id: None, title: String::new(), description: String::new(), steps: vec![blank_step()] });
                    }
                });
            });
            ui::error(ui, &self.systems.error);
            if systems.is_empty() && !self.systems.loading() {
                ui.label(theme::muted(tr("Choisissez un modèle ci-dessous, ou créez votre propre système.", "Pick a template below, or build your own system.")));
            }
            let columns = ((ui.available_width() / 360.0).floor() as usize).clamp(1, 3);
            let mut open = None;
            for row in systems.chunks(columns) {
                ui.columns(columns, |cols| {
                    for (col, s) in cols.iter_mut().zip(row) {
                        let (rect, resp) = col.allocate_exact_size(vec2(col.available_width(), 104.0), Sense::click());
                        let p = col.painter_at(rect);
                        p.rect_filled(rect, CornerRadius::same(16), if resp.hovered() { c.fill_hover } else { c.panel });
                        cuboid(&p, Rect::from_min_size(rect.min + vec2(8.0, 8.0), vec2(88.0, 88.0)), template_icon(s.template.as_deref()), 0.0);
                        let x = rect.left() + 108.0;
                        let title = p.layout(s.title.clone(), egui::FontId::new(17.0, theme::display()), c.text, rect.right() - x - 12.0);
                        p.galley(pos2(x, rect.top() + 22.0), title, c.text);
                        let meta = tf!("{} étapes · {} sessions", "{} steps · {} sessions", s.steps.len(), s.runs);
                        p.text(pos2(x, rect.bottom() - 26.0), egui::Align2::LEFT_CENTER, meta, egui::FontId::proportional(12.0), c.muted);
                        if resp.clicked() {
                            open = Some(s.id.clone());
                        }
                    }
                });
                ui.add_space(10.0);
            }
            if let Some(id) = open {
                self.open(&ctx, client, &id);
            }

            let templates = self.templates.data.clone().unwrap_or_default();
            let added: Vec<Option<String>> = systems.iter().map(|s| s.template.clone()).collect();
            let shelf: Vec<&Template> = templates.iter().filter(|t| !added.contains(&Some(t.id.clone()))).collect();
            if !shelf.is_empty() {
                ui.add_space(16.0);
                ui.label(theme::eyebrow(tr("Modèles", "Templates")));
                let per_row = ((ui.available_width() / 190.0).floor() as usize).clamp(2, 6);
                for row in shelf.chunks(per_row) {
                    ui.columns(per_row, |cols| {
                        for (col, t) in cols.iter_mut().zip(row) {
                            let size = col.available_width().min(170.0);
                            let (rect, resp) = col.allocate_exact_size(vec2(col.available_width(), size + 44.0), Sense::click());
                            let lift = crate::motion::fade(&ctx, egui::Id::unique(("lift", &t.id)), resp.hovered(), 0.15);
                            let block = Rect::from_center_size(pos2(rect.center().x, rect.top() + size / 2.0), vec2(size, size));
                            cuboid(&col.painter_at(rect), block, template_icon(Some(&t.id)), lift);
                            col.painter().text(pos2(rect.center().x, rect.bottom() - 18.0), egui::Align2::CENTER_CENTER, t.title.get(), egui::FontId::new(13.5, theme::medium()), c.text);
                            if resp.on_hover_cursor(egui::CursorIcon::PointingHand).clicked() {
                                self.preview = Some((*t).clone());
                            }
                        }
                    });
                }
            }
        });
    }

    // ── One system ──────────────────────────────────────────────────────────

    fn detail_view(&mut self, ui: &mut egui::Ui, client: &Client) {
        let ctx = ui.ctx().clone();
        let c = pal();
        let Some((_, load)) = &self.detail else {
            return;
        };
        let Some(system) = load.data.clone() else {
            ui::error(ui, &load.error);
            ui.spinner();
            return;
        };
        if theme::ghost_button(ui, tr("← Systèmes", "← Systems")).clicked() {
            self.detail = None;
            return;
        }
        egui::ScrollArea::vertical()
            .id_salt("system")
            .show(ui, |ui| {
                ui.set_max_width(860.0);
                ui.horizontal(|ui| {
                    let (rect, _) = ui.allocate_exact_size(vec2(120.0, 120.0), Sense::hover());
                    cuboid(
                        &ui.painter_at(rect),
                        rect,
                        template_icon(system.template.as_deref()),
                        0.0,
                    );
                    ui.vertical(|ui| {
                        ui.label(theme::title(&system.title).size(26.0));
                        if !system.description.is_empty() {
                            ui.label(theme::muted(&system.description));
                        }
                        ui.add_space(8.0);
                        ui.horizontal(|ui| {
                            let open = system.history.iter().any(|r| r.finished_at.is_none());
                            if ui
                                .add_enabled_ui(self.starting.is_none(), |ui| {
                                    theme::primary_button(
                                        ui,
                                        if open {
                                            tr("Reprendre", "Resume")
                                        } else {
                                            tr("Lancer", "Start")
                                        },
                                    )
                                })
                                .inner
                                .clicked()
                            {
                                self.launch(&ctx, client, &system);
                            }
                            if theme::ghost_button(ui, tr("Modifier", "Edit")).clicked() {
                                self.edit = Some(EditForm {
                                    id: Some(system.id.clone()),
                                    title: system.title.clone(),
                                    description: system.description.clone(),
                                    steps: system.steps.clone(),
                                });
                            }
                        });
                    });
                });
                ui.add_space(12.0);

                // Results.
                let finished: Vec<&Run> = system
                    .history
                    .iter()
                    .filter(|r| r.finished_at.is_some())
                    .collect();
                ui::card(ui, |ui| {
                    ui.label(theme::eyebrow(tr("Résultats", "Results")));
                    if finished.is_empty() {
                        ui.label(theme::muted(tr(
                            "Lancez une première session pour voir vos résultats ici.",
                            "Run a first session to see your results here.",
                        )));
                        return;
                    }
                    let local = |iso: &str| {
                        DateTime::parse_from_rfc3339(iso)
                            .ok()
                            .map(|d| d.with_timezone(&Local).date_naive())
                    };
                    let today = Local::now().date_naive();
                    let monday = today
                        - chrono::Days::new(
                            chrono::Datelike::weekday(&today).num_days_from_monday() as u64,
                        );
                    let days: Vec<_> = finished
                        .iter()
                        .filter_map(|r| local(r.finished_at.as_deref()?))
                        .collect();
                    let this_week = days.iter().filter(|d| **d >= monday).count();
                    let scores: Vec<f32> = finished
                        .iter()
                        .take(12)
                        .rev()
                        .filter_map(|r| rules::run_score(&system.steps, r))
                        .collect();
                    let average = (!scores.is_empty())
                        .then(|| scores.iter().sum::<f32>() / scores.len() as f32);
                    ui.columns(4, |cols| {
                        let tiles = [
                            (finished.len().to_string(), tr("Sessions", "Sessions")),
                            (this_week.to_string(), tr("Cette semaine", "This week")),
                            (
                                rules::streak(&days, today).to_string(),
                                tr("Jours d’affilée", "Days in a row"),
                            ),
                            (
                                average.map_or("—".into(), |a| format!("{a:.1}/5")),
                                tr("Note moyenne", "Average rating"),
                            ),
                        ];
                        for (col, (value, label)) in cols.iter_mut().zip(tiles) {
                            egui::Frame::new()
                                .fill(c.fill)
                                .corner_radius(CornerRadius::same(12))
                                .inner_margin(12)
                                .show(col, |ui| {
                                    ui.set_width(ui.available_width());
                                    ui.label(theme::title(value).size(40.0));
                                    ui.label(theme::muted(label).size(12.0));
                                });
                        }
                    });
                    if scores.len() > 1 {
                        ui.add_space(8.0);
                        ui.label(
                            RichText::new(tr("Vos dernières notes", "Your last ratings"))
                                .family(theme::medium())
                                .color(c.text),
                        );
                        let (rect, _) = ui.allocate_exact_size(
                            vec2(ui.available_width().min(420.0), 90.0),
                            Sense::hover(),
                        );
                        let p = ui.painter_at(rect);
                        let bar_w = (rect.width() / scores.len() as f32 - 2.0).min(28.0);
                        for (i, s) in scores.iter().enumerate() {
                            let x = rect.left() + i as f32 * (bar_w + 2.0);
                            let h = (s / 5.0 * (rect.height() - 18.0)).max(4.0);
                            p.rect_filled(
                                Rect::from_min_size(pos2(x, rect.bottom() - h), vec2(bar_w, h)),
                                CornerRadius {
                                    nw: 4,
                                    ne: 4,
                                    sw: 0,
                                    se: 0,
                                },
                                theme::ink_of("accent"),
                            );
                            if i == scores.len() - 1 {
                                p.text(
                                    pos2(x + bar_w / 2.0, rect.bottom() - h - 8.0),
                                    egui::Align2::CENTER_CENTER,
                                    format!("{s:.1}"),
                                    egui::FontId::proportional(11.0),
                                    c.text,
                                );
                            }
                        }
                        p.hline(rect.x_range(), rect.bottom(), Stroke::new(1.0, c.hairline));
                    }
                });
                ui.add_space(12.0);
                ui.label(theme::eyebrow(tr("Étapes", "Steps")));
                for (i, s) in system.steps.iter().enumerate() {
                    let kind = kind_label(&s.kind);
                    let sub = if s.kind == "timer" {
                        format!("{} min", s.minutes.unwrap_or(25))
                    } else {
                        kind.into()
                    };
                    ui::row(
                        ui,
                        kind_icon(&s.kind),
                        &format!("{}. {}", i + 1, s.title),
                        &sub,
                        false,
                    );
                }
                if !system.history.is_empty() {
                    ui.add_space(12.0);
                    ui.label(theme::eyebrow(tr("Historique", "History")));
                    for r in &system.history {
                        let date = DateTime::parse_from_rfc3339(&r.started_at)
                            .map(|d| d.with_timezone(&Local).format("%d/%m %H:%M").to_string())
                            .unwrap_or_default();
                        let sub = match (&r.finished_at, rules::run_score(&system.steps, r)) {
                            (None, _) => tr("En cours", "In progress").to_owned(),
                            (Some(_), Some(s)) => format!("{s:.1}/5"),
                            (Some(_), None) => tr("Terminée", "Finished").to_owned(),
                        };
                        let resp = ui::row(ui, Icon::History, &date, &sub, false);
                        resp.context_menu(|ui| {
                            if ui
                                .button(tr("Supprimer cette session", "Delete this session"))
                                .clicked()
                            {
                                let id = r.id.clone();
                                self.run(&ctx, client, move |c| {
                                    c.delete(&format!("/api/runs/{id}"))
                                });
                                ui.close();
                            }
                        });
                    }
                }
                ui.add_space(16.0);
                if theme::ghost_button(
                    ui,
                    RichText::new(tr("Supprimer ce système", "Delete this system")).color(c.error),
                )
                .clicked()
                {
                    let id = system.id.clone();
                    self.detail = None;
                    self.run(&ctx, client, move |c| {
                        c.delete(&format!("/api/systems/{id}"))
                    });
                }
            });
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

    // ── A session ───────────────────────────────────────────────────────────

    fn session_view(&mut self, ui: &mut egui::Ui, client: &Client) {
        let ctx = ui.ctx().clone();
        let c = pal();
        let now = ctx.input(|i| i.time);
        let Some(s) = &mut self.session else { return };
        if let Some(result) = s.finish.as_ref().and_then(Pending::poll) {
            s.finish = None;
            if let Ok(run) = result {
                s.run = run;
                s.done_at = Some(now);
            }
        }
        s.save.poll();
        // Answers go to the server as they come (one call at a time).
        if s.dirty && !s.save.busy() {
            s.dirty = false;
            let (c2, id, body) = (
                client.clone(),
                s.run.id.clone(),
                json!({ "answers": s.answers }),
            );
            s.save.start(api::spawn(&ctx, move || {
                c2.patch(&format!("/api/runs/{id}"), &body)
            }));
        }

        let mut close = false;
        egui::ScrollArea::vertical()
            .id_salt("session")
            .show(ui, |ui| {
                ui.set_max_width(720.0);
                if s.run.finished_at.is_some() {
                    // Summary, with a burst of ink when it has just been finished.
                    if let Some(at) = s.done_at {
                        burst(ui, now - at);
                    }
                    ui.label(
                        RichText::new(tr("Session terminée", "Session complete"))
                            .family(theme::display())
                            .size(32.0)
                            .color(c.text),
                    );
                    let minutes = match (
                        DateTime::parse_from_rfc3339(&s.run.started_at),
                        s.run
                            .finished_at
                            .as_deref()
                            .map(DateTime::parse_from_rfc3339),
                    ) {
                        (Ok(a), Some(Ok(b))) => (b - a).num_minutes().max(1),
                        _ => 1,
                    };
                    let score = rules::run_score(
                        &s.system.steps,
                        &Run {
                            answers: s.answers.clone(),
                            ..s.run.clone()
                        },
                    );
                    ui.label(theme::muted(match score {
                        Some(v) => tf!(
                            "{} min · note {:.1}/5",
                            "{} min · rating {:.1}/5",
                            minutes,
                            v
                        ),
                        None => format!("{minutes} min"),
                    }));
                    ui.add_space(12.0);
                    for step in &s.system.steps {
                        let a = s.answers.get(&step.id).cloned().unwrap_or_default();
                        let text = match step.kind.as_str() {
                            "note" => a.note.unwrap_or_default(),
                            "rating" => a.value.map(|v| format!("{v}/5")).unwrap_or_default(),
                            "timer" => a
                                .seconds
                                .map(|v| format!("{} min", v / 60))
                                .unwrap_or_default(),
                            _ => {
                                if a.done == Some(true) {
                                    "✓".into()
                                } else {
                                    String::new()
                                }
                            }
                        };
                        if !text.is_empty() {
                            ui.label(theme::eyebrow(&step.title));
                            ui.label(RichText::new(text).color(c.text));
                            ui.add_space(6.0);
                        }
                    }
                    if theme::primary_button(ui, tr("Retour au système", "Back to the system"))
                        .clicked()
                    {
                        close = true;
                    }
                    if s.done_at.is_some_and(|t| now - t < 0.8) {
                        ctx.request_repaint();
                    }
                    return;
                }

                let total = s.system.steps.len();
                let step = s.system.steps[s.index].clone();
                ui.label(theme::muted(tf!(
                    "Étape {} sur {}",
                    "Step {} of {}",
                    s.index + 1,
                    total
                )));
                ui::progress(ui, (s.index + 1) as f32 / total as f32);
                ui.add_space(12.0);
                ui.label(
                    RichText::new(&step.title)
                        .family(theme::display())
                        .size(30.0)
                        .color(c.text),
                );
                if !step.detail.is_empty() {
                    ui.label(RichText::new(&step.detail).size(16.0));
                }
                ui.add_space(16.0);
                let answer = s.answers.entry(step.id.clone()).or_default();
                match step.kind.as_str() {
                    "note" => {
                        let mut text = answer.note.clone().unwrap_or_default();
                        if ui
                            .add(
                                egui::TextEdit::multiline(&mut text)
                                    .desired_rows(8)
                                    .desired_width(f32::INFINITY)
                                    .hint_text(tr("Votre réponse", "Your answer")),
                            )
                            .changed()
                        {
                            answer.note = Some(text);
                            s.dirty = true;
                        }
                    }
                    "rating" => {
                        ui.horizontal(|ui| {
                            for v in 1..=5u8 {
                                let on = answer.value == Some(v);
                                let text = RichText::new(v.to_string())
                                    .family(theme::display())
                                    .size(22.0)
                                    .color(if on { c.on_accent } else { c.text });
                                if ui
                                    .add(
                                        egui::Button::new(text)
                                            .fill(if on { c.accent } else { c.fill })
                                            .min_size(vec2(56.0, 56.0)),
                                    )
                                    .clicked()
                                {
                                    answer.value = Some(v);
                                    s.dirty = true;
                                }
                            }
                        });
                    }
                    "timer" => {
                        let total_s = step.minutes.unwrap_or(25) * 60;
                        let base = answer.seconds.unwrap_or(0);
                        // Reads the clock, so it keeps time while the window is hidden.
                        let running = s.since.map(|t| t.elapsed().as_secs() as u32).unwrap_or(0);
                        let elapsed = (base + running).min(total_s);
                        let left = total_s - elapsed;
                        ui.label(
                            RichText::new(format!("{:02}:{:02}", left / 60, left % 60))
                                .family(theme::display())
                                .size(72.0)
                                .color(if left == 0 { c.accent } else { c.text }),
                        );
                        ui::progress(ui, elapsed as f32 / total_s as f32);
                        ui.add_space(8.0);
                        if left == 0 && s.since.is_some() {
                            answer.seconds = Some(total_s);
                            s.since = None;
                            s.dirty = true;
                        }
                        ui.horizontal(|ui| {
                            if left > 0 {
                                let label = if s.since.is_some() {
                                    tr("Pause", "Pause")
                                } else {
                                    tr("Démarrer", "Start")
                                };
                                if theme::primary_button(ui, label).clicked() {
                                    if s.since.take().is_some() {
                                        answer.seconds = Some(elapsed);
                                        s.dirty = true;
                                    } else {
                                        s.since = Some(Instant::now());
                                    }
                                }
                            } else {
                                ui.label(
                                    RichText::new(tr("Temps écoulé", "Time’s up")).color(c.accent),
                                );
                            }
                            if elapsed > 0
                                && theme::ghost_button(ui, tr("Recommencer", "Start over"))
                                    .clicked()
                            {
                                s.since = None;
                                answer.seconds = Some(0);
                                s.dirty = true;
                            }
                        });
                        if s.since.is_some() {
                            ctx.request_repaint_after(std::time::Duration::from_millis(250));
                        }
                    }
                    _ => {
                        let done = answer.done == Some(true);
                        let label = RichText::new(tr("C’est fait", "Done"))
                            .family(theme::medium())
                            .color(if done { c.on_accent } else { c.text });
                        if ui
                            .add(
                                egui::Button::new(label)
                                    .fill(if done { c.accent } else { c.fill })
                                    .min_size(vec2(160.0, 44.0)),
                            )
                            .clicked()
                        {
                            answer.done = Some(!done);
                            s.dirty = true;
                        }
                    }
                }
                ui.add_space(24.0);
                ui.horizontal(|ui| {
                    if s.index > 0
                        && theme::ghost_button(ui, tr("← Précédent", "← Previous")).clicked()
                    {
                        s.since = None;
                        s.index -= 1;
                    }
                    if s.index + 1 < total {
                        if theme::primary_button(ui, tr("Suivant →", "Next →")).clicked() {
                            if let Some(t) = s.since.take() {
                                let a = s.answers.entry(step.id.clone()).or_default();
                                a.seconds =
                                    Some(a.seconds.unwrap_or(0) + t.elapsed().as_secs() as u32);
                                s.dirty = true;
                            }
                            s.index += 1;
                        }
                    } else if ui
                        .add_enabled_ui(s.finish.is_none(), |ui| {
                            theme::primary_button(ui, tr("Terminer", "Finish"))
                        })
                        .inner
                        .clicked()
                    {
                        let (c2, id, body) = (
                            client.clone(),
                            s.run.id.clone(),
                            json!({ "answers": s.answers, "finished": true }),
                        );
                        s.finish = Some(api::spawn(&ctx, move || {
                            c2.patch(&format!("/api/runs/{id}"), &body)
                        }));
                    }
                    if theme::ghost_button(
                        ui,
                        tr(
                            "Quitter (vos réponses sont gardées)",
                            "Leave (your answers are kept)",
                        ),
                    )
                    .clicked()
                    {
                        close = true;
                    }
                });
            });
        if close {
            self.session = None;
            self.reload(&ctx, client);
        }
    }

    // ── Dialogs ─────────────────────────────────────────────────────────────

    fn dialogs(&mut self, ctx: &egui::Context, client: &Client) {
        if let Some(t) = &self.preview {
            let mut choice = None;
            egui::Modal::new(egui::Id::unique("template")).show(ctx, |ui| {
                ui.set_width(460.0);
                let (rect, _) =
                    ui.allocate_exact_size(vec2(ui.available_width(), 150.0), Sense::hover());
                cuboid(
                    &ui.painter_at(rect),
                    Rect::from_center_size(rect.center(), vec2(150.0, 150.0)),
                    template_icon(Some(&t.id)),
                    0.0,
                );
                ui.label(theme::title(t.title.get()));
                ui.label(t.description.get());
                ui.add_space(8.0);
                for (i, s) in t.steps.iter().enumerate() {
                    let sub = if s.kind == "timer" {
                        format!("{} min", s.minutes.unwrap_or(25))
                    } else {
                        kind_label(&s.kind).into()
                    };
                    ui::row(
                        ui,
                        kind_icon(&s.kind),
                        &format!("{}. {}", i + 1, s.title.get()),
                        &sub,
                        false,
                    );
                }
                ui.add_space(8.0);
                ui.horizontal(|ui| {
                    if theme::primary_button(ui, tr("Ajouter ce système", "Add this system"))
                        .clicked()
                    {
                        choice = Some(true);
                    }
                    if theme::ghost_button(ui, tr("Fermer", "Close")).clicked()
                        || ui.input(|i| i.key_pressed(egui::Key::Escape))
                    {
                        choice = Some(false);
                    }
                });
            });
            if let Some(add) = choice {
                let t = self.preview.take().unwrap();
                if add {
                    let (c, body) = (client.clone(), t.to_system());
                    self.created = Some(api::spawn(ctx, move || c.post("/api/systems", &body)));
                }
            }
        }

        if let Some(form) = &mut self.edit {
            let mut choice = None;
            egui::Modal::new(egui::Id::unique("system-edit")).show(ctx, |ui| {
                ui.set_width(560.0);
                ui.label(theme::title(if form.id.is_some() {
                    tr("Modifier le système", "Edit the system")
                } else {
                    tr("Nouveau système", "New system")
                }));
                ui::field(ui, tr("Nom du système", "System name"), &mut form.title, "");
                ui::field(
                    ui,
                    tr("Description", "Description"),
                    &mut form.description,
                    "",
                );
                ui.add_space(8.0);
                ui.label(theme::eyebrow(tr("Étapes", "Steps")));
                let mut remove = None;
                let mut swap = None;
                let count = form.steps.len();
                egui::ScrollArea::vertical()
                    .max_height(360.0)
                    .show(ui, |ui| {
                        for (i, step) in form.steps.iter_mut().enumerate() {
                            egui::Frame::new()
                                .fill(pal().fill)
                                .corner_radius(CornerRadius::same(12))
                                .inner_margin(10)
                                .show(ui, |ui| {
                                    ui.horizontal(|ui| {
                                        ui.label(
                                            RichText::new(format!("{}", i + 1)).color(pal().accent),
                                        );
                                        ui.add(
                                            egui::TextEdit::singleline(&mut step.title)
                                                .hint_text(tr("Étape", "Step"))
                                                .desired_width(260.0),
                                        );
                                        for kind in ["check", "timer", "note", "rating"] {
                                            if ui::chip(ui, kind_label(kind), step.kind == kind)
                                                .clicked()
                                            {
                                                step.kind = kind.into();
                                            }
                                        }
                                    });
                                    ui.horizontal(|ui| {
                                        if step.kind == "timer" {
                                            let mut m = step.minutes.unwrap_or(25);
                                            ui.add(
                                                egui::DragValue::new(&mut m)
                                                    .range(1..=240)
                                                    .suffix(" min"),
                                            );
                                            step.minutes = Some(m);
                                        }
                                        ui.add(
                                            egui::TextEdit::singleline(&mut step.detail)
                                                .hint_text(tr(
                                                    "Consigne (facultatif)",
                                                    "Instructions (optional)",
                                                ))
                                                .desired_width(300.0),
                                        );
                                        if i > 0
                                            && theme::icon_button(
                                                ui,
                                                Icon::ArrowUp,
                                                tr("Monter", "Move up"),
                                            )
                                            .clicked()
                                        {
                                            swap = Some(i - 1);
                                        }
                                        if i + 1 < count
                                            && theme::icon_button(
                                                ui,
                                                Icon::ArrowDown,
                                                tr("Descendre", "Move down"),
                                            )
                                            .clicked()
                                        {
                                            swap = Some(i);
                                        }
                                        if count > 1
                                            && theme::icon_button(
                                                ui,
                                                Icon::X,
                                                tr("Retirer l’étape", "Remove the step"),
                                            )
                                            .clicked()
                                        {
                                            remove = Some(i);
                                        }
                                    });
                                });
                            ui.add_space(4.0);
                        }
                    });
                if let Some(i) = swap {
                    form.steps.swap(i, i + 1);
                }
                if let Some(i) = remove {
                    form.steps.remove(i);
                }
                if form.steps.len() < 50
                    && theme::ghost_button(ui, tr("+ Ajouter une étape", "+ Add a step")).clicked()
                {
                    form.steps.push(blank_step());
                }
                ui.add_space(8.0);
                let ready = !form.title.trim().is_empty()
                    && form.steps.iter().all(|s| !s.title.trim().is_empty());
                ui.horizontal(|ui| {
                    if ui
                        .add_enabled_ui(ready, |ui| {
                            theme::primary_button(ui, tr("Enregistrer", "Save"))
                        })
                        .inner
                        .clicked()
                    {
                        choice = Some(true);
                    }
                    if theme::ghost_button(ui, tr("Annuler", "Cancel")).clicked()
                        || ui.input(|i| i.key_pressed(egui::Key::Escape))
                    {
                        choice = Some(false);
                    }
                });
            });
            if let Some(save) = choice {
                let form = self.edit.take().unwrap();
                if save {
                    let steps: Vec<Step> = form
                        .steps
                        .into_iter()
                        .map(|mut s| {
                            s.title = s.title.trim().into();
                            if s.kind != "timer" {
                                s.minutes = None;
                            }
                            s
                        })
                        .collect();
                    let body = json!({ "title": form.title.trim(), "description": form.description, "steps": steps });
                    match form.id {
                        Some(id) => self.run(ctx, client, move |c| {
                            c.patch(&format!("/api/systems/{id}"), &body)
                        }),
                        None => {
                            let c = client.clone();
                            self.created =
                                Some(api::spawn(ctx, move || c.post("/api/systems", &body)));
                        }
                    }
                }
            }
        }
    }
}

fn blank_step() -> Step {
    Step {
        id: rules::new_id(),
        title: String::new(),
        detail: String::new(),
        kind: "check".into(),
        minutes: None,
    }
}

fn kind_label(kind: &str) -> &'static str {
    match kind {
        "timer" => tr("Minuteur", "Timer"),
        "note" => tr("Écrire", "Write"),
        "rating" => tr("Évaluer /5", "Rate /5"),
        _ => tr("À faire", "To do"),
    }
}

fn kind_icon(kind: &str) -> Icon {
    match kind {
        "timer" => Icon::Timer,
        "note" => Icon::PenLine,
        "rating" => Icon::Star,
        _ => Icon::SquareCheck,
    }
}

/// `answered` of the mobile app: whether a step is done, to resume where it was left.
fn answered(step: &Step, a: Option<&Answer>) -> bool {
    let Some(a) = a else { return false };
    match step.kind.as_str() {
        "check" => a.done == Some(true),
        "rating" => a.value.is_some(),
        "note" => a.note.as_deref().is_some_and(|n| !n.trim().is_empty()),
        _ => a.seconds.unwrap_or(0) >= step.minutes.unwrap_or(0) * 60,
    }
}

/// Ten dots of ink flying out from the top of the summary, for 0.6 s.
fn burst(ui: &egui::Ui, age: f64) {
    if age > 0.6 || !crate::motion::enabled() {
        return;
    }
    let t = (age / 0.6) as f32;
    let ease = 1.0 - (1.0 - t).powi(3);
    let centre = ui.max_rect().center_top() + vec2(0.0, 40.0);
    let inks = ["accent", "blush", "green", "blue", "text"];
    for i in 0..10 {
        let angle = std::f32::consts::TAU * i as f32 / 10.0;
        let d = (44.0 + (i % 3) as f32 * 14.0) * ease;
        let color = theme::ink_of(inks[i % 5]).gamma_multiply(1.0 - t);
        ui.painter().circle_filled(
            centre + vec2(angle.cos(), angle.sin()) * d,
            4.0 * (1.0 - 0.5 * t),
            color,
        );
    }
}
