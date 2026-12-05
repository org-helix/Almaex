//! The notes as a graph: a dot per note, a line per [[link]]. The dots settle by a small spring
//! simulation. Drag a dot to move it, drag the background to pan, scroll to zoom, click a
//! note to open it.

use crate::api::Client;
use crate::app::Env;
use crate::i18n::tr;
use crate::model::NoteGraph;
use crate::tf;
use crate::theme::{self, pal};
use crate::ui::{self, Load};
use eframe::egui::{self, Pos2, Vec2, pos2, vec2};
use lucide_icons::Icon;
use std::collections::HashMap;

/// Length of a link at rest, in graph units (points at zoom 1).
const REST: f32 = 90.0;

#[derive(Default)]
pub struct Graph {
    data: Load<NoteGraph>,
    /// Where each note is, and how fast it moves.
    pos: HashMap<String, Pos2>,
    vel: HashMap<String, Vec2>,
    pan: Vec2,
    zoom: Option<f32>,
    dragging: Option<String>,
    /// The frame this tab was last drawn: coming back to it reads the notes again.
    last_frame: u64,
}

impl Graph {
    fn reload(&mut self, ctx: &egui::Context, client: &Client) {
        self.data.cached(ctx, client, "/api/notes/graph");
        // The cache can supply a graph immediately, before the network poll.
        self.place_new_notes();
    }

    /// Draws the graph; the id of a note clicked, to open it.
    pub fn show(&mut self, ui: &mut egui::Ui, env: &mut Env) -> Option<String> {
        let ctx = ui.ctx().clone();
        let frame = ctx.cumulative_frame_nr();
        if self.last_frame == 0 || frame > self.last_frame + 1 {
            self.reload(&ctx, env.client);
        }
        self.last_frame = frame;
        if self.data.poll() {
            self.place_new_notes();
        }

        crate::brand::section_hero(
            ui,
            tr("Graphe", "Graph"),
            tr("Vos notes,", "Your notes,"),
            tr("reliées.", "linked."),
        );
        ui.horizontal(|ui| {
            if let Some(g) = &self.data.data {
                ui.label(theme::muted(tf!(
                    "{} notes, {} liens",
                    "{} notes, {} links",
                    g.notes.len(),
                    g.links.len()
                )));
            }
            ui.with_layout(egui::Layout::right_to_left(egui::Align::Center), |ui| {
                if theme::icon_button(ui, Icon::Focus, tr("Recentrer", "Recenter")).clicked() {
                    self.pan = Vec2::ZERO;
                    self.zoom = None;
                }
                if self.data.loading() && self.data.data.is_none() {
                    ui.spinner();
                }
            });
        });
        ui.add_space(8.0);
        ui::error(ui, &self.data.error);

        let mut open = None;
        egui::Frame::new()
            .fill(pal().panel)
            .stroke(egui::Stroke::new(1.0, pal().hairline))
            .corner_radius(16)
            .show(ui, |ui| {
                let size = ui.available_size();
                let (rect, resp) = ui.allocate_exact_size(size, egui::Sense::click_and_drag());
                open = self.canvas(ui, rect, &resp);
            });
        open
    }

    /// New notes start on a spiral around the middle; notes gone are forgotten.
    fn place_new_notes(&mut self) {
        let Some(g) = &self.data.data else { return };
        self.pos.retain(|id, _| g.notes.iter().any(|n| &n.id == id));
        self.vel.retain(|id, _| self.pos.contains_key(id));
        if self
            .dragging
            .as_ref()
            .is_some_and(|id| !self.pos.contains_key(id))
        {
            self.dragging = None;
        }
        for (i, n) in g.notes.iter().enumerate() {
            self.pos.entry(n.id.clone()).or_insert_with(|| {
                let a = i as f32 * 2.4;
                let r = REST * 0.6 * (i as f32 + 1.0).sqrt();
                pos2(r * a.cos(), r * a.sin())
            });
        }
    }

    fn canvas(&mut self, ui: &egui::Ui, rect: egui::Rect, resp: &egui::Response) -> Option<String> {
        let Some(g) = &self.data.data else {
            return None;
        };
        let c = pal();
        let painter = ui.painter_at(rect);
        if g.notes.is_empty() {
            painter.text(
                rect.center(),
                egui::Align2::CENTER_CENTER,
                tr(
                    "Pas encore de notes. Reliez-les en écrivant [[Titre d’une note]].",
                    "No notes yet. Link them by writing [[Title of a note]].",
                ),
                egui::FontId::proportional(14.0),
                c.muted,
            );
            return None;
        }
        let edges: Vec<(&str, &str)> = g
            .links
            .iter()
            .map(|l| (l.source_id.as_str(), l.target_id.as_str()))
            .filter(|(source, target)| {
                self.pos.contains_key(*source) && self.pos.contains_key(*target)
            })
            .collect();

        let moving = step(
            &mut self.pos,
            &mut self.vel,
            &edges,
            self.dragging.as_deref(),
        );
        if moving {
            ui.ctx().request_repaint();
        }

        // Fit everything once, then the zoom is the user's.
        let zoom = *self.zoom.get_or_insert_with(|| {
            let extent = self
                .pos
                .values()
                .fold(1.0f32, |m, p| m.max(p.x.abs()).max(p.y.abs()));
            (rect.width().min(rect.height()) * 0.42 / extent).clamp(0.3, 1.5)
        });
        // Zoom toward the pointer.
        let mut zoom = zoom;
        let pointer = resp.hover_pos();
        if let Some(at) = pointer {
            let scroll = ui.input(|i| i.smooth_scroll_delta.y);
            if scroll != 0.0 {
                let new = (zoom * (scroll * 0.002).exp()).clamp(0.15, 4.0);
                let world = (at - rect.center() - self.pan) / zoom;
                self.pan = at - rect.center() - world * new;
                self.zoom = Some(new);
                zoom = new;
            }
        }

        let degree = |id: &str| edges.iter().filter(|(a, b)| *a == id || *b == id).count();
        let radius = |id: &str| (4.0 + 2.0 * (degree(id) as f32).sqrt()) * zoom.sqrt();
        // The note under a point of the screen, with the graph where it is now.
        let under = |pos: &HashMap<String, Pos2>, pan: Vec2, at: Pos2| {
            g.notes
                .iter()
                .map(|n| {
                    (
                        n,
                        (rect.center() + pan + pos[&n.id].to_vec2() * zoom).distance(at),
                    )
                })
                .filter(|(n, d)| *d <= radius(&n.id) + 6.0)
                .min_by(|a, b| a.1.total_cmp(&b.1))
                .map(|(n, _)| n.id.clone())
        };

        if resp.drag_started() {
            self.dragging = resp
                .interact_pointer_pos()
                .and_then(|at| under(&self.pos, self.pan, at));
        }
        if resp.dragged() {
            let delta = resp.drag_delta();
            match &self.dragging {
                Some(id) => {
                    if let Some(p) = self.pos.get_mut(id) {
                        *p += delta / zoom;
                    }
                }
                None => self.pan += delta,
            }
        }
        if resp.drag_stopped() {
            self.dragging = None;
        }
        let (pos, pan) = (&self.pos, self.pan);
        let to_screen = |p: Pos2| rect.center() + pan + p.to_vec2() * zoom;
        let hovered = pointer.and_then(|at| under(pos, pan, at));
        let focus = self.dragging.clone().or(hovered.clone());
        if focus.is_some() {
            ui.ctx().set_cursor_icon(if self.dragging.is_some() {
                egui::CursorIcon::Grabbing
            } else {
                egui::CursorIcon::PointingHand
            });
        }
        let near = |id: &str| {
            focus.as_deref().is_some_and(|f| {
                f == id
                    || edges
                        .iter()
                        .any(|&(a, b)| (a == f && b == id) || (b == f && a == id))
            })
        };

        for &(a, b) in &edges {
            let lit = focus.as_deref().is_some_and(|f| f == a || f == b);
            painter.line_segment(
                [to_screen(pos[a]), to_screen(pos[b])],
                egui::Stroke::new(
                    if lit { 1.6 } else { 1.0 },
                    if lit { c.accent } else { c.hairline },
                ),
            );
        }
        for n in &g.notes {
            let at = to_screen(pos[&n.id]);
            let dim = focus.is_some() && !near(&n.id);
            let color = if focus.as_deref() == Some(&n.id) {
                c.accent
            } else if dim {
                c.faint
            } else {
                c.muted
            };
            painter.circle_filled(at, radius(&n.id), color);
            if zoom > 0.7 || near(&n.id) {
                let title = if n.title.is_empty() {
                    tr("Sans titre", "Untitled")
                } else {
                    &n.title
                };
                painter.text(
                    at + vec2(0.0, radius(&n.id) + 4.0),
                    egui::Align2::CENTER_TOP,
                    title,
                    egui::FontId::proportional(12.0),
                    if dim { c.faint } else { c.body },
                );
            }
        }
        if resp.clicked() {
            resp.interact_pointer_pos()
                .and_then(|at| under(pos, pan, at))
        } else {
            None
        }
    }
}

/// One step of the simulation: notes push each other away, links pull like springs, and a
/// weak pull keeps them around the middle. `pinned` (being dragged) stays put. True while
/// they still move.
fn step(
    pos: &mut HashMap<String, Pos2>,
    vel: &mut HashMap<String, Vec2>,
    edges: &[(&str, &str)],
    pinned: Option<&str>,
) -> bool {
    let ids: Vec<String> = pos.keys().cloned().collect();
    let mut force: HashMap<&str, Vec2> = ids.iter().map(|id| (id.as_str(), Vec2::ZERO)).collect();
    // shortcut: every pair, O(n²); fine for a few hundred notes, a grid past that.
    for (i, a) in ids.iter().enumerate() {
        for b in &ids[i + 1..] {
            let d = pos[a] - pos[b];
            let len2 = d.length_sq().max(25.0);
            let push = d / len2.sqrt() * (6000.0 / len2);
            *force.get_mut(a.as_str()).unwrap() += push;
            *force.get_mut(b.as_str()).unwrap() -= push;
        }
    }
    for &(a, b) in edges {
        let (Some(&pa), Some(&pb)) = (pos.get(a), pos.get(b)) else {
            continue;
        };
        let d = pb - pa;
        let len = d.length().max(1.0);
        let pull = d / len * (len - REST) * 0.03;
        *force.get_mut(a).unwrap() += pull;
        *force.get_mut(b).unwrap() -= pull;
    }
    let mut energy = 0.0;
    for id in &ids {
        if pinned == Some(id.as_str()) {
            vel.insert(id.clone(), Vec2::ZERO);
            continue;
        }
        let p = pos[id];
        let f = force[id.as_str()] - p.to_vec2() * 0.004;
        let v = vel.entry(id.clone()).or_default();
        *v = ((*v + f) * 0.82).clamp(Vec2::splat(-30.0), Vec2::splat(30.0));
        energy += v.length_sq();
        *pos.get_mut(id).unwrap() += *v;
    }
    energy > 0.01 * ids.len() as f32
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn cached_graph_draws_before_the_refresh_and_ignores_dangling_links() {
        let server = "http://127.0.0.1:1";
        let cache = crate::cache::Cache::new(None, server, "test-user");
        assert!(cache.commit(
            cache.ticket(),
            "/api/notes/graph",
            serde_json::json!({
                "notes": [{ "id": "a", "title": "A" }, { "id": "b", "title": "B" }],
                "links": [
                    { "sourceId": "a", "targetId": "b" },
                    { "sourceId": "a", "targetId": "missing" }
                ]
            }),
        ));
        let client = Client::new(server, None).with_cache(cache);
        let ctx = egui::Context::default();
        let mut graph = Graph::default();
        graph.reload(&ctx, &client);
        let mut output = ctx.run_ui(egui::RawInput::default(), |ui| {
            let (rect, response) = ui.allocate_exact_size(vec2(400.0, 300.0), egui::Sense::click());
            graph.canvas(ui, rect, &response);
        });
        output.textures_delta.clear();
        assert_eq!(graph.pos.len(), 2);
    }

    #[test]
    fn links_settle_near_their_length_and_the_rest_drift_apart() {
        let mut pos: HashMap<String, Pos2> = [
            ("a", pos2(0.0, 0.0)),
            ("b", pos2(5.0, 0.0)),
            ("c", pos2(0.0, 5.0)),
        ]
        .into_iter()
        .map(|(k, p)| (k.to_owned(), p))
        .collect();
        let mut vel = HashMap::new();
        let mut moving = true;
        for _ in 0..2000 {
            moving = step(&mut pos, &mut vel, &[("a", "b")], None);
        }
        assert!(!moving, "the graph comes to rest");
        let linked = pos["a"].distance(pos["b"]);
        let apart = pos["a"].distance(pos["c"]).min(pos["b"].distance(pos["c"]));
        assert!((60.0..160.0).contains(&linked), "linked: {linked}");
        assert!(apart > linked, "unlinked {apart} vs linked {linked}");
    }

    #[test]
    fn a_dragged_note_stays_put() {
        let mut pos: HashMap<String, Pos2> = [
            ("a".to_owned(), pos2(0.0, 0.0)),
            ("b".to_owned(), pos2(1.0, 0.0)),
        ]
        .into();
        let mut vel = HashMap::new();
        step(&mut pos, &mut vel, &[], Some("a"));
        assert_eq!(pos["a"], pos2(0.0, 0.0));
        assert_ne!(pos["b"], pos2(1.0, 0.0));
    }
}
