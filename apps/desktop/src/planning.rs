//! Planning: the day hour by hour (drag across the hours to plan a block), the task list,
//! the goals, and the calendars (iCal in, a private feed out). Same data as the mobile app.

use crate::api::{self, Client};
use crate::app::Env;
use crate::i18n::tr;
use crate::model::{CalendarEvents, CalendarSub, FeedUrl, Goal, Task, Timeblock};
use crate::rules::{self, Section};
use crate::tf;
use crate::theme::{self, pal};
use crate::ui::{self, Action, Load};
use chrono::{DateTime, Datelike, Days, Local, NaiveDate, NaiveTime, TimeZone, Timelike};
use eframe::egui::{self, CornerRadius, Rect, RichText, Sense, Stroke, pos2, vec2};
use lucide_icons::Icon;
use serde_json::{Value, json};

const HOUR: f32 = 56.0;
const GUTTER: f32 = 56.0;

#[derive(Clone, Copy, PartialEq)]
enum View {
    Day,
    Tasks,
    Goals,
    Calendars,
}

struct BlockForm {
    id: Option<String>,
    title: String,
    start: (u32, u32),
    end: (u32, u32),
    task: Option<String>,
}

struct TaskForm {
    task: Task,
    title: String,
    due: Option<NaiveDate>,
    goal: Option<String>,
}

struct GoalForm {
    id: Option<String>,
    title: String,
    description: String,
    target: Option<NaiveDate>,
    done: bool,
    new_task: String,
}

pub struct Planning {
    started: bool,
    view: View,
    day: NaiveDate,
    tasks: Load<Vec<Task>>,
    goals: Load<Vec<Goal>>,
    blocks: Load<Vec<Timeblock>>,
    events: Load<CalendarEvents>,
    subs: Load<Vec<CalendarSub>>,
    feed: Load<FeedUrl>,
    action: Action,
    new_task: String,
    show_done: bool,
    block: Option<BlockForm>,
    task: Option<TaskForm>,
    goal: Option<GoalForm>,
    drag: Option<(f32, f32)>,
    cal_name: String,
    cal_url: String,
    scrolled: bool,
}

impl Default for Planning {
    fn default() -> Self {
        Planning {
            started: false,
            view: View::Day,
            day: Local::now().date_naive(),
            tasks: Load::default(),
            goals: Load::default(),
            blocks: Load::default(),
            events: Load::default(),
            subs: Load::default(),
            feed: Load::default(),
            action: Action::default(),
            new_task: String::new(),
            show_done: false,
            block: None,
            task: None,
            goal: None,
            drag: None,
            cal_name: String::new(),
            cal_url: String::new(),
            scrolled: false,
        }
    }
}

/// Local midnight of `day`, as an RFC 3339 instant.
fn midnight(day: NaiveDate) -> DateTime<Local> {
    Local
        .from_local_datetime(&day.and_time(NaiveTime::MIN))
        .earliest()
        .unwrap_or_else(Local::now)
}

fn at(day: NaiveDate, (h, m): (u32, u32)) -> DateTime<Local> {
    midnight(day) + chrono::Duration::minutes(i64::from(h * 60 + m))
}

fn parse(iso: &str) -> Option<DateTime<Local>> {
    DateTime::parse_from_rfc3339(iso)
        .ok()
        .map(|d| d.with_timezone(&Local))
}

fn day_label(day: NaiveDate) -> String {
    const DAYS_FR: [&str; 7] = [
        "lundi", "mardi", "mercredi", "jeudi", "vendredi", "samedi", "dimanche",
    ];
    const DAYS_EN: [&str; 7] = [
        "Monday",
        "Tuesday",
        "Wednesday",
        "Thursday",
        "Friday",
        "Saturday",
        "Sunday",
    ];
    const MONTHS_FR: [&str; 12] = [
        "janvier",
        "février",
        "mars",
        "avril",
        "mai",
        "juin",
        "juillet",
        "août",
        "septembre",
        "octobre",
        "novembre",
        "décembre",
    ];
    const MONTHS_EN: [&str; 12] = [
        "January",
        "February",
        "March",
        "April",
        "May",
        "June",
        "July",
        "August",
        "September",
        "October",
        "November",
        "December",
    ];
    let w = day.weekday().num_days_from_monday() as usize;
    let m = day.month0() as usize;
    let label = tf!(
        "{} {} {}",
        "{}, {} {}",
        tr(DAYS_FR[w], DAYS_EN[w]),
        day.day(),
        tr(MONTHS_FR[m], MONTHS_EN[m])
    );
    // A date that starts a line takes a capital.
    let mut chars = label.chars();
    chars
        .next()
        .map(|c| c.to_uppercase().chain(chars).collect())
        .unwrap_or_default()
}

fn short_day(key: &str) -> String {
    let today = Local::now().date_naive();
    match NaiveDate::parse_from_str(key, "%Y-%m-%d") {
        Ok(d) if d == today => tr("Aujourd’hui", "Today").into(),
        Ok(d) if Some(d) == today.checked_add_days(Days::new(1)) => tr("Demain", "Tomorrow").into(),
        Ok(d) => format!("{:02}/{:02}", d.day(), d.month()),
        Err(_) => key.into(),
    }
}

impl Planning {
    fn reload(&mut self, ctx: &egui::Context, client: &Client) {
        let c = client.clone();
        self.tasks
            .start(api::spawn(ctx, move || c.get("/api/tasks")));
        let c = client.clone();
        self.goals
            .start(api::spawn(ctx, move || c.get("/api/goals")));
        self.reload_day(ctx, client);
        let c = client.clone();
        self.subs
            .start(api::spawn(ctx, move || c.get("/api/calendars")));
    }

    fn reload_day(&mut self, ctx: &egui::Context, client: &Client) {
        let from = midnight(self.day).to_rfc3339();
        let to = midnight(self.day + Days::new(1)).to_rfc3339();
        let range = format!("from={}&to={}", encode(&from), encode(&to));
        let (c, r) = (client.clone(), range.clone());
        self.blocks.start(api::spawn(ctx, move || {
            c.get(&format!("/api/timeblocks?{r}"))
        }));
        let c = client.clone();
        self.events.start(api::spawn(ctx, move || {
            c.get(&format!("/api/calendars/events?{range}"))
        }));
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

    pub fn show(&mut self, ui: &mut egui::Ui, env: &mut Env) {
        let ctx = ui.ctx().clone();
        let client = env.client.clone();
        if !self.started {
            self.started = true;
            self.reload(&ctx, &client);
            // Development: HELIX_VIEW opens a view (for screenshots).
            self.view = match std::env::var("HELIX_VIEW").as_deref() {
                Ok("tasks") => View::Tasks,
                Ok("goals") => View::Goals,
                Ok("calendars") => View::Calendars,
                _ => self.view,
            };
        }
        for changed in [
            self.tasks.poll(),
            self.goals.poll(),
            self.blocks.poll(),
            self.events.poll(),
            self.subs.poll(),
            self.feed.poll(),
        ] {
            let _ = changed;
        }
        if let Some(result) = self.action.poll() {
            if let Err(e) = result {
                env.toast(&ctx, e.message(), None);
            }
            self.reload(&ctx, &client);
        }

        crate::brand::section_hero(
            ui,
            tr("Planning", "Planning"),
            tr("Votre temps,", "Your time,"),
            tr("bien placé.", "well spent."),
            crate::brand::Card::Sunset,
        );
        ui.horizontal(|ui| {
            ui::segmented(
                ui,
                &mut self.view,
                &[
                    (View::Day, tr("Jour", "Day")),
                    (View::Tasks, tr("Tâches", "Tasks")),
                    (View::Goals, tr("Objectifs", "Goals")),
                    (View::Calendars, tr("Agendas", "Calendars")),
                ],
            );
            if self.tasks.loading() || self.blocks.loading() {
                ui.spinner();
            }
        });
        ui.add_space(10.0);
        for e in [&self.tasks.error, &self.goals.error, &self.blocks.error] {
            ui::error(ui, e);
        }
        match self.view {
            View::Day => self.day_view(ui, &client),
            View::Tasks => self.task_view(ui, &client),
            View::Goals => self.goal_view(ui),
            View::Calendars => self.calendars(ui, &client),
        }
        self.block_dialog(&ctx, &client);
        self.task_dialog(&ctx, &client);
        self.goal_dialog(&ctx, &client);
    }

    // ── Day ─────────────────────────────────────────────────────────────────

    fn day_view(&mut self, ui: &mut egui::Ui, client: &Client) {
        let ctx = ui.ctx().clone();
        let c = pal();
        let today = Local::now().date_naive();
        ui.horizontal(|ui| {
            if theme::icon_button(ui, Icon::ChevronLeft, tr("Jour précédent", "Previous day"))
                .clicked()
            {
                self.day = self.day - Days::new(1);
                self.reload_day(&ctx, client);
            }
            ui.label(theme::title(day_label(self.day)));
            if theme::icon_button(ui, Icon::ChevronRight, tr("Jour suivant", "Next day")).clicked()
            {
                self.day = self.day + Days::new(1);
                self.reload_day(&ctx, client);
            }
            if self.day != today && ui::chip(ui, tr("Aujourd’hui", "Today"), false).clicked() {
                self.day = today;
                self.reload_day(&ctx, client);
            }
            let subs = self.subs.data.clone().unwrap_or_default();
            for e in self
                .events
                .data
                .iter()
                .flat_map(|e| e.events.iter().filter(|e| e.all_day))
            {
                ui.label(
                    RichText::new(&e.title)
                        .background_color(c.selected)
                        .color(c.text),
                );
            }
            for f in self.events.data.iter().flat_map(|e| e.failed.iter()) {
                let name = subs
                    .iter()
                    .find(|s| s.id == f.calendar_id)
                    .map(|s| s.name.clone())
                    .unwrap_or_default();
                ui.label(
                    RichText::new(tf!(
                        "« {} » n’a pas pu être lu.",
                        "“{}” could not be read.",
                        name
                    ))
                    .color(c.error),
                );
            }
        });
        ui.label(theme::muted(tr(
            "Glissez sur les heures pour planifier un bloc.",
            "Drag across the hours to plan a block.",
        )));
        ui.add_space(6.0);

        let blocks = self.blocks.data.clone().unwrap_or_default();
        let events = self.events.data.clone().unwrap_or_default();
        let subs = self.subs.data.clone().unwrap_or_default();
        let day_start = midnight(self.day);
        let minutes = |d: DateTime<Local>| (d - day_start).num_minutes() as f32;

        let mut scroll = egui::ScrollArea::vertical().id_salt("day");
        if !self.scrolled {
            self.scrolled = true;
            let hour = if self.day == today {
                Local::now().hour().saturating_sub(1)
            } else {
                7
            };
            scroll = scroll.vertical_scroll_offset(hour as f32 * HOUR);
        }
        scroll.show(ui, |ui| {
            let width = ui.available_width();
            let (rect, resp) =
                ui.allocate_exact_size(vec2(width, 24.0 * HOUR), Sense::click_and_drag());
            let p = ui.painter_at(rect);
            for h in 0..24 {
                let y = rect.top() + h as f32 * HOUR;
                p.hline(
                    rect.left() + GUTTER..=rect.right(),
                    y,
                    Stroke::new(1.0, c.hairline),
                );
                if h > 0 {
                    p.text(
                        pos2(rect.left() + GUTTER - 8.0, y),
                        egui::Align2::RIGHT_CENTER,
                        format!("{h:02}:00"),
                        egui::FontId::proportional(11.0),
                        c.muted,
                    );
                }
            }
            let lane = Rect::from_min_max(pos2(rect.left() + GUTTER, rect.top()), rect.max);
            let y_of = |m: f32| rect.top() + m.clamp(0.0, 24.0 * 60.0) * HOUR / 60.0;

            // Blocks and timed events, side by side where they overlap.
            let mut items: Vec<(i64, i64, Option<&Timeblock>, String, String)> = Vec::new();
            for b in &blocks {
                if let (Some(s), Some(e)) = (parse(&b.start), parse(&b.end)) {
                    items.push((
                        minutes(s) as i64,
                        minutes(e) as i64,
                        Some(b),
                        b.title.clone(),
                        String::new(),
                    ));
                }
            }
            for e in events.events.iter().filter(|e| !e.all_day) {
                if let (Some(s), Some(en)) = (parse(&e.start), parse(&e.end)) {
                    let cal = subs
                        .iter()
                        .find(|s| s.id == e.calendar_id)
                        .map(|s| s.name.clone())
                        .unwrap_or_default();
                    items.push((
                        minutes(s) as i64,
                        minutes(en) as i64,
                        None,
                        e.title.clone(),
                        cal,
                    ));
                }
            }
            let spans: Vec<(i64, i64)> = items.iter().map(|i| (i.0, i.1)).collect();
            let mut clicked_block = None;
            for placed in rules::layout_day(&spans) {
                let (s, e, block, title, cal) = &items[placed.index];
                let col_w = lane.width() / placed.columns as f32;
                let top = y_of(*s as f32);
                let bottom = y_of(*e as f32).max(top + 22.0);
                let r = Rect::from_min_max(
                    pos2(lane.left() + placed.column as f32 * col_w + 2.0, top + 1.0),
                    pos2(
                        lane.left() + (placed.column + 1) as f32 * col_w - 2.0,
                        bottom - 1.0,
                    ),
                );
                let mine = block.is_some();
                p.rect_filled(
                    r,
                    CornerRadius::same(8),
                    if mine { c.selected } else { c.fill },
                );
                p.rect_filled(
                    Rect::from_min_size(r.min, vec2(3.0, r.height())),
                    CornerRadius::same(2),
                    if mine {
                        theme::ink_of("accent")
                    } else {
                        c.link
                    },
                );
                let text = if cal.is_empty() {
                    title.clone()
                } else {
                    format!("{title} · {cal}")
                };
                let g = p.layout(
                    text,
                    egui::FontId::new(13.0, theme::medium()),
                    c.text,
                    r.width() - 12.0,
                );
                p.with_clip_rect(r)
                    .galley(r.min + vec2(8.0, 4.0), g, c.text);
                if let Some(b) = block
                    && resp.clicked()
                    && resp
                        .interact_pointer_pos()
                        .is_some_and(|pos| r.contains(pos))
                {
                    clicked_block = Some((*b).clone());
                }
            }
            if self.day == today {
                let y = y_of(minutes(Local::now()));
                p.hline(lane.x_range(), y, Stroke::new(2.0, c.accent));
                p.circle_filled(pos2(lane.left(), y), 4.0, c.accent);
                ctx.request_repaint_after(std::time::Duration::from_secs(30));
            }

            // Drag across the hours: a new block over that range (15-minute steps).
            let snap = |y: f32| {
                (((y - rect.top()) / HOUR * 4.0).round() / 4.0 * 60.0).clamp(0.0, 24.0 * 60.0)
            };
            if resp.drag_started()
                && let Some(pos) = resp.interact_pointer_pos()
            {
                self.drag = Some((snap(pos.y), snap(pos.y)));
            }
            if let (true, Some(pos), Some(d)) = (
                resp.dragged(),
                resp.interact_pointer_pos(),
                self.drag.as_mut(),
            ) {
                d.1 = snap(pos.y);
            }
            if let Some((a, b)) = self.drag {
                let (lo, hi) = (a.min(b), a.max(b));
                p.rect_filled(
                    Rect::from_min_max(
                        pos2(lane.left(), y_of(lo)),
                        pos2(lane.right(), y_of(hi.max(lo + 15.0))),
                    ),
                    CornerRadius::same(8),
                    c.fill_hover,
                );
            }
            let new_range = if resp.drag_stopped() {
                self.drag
                    .take()
                    .map(|(a, b)| (a.min(b), a.max(b).max(a.min(b) + 30.0)))
            } else if resp.clicked() && clicked_block.is_none() {
                resp.interact_pointer_pos().map(|pos| {
                    let m = (snap(pos.y) / 60.0).floor() * 60.0;
                    (m, m + 60.0)
                })
            } else {
                None
            };
            let hm = |m: f32| {
                (
                    (m as u32 / 60).min(23),
                    if m >= 24.0 * 60.0 { 59 } else { m as u32 % 60 },
                )
            };
            if let Some((lo, hi)) = new_range {
                self.block = Some(BlockForm {
                    id: None,
                    title: String::new(),
                    start: hm(lo),
                    end: hm(hi),
                    task: None,
                });
            }
            if let Some(b) = clicked_block
                && let (Some(s), Some(e)) = (parse(&b.start), parse(&b.end))
            {
                self.block = Some(BlockForm {
                    id: Some(b.id),
                    title: b.title,
                    start: (s.hour(), s.minute()),
                    end: (e.hour(), e.minute()),
                    task: b.task_id,
                });
            }
        });
    }

    fn block_dialog(&mut self, ctx: &egui::Context, client: &Client) {
        let Some(form) = &mut self.block else { return };
        let tasks: Vec<Task> = self
            .tasks
            .data
            .clone()
            .unwrap_or_default()
            .into_iter()
            .filter(|t| !t.done || Some(&t.id) == form.task.as_ref())
            .collect();
        let mut done: Option<Option<bool>> = None; // Some(Some(true)) save, Some(Some(false)) delete, Some(None) close
        egui::Modal::new(egui::Id::unique("block")).show(ctx, |ui| {
            ui.set_width(420.0);
            ui.label(theme::title(tr("Bloc de temps", "Time block")));
            let r = ui::field(
                ui,
                tr("Intitulé", "Title"),
                &mut form.title,
                tr("Réviser l’anatomie", "Revise anatomy"),
            );
            if form.id.is_none() {
                r.request_focus();
            }
            ui.add_space(6.0);
            ui.horizontal(|ui| {
                for (label, t) in [
                    (tr("Début", "Start"), &mut form.start),
                    (tr("Fin", "End"), &mut form.end),
                ] {
                    ui.label(label);
                    ui.add(egui::DragValue::new(&mut t.0).range(0..=23).suffix(" h"));
                    ui.add(
                        egui::DragValue::new(&mut t.1)
                            .range(0..=59)
                            .speed(5)
                            .suffix(" min"),
                    );
                    ui.add_space(12.0);
                }
            });
            if !tasks.is_empty() {
                ui.add_space(6.0);
                let current = tasks
                    .iter()
                    .find(|t| Some(&t.id) == form.task.as_ref())
                    .map(|t| t.title.clone())
                    .unwrap_or_else(|| tr("Aucune", "None").into());
                egui::ComboBox::from_label(tr("Pour la tâche", "For the task"))
                    .selected_text(current)
                    .show_ui(ui, |ui| {
                        ui.selectable_value(&mut form.task, None, tr("Aucune", "None"));
                        for t in &tasks {
                            if ui
                                .selectable_value(&mut form.task, Some(t.id.clone()), &t.title)
                                .clicked()
                                && form.title.trim().is_empty()
                            {
                                form.title = t.title.clone();
                            }
                        }
                    });
            }
            ui.add_space(10.0);
            let valid = !form.title.trim().is_empty() && form.end > form.start;
            ui.horizontal(|ui| {
                if ui
                    .add_enabled_ui(valid, |ui| {
                        theme::primary_button(ui, tr("Enregistrer", "Save"))
                    })
                    .inner
                    .clicked()
                    || (valid && ui.input(|i| i.key_pressed(egui::Key::Enter)))
                {
                    done = Some(Some(true));
                }
                if theme::ghost_button(ui, tr("Annuler", "Cancel")).clicked()
                    || ui.input(|i| i.key_pressed(egui::Key::Escape))
                {
                    done = Some(None);
                }
                if form.id.is_some()
                    && theme::ghost_button(
                        ui,
                        RichText::new(tr("Supprimer", "Delete")).color(pal().error),
                    )
                    .clicked()
                {
                    done = Some(Some(false));
                }
            });
        });
        let Some(choice) = done else { return };
        let form = self.block.take().unwrap();
        let body = json!({
            "title": form.title.trim(),
            "start": at(self.day, form.start).to_rfc3339(),
            "end": at(self.day, form.end).to_rfc3339(),
            "taskId": form.task,
        });
        match (choice, form.id) {
            (Some(true), Some(id)) => self.run(ctx, client, move |c| {
                c.patch(&format!("/api/timeblocks/{id}"), &body)
            }),
            (Some(true), None) => self.run(ctx, client, move |c| c.post("/api/timeblocks", &body)),
            (Some(false), Some(id)) => self.run(ctx, client, move |c| {
                c.delete(&format!("/api/timeblocks/{id}"))
            }),
            _ => {}
        }
    }

    // ── Tasks ───────────────────────────────────────────────────────────────

    fn task_view(&mut self, ui: &mut egui::Ui, client: &Client) {
        let ctx = ui.ctx().clone();
        let r = ui::field(
            ui,
            "",
            &mut self.new_task,
            tr("Ajouter une tâche, puis Entrée", "Add a task, then Enter"),
        );
        if r.lost_focus()
            && ui.input(|i| i.key_pressed(egui::Key::Enter))
            && !self.new_task.trim().is_empty()
        {
            let title = std::mem::take(&mut self.new_task);
            self.run(&ctx, client, move |c| {
                c.post("/api/tasks", &json!({ "title": title.trim() }))
            });
            r.request_focus();
        }
        ui.add_space(8.0);
        let tasks = self.tasks.data.clone().unwrap_or_default();
        let goals = self.goals.data.clone().unwrap_or_default();
        let today = Local::now().date_naive().format("%Y-%m-%d").to_string();
        egui::ScrollArea::vertical()
            .id_salt("tasks")
            .show(ui, |ui| {
                ui.set_max_width(760.0);
                if tasks.is_empty() && !self.tasks.loading() {
                    ui.label(theme::muted(tr(
                        "Aucune tâche. Ajoutez ce que vous avez à faire.",
                        "No tasks. Add what you have to do.",
                    )));
                }
                let sections = [
                    (Section::Late, tr("En retard", "Late")),
                    (Section::Today, tr("Aujourd’hui", "Today")),
                    (Section::Upcoming, tr("À venir", "Upcoming")),
                    (Section::Someday, tr("Sans date", "No date")),
                ];
                for (section, label) in sections {
                    let list: Vec<&Task> = tasks
                        .iter()
                        .filter(|t| {
                            rules::task_section(t.done, t.due.as_deref(), &today) == section
                        })
                        .collect();
                    if list.is_empty() {
                        continue;
                    }
                    ui.add_space(8.0);
                    ui.label(theme::eyebrow(label));
                    for t in list {
                        self.task_row(ui, client, t, &goals, section == Section::Late);
                    }
                }
                let done: Vec<&Task> = tasks.iter().filter(|t| t.done).collect();
                if !done.is_empty() {
                    ui.add_space(12.0);
                    let label = if self.show_done {
                        tr("Masquer les terminées", "Hide the done ones").to_owned()
                    } else if done.len() == 1 {
                        tr("Voir la tâche terminée", "Show the done task").to_owned()
                    } else {
                        tf!("Voir les {} terminées", "Show the {} done", done.len())
                    };
                    if theme::ghost_button(ui, label).clicked() {
                        self.show_done = !self.show_done;
                    }
                    if self.show_done {
                        for t in done {
                            self.task_row(ui, client, t, &goals, false);
                        }
                    }
                }
            });
    }

    fn task_row(
        &mut self,
        ui: &mut egui::Ui,
        client: &Client,
        t: &Task,
        goals: &[Goal],
        late: bool,
    ) {
        let ctx = ui.ctx().clone();
        let c = pal();
        let (rect, resp) = ui.allocate_exact_size(vec2(ui.available_width(), 44.0), Sense::click());
        let p = ui.painter_at(rect);
        p.rect_filled(
            rect,
            CornerRadius::same(10),
            if resp.hovered() { c.fill_hover } else { c.fill },
        );
        let check =
            Rect::from_center_size(pos2(rect.left() + 22.0, rect.center().y), vec2(20.0, 20.0));
        // The box pops when ticked.
        let pop = crate::motion::fade(&ctx, egui::Id::unique(("tick", &t.id)), t.done, 0.15);
        let radius = 9.0 * (1.0 + 0.15 * (1.0 - (2.0 * pop - 1.0).abs()));
        if t.done {
            p.circle_filled(check.center(), radius, c.accent);
            p.text(
                check.center(),
                egui::Align2::CENTER_CENTER,
                Icon::Check.unicode().to_string(),
                egui::FontId::new(12.0, theme::icons()),
                c.on_accent,
            );
        } else {
            p.circle_stroke(check.center(), radius, Stroke::new(1.5, c.muted));
        }
        let goal = goals
            .iter()
            .find(|g| Some(&g.id) == t.goal_id.as_ref())
            .map(|g| g.title.clone());
        let details = [t.due.as_deref().map(short_day), goal]
            .into_iter()
            .flatten()
            .collect::<Vec<_>>()
            .join(" · ");
        let title_color = if t.done { c.muted } else { c.text };
        p.text(
            pos2(rect.left() + 44.0, rect.center().y),
            egui::Align2::LEFT_CENTER,
            &t.title,
            egui::FontId::new(14.0, theme::medium()),
            title_color,
        );
        if !details.is_empty() {
            p.text(
                pos2(rect.right() - 12.0, rect.center().y),
                egui::Align2::RIGHT_CENTER,
                details,
                egui::FontId::proportional(12.0),
                if late { c.error } else { c.muted },
            );
        }
        ui.add_space(4.0);
        if resp.clicked() {
            let on_box = resp
                .interact_pointer_pos()
                .is_some_and(|pos| pos.x < rect.left() + 40.0);
            if on_box {
                let (id, done) = (t.id.clone(), !t.done);
                self.run(&ctx, client, move |c| {
                    c.patch(&format!("/api/tasks/{id}"), &json!({ "done": done }))
                });
            } else {
                self.task = Some(TaskForm {
                    task: t.clone(),
                    title: t.title.clone(),
                    due: t
                        .due
                        .as_deref()
                        .and_then(|d| NaiveDate::parse_from_str(d, "%Y-%m-%d").ok()),
                    goal: t.goal_id.clone(),
                });
            }
        }
    }

    fn task_dialog(&mut self, ctx: &egui::Context, client: &Client) {
        let Some(form) = &mut self.task else { return };
        let goals: Vec<Goal> = self
            .goals
            .data
            .clone()
            .unwrap_or_default()
            .into_iter()
            .filter(|g| !g.done || Some(&g.id) == form.goal.as_ref())
            .collect();
        let mut choice = None;
        egui::Modal::new(egui::Id::unique("task")).show(ctx, |ui| {
            ui.set_width(420.0);
            ui.label(theme::title(tr("Tâche", "Task")));
            ui::field(ui, "", &mut form.title, "");
            ui.add_space(6.0);
            ui.horizontal(|ui| {
                ui.label(tr("Échéance", "Due"));
                let today = Local::now().date_naive();
                if ui::chip(ui, tr("Aujourd’hui", "Today"), form.due == Some(today)).clicked() {
                    form.due = Some(today);
                }
                if ui::chip(
                    ui,
                    tr("Demain", "Tomorrow"),
                    form.due == today.checked_add_days(Days::new(1)),
                )
                .clicked()
                {
                    form.due = today.checked_add_days(Days::new(1));
                }
                if ui::chip(ui, tr("Sans date", "No date"), form.due.is_none()).clicked() {
                    form.due = None;
                }
                if let Some(date) = date_picker(ui, "task-due", form.due.unwrap_or(today)) {
                    form.due = Some(date);
                }
            });
            if !goals.is_empty() {
                let current = goals
                    .iter()
                    .find(|g| Some(&g.id) == form.goal.as_ref())
                    .map(|g| g.title.clone())
                    .unwrap_or_else(|| tr("Aucun", "None").into());
                egui::ComboBox::from_label(tr("Objectif", "Goal"))
                    .selected_text(current)
                    .show_ui(ui, |ui| {
                        ui.selectable_value(&mut form.goal, None, tr("Aucun", "None"));
                        for g in &goals {
                            ui.selectable_value(&mut form.goal, Some(g.id.clone()), &g.title);
                        }
                    });
            }
            ui.add_space(10.0);
            ui.horizontal(|ui| {
                if theme::primary_button(ui, tr("Enregistrer", "Save")).clicked() {
                    choice = Some("save");
                }
                if !form.task.done
                    && theme::ghost_button(ui, tr("Planifier aujourd’hui", "Plan it today"))
                        .clicked()
                {
                    choice = Some("plan");
                }
                if theme::ghost_button(ui, tr("Annuler", "Cancel")).clicked()
                    || ui.input(|i| i.key_pressed(egui::Key::Escape))
                {
                    choice = Some("close");
                }
                if theme::ghost_button(
                    ui,
                    RichText::new(tr("Supprimer", "Delete")).color(pal().error),
                )
                .clicked()
                {
                    choice = Some("delete");
                }
            });
        });
        let Some(choice) = choice else { return };
        let form = self.task.take().unwrap();
        let id = form.task.id.clone();
        match choice {
            "save" => {
                let body = json!({ "title": form.title.trim(), "due": form.due.map(|d| d.format("%Y-%m-%d").to_string()), "goalId": form.goal });
                self.run(ctx, client, move |c| {
                    c.patch(&format!("/api/tasks/{id}"), &body)
                });
            }
            "plan" => {
                // The next full hour, for one hour.
                let now = Local::now();
                let start = now
                    .with_minute(0)
                    .and_then(|d| d.with_second(0))
                    .unwrap_or(now)
                    + chrono::Duration::hours(1);
                let body = json!({ "title": form.title.trim(), "start": start.to_rfc3339(), "end": (start + chrono::Duration::hours(1)).to_rfc3339(), "taskId": id });
                self.run(ctx, client, move |c| c.post("/api/timeblocks", &body));
            }
            "delete" => self.run(ctx, client, move |c| c.delete(&format!("/api/tasks/{id}"))),
            _ => {}
        }
    }

    // ── Goals ───────────────────────────────────────────────────────────────

    fn goal_view(&mut self, ui: &mut egui::Ui) {
        let c = pal();
        if theme::primary_button(ui, tr("Nouvel objectif", "New goal")).clicked() {
            self.goal = Some(GoalForm {
                id: None,
                title: String::new(),
                description: String::new(),
                target: None,
                done: false,
                new_task: String::new(),
            });
        }
        ui.add_space(10.0);
        let goals = self.goals.data.clone().unwrap_or_default();
        if goals.is_empty() && !self.goals.loading() {
            ui.label(theme::muted(tr(
                "Un objectif regroupe des tâches : vous voyez où vous en êtes.",
                "A goal groups tasks: you see where you stand.",
            )));
        }
        egui::ScrollArea::vertical()
            .id_salt("goals")
            .show(ui, |ui| {
                let columns = ((ui.available_width() / 340.0).floor() as usize).clamp(1, 3);
                for row in goals.chunks(columns) {
                    ui.columns(columns, |cols| {
                        for (col, g) in cols.iter_mut().zip(row) {
                            let resp = egui::Frame::new()
                                .fill(c.panel)
                                .corner_radius(CornerRadius::same(16))
                                .inner_margin(16)
                                .show(col, |ui| {
                                    ui.set_width(ui.available_width());
                                    ui.horizontal(|ui| {
                                        ui.label(theme::icon(
                                            if g.done { Icon::Trophy } else { Icon::Flag },
                                            16.0,
                                            c.accent,
                                        ));
                                        ui.label(theme::title(&g.title).size(17.0));
                                    });
                                    if !g.description.is_empty() {
                                        ui.label(ui::truncate(&g.description, 140));
                                    }
                                    if g.tasks_total > 0 {
                                        ui::progress(
                                            ui,
                                            g.tasks_done as f32 / g.tasks_total as f32,
                                        );
                                    }
                                    let mut meta = Vec::new();
                                    if g.tasks_total > 0 {
                                        meta.push(tf!(
                                            "{} sur {} tâches",
                                            "{} of {} tasks",
                                            g.tasks_done,
                                            g.tasks_total
                                        ));
                                    }
                                    if let Some(d) = &g.target_date {
                                        meta.push(short_day(d));
                                    }
                                    if g.done {
                                        meta.push(tr("Atteint", "Reached").into());
                                    }
                                    ui.label(theme::muted(meta.join(" · ")).size(12.0));
                                });
                            if resp.response.interact(Sense::click()).clicked() {
                                self.goal = Some(GoalForm {
                                    id: Some(g.id.clone()),
                                    title: g.title.clone(),
                                    description: g.description.clone(),
                                    target: g.target_date.as_deref().and_then(|d| {
                                        NaiveDate::parse_from_str(d, "%Y-%m-%d").ok()
                                    }),
                                    done: g.done,
                                    new_task: String::new(),
                                });
                            }
                        }
                    });
                    ui.add_space(10.0);
                }
            });
    }

    fn goal_dialog(&mut self, ctx: &egui::Context, client: &Client) {
        let Some(form) = &mut self.goal else { return };
        let tasks: Vec<Task> = self
            .tasks
            .data
            .clone()
            .unwrap_or_default()
            .into_iter()
            .filter(|t| t.goal_id.is_some() && t.goal_id == form.id)
            .collect();
        let mut choice = None;
        let mut toggle = None;
        let mut add = None;
        egui::Modal::new(egui::Id::unique("goal")).show(ctx, |ui| {
            ui.set_width(480.0);
            ui.label(theme::title(if form.id.is_some() {
                tr("Objectif", "Goal")
            } else {
                tr("Nouvel objectif", "New goal")
            }));
            ui::field(
                ui,
                tr("Objectif", "Goal"),
                &mut form.title,
                tr("Valider ma première année", "Pass my first year"),
            );
            ui.label(
                RichText::new(tr("Pourquoi c’est important", "Why it matters"))
                    .family(theme::medium())
                    .color(pal().text),
            );
            ui.add(
                egui::TextEdit::multiline(&mut form.description)
                    .desired_rows(3)
                    .desired_width(f32::INFINITY),
            );
            ui.horizontal(|ui| {
                ui.label(tr("Date visée", "Target date"));
                if let Some(date) = date_picker(
                    ui,
                    "goal-target",
                    form.target.unwrap_or_else(|| Local::now().date_naive()),
                ) {
                    form.target = Some(date);
                }
                if form.target.is_some()
                    && ui::chip(ui, tr("Sans date", "No date"), false).clicked()
                {
                    form.target = None;
                }
            });
            if form.id.is_some() {
                ui.add_space(8.0);
                ui.label(theme::eyebrow(tr(
                    "Tâches de cet objectif",
                    "Tasks of this goal",
                )));
                for t in &tasks {
                    let mut done = t.done;
                    if ui.checkbox(&mut done, &t.title).changed() {
                        toggle = Some((t.id.clone(), done));
                    }
                }
                let r = ui::field(
                    ui,
                    "",
                    &mut form.new_task,
                    tr("Ajouter une tâche, puis Entrée", "Add a task, then Enter"),
                );
                if r.lost_focus()
                    && ui.input(|i| i.key_pressed(egui::Key::Enter))
                    && !form.new_task.trim().is_empty()
                {
                    add = Some(std::mem::take(&mut form.new_task));
                }
            }
            ui.add_space(10.0);
            ui.horizontal(|ui| {
                if ui
                    .add_enabled_ui(!form.title.trim().is_empty(), |ui| {
                        theme::primary_button(ui, tr("Enregistrer", "Save"))
                    })
                    .inner
                    .clicked()
                {
                    choice = Some("save");
                }
                if form.id.is_some()
                    && theme::ghost_button(
                        ui,
                        if form.done {
                            tr("Rouvrir", "Reopen")
                        } else {
                            tr("Marquer comme atteint", "Mark as reached")
                        },
                    )
                    .clicked()
                {
                    choice = Some("reach");
                }
                if theme::ghost_button(ui, tr("Fermer", "Close")).clicked()
                    || ui.input(|i| i.key_pressed(egui::Key::Escape))
                {
                    choice = Some("close");
                }
                if form.id.is_some()
                    && theme::ghost_button(
                        ui,
                        RichText::new(tr("Supprimer", "Delete")).color(pal().error),
                    )
                    .clicked()
                {
                    choice = Some("delete");
                }
            });
        });
        let goal_id = form.id.clone();
        if let Some((id, done)) = toggle {
            self.run(ctx, client, move |c| {
                c.patch(&format!("/api/tasks/{id}"), &json!({ "done": done }))
            });
        }
        if let (Some(title), Some(goal)) = (add, goal_id.clone()) {
            self.run(ctx, client, move |c| {
                c.post(
                    "/api/tasks",
                    &json!({ "title": title.trim(), "goalId": goal }),
                )
            });
        }
        let Some(choice) = choice else { return };
        let form = self.goal.take().unwrap();
        let fields = json!({ "title": form.title.trim(), "description": form.description, "targetDate": form.target.map(|d| d.format("%Y-%m-%d").to_string()) });
        match (choice, form.id) {
            ("save", Some(id)) => self.run(ctx, client, move |c| {
                c.patch(&format!("/api/goals/{id}"), &fields)
            }),
            ("save", None) => self.run(ctx, client, move |c| c.post("/api/goals", &fields)),
            ("reach", Some(id)) => {
                let done = !form.done;
                self.run(ctx, client, move |c| {
                    c.patch(&format!("/api/goals/{id}"), &json!({ "done": done }))
                });
            }
            ("delete", Some(id)) => {
                self.run(ctx, client, move |c| c.delete(&format!("/api/goals/{id}")))
            }
            _ => {}
        }
    }

    // ── Calendars ───────────────────────────────────────────────────────────

    fn calendars(&mut self, ui: &mut egui::Ui, client: &Client) {
        let ctx = ui.ctx().clone();
        if self.feed.data.is_none() && !self.feed.loading() && self.feed.error.is_none() {
            let c = client.clone();
            self.feed
                .start(api::spawn(&ctx, move || c.get("/api/calendars/feed")));
        }
        egui::ScrollArea::vertical().id_salt("calendars").show(ui, |ui| {
            ui.set_max_width(720.0);
            ui::card(ui, |ui| {
                ui.label(theme::eyebrow(tr("Agendas importés", "Imported calendars")));
                ui.label(tr(
                    "Vos cours et rendez-vous apparaissent dans le planning. Dans Google Agenda : Paramètres → votre agenda → « Adresse secrète au format iCal ».",
                    "Your classes and appointments show in the planning. In Google Calendar: Settings → your calendar → “Secret address in iCal format”.",
                ));
                for s in self.subs.data.clone().unwrap_or_default() {
                    ui.horizontal(|ui| {
                        ui.label(theme::icon(Icon::CalendarDays, 15.0, pal().link));
                        ui.label(RichText::new(&s.name).family(theme::medium()).color(pal().text));
                        ui.label(theme::muted(ui::truncate(s.url.trim_start_matches("https://"), 48)).size(12.0));
                        if theme::icon_button(ui, Icon::Trash, tr("Ne plus afficher", "Stop showing")).clicked() {
                            let id = s.id.clone();
                            self.run(&ctx, client, move |c| c.delete(&format!("/api/calendars/{id}")));
                        }
                    });
                }
                ui::field(ui, tr("Nom", "Name"), &mut self.cal_name, tr("Emploi du temps", "Timetable"));
                ui::field(ui, tr("Adresse iCal", "iCal address"), &mut self.cal_url, "https://calendar.google.com/calendar/ical/…/basic.ics");
                let ready = !self.cal_name.trim().is_empty() && !self.cal_url.trim().is_empty();
                if ui.add_enabled_ui(ready && !self.action.busy(), |ui| theme::primary_button(ui, tr("Ajouter l’agenda", "Add the calendar"))).inner.clicked() {
                    let body = json!({ "name": self.cal_name.trim(), "url": self.cal_url.trim() });
                    self.cal_name.clear();
                    self.cal_url.clear();
                    self.run(&ctx, client, move |c| c.post("/api/calendars", &body));
                }
            });
            ui.add_space(12.0);
            ui::card(ui, |ui| {
                ui.label(theme::eyebrow(tr("Votre planning dans votre agenda", "Your planning in your calendar")));
                ui.label(tr(
                    "Abonnez votre agenda à ce lien pour y voir vos blocs (Google Agenda : Autres agendas → + → « À partir de l’URL »). Gardez-le pour vous.",
                    "Subscribe your calendar to this link to see your blocks there (Google Calendar: Other calendars → + → “From URL”). Keep it to yourself.",
                ));
                ui::error(ui, &self.feed.error);
                if let Some(feed) = self.feed.data.clone() {
                    ui.label(RichText::new(&feed.url).monospace().color(pal().muted));
                    ui.horizontal(|ui| {
                        if theme::primary_button(ui, tr("Copier le lien", "Copy the link")).clicked() {
                            ui.ctx().copy_text(feed.url.clone());
                        }
                        if theme::ghost_button(ui, tr("Nouveau lien (l’ancien cessera de fonctionner)", "New link (the old one stops working)")).clicked() {
                            let c = client.clone();
                            self.feed.start(api::spawn(&ctx, move || c.post("/api/calendars/feed", &json!({}))));
                        }
                    });
                }
            });
        });
    }
}

/// egui_extras' date picker, on chrono dates; the new date when it changes.
fn date_picker(ui: &mut egui::Ui, salt: &str, date: NaiveDate) -> Option<NaiveDate> {
    let mut d = jiff::civil::date(date.year() as i16, date.month() as i8, date.day() as i8);
    let changed = ui
        .add(egui_extras::DatePickerButton::new(&mut d).id_salt(salt))
        .changed();
    changed
        .then(|| NaiveDate::from_ymd_opt(d.year().into(), d.month() as u32, d.day() as u32))
        .flatten()
}

/// Percent-encodes a query value (RFC 3339 instants carry `+` and `:`).
fn encode(s: &str) -> String {
    s.bytes()
        .map(|b| {
            if b.is_ascii_alphanumeric() || b"-_.~".contains(&b) {
                (b as char).to_string()
            } else {
                format!("%{b:02X}")
            }
        })
        .collect()
}
