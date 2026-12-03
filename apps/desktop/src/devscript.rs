//! Development only: `HELIX_SCRIPT=file` plays mouse and keyboard input into the window and
//! saves screenshots along the way, to check interactions without a person at the screen.
//! One step a line: `wait N` (frames), `move X Y`, `click X Y`, `down X Y`, `up X Y`,
//! `drag X1 Y1 X2 Y2`, `type TEXT`, `key NAME` (an egui key name, `ctrl+` allowed),
//! `scroll DY` (wheel notches), `shot FILE`, `quit`, `close`.

use eframe::egui::{self, Event, Key, Modifiers, PointerButton, pos2};
use std::collections::VecDeque;

pub struct Script {
    steps: VecDeque<String>,
    wait: u32,
}

impl Script {
    pub fn from_env() -> Option<Script> {
        let path = std::env::var("HELIX_SCRIPT").ok()?;
        let text = std::fs::read_to_string(path).ok()?;
        let steps = text
            .lines()
            .map(str::trim)
            .filter(|l| !l.is_empty() && !l.starts_with('#'))
            .map(str::to_owned)
            .collect();
        Some(Script { steps, wait: 30 })
    }

    /// Feeds this frame's steps into `input`, up to the next wait.
    pub fn play(&mut self, ctx: &egui::Context, input: &mut egui::RawInput) {
        ctx.request_repaint();
        // As if the window had the keyboard, whatever the desktop says.
        input.focused = true;
        if self.wait > 0 {
            self.wait -= 1;
            return;
        }
        while let Some(step) = self.steps.pop_front() {
            let (word, rest) = step.split_once(' ').unwrap_or((&step, ""));
            let n: Vec<f32> = rest
                .split_whitespace()
                .filter_map(|v| v.parse().ok())
                .collect();
            let at = |i: usize| pos2(n[i], n[i + 1]);
            let button = |pos, pressed| Event::PointerButton {
                pos,
                button: PointerButton::Primary,
                pressed,
                modifiers: Modifiers::NONE,
            };
            match word {
                "wait" => {
                    self.wait = n.first().copied().unwrap_or(1.0) as u32;
                    return;
                }
                "move" => input.events.push(Event::PointerMoved(at(0))),
                "down" => input
                    .events
                    .extend([Event::PointerMoved(at(0)), button(at(0), true)]),
                "up" => input
                    .events
                    .extend([Event::PointerMoved(at(0)), button(at(0), false)]),
                "click" => {
                    input.events.extend([
                        Event::PointerMoved(at(0)),
                        button(at(0), true),
                        button(at(0), false),
                    ]);
                    // One click a frame, or two in a row read as a double click.
                    self.wait = 2;
                    return;
                }
                "drag" => {
                    let (a, b) = (at(0), at(2));
                    input
                        .events
                        .extend([Event::PointerMoved(a), button(a, true)]);
                    // The rest of the drag over the next frames.
                    let mut tail = vec![];
                    for k in 1..=10 {
                        let p = a + (b - a) * (k as f32 / 10.0);
                        tail.push(format!("move {} {}", p.x, p.y));
                        tail.push("wait 1".into());
                    }
                    tail.push(format!("up {} {}", b.x, b.y));
                    for s in tail.into_iter().rev() {
                        self.steps.push_front(s);
                    }
                    self.wait = 1;
                    return;
                }
                "type" => input.events.push(Event::Text(rest.replace("\\n", "\n"))),
                "scroll" => input.events.push(Event::MouseWheel {
                    unit: egui::MouseWheelUnit::Line,
                    delta: egui::vec2(0.0, rest.parse().unwrap_or(0.0)),
                    phase: egui::TouchPhase::Move,
                    source: egui::MouseWheelSource::Unknown,
                    modifiers: Modifiers::NONE,
                }),
                "key" => {
                    let (modifiers, name) = match rest.strip_prefix("ctrl+") {
                        Some(name) => (Modifiers::COMMAND, name),
                        None => (Modifiers::NONE, rest),
                    };
                    if let Some(key) = Key::from_name(name) {
                        for pressed in [true, false] {
                            input.events.push(Event::Key {
                                key,
                                physical_key: None,
                                pressed,
                                repeat: false,
                                modifiers,
                            });
                        }
                    }
                }
                "shot" => {
                    let path = rest.to_owned();
                    ctx.request_screenshot(move |image| {
                        let bytes: Vec<u8> =
                            image.pixels.iter().flat_map(|p| p.to_array()).collect();
                        let [w, h] = image.size;
                        let _ = image::save_buffer(
                            &path,
                            &bytes,
                            w as u32,
                            h as u32,
                            image::ExtendedColorType::Rgba8,
                        );
                    });
                    self.wait = 3;
                    return;
                }
                "quit" => std::process::exit(0),
                // Closes the window the normal way (on_exit runs).
                "close" => ctx.send_viewport_cmd(egui::ViewportCommand::Close),
                _ => eprintln!("devscript: unknown step {step}"),
            }
        }
    }
}
