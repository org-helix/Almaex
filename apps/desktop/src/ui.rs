//! Small building blocks shared by the screens, on top of the Helix theme (theme.rs).

use crate::api::{ApiError, Pending};
use crate::theme::{self, pal};
use eframe::egui::{self, Color32, CornerRadius, Margin, Response, RichText, Sense, Ui, vec2};

/// A gap between two columns that resizes them when dragged: how far it moved.
pub fn splitter(ui: &mut Ui, height: f32) -> f32 {
    let (rect, resp) = ui.allocate_exact_size(vec2(12.0, height), Sense::drag());
    let resp = resp.on_hover_cursor(egui::CursorIcon::ResizeHorizontal);
    if resp.hovered() || resp.dragged() {
        let color = if resp.dragged() {
            pal().accent
        } else {
            pal().hairline
        };
        ui.painter().vline(
            rect.center().x,
            rect.shrink2(vec2(0.0, 12.0)).y_range(),
            egui::Stroke::new(2.0, color),
        );
    }
    resp.drag_delta().x
}

/// Something loaded from the server: the last data, the call in flight, the last error.
pub struct Load<T> {
    pub data: Option<T>,
    pending: Option<Pending<T>>,
    pub error: Option<String>,
}

impl<T> Default for Load<T> {
    fn default() -> Self {
        Load {
            data: None,
            pending: None,
            error: None,
        }
    }
}

impl<T> Load<T> {
    pub fn start(&mut self, pending: Pending<T>) {
        self.pending = Some(pending);
    }
    pub fn loading(&self) -> bool {
        self.pending.is_some()
    }
    /// Takes the result when it arrives; true when new data came in.
    pub fn poll(&mut self) -> bool {
        let Some(result) = self.pending.as_ref().and_then(Pending::poll) else {
            return false;
        };
        self.pending = None;
        match result {
            Ok(data) => {
                self.data = Some(data);
                self.error = None;
                true
            }
            Err(e) => {
                self.error = Some(e.message());
                false
            }
        }
    }
}

/// A one-off action (save, delete…): its result, once.
#[derive(Default)]
pub struct Action(Option<Pending<serde_json::Value>>);

impl Action {
    pub fn start(&mut self, pending: Pending<serde_json::Value>) {
        self.0 = Some(pending);
    }
    pub fn busy(&self) -> bool {
        self.0.is_some()
    }
    pub fn poll(&mut self) -> Option<Result<serde_json::Value, ApiError>> {
        let result = self.0.as_ref()?.poll()?;
        self.0 = None;
        Some(result)
    }
}

pub fn card(ui: &mut Ui, add: impl FnOnce(&mut Ui)) {
    egui::Frame::new()
        .fill(pal().panel)
        .corner_radius(CornerRadius::same(16))
        .inner_margin(Margin::same(16))
        .show(ui, |ui| {
            ui.set_width(ui.available_width());
            add(ui);
        });
}

/// A labelled single-line field on a translucent fill.
pub fn field(ui: &mut Ui, label: &str, value: &mut String, hint: &str) -> Response {
    if !label.is_empty() {
        ui.label(
            RichText::new(label)
                .family(theme::medium())
                .color(pal().text),
        );
    }
    ui.add(
        egui::TextEdit::singleline(value)
            .hint_text(hint)
            .desired_width(f32::INFINITY)
            .margin(vec2(10.0, 8.0)),
    )
}

pub fn password(ui: &mut Ui, label: &str, value: &mut String) -> Response {
    ui.label(
        RichText::new(label)
            .family(theme::medium())
            .color(pal().text),
    );
    ui.add(
        egui::TextEdit::singleline(value)
            .password(true)
            .desired_width(f32::INFINITY)
            .margin(vec2(10.0, 8.0)),
    )
}

/// A rounded choice that is on or off.
pub fn chip(ui: &mut Ui, label: &str, selected: bool) -> Response {
    let c = pal();
    let text = RichText::new(label)
        .family(theme::medium())
        .color(if selected { c.on_accent } else { c.text });
    ui.add(
        egui::Button::new(text)
            .fill(if selected { c.accent } else { c.fill })
            .corner_radius(CornerRadius::same(255))
            .min_size(vec2(0.0, 32.0)),
    )
}

/// Two to four views of a screen, one selected.
pub fn segmented<T: PartialEq + Copy>(ui: &mut Ui, value: &mut T, options: &[(T, &str)]) {
    let c = pal();
    egui::Frame::new()
        .fill(c.fill)
        .corner_radius(CornerRadius::same(10))
        .inner_margin(Margin::same(3))
        .show(ui, |ui| {
            ui.horizontal(|ui| {
                ui.spacing_mut().item_spacing.x = 2.0;
                for (v, label) in options {
                    let on = *value == *v;
                    let text = RichText::new(*label).family(theme::medium()).color(if on {
                        c.text
                    } else {
                        c.muted
                    });
                    if ui
                        .add(
                            egui::Button::new(text)
                                .fill(if on { c.panel } else { Color32::TRANSPARENT })
                                .min_size(vec2(96.0, 30.0)),
                        )
                        .clicked()
                    {
                        *value = *v;
                    }
                }
            });
        });
}

pub fn error(ui: &mut Ui, message: &Option<String>) {
    if let Some(m) = message {
        ui.label(RichText::new(m).color(pal().error));
    }
}

/// A line of a list: icon, title, a muted line under it; clickable.
pub fn row(
    ui: &mut Ui,
    glyph: lucide_icons::Icon,
    title: &str,
    subtitle: &str,
    selected: bool,
) -> Response {
    row_sensing(ui, glyph, title, subtitle, selected, Sense::click())
}

/// [`row`] that can also be dragged, with `Sense::click_and_drag()`.
pub fn row_sensing(
    ui: &mut Ui,
    glyph: lucide_icons::Icon,
    title: &str,
    subtitle: &str,
    selected: bool,
    sense: Sense,
) -> Response {
    let c = pal();
    let width = ui.available_width();
    let height = if subtitle.is_empty() { 36.0 } else { 52.0 };
    let (rect, resp) = ui.allocate_exact_size(vec2(width, height), sense);
    let fill = if selected {
        c.selected
    } else if resp.hovered() {
        c.fill_hover
    } else {
        Color32::TRANSPARENT
    };
    let painter = ui.painter_at(rect);
    painter.rect_filled(rect, CornerRadius::same(8), fill);
    let glyph_color = if selected { c.text } else { c.muted };
    painter.text(
        rect.left_center() + vec2(12.0, 0.0),
        egui::Align2::LEFT_CENTER,
        glyph.unicode().to_string(),
        egui::FontId::new(16.0, theme::icons()),
        glyph_color,
    );
    let x = rect.left() + 38.0;
    let max = rect.width() - 46.0;
    let line = |text: &str, size: f32, family, color, y: f32| {
        let galley = painter.layout(text.to_owned(), egui::FontId::new(size, family), color, max);
        let galley = if galley.rows.len() > 1 {
            painter.layout_no_wrap(
                truncate(text, (max / (size * 0.55)) as usize),
                egui::FontId::new(size, theme::medium()),
                color,
            )
        } else {
            galley
        };
        painter.galley(egui::pos2(x, y - galley.size().y / 2.0), galley, color);
    };
    if subtitle.is_empty() {
        line(title, 14.0, theme::medium(), c.text, rect.center().y);
    } else {
        line(title, 14.0, theme::medium(), c.text, rect.top() + 17.0);
        line(
            subtitle,
            12.0,
            egui::FontFamily::Proportional,
            c.muted,
            rect.top() + 36.0,
        );
    }
    resp
}

/// The first characters of a text, with an ellipsis when cut.
pub fn truncate(text: &str, max: usize) -> String {
    let flat = text.replace('\n', " ");
    if flat.chars().count() <= max {
        flat
    } else {
        format!(
            "{}…",
            flat.chars().take(max.saturating_sub(1)).collect::<String>()
        )
    }
}

/// A message at the bottom of the window for a few seconds, with one action (Undo).
pub struct Toast {
    pub text: String,
    pub action: Option<String>,
    shown_at: f64,
}

impl Toast {
    pub fn new(ctx: &egui::Context, text: String, action: Option<String>) -> Self {
        Toast {
            text,
            action,
            shown_at: ctx.input(|i| i.time),
        }
    }

    /// Draws the toast; Some(true) when its action was clicked, Some(false) when it expired.
    pub fn show(&self, ctx: &egui::Context) -> Option<bool> {
        let c = pal();
        let age = ctx.input(|i| i.time) - self.shown_at;
        if age > 5.0 {
            return Some(false);
        }
        ctx.request_repaint_after(std::time::Duration::from_millis(250));
        let mut clicked = false;
        egui::Area::new(egui::Id::unique("helix-toast"))
            .anchor(egui::Align2::CENTER_BOTTOM, vec2(0.0, -24.0))
            .order(egui::Order::Foreground)
            .show(ctx, |ui| {
                egui::Frame::new()
                    .fill(c.inverse)
                    .corner_radius(CornerRadius::same(12))
                    .inner_margin(Margin::symmetric(16, 10))
                    .show(ui, |ui| {
                        ui.horizontal(|ui| {
                            ui.label(RichText::new(&self.text).color(c.on_inverse));
                            if let Some(a) = &self.action {
                                ui.add_space(12.0);
                                let link =
                                    RichText::new(a).family(theme::medium()).color(if c.dark {
                                        c.accent
                                    } else {
                                        theme::ink_of("blush")
                                    });
                                if ui.add(egui::Button::new(link).frame(false)).clicked() {
                                    clicked = true;
                                }
                            }
                        });
                    });
            });
        clicked.then_some(true)
    }
}

/// A thin progress bar.
pub fn progress(ui: &mut Ui, value: f32) {
    let c = pal();
    let (rect, _) = ui.allocate_exact_size(vec2(ui.available_width(), 6.0), Sense::hover());
    ui.painter()
        .rect_filled(rect, CornerRadius::same(3), c.fill);
    let mut bar = rect;
    bar.set_width(rect.width() * value.clamp(0.0, 1.0));
    ui.painter()
        .rect_filled(bar, CornerRadius::same(3), c.accent);
}
