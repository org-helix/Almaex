//! The focus card above a note: a pomodoro, a stopwatch or a timer, over the pixel sunset.
//! It runs on the app's clock, so it keeps going while another note or section is open.

use crate::brand::{AMBER, AMBER_MUTED};
use crate::i18n::tr;
use crate::theme;
use crate::{motion, sunset};
use eframe::egui::{
    self, Align2, Color32, CornerRadius, CursorIcon, FontId, Id, Rect, Sense, Ui, pos2, vec2,
};
use lucide_icons::Icon;

const FOCUS: f64 = 25.0 * 60.0;
const BREAK: f64 = 5.0 * 60.0;
const LONG_BREAK: f64 = 15.0 * 60.0;

#[derive(Clone, Copy, PartialEq, Default)]
enum Mode {
    #[default]
    Pomodoro,
    Chrono,
    Timer,
}

#[derive(Clone)]
struct Focus {
    mode: Mode,
    /// The timer's length, in minutes.
    minutes: u32,
    /// Focus rounds done; every fourth break is a long one.
    rounds: u32,
    on_break: bool,
    /// Seconds counted before the last start.
    banked: f64,
    /// The app time of the last start, while running.
    started: Option<f64>,
    /// When the last phase ended, for the card's flash.
    ended: Option<f64>,
}

impl Default for Focus {
    fn default() -> Self {
        Focus {
            mode: Mode::Pomodoro,
            minutes: 10,
            rounds: 0,
            on_break: false,
            banked: 0.0,
            started: None,
            ended: None,
        }
    }
}

impl Focus {
    fn elapsed(&self, now: f64) -> f64 {
        self.banked + self.started.map_or(0.0, |s| now - s)
    }

    /// The length of the current phase; none for the stopwatch.
    fn length(&self) -> Option<f64> {
        match self.mode {
            Mode::Chrono => None,
            Mode::Timer => Some(self.minutes as f64 * 60.0),
            Mode::Pomodoro if !self.on_break => Some(FOCUS),
            Mode::Pomodoro if self.rounds.is_multiple_of(4) => Some(LONG_BREAK),
            Mode::Pomodoro => Some(BREAK),
        }
    }

    fn reset(&mut self) {
        self.banked = 0.0;
        self.started = None;
    }

    /// Ends the phase if its time is up: a pomodoro moves on to the next one and keeps
    /// running, a timer stops. True when a phase just ended.
    fn advance(&mut self, now: f64) -> bool {
        let Some(len) = self.length() else {
            return false;
        };
        if self.started.is_none() || self.elapsed(now) < len {
            return false;
        }
        match self.mode {
            Mode::Pomodoro => {
                let end = now - (self.elapsed(now) - len);
                if !self.on_break {
                    self.rounds += 1;
                }
                self.on_break = !self.on_break;
                self.banked = 0.0;
                self.started = Some(end);
            }
            _ => self.reset(),
        }
        true
    }
}

fn id() -> Id {
    Id::unique("focus-card")
}

/// Keeps the clock going every frame, the card shown or not.
pub fn tick(ctx: &egui::Context) {
    let now = ctx.input(|i| i.time);
    let mut f: Focus = ctx.data_mut(|d| d.get_temp(id())).unwrap_or_default();
    if f.started.is_none() {
        return;
    }
    if f.advance(now) {
        f.ended = Some(now);
        ctx.send_viewport_cmd(egui::ViewportCommand::RequestUserAttention(
            egui::UserAttentionType::Informational,
        ));
    }
    ctx.data_mut(|d| d.insert_temp(id(), f));
    ctx.request_repaint_after(std::time::Duration::from_millis(250));
}

/// The card, `size` big, at the cursor.
pub fn card(ui: &mut Ui, size: egui::Vec2) {
    let ctx = ui.ctx().clone();
    let now = ui.input(|i| i.time);
    let mut f: Focus = ctx.data_mut(|d| d.get_temp(id())).unwrap_or_default();
    let (rect, _) = ui.allocate_exact_size(size, Sense::hover());
    let p = ui.painter_at(rect);
    let radius = CornerRadius::same(16);

    // The sunset, dimmed so the time reads on it.
    let texture = sunset::texture(&ctx, size, 5.0, 0.72, 0.32, 0);
    p.add(
        egui::epaint::RectShape::filled(rect, radius, Color32::WHITE).with_texture(
            texture.id(),
            Rect::from_min_max(pos2(0.0, 0.0), pos2(1.0, 1.0)),
        ),
    );
    p.rect_filled(rect, radius, Color32::from_black_alpha(90));

    // The time gone fills the card like water, as the menu does.
    let len = f.length();
    let elapsed = f.elapsed(now);
    if let Some(len) = len {
        let level = (elapsed / len).clamp(0.0, 1.0) as f32;
        let t = if motion::enabled() { now as f32 } else { 0.0 };
        p.add(crate::brand::liquid(
            rect,
            16.0,
            level,
            t,
            3.0,
            Color32::from_white_alpha(22),
            Color32::from_white_alpha(70),
        ));
    }

    // The slider between the three modes.
    let modes = [
        (Mode::Pomodoro, tr("Pomodoro", "Pomodoro")),
        (Mode::Chrono, tr("Chrono", "Stopwatch")),
        (Mode::Timer, tr("Minuteur", "Timer")),
    ];
    let pad = 10.0;
    let seg = ((rect.width() - 2.0 * pad) / 3.0).min(76.0);
    let tabs = Rect::from_min_size(rect.min + vec2(pad, pad), vec2(seg * 3.0, 22.0));
    p.rect_filled(tabs, CornerRadius::same(11), Color32::from_black_alpha(70));
    let at = modes.iter().position(|(m, _)| *m == f.mode).unwrap_or(0) as f32;
    let x = motion::glide(&ctx, id().with("slide"), at, motion::PANEL, false);
    p.rect_filled(
        Rect::from_min_size(tabs.min + vec2(seg * x + 2.0, 2.0), vec2(seg - 4.0, 18.0)),
        CornerRadius::same(9),
        Color32::from_white_alpha(46),
    );
    for (i, (mode, label)) in modes.iter().enumerate() {
        let r = Rect::from_min_size(tabs.min + vec2(seg * i as f32, 0.0), vec2(seg, 22.0));
        let resp = ui
            .interact(r, id().with(i), Sense::click())
            .on_hover_cursor(CursorIcon::PointingHand);
        let on = *mode == f.mode;
        let lit = motion::fade(&ctx, id().with(("lit", i)), on || resp.hovered(), 0.15);
        p.text(
            r.center(),
            Align2::CENTER_CENTER,
            *label,
            FontId::new(11.5, theme::medium()),
            AMBER_MUTED.lerp_to_gamma(AMBER, lit),
        );
        if resp.clicked() && !on {
            f.mode = *mode;
            f.on_break = false;
            f.rounds = 0;
            f.reset();
        }
    }

    // The time: left of a countdown, gone on the stopwatch.
    let shown = match len {
        Some(len) => (len - elapsed).max(0.0).ceil(),
        None => elapsed.floor(),
    } as u64;
    let clock = if shown >= 3600 {
        format!("{}:{:02}:{:02}", shown / 3600, shown / 60 % 60, shown % 60)
    } else {
        format!("{:02}:{:02}", shown / 60, shown % 60)
    };
    let time_rect = crate::brand::rolling_text(
        ui,
        &p,
        id().with("time"),
        pos2(rect.left() + pad + 2.0, rect.bottom() - pad - 14.0),
        &clock,
        FontId::new(30.0, theme::display()),
        AMBER,
    );
    let phase = match f.mode {
        Mode::Pomodoro if f.on_break => tr("Pause", "Break").to_owned(),
        Mode::Pomodoro => format!("{} · {}/4", tr("Concentration", "Focus"), f.rounds % 4 + 1),
        Mode::Chrono => tr("Temps écoulé", "Time spent").to_owned(),
        Mode::Timer if f.started.is_none() && f.banked == 0.0 => {
            tr("Molette pour régler", "Scroll to set").to_owned()
        }
        Mode::Timer => tr("Restant", "Left").to_owned(),
    };
    p.text(
        pos2(rect.left() + pad + 2.0, rect.bottom() - pad),
        Align2::LEFT_BOTTOM,
        phase,
        FontId::new(11.0, theme::medium()),
        AMBER_MUTED,
    );
    // The timer's length, a minute per wheel notch, while it is still.
    if f.mode == Mode::Timer && f.started.is_none() && f.banked == 0.0 {
        let resp = ui.interact(time_rect.expand(6.0), id().with("set"), Sense::hover());
        if resp.hovered() {
            let scroll: f32 = ui.input(|i| {
                i.events
                    .iter()
                    .map(|e| match e {
                        egui::Event::MouseWheel { delta, .. } => delta.y.signum(),
                        _ => 0.0,
                    })
                    .sum()
            });
            if scroll != 0.0 {
                let step = if scroll > 0.0 { 1 } else { -1 };
                f.minutes = (f.minutes as i32 + step).clamp(1, 180) as u32;
            }
        }
    }

    // Start or pause, and reset.
    let play = Rect::from_center_size(
        pos2(rect.right() - pad - 16.0, rect.bottom() - pad - 16.0),
        vec2(32.0, 32.0),
    );
    let resp = ui
        .interact(play, id().with("play"), Sense::click())
        .on_hover_cursor(CursorIcon::PointingHand);
    let running = f.started.is_some();
    let moving = motion::enabled();
    // While it runs, rings leave the button like ripples.
    if running && moving {
        for k in 0..2 {
            let s = ((now * 0.6 + k as f64 * 0.5).fract()) as f32;
            p.circle_stroke(
                play.center(),
                16.0 + 14.0 * s,
                egui::Stroke::new(1.5, AMBER.gamma_multiply(0.5 * (1.0 - s))),
            );
        }
        ctx.request_repaint_after(std::time::Duration::from_millis(33));
    }
    let hover = motion::fade(&ctx, id().with("play-hover"), resp.hovered(), 0.15);
    let press = if resp.is_pointer_button_down_on() {
        1.5
    } else {
        0.0
    };
    p.circle_filled(
        play.center(),
        16.0 + 1.5 * hover - press,
        AMBER.lerp_to_gamma(Color32::WHITE, hover),
    );
    // Play and pause cross over as one turns into the other.
    let turn = motion::fade(&ctx, id().with("play-turn"), running, 0.2);
    let ink = Color32::from_rgb(0x32, 0x29, 0x21);
    for (glyph, a, dx) in [(Icon::Play, 1.0 - turn, 1.0), (Icon::Pause, turn, 0.0)] {
        if a > 0.0 {
            p.text(
                play.center() + vec2(dx, 0.0),
                Align2::CENTER_CENTER,
                glyph.unicode(),
                FontId::new(11.0 + 4.0 * a, theme::icons()),
                ink.gamma_multiply(a),
            );
        }
    }
    if resp
        .on_hover_text(if running {
            tr("Pause", "Pause")
        } else {
            tr("Démarrer", "Start")
        })
        .clicked()
    {
        match f.started.take() {
            Some(s) => f.banked += now - s,
            None => f.started = Some(now),
        }
    }
    // Reset fades in once there is something to undo, and spins back when pressed.
    let undoable = f.started.is_some() || f.banked > 0.0 || f.rounds > 0 || f.on_break;
    let shown = motion::fade(&ctx, id().with("reset-shown"), undoable, 0.2);
    let spun: Option<f64> = ctx.data(|d| d.get_temp(id().with("spun")));
    let spin = spun.map_or(1.0, |t| ((now - t) / 0.45).clamp(0.0, 1.0) as f32);
    if shown > 0.0 || spin < 1.0 {
        let r = Rect::from_center_size(play.center() - vec2(34.0, 0.0), vec2(26.0, 26.0));
        let resp = ui
            .interact(r, id().with("reset"), Sense::click())
            .on_hover_cursor(CursorIcon::PointingHand);
        let lit = motion::fade(&ctx, id().with("reset-hover"), resp.hovered(), 0.15);
        let color = AMBER_MUTED
            .lerp_to_gamma(AMBER, lit)
            .gamma_multiply(shown.max(1.0 - spin));
        let galley = p.layout_no_wrap(
            Icon::RotateCcw.unicode().to_string(),
            FontId::new(15.0, theme::icons()),
            color,
        );
        let angle = -std::f32::consts::TAU * (1.0 - (1.0 - spin).powi(3));
        let rot = egui::emath::Rot2::from_angle(angle);
        let pos = r.center() - rot * (galley.size() / 2.0);
        p.add(egui::epaint::TextShape::new(pos, galley, color).with_angle(angle));
        if spin < 1.0 {
            ctx.request_repaint();
        }
        if undoable && resp.on_hover_text(tr("Remettre à zéro", "Reset")).clicked() {
            f.reset();
            f.on_break = false;
            f.rounds = 0;
            if moving {
                ctx.data_mut(|d| d.insert_temp(id().with("spun"), now));
            }
        }
    }
    // A phase that ends lights the card up, then fades.
    if let Some(t) = f.ended.filter(|_| moving) {
        let k = ((now - t) / 1.2) as f32;
        if k < 1.0 {
            p.rect_filled(
                rect,
                radius,
                Color32::from_white_alpha((90.0 * (1.0 - k).powi(2)) as u8),
            );
            ctx.request_repaint();
        }
    }
    ui.painter().rect_stroke(
        rect,
        radius,
        egui::Stroke::new(1.0, theme::pal().hairline),
        egui::StrokeKind::Inside,
    );
    ctx.data_mut(|d| d.insert_temp(id(), f));
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn pomodoro_rolls_into_breaks_and_a_long_one_every_fourth() {
        let mut f = Focus {
            started: Some(0.0),
            ..Default::default()
        };
        assert!(!f.advance(FOCUS - 1.0));
        assert!(f.advance(FOCUS + 2.0));
        assert!(f.on_break && f.started.is_some());
        // The two seconds past the end already count toward the break.
        assert_eq!(f.elapsed(FOCUS + 2.0), 2.0);
        assert_eq!(f.length(), Some(BREAK));
        f.rounds = 4;
        assert_eq!(f.length(), Some(LONG_BREAK));
    }

    #[test]
    fn timer_stops_and_stopwatch_never_ends() {
        let mut f = Focus {
            mode: Mode::Timer,
            minutes: 1,
            started: Some(0.0),
            ..Default::default()
        };
        assert!(f.advance(61.0));
        assert!(f.started.is_none() && f.banked == 0.0);
        f.mode = Mode::Chrono;
        f.started = Some(0.0);
        assert!(!f.advance(1e6));
    }

    #[test]
    fn pausing_keeps_the_time_spent() {
        let mut f = Focus {
            started: Some(10.0),
            ..Default::default()
        };
        f.banked += 25.0 - f.started.take().unwrap();
        assert_eq!(f.elapsed(100.0), 15.0);
    }
}
