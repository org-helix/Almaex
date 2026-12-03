//! The Helix signature of openhelix.dev: the pixel sunset in a card, two-tone headlines,
//! dark panels with the horizon band, and entrances that rise one after another.

use crate::sunset;
use crate::theme::{self, pal};
use eframe::egui::{
    self, Color32, CornerRadius, Mesh, Pos2, Rect, RichText, Sense, Stroke, StrokeKind, Ui, pos2,
    vec2,
};
use std::sync::atomic::{AtomicU32, Ordering};

const INK: Color32 = Color32::from_rgb(0x32, 0x29, 0x21);
const RUST: Color32 = Color32::from_rgb(0x86, 0x3B, 0x24);
const RED: Color32 = Color32::from_rgb(0xB2, 0x4E, 0x30);
const BLUSH: Color32 = Color32::from_rgb(0xDC, 0xAF, 0xA2);
/// The backdrop's opacity and blur, from the settings (f32 bits).
static BACKDROP_OPACITY: AtomicU32 = AtomicU32::new(0);
static BACKDROP_BLUR: AtomicU32 = AtomicU32::new(0);

pub fn set_backdrop(opacity: f32, blur: f32) {
    BACKDROP_OPACITY.store(opacity.to_bits(), Ordering::Relaxed);
    BACKDROP_BLUR.store(blur.to_bits(), Ordering::Relaxed);
}

/// The animated sunset filling `rect` behind a screen, as dim and soft as the settings say.
pub fn backdrop(ui: &Ui, rect: Rect) {
    let opacity = f32::from_bits(BACKDROP_OPACITY.load(Ordering::Relaxed));
    let blur = f32::from_bits(BACKDROP_BLUR.load(Ordering::Relaxed));
    if opacity <= 0.0 {
        return;
    }
    let texture = sunset::texture(ui.ctx(), rect.size(), 8.0, 0.78, 0.2, blur.round() as usize);
    ui.painter().add(
        egui::epaint::RectShape::filled(
            rect,
            CornerRadius::same(16),
            Color32::WHITE.gamma_multiply(opacity),
        )
        .with_texture(
            texture.id(),
            Rect::from_min_max(pos2(0.0, 0.0), pos2(1.0, 1.0)),
        ),
    );
}

/// Liquid filling `rect` (rounded by `r`) up to `level` (0 → 1), its surface a wave of
/// height `amp` moving with the time `t`, and a lit crest of `crest` along it.
pub fn liquid(
    rect: Rect,
    r: f32,
    level: f32,
    t: f32,
    amp: f32,
    color: Color32,
    crest: Color32,
) -> egui::Shape {
    if level <= 0.0 {
        return egui::Shape::Noop;
    }
    // At 1 the wave is wholly above the top; at 0 wholly below the bottom.
    let surface = rect.bottom() - level * (rect.height() + 2.0 * amp) + amp;
    let mut mesh = Mesh::default();
    let mut line = Vec::new();
    let mut x = rect.left();
    while x <= rect.right() {
        let d = (x - rect.left()).min(rect.right() - x);
        let corner = if d < r {
            r - (r * r - (r - d).powi(2)).max(0.0).sqrt()
        } else {
            0.0
        };
        let u = x - rect.left();
        let wave =
            surface + amp * (0.6 * (u * 0.09 + t * 3.0).sin() + 0.4 * (u * 0.17 - t * 2.1).sin());
        let top = wave.max(rect.top() + corner);
        if wave >= rect.top() + corner {
            line.push(pos2(x, top));
        }
        let bottom = (rect.bottom() - corner).max(top);
        let i = mesh.vertices.len() as u32;
        mesh.colored_vertex(pos2(x, top), color);
        mesh.colored_vertex(pos2(x, bottom), color);
        if i > 0 {
            mesh.add_triangle(i - 2, i - 1, i);
            mesh.add_triangle(i - 1, i + 1, i);
        }
        x += if x + 2.0 > rect.right() && x < rect.right() {
            rect.right() - x
        } else {
            2.0
        };
    }
    let mut shapes = vec![egui::Shape::mesh(mesh)];
    if crest.a() > 0 && line.len() > 1 {
        shapes.push(egui::Shape::line(line, Stroke::new(1.5, crest)));
    }
    egui::Shape::Vec(shapes)
}

/// The launch screen: the app's tile filling with the sunset's colours while the session
/// loads, the name rising under it; once loading ends the tile fills up and it all fades
/// into the app.
#[derive(Default)]
pub struct Splash {
    start: Option<f64>,
    done: Option<f64>,
    gone: bool,
}

impl Splash {
    /// Paints over `rect` while `loading`, and for a short while after.
    pub fn show(&mut self, ctx: &egui::Context, rect: Rect, loading: bool) {
        // At least this long, so it never just flickers; then this long to leave.
        const MIN: f32 = 1.1;
        const OUT: f32 = 0.7;
        if self.gone {
            return;
        }
        let now = ctx.input(|i| i.time);
        let start = *self.start.get_or_insert(now);
        let anim = crate::motion::enabled();
        let t = (now - start) as f32;
        if !loading && self.done.is_none() && (t >= MIN || !anim) {
            self.done = Some(now);
        }
        let out = match self.done {
            Some(d) if anim => ((now - d) as f32 / OUT).clamp(0.0, 1.0),
            Some(_) => 1.0,
            None => 0.0,
        };
        if out >= 1.0 {
            self.gone = true;
            return;
        }
        if anim {
            ctx.request_repaint();
        }
        let ease = |x: f32| 1.0 - (1.0 - x.clamp(0.0, 1.0)).powi(3);
        let intro = |delay: f32| if anim { ease((t - delay) / 0.5) } else { 1.0 };
        let p = ctx.layer_painter(egui::LayerId::new(
            egui::Order::Foreground,
            egui::Id::unique("splash"),
        ));
        let fade = 1.0 - ease((out - 0.35) / 0.65);
        p.rect_filled(rect, 0.0, pal().canvas.gamma_multiply(fade));

        // The tile, growing in, the sunset's colours rising in it like water.
        let centre = rect.center() - vec2(0.0, 36.0);
        let grow = 0.85 + 0.15 * intro(0.0) + 0.1 * ease(out);
        let side = 112.0 * grow;
        let tile = Rect::from_center_size(centre, vec2(side, side));
        let r = 28.0 * grow;
        let a = intro(0.0) * fade;
        p.rect_filled(tile, CornerRadius::same(r as u8), INK.gamma_multiply(a));
        let waiting = 0.18 + 0.47 * (1.0 - (-t * 1.1).exp());
        let level = waiting + (1.06 - waiting) * ease(out / 0.5);
        let wt = if anim { t } else { 0.0 };
        p.add(liquid(
            tile,
            r,
            level + 0.06,
            wt * 0.9 + 1.7,
            5.0 * grow,
            BLUSH.gamma_multiply(0.5 * a),
            Color32::TRANSPARENT,
        ));
        p.add(liquid(
            tile,
            r,
            level,
            wt,
            5.0 * grow,
            RED.gamma_multiply(a),
            BLUSH.gamma_multiply(0.8 * a),
        ));
        let b = intro(0.15) * fade;
        p.text(
            centre + vec2(0.0, 8.0 * (1.0 - intro(0.15))),
            egui::Align2::CENTER_CENTER,
            lucide_icons::Icon::BookOpen.unicode(),
            egui::FontId::new(50.0 * grow, theme::icons()),
            AMBER.gamma_multiply(b),
        );

        // The name in two tones, rising after the tile.
        let w = intro(0.3) * fade;
        let font = egui::FontId::new(30.0, theme::display());
        let lead = p.layout_no_wrap("Alma".into(), font.clone(), pal().text.gamma_multiply(w));
        let accent = p.layout_no_wrap("ex".into(), font, theme::ink_of("accent").gamma_multiply(w));
        let y = tile.bottom() + 22.0 + 10.0 * (1.0 - intro(0.3));
        let x = centre.x - (lead.size().x + accent.size().x) / 2.0;
        let lead_w = lead.size().x;
        p.galley(pos2(x, y), lead, Color32::PLACEHOLDER);
        p.galley(pos2(x + lead_w, y), accent, Color32::PLACEHOLDER);

        // Said only if the server is slow to answer.
        if loading && t > 0.8 {
            let dots = if anim { (t * 2.5) as usize % 4 } else { 3 };
            p.text(
                pos2(centre.x, y + 56.0),
                egui::Align2::CENTER_CENTER,
                format!(
                    "{}{}",
                    crate::i18n::tr("Connexion à votre serveur", "Reaching your server"),
                    ".".repeat(dots)
                ),
                egui::FontId::new(13.0, theme::medium()),
                pal().muted.gamma_multiply(intro(0.8) * fade),
            );
        }
    }
}

pub const AMBER: Color32 = Color32::from_rgb(0xFA, 0xF6, 0xED);
pub const AMBER_MUTED: Color32 = Color32::from_rgba_unmultiplied_const(0xFA, 0xF6, 0xED, 178);

/// The sunset in a rounded card of `size`, its sun where it is at this hour, and the time.
pub fn sunset_card(ui: &mut Ui, size: egui::Vec2, horizon: f64, sun_r: f64) -> egui::Response {
    let (rect, resp) = ui.allocate_exact_size(size, Sense::hover());
    let texture = sunset::texture(ui.ctx(), size, 5.0, horizon, sun_r, 0);
    let radius = CornerRadius::same(16);
    ui.painter().add(
        egui::epaint::RectShape::filled(rect, radius, Color32::WHITE).with_texture(
            texture.id(),
            Rect::from_min_max(pos2(0.0, 0.0), pos2(1.0, 1.0)),
        ),
    );
    ui.painter()
        .rect_filled(rect, radius, Color32::from_black_alpha(70));
    rolling_text(
        ui,
        ui.painter(),
        egui::Id::unique("sunset-clock"),
        pos2(rect.left() + 14.0, rect.bottom() - 12.0),
        &chrono::Local::now().format("%H:%M").to_string(),
        egui::FontId::new(30.0, theme::display()),
        AMBER,
    );
    // The minute turns even with animations off.
    ui.ctx()
        .request_repaint_after(std::time::Duration::from_secs(1));
    ui.painter().rect_stroke(
        rect,
        radius,
        Stroke::new(1.0, pal().hairline),
        StrokeKind::Inside,
    );
    resp
}

/// `text` painted up from `at` (its left-bottom corner), each character that changes rolling
/// in from below while the old one leaves upward. Returns where it was painted.
pub fn rolling_text(
    ui: &Ui,
    painter: &egui::Painter,
    id: egui::Id,
    at: Pos2,
    text: &str,
    font: egui::FontId,
    color: Color32,
) -> Rect {
    const SECS: f64 = 0.32;
    let now = ui.input(|i| i.time);
    // Per character: the one leaving, the one shown, when it changed ('\0': nothing yet).
    let mut slots: Vec<(char, char, f64)> = ui.data(|d| d.get_temp(id)).unwrap_or_default();
    slots.resize(text.chars().count(), ('\0', '\0', 0.0));
    let glyph = |c: char| painter.layout_no_wrap(c.to_string(), font.clone(), color);
    let galleys: Vec<_> = text.chars().map(glyph).collect();
    let h = galleys.iter().map(|g| g.size().y).fold(0.0, f32::max);
    let w: f32 = galleys.iter().map(|g| g.size().x).sum();
    let rect = Rect::from_min_size(at - vec2(0.0, h), vec2(w, h));
    let clip = painter.with_clip_rect(rect.intersect(painter.clip_rect()));
    let mut x = rect.left();
    let mut moving = false;
    for ((c, g), slot) in text.chars().zip(galleys).zip(slots.iter_mut()) {
        if slot.1 == '\0' || !crate::motion::enabled() {
            *slot = (c, c, 0.0);
        } else if slot.1 != c {
            *slot = (slot.1, c, now);
        }
        let p = if slot.0 == slot.1 {
            1.0
        } else {
            ((now - slot.2) / SECS).clamp(0.0, 1.0) as f32
        };
        let e = 1.0 - (1.0 - p).powi(3);
        moving |= p < 1.0;
        let mut q = clip.clone();
        q.set_opacity(e);
        q.galley(pos2(x, rect.top() + (1.0 - e) * h * 0.7), g.clone(), color);
        if p < 1.0 {
            q.set_opacity(1.0 - e);
            q.galley(pos2(x, rect.top() - e * h * 0.7), glyph(slot.0), color);
        }
        x += g.size().x;
    }
    ui.data_mut(|d| d.insert_temp(id, slots));
    if moving {
        ui.ctx().request_repaint();
    }
    rect
}

/// "Lead accent." in two tones, like the site's headlines.
pub fn two_tone(ui: &mut Ui, lead: &str, accent: &str, size: f32) {
    ui.horizontal_wrapped(|ui| {
        ui.spacing_mut().item_spacing.x = size * 0.25;
        ui.label(
            RichText::new(lead)
                .family(theme::display())
                .size(size)
                .color(pal().text)
                .extra_letter_spacing(-size * 0.02),
        );
        ui.label(
            RichText::new(accent)
                .family(theme::display())
                .size(size)
                .color(theme::ink_of("accent"))
                .extra_letter_spacing(-size * 0.02),
        );
    });
}

/// What sits at the right of a section's top.
pub enum Card {
    /// Nothing (the sunset already fills the screen behind).
    Hidden,
    Sunset,
    /// The focus timer, over the sunset.
    Focus,
}

/// The top of a section: eyebrow and headline on the left, a card on the right.
pub fn section_hero(ui: &mut Ui, eyebrow: &str, lead: &str, accent: &str, card_kind: Card) {
    let show = rise(ui, egui::Id::unique(("hero", eyebrow)), 0.0);
    ui.scope(|ui| {
        ui.multiply_opacity(show);
        ui.horizontal(|ui| {
            let width = ui.available_width();
            let card = vec2((width * 0.34).clamp(220.0, 360.0), 96.0);
            ui.allocate_ui_with_layout(
                vec2(width - card.x - 16.0, card.y),
                egui::Layout::top_down(egui::Align::Min),
                |ui| {
                    ui.add_space(14.0 + 8.0 * (1.0 - show));
                    ui.label(theme::eyebrow(eyebrow));
                    two_tone(ui, lead, accent, 28.0);
                },
            );
            // Pushed to the right edge; the same height without it, so nothing below jumps.
            let push = (ui.available_width() - card.x).max(0.0);
            match card_kind {
                Card::Hidden => {
                    ui.allocate_space(vec2(0.0, card.y));
                }
                Card::Sunset => {
                    ui.add_space(push);
                    sunset_card(ui, card, 0.72, 0.32);
                }
                Card::Focus => {
                    ui.add_space(push);
                    crate::focus::card(ui, card);
                }
            }
        });
    });
    ui.add_space(12.0);
}

/// A dark panel with the brand gradient along its bottom, as a horizon (`--gradient-horizon`).
pub fn horizon_panel(ui: &mut Ui, add: impl FnOnce(&mut Ui)) {
    const BAND: f32 = 120.0;
    let start = ui.cursor().min;
    let width = ui.available_width();
    // The content first, to know the panel's height; the background goes under it.
    let bg = ui.painter().add(egui::Shape::Noop);
    let inner = ui.scope_builder(
        egui::UiBuilder::new().max_rect(Rect::from_min_size(
            start + vec2(24.0, 24.0),
            vec2(width - 48.0, f32::INFINITY),
        )),
        |ui| {
            add(ui);
        },
    );
    let rect = Rect::from_min_size(
        start,
        vec2(width, inner.response.rect.height() + 24.0 + BAND),
    );
    let mut shapes = vec![egui::Shape::rect_filled(rect, CornerRadius::same(16), INK)];
    // The band: ink, rust, red, then blush at the very bottom.
    let stops = [(0.0, INK), (0.5, RUST), (0.8, RED), (1.0, BLUSH)];
    let band = Rect::from_min_max(pos2(rect.left(), rect.bottom() - BAND), rect.max);
    let mut mesh = Mesh::default();
    for pair in stops.windows(2) {
        let (t0, c0) = pair[0];
        let (t1, c1) = pair[1];
        let y0 = band.top() + band.height() * t0;
        let y1 = band.top() + band.height() * t1;
        let i = mesh.vertices.len() as u32;
        for (p, c) in [
            (pos2(band.left(), y0), c0),
            (pos2(band.right(), y0), c0),
            (pos2(band.right(), y1), c1),
            (pos2(band.left(), y1), c1),
        ] {
            mesh.colored_vertex(p, c);
        }
        mesh.add_triangle(i, i + 1, i + 2);
        mesh.add_triangle(i, i + 2, i + 3);
    }
    // Rounded bottom corners: the band is clipped by a mask drawn in the canvas colour.
    shapes.push(egui::Shape::mesh(mesh));
    for corner in [band.left_bottom(), band.right_bottom()] {
        shapes.push(corner_mask(
            corner,
            corner.x > band.center().x,
            pal().canvas,
        ));
    }
    ui.painter().set(bg, egui::Shape::Vec(shapes));
    ui.allocate_rect(rect, Sense::hover());
}

/// Fills the outside of a 16 px rounded corner with the background colour.
fn corner_mask(corner: Pos2, right: bool, color: Color32) -> egui::Shape {
    let r = 16.0;
    let sx = if right { -1.0 } else { 1.0 };
    let centre = pos2(corner.x + sx * r, corner.y - r);
    let mut points = vec![corner];
    for i in 0..=8 {
        let a = std::f32::consts::FRAC_PI_2 * i as f32 / 8.0;
        points.push(pos2(centre.x - sx * r * a.sin(), centre.y + r * a.cos()));
    }
    egui::Shape::convex_polygon(points, color, Stroke::NONE)
}

/// 0 → 1 as an element rises into view after `delay` seconds (the site's `ds-rise`), from the
/// first frame it is shown; 1 at once when animations are off.
pub fn rise(ui: &Ui, id: egui::Id, delay: f32) -> f32 {
    if !crate::motion::enabled() {
        return 1.0;
    }
    let now = ui.input(|i| i.time);
    let frame = ui.ctx().cumulative_frame_nr();
    // Restarts when the element hasn't been shown for a frame (a section opened again).
    let (start, last) = ui.data_mut(|d| *d.get_temp_mut_or_insert_with(id, || (now, frame)));
    let start = if frame > last + 1 { now } else { start };
    ui.data_mut(|d| d.insert_temp(id, (start, frame)));
    let p = (((now - start) as f32 - delay) / 0.5).clamp(0.0, 1.0);
    if p < 1.0 {
        ui.ctx().request_repaint();
    }
    1.0 - (1.0 - p).powi(3)
}
