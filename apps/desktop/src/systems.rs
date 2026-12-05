//! The shelf and its read-only study guides, bundled with both apps.

use crate::i18n::{Lang, lang, tr};
use crate::theme::{self, pal};
use eframe::egui::{
    self, Color32, CornerRadius, FontId, Rect, RichText, Sense, Stroke, StrokeKind, pos2, vec2,
};
use lucide_icons::Icon;
use serde::Deserialize;

#[derive(Deserialize)]
struct Text {
    fr: String,
    en: String,
}

impl Text {
    fn get(&self) -> &str {
        match lang() {
            Lang::Fr => &self.fr,
            Lang::En => &self.en,
        }
    }
}

#[derive(Deserialize)]
struct Resource {
    title: Text,
    url: String,
}

#[derive(Deserialize)]
struct Combination {
    method: String,
    text: Text,
}

#[derive(Deserialize)]
struct Method {
    id: String,
    cover: String,
    goals: Vec<String>,
    title: Text,
    summary: Text,
    benefit: Text,
    steps: Vec<Text>,
    combinations: Vec<Combination>,
    resources: Vec<Resource>,
}

fn methods() -> &'static [Method] {
    static GUIDES: std::sync::OnceLock<Vec<Method>> = std::sync::OnceLock::new();
    GUIDES.get_or_init(|| {
        serde_json::from_str(include_str!(
            "../../../packages/shared/src/study-methods.json"
        ))
        .expect("the bundled study guides match the mobile catalog")
    })
}

#[derive(Default)]
pub struct Systems {
    // Going back from a related method returns to the guide that linked to it.
    opened: Vec<usize>,
}

impl Systems {
    pub fn show(&mut self, ui: &mut egui::Ui, goals: &[String]) {
        let guides = methods();
        if let Some(&index) = self.opened.last() {
            if theme::ghost_button(
                ui,
                if self.opened.len() == 1 {
                    tr("← Bibliothèque", "← Library")
                } else {
                    tr("← Fiche précédente", "← Previous guide")
                },
            )
            .clicked()
            {
                self.opened.pop();
                return;
            }
            if let Some(related) = guide(ui, &guides[index], guides) {
                self.opened.push(related);
            }
            return;
        }

        let mut shelf: Vec<_> = guides.iter().enumerate().collect();
        shelf.sort_by_key(|(_, method)| !method.goals.iter().any(|goal| goals.contains(goal)));
        egui::ScrollArea::vertical()
            .id_salt("method-shelf")
            .show(ui, |ui| {
                ui.label(theme::eyebrow(tr("Bibliothèque", "Library")));
                crate::brand::two_tone(
                    ui,
                    tr("Des méthodes", "Ways to"),
                    tr("pour étudier.", "study better."),
                    28.0,
                );
                ui.add_space(16.0);
                let columns = ((ui.available_width() / 178.0) as usize).clamp(1, 5);
                for row in shelf.chunks(columns) {
                    ui.columns(columns, |cols| {
                        for (col, (index, method)) in cols.iter_mut().zip(row) {
                            if book_tile(col, method) {
                                self.opened.push(*index);
                            }
                        }
                    });
                    ui.add_space(10.0);
                }
            });
    }
}

fn guide(ui: &mut egui::Ui, method: &Method, guides: &[Method]) -> Option<usize> {
    let mut next = None;
    egui::ScrollArea::vertical()
        .id_salt(("guide", &method.id))
        .show(ui, |ui| {
            ui.set_max_width(700.0);
            ui.label(theme::title(method.title.get()));
            ui.label(theme::muted(method.summary.get()));
            ui.add_space(15.0);

            guide_heading(ui, tr("À quoi ça sert ?", "When it helps"));
            ui.label(method.benefit.get());
            ui.add_space(12.0);

            guide_heading(ui, tr("Comment l’utiliser", "How to use it"));
            for (i, step) in method.steps.iter().enumerate() {
                ui.horizontal_top(|ui| {
                    ui.label(RichText::new(format!("{}.", i + 1)).color(pal().highlight));
                    ui.add(egui::Label::new(step.get()).wrap());
                });
            }
            ui.add_space(12.0);

            guide_heading(ui, tr("À combiner avec", "Pair it with"));
            for combo in &method.combinations {
                if let Some(index) = guides.iter().position(|other| other.id == combo.method) {
                    if ui.link(guides[index].title.get()).clicked() {
                        next = Some(index);
                    }
                    ui.label(combo.text.get());
                }
            }
            ui.add_space(12.0);

            guide_heading(ui, tr("Ressources", "Resources"));
            for resource in &method.resources {
                ui.hyperlink_to(format!("{} ↗", resource.title.get()), &resource.url);
            }
            ui.add_space(16.0);
        });
    next
}

fn guide_heading(ui: &mut egui::Ui, title: &str) {
    ui.label(RichText::new(title).family(theme::semibold()).size(17.0));
}

fn book_tile(ui: &mut egui::Ui, method: &Method) -> bool {
    let colors = pal();
    let (rect, response) =
        ui.allocate_exact_size(vec2(ui.available_width(), 224.0), Sense::click());
    response
        .widget_info(|| egui::WidgetInfo::labeled(egui::Role::Button, true, method.title.get()));
    let painter = ui.painter_at(rect);
    painter.rect_filled(
        rect,
        CornerRadius::same(14),
        if response.hovered() {
            colors.fill_hover
        } else {
            colors.panel
        },
    );
    if response.has_focus() {
        painter.rect_stroke(
            rect,
            CornerRadius::same(14),
            Stroke::new(1.0, colors.ring),
            StrokeKind::Inside,
        );
    }

    let lift = crate::motion::fade(
        ui.ctx(),
        response.id.with("book-lift"),
        response.hovered(),
        0.15,
    );
    let book = Rect::from_center_size(
        pos2(rect.center().x, rect.top() + 80.0 - lift * 5.0),
        vec2(94.0, 120.0),
    );
    closed_book(&painter, book, method);

    let mut y = rect.top() + 153.0;
    for (text, font, color, rows) in [
        (
            method.title.get(),
            FontId::new(15.0, theme::semibold()),
            colors.text,
            2,
        ),
        (
            method.summary.get(),
            FontId::proportional(12.0),
            colors.muted,
            3,
        ),
    ] {
        let mut job = egui::text::LayoutJob::simple(
            text.to_owned(),
            font,
            color,
            (rect.width() - 16.0).max(1.0),
        );
        job.wrap.max_rows = rows;
        job.halign = egui::Align::Center;
        let galley = painter.layout_job(job);
        let size = galley.size();
        painter.galley(pos2(rect.center().x, y), galley, color);
        y += size.y + 5.0;
    }

    response
        .on_hover_cursor(egui::CursorIcon::PointingHand)
        .clicked()
}

fn closed_book(painter: &egui::Painter, rect: Rect, method: &Method) {
    let hex = method.cover.trim_start_matches('#');
    let rgb = u32::from_str_radix(hex, 16)
        .expect("book cover is a hex color")
        .to_be_bytes();
    let cover = Color32::from_rgb(rgb[1], rgb[2], rgb[3]);
    let pages = Color32::from_rgb(0xEF, 0xE4, 0xD1);
    painter.rect_filled(rect.translate(vec2(5.0, 7.0)), CornerRadius::same(8), cover);
    painter.rect_filled(rect.translate(vec2(4.0, 3.0)), CornerRadius::same(7), pages);
    painter.rect_filled(rect, CornerRadius::same(8), cover);
    let spine = Rect::from_min_max(rect.min, pos2(rect.left() + 12.0, rect.bottom()));
    painter.rect_filled(
        spine,
        CornerRadius {
            nw: 8,
            sw: 8,
            ..CornerRadius::ZERO
        },
        Color32::from_black_alpha(50),
    );
    let icon = match method.id.as_str() {
        "pomodoro" => Icon::Timer,
        "active-recall" => Icon::Brain,
        "feynman" => Icon::Lightbulb,
        "exam-prep" => Icon::GraduationCap,
        "cornell" => Icon::NotebookPen,
        "weekly-review" => Icon::CalendarCheck,
        "project-kickoff" => Icon::Rocket,
        _ => Icon::BookOpen,
    };
    painter.text(
        rect.center(),
        egui::Align2::CENTER_CENTER,
        icon.unicode().to_string(),
        FontId::new(30.0, theme::icons()),
        pages,
    );
}
