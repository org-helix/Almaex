//! Drawings of notes: the same strokes as the mobile app (points in thousandths of the
//! width, inks by role), shown in the note and edited in a canvas with a mouse or a pen.

use crate::i18n::tr;
use crate::theme::{self, pal};
use eframe::egui::{self, Color32, CornerRadius, Pos2, Rect, Sense, Shape, Stroke, pos2, vec2};
use serde::{Deserialize, Serialize};

pub const SCALE: f32 = 1000.0;
const INKS: [&str; 5] = ["text", "accent", "blush", "green", "blue"];

#[derive(Clone, Debug, Serialize, Deserialize, PartialEq)]
pub struct Line {
    pub color: String,
    pub width: f32,
    pub points: Vec<f32>,
}

#[derive(Clone, Debug, Serialize, Deserialize, PartialEq)]
pub struct Drawing {
    pub aspect: f32,
    pub strokes: Vec<Line>,
}

impl Default for Drawing {
    fn default() -> Self {
        Drawing {
            aspect: 0.6,
            strokes: Vec::new(),
        }
    }
}

/// A drawing block's text; anything unreadable shows as an empty drawing.
pub fn parse(json: &str) -> Drawing {
    serde_json::from_str(json).unwrap_or_default()
}

fn paint(painter: &egui::Painter, rect: Rect, strokes: &[Line]) {
    let k = rect.width() / SCALE;
    for s in strokes {
        let pts: Vec<Pos2> = s
            .points
            .as_chunks::<2>()
            .0
            .iter()
            .map(|[x, y]| rect.min + vec2(x * k, y * k))
            .collect();
        let stroke = Stroke::new(s.width * k, theme::ink_of(&s.color));
        match pts.len() {
            0 => {}
            1 => {
                painter.circle_filled(pts[0], s.width * k / 2.0, stroke.color);
            }
            _ => {
                painter.add(Shape::line(pts, stroke));
            }
        }
    }
}

/// The drawing as it sits in a note: click to edit it.
pub fn preview(ui: &mut egui::Ui, d: &Drawing) -> egui::Response {
    let width = ui.available_width().min(720.0);
    let (rect, resp) = ui.allocate_exact_size(vec2(width, width * d.aspect), Sense::click());
    let c = pal();
    let painter = ui.painter_at(rect);
    painter.rect_filled(
        rect,
        CornerRadius::same(12),
        if resp.hovered() { c.fill_hover } else { c.fill },
    );
    if d.strokes.is_empty() {
        painter.text(
            rect.center(),
            egui::Align2::CENTER_CENTER,
            tr("Cliquez pour dessiner", "Click to draw"),
            egui::FontId::new(14.0, theme::medium()),
            c.muted,
        );
    }
    paint(&painter, rect, &d.strokes);
    resp.on_hover_cursor(egui::CursorIcon::PointingHand)
}

/// The canvas, open on segment `index` of the note.
pub struct Canvas {
    pub index: usize,
    drawing: Drawing,
    ink: &'static str,
    thick: bool,
    live: Option<Line>,
}

impl Canvas {
    pub fn open(index: usize, drawing: Drawing) -> Self {
        Canvas {
            index,
            drawing,
            ink: "text",
            thick: false,
            live: None,
        }
    }

    /// Draws the canvas window: Some(Some(d)) when saved, Some(None) when cancelled.
    pub fn show(&mut self, ctx: &egui::Context) -> Option<Option<Drawing>> {
        let c = pal();
        let mut result = None;
        egui::Modal::new(egui::Id::unique("drawing-canvas")).show(ctx, |ui| {
            let screen = ctx.content_rect();
            let width = (screen.width() - 160.0)
                .min((screen.height() - 220.0) / self.drawing.aspect)
                .max(320.0);
            ui.horizontal(|ui| {
                ui.label(theme::title(tr("Dessin", "Drawing")));
                ui.add_space(16.0);
                for ink in INKS {
                    let (rect, resp) = ui.allocate_exact_size(vec2(28.0, 28.0), Sense::click());
                    ui.painter()
                        .circle_filled(rect.center(), 11.0, theme::ink_of(ink));
                    if self.ink == ink {
                        ui.painter()
                            .circle_stroke(rect.center(), 13.0, Stroke::new(2.0, c.ring));
                    }
                    if resp.clicked() {
                        self.ink = ink;
                    }
                }
                ui.add_space(8.0);
                ui.selectable_value(&mut self.thick, false, tr("Fin", "Thin"));
                ui.selectable_value(&mut self.thick, true, tr("Épais", "Thick"));
                ui.add_space(8.0);
                if theme::icon_button(
                    ui,
                    lucide_icons::Icon::Undo2,
                    tr("Annuler le trait", "Undo the stroke"),
                )
                .clicked()
                    || ui.input(|i| i.modifiers.command && i.key_pressed(egui::Key::Z))
                {
                    self.drawing.strokes.pop();
                }
                if theme::icon_button(
                    ui,
                    lucide_icons::Icon::Eraser,
                    tr("Tout effacer", "Clear all"),
                )
                .clicked()
                {
                    self.drawing.strokes.clear();
                }
            });
            ui.add_space(8.0);
            let (rect, resp) =
                ui.allocate_exact_size(vec2(width, width * self.drawing.aspect), Sense::drag());
            let painter = ui.painter_at(rect);
            painter.rect_filled(rect, CornerRadius::same(12), c.fill);
            let k = SCALE / rect.width();
            let point = |p: Pos2| {
                [
                    ((p.x - rect.left()) * k).round(),
                    ((p.y - rect.top()) * k).round(),
                ]
            };
            if resp.drag_started()
                && let Some(p) = resp.interact_pointer_pos()
            {
                self.live = Some(Line {
                    color: self.ink.into(),
                    width: if self.thick { 10.0 } else { 4.0 },
                    points: point(p).to_vec(),
                });
            }
            if resp.dragged()
                && let (Some(p), Some(live)) = (resp.interact_pointer_pos(), self.live.as_mut())
            {
                let [x, y] = point(p);
                let n = live.points.len();
                // Points closer than ~2 px add size, not detail.
                if (x - live.points[n - 2]).hypot(y - live.points[n - 1]) >= 2.0 * k {
                    live.points.extend([x, y]);
                }
            }
            if resp.drag_stopped()
                && let Some(live) = self.live.take()
            {
                self.drawing.strokes.push(live);
            }
            paint(&painter, rect, &self.drawing.strokes);
            if let Some(live) = &self.live {
                paint(&painter, rect, std::slice::from_ref(live));
            }
            ui.add_space(12.0);
            ui.horizontal(|ui| {
                if theme::primary_button(ui, tr("Enregistrer", "Save")).clicked() {
                    result = Some(Some(self.drawing.clone()));
                }
                if theme::ghost_button(ui, tr("Annuler", "Cancel")).clicked()
                    || ui.input(|i| i.key_pressed(egui::Key::Escape))
                {
                    result = Some(None);
                }
            });
            let _ = (pos2(0.0, 0.0), Color32::TRANSPARENT);
        });
        result
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn reads_the_mobile_format() {
        let d = parse(
            r#"{"aspect":0.5,"strokes":[{"color":"accent","width":4,"points":[0,0,500,250]}]}"#,
        );
        assert_eq!(d.strokes[0].points, [0.0, 0.0, 500.0, 250.0]);
        assert_eq!(parse("nope"), Drawing::default());
        // Written back as the mobile app reads it.
        assert!(
            serde_json::to_string(&d)
                .unwrap()
                .contains(r#""color":"accent""#)
        );
    }
}
