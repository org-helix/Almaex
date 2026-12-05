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
use chrono::{DateTime, Datelike, Days, Local, Months, NaiveDate, NaiveTime, TimeZone, Timelike};
use eframe::egui::{self, CornerRadius, Rect, RichText, Sense, Stroke, pos2, vec2};
use lucide_icons::Icon;
use serde_json::{Value, json};

const HOUR: f32 = 56.0;
const GUTTER: f32 = 56.0;
/// An hour in the week view: the seven days fit side by side.
const WEEK_HOUR: f32 = 32.0;

#[derive(Clone, Copy, PartialEq)]
enum View {
    Day,
    Week,
    Month,
}

#[derive(Clone, Copy, PartialEq)]
enum WorkView {
    Tasks,
    Goals,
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
    last_frame: u64,
    view: View,
    work_view: WorkView,
    calendars_open: bool,
    day: NaiveDate,
    tasks: Load<Vec<Task>>,
    goals: Load<Vec<Goal>>,
    blocks: Load<Vec<Timeblock>>,
    events: Load<CalendarEvents>,
    subs: Load<Vec<CalendarSub>>,
    feed: Load<FeedUrl>,
    action: Action,
    new_task: String,
    submitted_task: Option<String>,
    toggled_task: Option<(String, bool)>,
    completing_task: Option<(String, f64)>,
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
            last_frame: 0,
            view: View::Day,
            work_view: WorkView::Tasks,
            calendars_open: false,
            day: Local::now().date_naive(),
            tasks: Load::default(),
            goals: Load::default(),
            blocks: Load::default(),
            events: Load::default(),
            subs: Load::default(),
            feed: Load::default(),
            action: Action::default(),
            new_task: String::new(),
            submitted_task: None,
            toggled_task: None,
            completing_task: None,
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
const WEEKDAYS_FR: [&str; 7] = ["lun.", "mar.", "mer.", "jeu.", "ven.", "sam.", "dim."];
const WEEKDAYS_EN: [&str; 7] = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];

fn month_name(day: NaiveDate) -> &'static str {
    let m = day.month0() as usize;
    tr(MONTHS_FR[m], MONTHS_EN[m])
}

fn weekday_short(day: NaiveDate) -> &'static str {
    let w = day.weekday().num_days_from_monday() as usize;
    tr(WEEKDAYS_FR[w], WEEKDAYS_EN[w])
}

/// "Décembre 2026".
fn month_label(day: NaiveDate) -> String {
    capitalize(&format!("{} {}", month_name(day), day.year()))
}

/// "30 novembre – 6 décembre 2026".
fn week_label(start: NaiveDate) -> String {
    let end = start + Days::new(6);
    if start.month() == end.month() {
        tf!(
            "{} – {} {} {}",
            "{} – {} {} {}",
            start.day(),
            end.day(),
            month_name(end),
            end.year()
        )
    } else {
        tf!(
            "{} {} – {} {} {}",
            "{} {} – {} {} {}",
            start.day(),
            month_name(start),
            end.day(),
            month_name(end),
            end.year()
        )
    }
}

fn capitalize(s: &str) -> String {
    let mut chars = s.chars();
    chars
        .next()
        .map(|c| c.to_uppercase().chain(chars).collect())
        .unwrap_or_default()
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
    let w = day.weekday().num_days_from_monday() as usize;
    // A date that starts a line takes a capital.
    capitalize(&tf!(
        "{} {} {}",
        "{}, {} {}",
        tr(DAYS_FR[w], DAYS_EN[w]),
        day.day(),
        month_name(day)
    ))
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
        self.tasks.cached(ctx, client, "/api/tasks");
        self.goals.cached(ctx, client, "/api/goals");
        self.reload_day(ctx, client);
        self.subs.cached(ctx, client, "/api/calendars");
    }

    /// The days on screen, [first, last + 1).
    fn days(&self) -> (NaiveDate, NaiveDate) {
        match self.view {
            View::Week => {
                let start = rules::week_start(self.day);
                (start, start + Days::new(7))
            }
            View::Month => {
                let grid = rules::month_grid(self.day);
                (grid[0], grid[41] + Days::new(1))
            }
            _ => (self.day, self.day + Days::new(1)),
        }
    }

    /// Reads the blocks and calendar events of the days on screen.
    fn reload_day(&mut self, ctx: &egui::Context, client: &Client) {
        let (first, end) = self.days();
        let from = midnight(first).to_rfc3339();
        let to = midnight(end).to_rfc3339();
        let range = format!("from={}&to={}", api::encode(&from), api::encode(&to));
        self.blocks
            .cached(ctx, client, &format!("/api/timeblocks?{range}"));
        self.events
            .cached(ctx, client, &format!("/api/calendars/events?{range}"));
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

    fn start(&mut self, ctx: &egui::Context, client: &Client) {
        let frame = ctx.cumulative_frame_nr();
        let returned = self.last_frame > 0 && frame > self.last_frame + 1;
        self.last_frame = frame;
        if !self.started || returned {
            self.started = true;
            self.reload(ctx, client);
        }
    }

    fn poll(&mut self, ctx: &egui::Context, client: &Client, env: &mut Env) {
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
            let submitted = self.submitted_task.take();
            let toggled = self.toggled_task.take();
            match result {
                Err(e) => env.toast(ctx, e.message(), None),
                Ok(_) => {
                    if submitted.as_deref() == Some(self.new_task.trim()) {
                        self.new_task.clear();
                    }
                    if let Some((id, true)) = toggled {
                        if crate::motion::enabled() {
                            let now = ctx.input(|i| i.time);
                            self.completing_task = Some((id, now + 0.25));
                            ctx.request_repaint_after(std::time::Duration::from_millis(250));
                        }
                        env.toast(ctx, tr("Tâche terminée", "Task completed").into(), None);
                    }
                }
            }
            self.reload(ctx, client);
        }
    }

    pub fn show(&mut self, ui: &mut egui::Ui, env: &mut Env) {
        let ctx = ui.ctx().clone();
        let client = env.client.clone();
        if !self.started {
            // Development: HELIX_VIEW opens a view (for screenshots).
            self.view = match std::env::var("HELIX_VIEW").as_deref() {
                Ok("week") => View::Week,
                Ok("month") => View::Month,
                _ => self.view,
            };
            self.calendars_open = std::env::var("HELIX_VIEW").as_deref() == Ok("calendars");
        }
        self.start(&ctx, &client);
        self.poll(&ctx, &client, env);

        crate::brand::section_hero(
            ui,
            tr("Planning", "Planning"),
            tr("Votre temps,", "Your time,"),
            tr("bien placé.", "well spent."),
        );
        let shown = self.view;
        ui.horizontal(|ui| {
            ui::segmented(
                ui,
                &mut self.view,
                &[
                    (View::Day, tr("Jour", "Day")),
                    (View::Week, tr("Semaine", "Week")),
                    (View::Month, tr("Mois", "Month")),
                ],
            );
            if theme::icon_button(ui, Icon::CalendarSync, tr("Agendas", "Calendars")).clicked() {
                self.calendars_open = true;
            }
            if (self.tasks.loading() && self.tasks.data.is_none())
                || (self.blocks.loading() && self.blocks.data.is_none())
            {
                ui.spinner();
            }
        });
        if self.view != shown {
            self.scrolled = false;
            self.reload_day(&ctx, &client);
        }
        ui.add_space(10.0);
        for e in [&self.tasks.error, &self.blocks.error] {
            ui::error(ui, e);
        }
        match self.view {
            View::Day => self.day_view(ui, &client),
            View::Week => self.week_view(ui, &client),
            View::Month => self.month_view(ui, &client),
        }
        self.block_dialog(&ctx, &client);
        self.calendar_dialog(&ctx, &client);
    }

    /// Tasks and goals have their own top-level section, sharing the Planning data and forms.
    pub fn show_tasks(&mut self, ui: &mut egui::Ui, env: &mut Env) {
        let ctx = ui.ctx().clone();
        let client = env.client.clone();
        if !self.started {
            self.work_view = match std::env::var("HELIX_VIEW").as_deref() {
                Ok("goals") => WorkView::Goals,
                _ => WorkView::Tasks,
            };
        }
        self.start(&ctx, &client);
        self.poll(&ctx, &client, env);

        crate::brand::section_hero(
            ui,
            tr("Tâches", "Tasks"),
            tr("Vos projets,", "Your projects,"),
            tr("pas à pas.", "step by step."),
        );
        ui.horizontal(|ui| {
            ui::segmented(
                ui,
                &mut self.work_view,
                &[
                    (WorkView::Tasks, tr("Tâches", "Tasks")),
                    (WorkView::Goals, tr("Objectifs", "Goals")),
                ],
            );
            if (self.tasks.loading() && self.tasks.data.is_none())
                || (self.goals.loading() && self.goals.data.is_none())
            {
                ui.spinner();
            }
        });
        ui.add_space(10.0);
        for e in [&self.tasks.error, &self.goals.error] {
            ui::error(ui, e);
        }
        match self.work_view {
            WorkView::Tasks => self.task_view(ui, &client),
            WorkView::Goals => self.goal_view(ui),
        }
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
                .flat_map(|e| e.events.iter())
                .filter(|e| e.all_day && on_day(e, self.day))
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

            let items = day_items(self.day, &blocks, &events, &subs);
            let click = resp
                .clicked()
                .then(|| resp.interact_pointer_pos())
                .flatten();
            let clicked_block = paint_items(&p, lane, HOUR, &items, click);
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
            if let Some(b) = clicked_block {
                self.edit_block(b);
            }
        });
    }

    /// Opens a block of the user's in its dialog, on its own day.
    fn edit_block(&mut self, b: Timeblock) {
        if let (Some(s), Some(e)) = (parse(&b.start), parse(&b.end)) {
            self.day = s.date_naive();
            self.block = Some(BlockForm {
                id: Some(b.id),
                title: b.title,
                start: (s.hour(), s.minute()),
                end: (e.hour(), e.minute()),
                task: b.task_id,
            });
        }
    }

    /// Shows `day` hour by hour.
    fn open_day(&mut self, ctx: &egui::Context, client: &Client, day: NaiveDate) {
        self.day = day;
        self.view = View::Day;
        self.scrolled = false;
        self.reload_day(ctx, client);
    }

    /// Previous / next / today, moving by `step` (in days, or months when `months`).
    fn period_nav(&mut self, ui: &mut egui::Ui, client: &Client, label: String, months: bool) {
        let ctx = ui.ctx().clone();
        let today = Local::now().date_naive();
        let shift = |day: NaiveDate, forward: bool| match (months, forward) {
            (true, true) => day + Months::new(1),
            (true, false) => day - Months::new(1),
            (false, true) => day + Days::new(7),
            (false, false) => day - Days::new(7),
        };
        ui.horizontal(|ui| {
            if theme::icon_button(ui, Icon::ChevronLeft, tr("Précédent", "Previous")).clicked() {
                self.day = shift(self.day, false);
                self.reload_day(&ctx, client);
            }
            ui.label(theme::title(label));
            if theme::icon_button(ui, Icon::ChevronRight, tr("Suivant", "Next")).clicked() {
                self.day = shift(self.day, true);
                self.reload_day(&ctx, client);
            }
            let (first, end) = self.days();
            if !(first..end).contains(&today)
                && ui::chip(ui, tr("Aujourd’hui", "Today"), false).clicked()
            {
                self.day = today;
                self.reload_day(&ctx, client);
            }
        });
    }

    // ── Week ────────────────────────────────────────────────────────────────

    fn week_view(&mut self, ui: &mut egui::Ui, client: &Client) {
        let ctx = ui.ctx().clone();
        let c = pal();
        let today = Local::now().date_naive();
        let start = rules::week_start(self.day);
        self.period_nav(ui, client, week_label(start), false);
        ui.label(theme::muted(tr(
            "Cliquez sur une heure pour planifier un bloc, sur un jour pour l’ouvrir.",
            "Click an hour to plan a block, a day to open it.",
        )));
        ui.add_space(6.0);
        let blocks = self.blocks.data.clone().unwrap_or_default();
        let events = self.events.data.clone().unwrap_or_default();
        let subs = self.subs.data.clone().unwrap_or_default();
        let days: Vec<NaiveDate> = (0..7).map(|d| start + Days::new(d)).collect();

        // The days, with their all-day events; a click opens the day.
        let width = ui.available_width();
        let col = (width - GUTTER) / 7.0;
        let (head, head_resp) = ui.allocate_exact_size(vec2(width, 44.0), Sense::click());
        let p = ui.painter_at(head);
        for (i, day) in days.iter().enumerate() {
            let r = Rect::from_min_size(
                pos2(head.left() + GUTTER + i as f32 * col, head.top()),
                vec2(col, head.height()),
            );
            let hovered = head_resp.hover_pos().is_some_and(|pos| r.contains(pos));
            if hovered {
                p.rect_filled(r.shrink(1.0), CornerRadius::same(8), c.fill);
            }
            p.text(
                r.center_top() + vec2(0.0, 4.0),
                egui::Align2::CENTER_TOP,
                format!("{} {}", weekday_short(*day), day.day()),
                egui::FontId::new(13.0, theme::medium()),
                if *day == today { c.accent } else { c.text },
            );
            let all_day: Vec<&str> = events
                .events
                .iter()
                .filter(|e| e.all_day && on_day(e, *day))
                .map(|e| e.title.as_str())
                .collect();
            if let Some(first) = all_day.first() {
                let more = if all_day.len() > 1 {
                    format!(" +{}", all_day.len() - 1)
                } else {
                    String::new()
                };
                let g = p.layout_no_wrap(
                    format!("{first}{more}"),
                    egui::FontId::proportional(11.0),
                    c.muted,
                );
                p.with_clip_rect(r.shrink(4.0)).galley(
                    pos2(
                        r.center().x - (g.size().x / 2.0).min(col / 2.0 - 4.0),
                        r.top() + 24.0,
                    ),
                    g,
                    c.muted,
                );
            }
            if head_resp.clicked()
                && head_resp
                    .interact_pointer_pos()
                    .is_some_and(|pos| r.contains(pos))
            {
                self.open_day(&ctx, client, *day);
                return;
            }
        }

        let mut scroll = egui::ScrollArea::vertical().id_salt("week");
        if !self.scrolled {
            self.scrolled = true;
            scroll = scroll.vertical_scroll_offset(7.0 * WEEK_HOUR);
        }
        scroll.show(ui, |ui| {
            let (rect, resp) =
                ui.allocate_exact_size(vec2(width, 24.0 * WEEK_HOUR), Sense::click());
            let p = ui.painter_at(rect);
            for h in 0..24 {
                let y = rect.top() + h as f32 * WEEK_HOUR;
                p.hline(
                    rect.left() + GUTTER..=rect.right(),
                    y,
                    Stroke::new(1.0, c.hairline),
                );
                if h > 0 && h % 2 == 0 {
                    p.text(
                        pos2(rect.left() + GUTTER - 8.0, y),
                        egui::Align2::RIGHT_CENTER,
                        format!("{h:02}:00"),
                        egui::FontId::proportional(11.0),
                        c.muted,
                    );
                }
            }
            let click = resp
                .clicked()
                .then(|| resp.interact_pointer_pos())
                .flatten();
            let mut clicked_block = None;
            let mut clicked_slot = None;
            for (i, day) in days.iter().enumerate() {
                let lane = Rect::from_min_size(
                    pos2(rect.left() + GUTTER + i as f32 * col, rect.top()),
                    vec2(col, rect.height()),
                );
                p.vline(lane.left(), lane.y_range(), Stroke::new(1.0, c.hairline));
                let items = day_items(*day, &blocks, &events, &subs);
                if let Some(b) = paint_items(&p, lane, WEEK_HOUR, &items, click) {
                    clicked_block = Some(b);
                } else if let Some(pos) = click
                    && lane.contains(pos)
                {
                    let hour = ((pos.y - rect.top()) / WEEK_HOUR).floor().clamp(0.0, 23.0) as u32;
                    clicked_slot = Some((*day, hour));
                }
                if *day == today {
                    let now = Local::now();
                    let y = rect.top() + (now.hour() * 60 + now.minute()) as f32 * WEEK_HOUR / 60.0;
                    p.hline(lane.x_range(), y, Stroke::new(2.0, c.accent));
                    ctx.request_repaint_after(std::time::Duration::from_secs(30));
                }
            }
            if let Some(b) = clicked_block {
                self.edit_block(b);
            } else if let Some((day, hour)) = clicked_slot {
                self.day = day;
                self.block = Some(BlockForm {
                    id: None,
                    title: String::new(),
                    start: (hour, 0),
                    end: if hour == 23 { (23, 59) } else { (hour + 1, 0) },
                    task: None,
                });
            }
        });
    }

    // ── Month ───────────────────────────────────────────────────────────────

    fn month_view(&mut self, ui: &mut egui::Ui, client: &Client) {
        let ctx = ui.ctx().clone();
        let c = pal();
        let today = Local::now().date_naive();
        self.period_nav(ui, client, month_label(self.day), true);
        ui.add_space(6.0);
        let blocks = self.blocks.data.clone().unwrap_or_default();
        let events = self.events.data.clone().unwrap_or_default();
        let tasks = self.tasks.data.clone().unwrap_or_default();
        let grid = rules::month_grid(self.day);

        let width = ui.available_width();
        let col = width / 7.0;
        ui.horizontal(|ui| {
            ui.spacing_mut().item_spacing.x = 0.0;
            for day in &grid[..7] {
                ui.allocate_ui(vec2(col, 18.0), |ui| {
                    ui.set_width(col);
                    ui.vertical_centered(|ui| ui.label(theme::muted(weekday_short(*day))));
                });
            }
        });
        let row = ((ui.available_height() - 4.0) / 6.0).max(76.0);
        egui::ScrollArea::vertical()
            .id_salt("month")
            .show(ui, |ui| {
                let (rect, resp) = ui.allocate_exact_size(vec2(width, 6.0 * row), Sense::click());
                let p = ui.painter_at(rect);
                let line = 15.0;
                for (i, day) in grid.iter().enumerate() {
                    let cell = Rect::from_min_size(
                        pos2(
                            rect.left() + (i % 7) as f32 * col,
                            rect.top() + (i / 7) as f32 * row,
                        ),
                        vec2(col, row),
                    )
                    .shrink(2.0);
                    let hovered = resp.hover_pos().is_some_and(|pos| cell.contains(pos));
                    let inside = day.month() == self.day.month();
                    p.rect_filled(
                        cell,
                        CornerRadius::same(8),
                        if hovered {
                            c.fill_hover
                        } else if inside {
                            c.fill
                        } else {
                            egui::Color32::TRANSPARENT
                        },
                    );
                    let number = cell.left_top() + vec2(8.0, 6.0);
                    if *day == today {
                        p.circle_filled(number + vec2(6.0, 8.0), 11.0, c.accent);
                    }
                    p.text(
                        number,
                        egui::Align2::LEFT_TOP,
                        day.day().to_string(),
                        egui::FontId::new(13.0, theme::medium()),
                        if *day == today {
                            c.on_accent
                        } else if inside {
                            c.text
                        } else {
                            c.faint
                        },
                    );
                    // What the day holds: blocks (accent), outside events (link), tasks due (muted).
                    let mut entries: Vec<(egui::Color32, String)> = Vec::new();
                    let mut timed: Vec<(DateTime<Local>, egui::Color32, String)> = Vec::new();
                    for b in &blocks {
                        if let Some(s) = parse(&b.start).filter(|s| s.date_naive() == *day) {
                            timed.push((
                                s,
                                theme::ink_of("accent"),
                                format!("{} {}", s.format("%H:%M"), b.title),
                            ));
                        }
                    }
                    for e in events.events.iter().filter(|e| on_day(e, *day)) {
                        match parse(&e.start) {
                            Some(s) if !e.all_day => timed.push((
                                s,
                                c.link,
                                format!("{} {}", s.format("%H:%M"), e.title),
                            )),
                            _ => entries.push((c.link, e.title.clone())),
                        }
                    }
                    timed.sort_by_key(|t| t.0);
                    entries.extend(timed.into_iter().map(|(_, color, text)| (color, text)));
                    let key = day.format("%Y-%m-%d").to_string();
                    entries.extend(
                        tasks
                            .iter()
                            .filter(|t| !t.done && t.due.as_deref() == Some(key.as_str()))
                            .map(|t| (c.muted, format!("☐ {}", t.title))),
                    );
                    let room = (((cell.height() - 30.0) / line).floor() as usize).max(1);
                    let shown = if entries.len() > room {
                        room - 1
                    } else {
                        entries.len()
                    };
                    let clip = p.with_clip_rect(cell.shrink(4.0));
                    for (n, (color, text)) in entries.iter().take(shown).enumerate() {
                        let y = cell.top() + 28.0 + n as f32 * line;
                        clip.circle_filled(pos2(cell.left() + 10.0, y + line / 2.0), 3.0, *color);
                        clip.text(
                            pos2(cell.left() + 18.0, y + line / 2.0),
                            egui::Align2::LEFT_CENTER,
                            text,
                            egui::FontId::proportional(11.5),
                            if inside { c.body } else { c.faint },
                        );
                    }
                    if entries.len() > shown {
                        clip.text(
                            pos2(
                                cell.left() + 18.0,
                                cell.top() + 28.0 + shown as f32 * line + line / 2.0,
                            ),
                            egui::Align2::LEFT_CENTER,
                            tf!("+{} autres", "+{} more", entries.len() - shown),
                            egui::FontId::proportional(11.0),
                            c.muted,
                        );
                    }
                    if resp.clicked()
                        && resp
                            .interact_pointer_pos()
                            .is_some_and(|pos| cell.contains(pos))
                    {
                        self.open_day(&ctx, client, *day);
                    }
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
        let ready = !self.action.busy() && !self.new_task.trim().is_empty();
        ui.horizontal(|ui| {
            let width = (ui.available_width().min(760.0) - 110.0).max(60.0);
            let input = ui.add(
                egui::TextEdit::singleline(&mut self.new_task)
                    .hint_text(tr("Ajouter une tâche", "Add a task"))
                    .desired_width(width)
                    .char_limit(300)
                    .margin(vec2(10.0, 8.0)),
            );
            let submit = ui
                .add_enabled_ui(ready, |ui| theme::primary_button(ui, tr("Ajouter", "Add")))
                .inner
                .clicked()
                || (input.lost_focus() && ui.input(|i| i.key_pressed(egui::Key::Enter)));
            if submit && ready {
                let title = self.new_task.trim().to_owned();
                self.submitted_task = Some(title.clone());
                self.run(&ctx, client, move |c| {
                    c.post("/api/tasks", &json!({ "title": title }))
                });
                input.request_focus();
            }
        });
        let now = ctx.input(|i| i.time);
        if self
            .completing_task
            .as_ref()
            .is_some_and(|(_, until)| now >= *until)
        {
            self.completing_task = None;
        }
        let completing = self.completing_task.as_ref().map(|(id, _)| id.clone());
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
                            rules::task_section(
                                t.done && completing.as_ref() != Some(&t.id),
                                t.due.as_deref(),
                                &today,
                            ) == section
                        })
                        .collect();
                    if list.is_empty() {
                        continue;
                    }
                    ui.add_space(8.0);
                    ui.label(theme::eyebrow(format!("{label} · {}", list.len())));
                    for t in list {
                        self.task_row(ui, client, t, &goals, section == Section::Late);
                    }
                }
                let done: Vec<&Task> = tasks
                    .iter()
                    .filter(|t| t.done && completing.as_ref() != Some(&t.id))
                    .collect();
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
        let checked = self
            .completing_task
            .as_ref()
            .is_some_and(|(id, _)| id == &t.id)
            || t.done;
        let goal = goals
            .iter()
            .find(|g| Some(&g.id) == t.goal_id.as_ref())
            .map(|g| g.title.as_str());
        let details = [t.due.as_deref().map(short_day), goal.map(str::to_owned)]
            .into_iter()
            .flatten()
            .collect::<Vec<_>>()
            .join(" · ");
        let height = if details.is_empty() { 44.0 } else { 54.0 };
        let (rect, _) = ui.allocate_exact_size(vec2(ui.available_width(), height), Sense::hover());
        let id = ui.scope_id().with(&t.id);
        let check_area = Rect::from_min_max(rect.min, pos2(rect.left() + 44.0, rect.bottom()));
        let checkbox = ui.interact(check_area, id.with("check"), Sense::click());
        checkbox.widget_info(|| {
            egui::WidgetInfo::selected(egui::Role::CheckBox, !self.action.busy(), checked, &t.title)
        });
        let edit = ui.interact(
            Rect::from_min_max(pos2(check_area.right(), rect.top()), rect.max),
            id.with("edit"),
            Sense::click(),
        );
        edit.widget_info(|| egui::WidgetInfo::labeled(egui::Role::Button, true, &t.title));
        let p = ui.painter_at(rect);
        let pop = crate::motion::fade(&ctx, id.with("tick"), checked, 0.18);
        let radius = 9.0 * (1.0 + 0.23 * (1.0 - (2.0 * pop - 1.0).abs()));
        p.rect_filled(
            rect,
            CornerRadius::same(10),
            if checkbox.hovered()
                || edit.hovered()
                || self
                    .completing_task
                    .as_ref()
                    .is_some_and(|(id, _)| id == &t.id)
            {
                c.fill_hover
            } else {
                c.fill
            },
        );
        if checkbox.has_focus() || edit.has_focus() {
            p.rect_stroke(
                rect,
                CornerRadius::same(10),
                Stroke::new(1.0, c.ring),
                egui::StrokeKind::Inside,
            );
        }
        let check =
            Rect::from_center_size(pos2(rect.left() + 22.0, rect.center().y), vec2(20.0, 20.0));
        if checked {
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
        let text_left = rect.left() + 44.0;
        let text_width = (rect.right() - text_left - 10.0).max(0.0);
        let draw_line = |text: &str, font: egui::FontId, color, y, strike| {
            let mut job = egui::text::LayoutJob::single_section(
                text.to_owned(),
                egui::TextFormat {
                    font_id: font,
                    color,
                    strikethrough: if strike {
                        Stroke::new(1.0, color)
                    } else {
                        Stroke::NONE
                    },
                    ..Default::default()
                },
            );
            job.wrap = egui::text::TextWrapping {
                max_width: text_width,
                max_rows: 1,
                break_anywhere: true,
                ..Default::default()
            };
            let galley = p.layout_job(job);
            p.galley(pos2(text_left, y - galley.size().y / 2.0), galley, color);
        };
        draw_line(
            &t.title,
            egui::FontId::new(14.0, theme::medium()),
            if checked { c.muted } else { c.text },
            if details.is_empty() {
                rect.center().y
            } else {
                rect.top() + 17.0
            },
            checked,
        );
        if !details.is_empty() {
            draw_line(
                &details,
                egui::FontId::proportional(12.0),
                if late && !checked { c.error } else { c.muted },
                rect.top() + 36.0,
                false,
            );
        }
        ui.add_space(4.0);
        if checkbox.clicked()
            && !self.action.busy()
            && self
                .completing_task
                .as_ref()
                .is_none_or(|(id, _)| id != &t.id)
        {
            let (id, done) = (t.id.clone(), !t.done);
            self.toggled_task = Some((id.clone(), done));
            self.run(&ctx, client, move |c| {
                c.patch(&format!("/api/tasks/{id}"), &json!({ "done": done }))
            });
        }
        if edit.clicked() {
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

    fn calendar_dialog(&mut self, ctx: &egui::Context, client: &Client) {
        if !self.calendars_open {
            return;
        }
        let mut open = true;
        egui::Window::new(tr("Agendas", "Calendars"))
            .open(&mut open)
            .default_size(vec2(760.0, 620.0))
            .show(ctx, |ui| self.calendars(ui, client));
        self.calendars_open = open;
    }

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

/// A block of time of a day: one of the user's, or an outside calendar's event.
struct Item {
    /// Minutes from the day's midnight.
    start: i64,
    end: i64,
    block: Option<Timeblock>,
    text: String,
}

/// True when the event happens (at least partly) on `day`.
fn on_day(e: &crate::model::CalendarEvent, day: NaiveDate) -> bool {
    let (from, to) = (midnight(day), midnight(day + Days::new(1)));
    match (parse(&e.start), parse(&e.end)) {
        (Some(s), Some(en)) => s < to && (en > from || (en == s && s >= from)),
        _ => false,
    }
}

/// The timed blocks and events of `day`.
fn day_items(
    day: NaiveDate,
    blocks: &[Timeblock],
    events: &CalendarEvents,
    subs: &[CalendarSub],
) -> Vec<Item> {
    let day_start = midnight(day);
    let minutes = |d: DateTime<Local>| (d - day_start).num_minutes();
    let mut items = Vec::new();
    for b in blocks {
        if let (Some(s), Some(e)) = (parse(&b.start), parse(&b.end)) {
            items.push(Item {
                start: minutes(s),
                end: minutes(e),
                block: Some(b.clone()),
                text: b.title.clone(),
            });
        }
    }
    for e in events.events.iter().filter(|e| !e.all_day) {
        if let (Some(s), Some(en)) = (parse(&e.start), parse(&e.end)) {
            let cal = subs
                .iter()
                .find(|s| s.id == e.calendar_id)
                .map(|s| s.name.as_str())
                .unwrap_or_default();
            items.push(Item {
                start: minutes(s),
                end: minutes(en),
                block: None,
                text: if cal.is_empty() {
                    e.title.clone()
                } else {
                    format!("{} · {cal}", e.title)
                },
            });
        }
    }
    // Only what falls on this day (the data may cover a week or a month).
    items.retain(|i| i.end > 0 && i.start < 24 * 60);
    items
}

/// Paints the items of a day in its `lane`, side by side where they overlap; the user's
/// block under `click`, if any.
fn paint_items(
    p: &egui::Painter,
    lane: Rect,
    hour: f32,
    items: &[Item],
    click: Option<egui::Pos2>,
) -> Option<Timeblock> {
    let c = pal();
    let y_of = |m: i64| lane.top() + (m.clamp(0, 24 * 60) as f32) * hour / 60.0;
    let spans: Vec<(i64, i64)> = items.iter().map(|i| (i.start, i.end)).collect();
    let compact = hour < HOUR;
    let mut clicked = None;
    for placed in rules::layout_day(&spans) {
        let item = &items[placed.index];
        let col_w = lane.width() / placed.columns as f32;
        let top = y_of(item.start);
        let bottom = y_of(item.end).max(top + if compact { 16.0 } else { 22.0 });
        let r = Rect::from_min_max(
            pos2(lane.left() + placed.column as f32 * col_w + 2.0, top + 1.0),
            pos2(
                lane.left() + (placed.column + 1) as f32 * col_w - 2.0,
                bottom - 1.0,
            ),
        );
        let mine = item.block.is_some();
        p.rect_filled(
            r,
            CornerRadius::same(if compact { 5 } else { 8 }),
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
        let g = p.layout(
            item.text.clone(),
            egui::FontId::new(if compact { 11.0 } else { 13.0 }, theme::medium()),
            c.text,
            r.width() - 12.0,
        );
        p.with_clip_rect(r).galley(
            r.min
                + if compact {
                    vec2(6.0, 2.0)
                } else {
                    vec2(8.0, 4.0)
                },
            g,
            c.text,
        );
        if let Some(b) = &item.block
            && click.is_some_and(|pos| r.contains(pos))
        {
            clicked = Some(b.clone());
        }
    }
    clicked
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
