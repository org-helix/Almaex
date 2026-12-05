//! Images in notes (PNG, JPEG, SVG). Their bytes are kept by the server; here they are fetched
//! once, decoded on a worker thread (SVG drawn to pixels by resvg) and kept as textures.

use crate::api::{self, ApiError, Client, Pending};
use crate::i18n::tr;
use crate::model::{ImageCrop, ImageLayout};
use crate::theme::{self, pal};
use eframe::egui::{self, ColorImage, TextureHandle, Vec2, vec2};
use image::{DynamicImage, ImageFormat};
use std::collections::HashMap;
use std::path::Path;
use std::sync::{Arc, OnceLock};

/// Longest side of a photo sent or shown, in pixels: bigger ones are scaled down.
const MAX_SIDE: u32 = 2048;
/// What the server takes (Vercel refuses bodies over 4.5 MB).
const MAX_BYTES: usize = 4 * 1024 * 1024;

enum Slot {
    Loading(Pending<(ColorImage, Vec2)>),
    /// The texture, and the image's own size in points.
    Ready(TextureHandle, Vec2),
    Failed,
}

/// The images seen this session, by attachment id.
#[derive(Default)]
pub struct Images(HashMap<String, Slot>);

impl Images {
    /// Image `id` at its own size, never wider than the column. Clickable (for its menu).
    pub fn show(
        &mut self,
        ui: &mut egui::Ui,
        client: &Client,
        id: &str,
        layout: &mut ImageLayout,
    ) -> egui::Response {
        let slot = self.0.entry(id.to_owned()).or_insert_with(|| {
            let c = client.clone();
            let path = format!("/api/attachments/{id}");
            Slot::Loading(api::spawn(ui.ctx(), move || {
                decode(&c.get_bytes(&path)?).ok_or(ApiError::Status(415, String::new()))
            }))
        });
        if let Slot::Loading(pending) = slot
            && let Some(result) = pending.poll()
        {
            *slot = match result {
                Ok((pixels, size)) => Slot::Ready(
                    ui.ctx()
                        .load_texture(format!("image-{id}"), pixels, Default::default()),
                    size,
                ),
                Err(_) => Slot::Failed,
            };
        }
        let width = ui.available_width();
        match slot {
            Slot::Ready(texture, size) => {
                let full = ImageCrop {
                    left: 0.,
                    top: 0.,
                    right: 1.,
                    bottom: 1.,
                };
                let crop = layout.crop.unwrap_or(full);
                let native = vec2(
                    size.x * (crop.right - crop.left),
                    size.y * (crop.bottom - crop.top),
                );
                let w = layout.width.unwrap_or(native.x).min(width).max(1.);
                let shown = vec2(w, w * native.y / native.x);
                let uv = egui::Rect::from_min_max(
                    egui::pos2(crop.left, crop.top),
                    egui::pos2(crop.right, crop.bottom),
                );
                let (rect, resp) = ui.allocate_exact_size(shown, egui::Sense::click());
                egui::Image::new((texture.id(), shown))
                    .uv(uv)
                    .corner_radius(8)
                    .paint_at(ui, rect);
                ui.collapsing(tr("Modifier l’image", "Edit image"), |ui| {
                    let mut desired = w;
                    if ui
                        .add(
                            egui::Slider::new(&mut desired, 32.0..=2048.0)
                                .logarithmic(true)
                                .integer()
                                .text(tr("Largeur", "Width")),
                        )
                        .changed()
                    {
                        layout.width = Some(desired);
                    }
                    let mut next = crop;
                    ui.label(tr("Rogner les bords", "Crop edges"));
                    for (edge, label, min, max) in [
                        (&mut next.left, tr("Gauche", "Left"), 0., crop.right - 0.02),
                        (&mut next.right, tr("Droite", "Right"), crop.left + 0.02, 1.),
                        (&mut next.top, tr("Haut", "Top"), 0., crop.bottom - 0.02),
                        (&mut next.bottom, tr("Bas", "Bottom"), crop.top + 0.02, 1.),
                    ] {
                        ui.add(
                            egui::Slider::new(edge, min..=max)
                                .show_value(false)
                                .text(label),
                        );
                    }
                    if next != crop {
                        layout.crop = Some(next);
                    }
                    if ui
                        .button(tr("Rétablir l’original", "Restore original"))
                        .clicked()
                    {
                        *layout = ImageLayout::default();
                    }
                });
                resp
            }
            Slot::Loading(_) => {
                let (rect, resp) = ui.allocate_exact_size(vec2(width, 120.0), egui::Sense::click());
                ui.painter().rect_filled(rect, 8.0, pal().fill);
                egui::Spinner::new().paint_at(
                    ui,
                    egui::Rect::from_center_size(rect.center(), vec2(20.0, 20.0)),
                );
                resp
            }
            Slot::Failed => {
                let (rect, resp) = ui.allocate_exact_size(vec2(width, 48.0), egui::Sense::click());
                ui.painter().rect_filled(rect, 8.0, pal().fill);
                ui.painter().text(
                    rect.center(),
                    egui::Align2::CENTER_CENTER,
                    tr("Image introuvable", "Image not found"),
                    egui::FontId::proportional(13.0),
                    pal().muted,
                );
                resp
            }
        }
    }
}

/// Pixels to show, and the image's own size in points.
fn decode(bytes: &[u8]) -> Option<(ColorImage, Vec2)> {
    if let Ok(img) = image::load_from_memory(bytes) {
        let size = vec2(img.width() as f32, img.height() as f32);
        let img = if img.width().max(img.height()) > MAX_SIDE {
            img.thumbnail(MAX_SIDE, MAX_SIDE)
        } else {
            img
        };
        let rgba = img.to_rgba8();
        let pixels = ColorImage::from_rgba_unmultiplied(
            [rgba.width() as usize, rgba.height() as usize],
            &rgba,
        );
        return Some((pixels, size));
    }
    svg(bytes)
}

/// An SVG drawn at twice its size (sharp on high-density screens), within MAX_SIDE.
fn svg(bytes: &[u8]) -> Option<(ColorImage, Vec2)> {
    use resvg::{tiny_skia, usvg};
    // Text in SVGs needs the system's fonts: read once, they take a moment.
    static FONTS: OnceLock<Arc<usvg::fontdb::Database>> = OnceLock::new();
    let options = usvg::Options {
        fontdb: FONTS
            .get_or_init(|| {
                let mut db = usvg::fontdb::Database::new();
                db.load_system_fonts();
                Arc::new(db)
            })
            .clone(),
        ..Default::default()
    };
    let tree = usvg::Tree::from_data(bytes, &options).ok()?;
    let size = tree.size();
    let scale = 2f32.min(MAX_SIDE as f32 / size.width().max(size.height()));
    let (w, h) = (
        ((size.width() * scale).ceil() as u32).max(1),
        ((size.height() * scale).ceil() as u32).max(1),
    );
    let mut pixmap = tiny_skia::Pixmap::new(w, h)?;
    resvg::render(
        &tree,
        tiny_skia::Transform::from_scale(scale, scale),
        &mut pixmap.as_mut(),
    );
    let pixels = ColorImage::from_rgba_premultiplied([w as usize, h as usize], pixmap.data());
    Some((pixels, vec2(size.width(), size.height())))
}

/// The file at `path`, ready to send: its bytes and type. Photos over MAX_SIDE, or too heavy,
/// are scaled down (JPEG, or PNG when they have transparency).
pub fn prepare(path: &Path) -> Result<(Vec<u8>, &'static str), String> {
    let ext = path
        .extension()
        .and_then(|e| e.to_str())
        .map(str::to_ascii_lowercase)
        .unwrap_or_default();
    let mime = match ext.as_str() {
        "png" => "image/png",
        "jpg" | "jpeg" => "image/jpeg",
        "svg" => "image/svg+xml",
        _ => {
            return Err(tr(
                "Seules les images PNG, JPEG et SVG sont acceptées.",
                "Only PNG, JPEG and SVG images.",
            )
            .into());
        }
    };
    let bytes = std::fs::read(path).map_err(|e| e.to_string())?;
    let (bytes, mime) = if mime == "image/svg+xml" {
        (bytes, mime)
    } else {
        shrink(bytes, mime).ok_or_else(|| {
            tr(
                "Cette image n’a pas pu être lue.",
                "This image could not be read.",
            )
            .to_owned()
        })?
    };
    if bytes.len() > MAX_BYTES {
        return Err(tr(
            "Image trop lourde (4 Mo au plus).",
            "Image too large (4 MB at most).",
        )
        .into());
    }
    Ok((bytes, mime))
}

/// Preserve transparency and fit the server limit even for noisy screenshots.
pub fn clipboard_png(pixels: &ColorImage) -> Option<Vec<u8>> {
    let rgba = pixels
        .pixels
        .iter()
        .flat_map(|p| p.to_srgba_unmultiplied())
        .collect();
    let mut img = DynamicImage::ImageRgba8(image::RgbaImage::from_raw(
        pixels.width() as u32,
        pixels.height() as u32,
        rgba,
    )?);
    if img.width().max(img.height()) > MAX_SIDE {
        img = img.thumbnail(MAX_SIDE, MAX_SIDE);
    }
    loop {
        let mut out = std::io::Cursor::new(Vec::new());
        img.write_to(&mut out, ImageFormat::Png).ok()?;
        if out.get_ref().len() <= MAX_BYTES {
            return Some(out.into_inner());
        }
        img = img.thumbnail((img.width() * 3 / 4).max(1), (img.height() * 3 / 4).max(1));
    }
}

/// A photo as it is if it is small enough, else scaled down and encoded again.
fn shrink(bytes: Vec<u8>, mime: &'static str) -> Option<(Vec<u8>, &'static str)> {
    let img = image::load_from_memory(&bytes).ok()?;
    if img.width().max(img.height()) <= MAX_SIDE && bytes.len() <= MAX_BYTES {
        return Some((bytes, mime));
    }
    let img = img.thumbnail(MAX_SIDE, MAX_SIDE);
    let mut out = std::io::Cursor::new(Vec::new());
    if img.color().has_alpha() {
        img.write_to(&mut out, ImageFormat::Png).ok()?;
        Some((out.into_inner(), "image/png"))
    } else {
        let encoder = image::codecs::jpeg::JpegEncoder::new_with_quality(&mut out, 85);
        DynamicImage::ImageRgb8(img.to_rgb8())
            .write_with_encoder(encoder)
            .ok()?;
        Some((out.into_inner(), "image/jpeg"))
    }
}

/// An image's bytes (PNG, JPEG or SVG) as a PNG without transparency, on white: what the
/// PDF export takes.
pub fn paper_picture(bytes: &[u8], crop: Option<ImageCrop>) -> Option<Vec<u8>> {
    let (pixels, _) = decode(bytes)?;
    let pixels = if let Some(c) = crop {
        let [w, h] = pixels.size;
        let x = ((c.left * w as f32).floor() as usize).min(w - 1);
        let y = ((c.top * h as f32).floor() as usize).min(h - 1);
        let right = ((c.right * w as f32).ceil() as usize).clamp(x + 1, w);
        let bottom = ((c.bottom * h as f32).ceil() as usize).clamp(y + 1, h);
        pixels.region_by_pixels([x, y], [right - x, bottom - y])
    } else {
        pixels
    };
    let [w, h] = pixels.size;
    let rgba: Vec<u8> = pixels
        .pixels
        .iter()
        .flat_map(|p| p.to_srgba_unmultiplied())
        .collect();
    png_on_white(w as u32, h as u32, &rgba)
}

/// A drawing as a PNG on white, `width` pixels wide, in the light theme's inks.
pub fn drawing_picture(d: &crate::drawing::Drawing, width: u32) -> Option<Vec<u8>> {
    use resvg::tiny_skia::{
        Color, FillRule, LineCap, LineJoin, Paint, PathBuilder, Pixmap, Stroke, Transform,
    };
    let height = ((width as f32 * d.aspect).round() as u32).max(1);
    let mut pixmap = Pixmap::new(width, height)?;
    pixmap.fill(Color::WHITE);
    let k = width as f32 / crate::drawing::SCALE;
    for line in &d.strokes {
        let ink = crate::theme::paper_ink_of(&line.color);
        let mut paint = Paint::default();
        paint.set_color_rgba8(ink.r(), ink.g(), ink.b(), 255);
        paint.anti_alias = true;
        let points = line.points.as_chunks::<2>().0;
        let mut path = PathBuilder::new();
        match points {
            [] => continue,
            [[x, y]] => path.push_circle(x * k, y * k, (line.width * k / 2.0).max(0.5)),
            [[x, y], rest @ ..] => {
                path.move_to(x * k, y * k);
                for [x, y] in rest {
                    path.line_to(x * k, y * k);
                }
            }
        }
        let Some(path) = path.finish() else { continue };
        if points.len() == 1 {
            pixmap.fill_path(
                &path,
                &paint,
                FillRule::Winding,
                Transform::identity(),
                None,
            );
        } else {
            let stroke = Stroke {
                width: line.width * k,
                line_cap: LineCap::Round,
                line_join: LineJoin::Round,
                ..Default::default()
            };
            pixmap.stroke_path(&path, &paint, &stroke, Transform::identity(), None);
        }
    }
    let rgba: Vec<u8> = pixmap
        .pixels()
        .iter()
        .flat_map(|p| {
            let c = p.demultiply();
            [c.red(), c.green(), c.blue(), c.alpha()]
        })
        .collect();
    png_on_white(width, height, &rgba)
}

/// RGBA pixels laid on white, as an RGB PNG.
fn png_on_white(w: u32, h: u32, rgba: &[u8]) -> Option<Vec<u8>> {
    let rgb: Vec<u8> = rgba
        .as_chunks::<4>()
        .0
        .iter()
        .flat_map(|p| {
            let a = u16::from(p[3]);
            [0, 1, 2].map(|i| ((u16::from(p[i]) * a + 255 * (255 - a)) / 255) as u8)
        })
        .collect();
    let mut out = std::io::Cursor::new(Vec::new());
    image::RgbImage::from_raw(w, h, rgb)?
        .write_to(&mut out, ImageFormat::Png)
        .ok()?;
    Some(out.into_inner())
}

/// The placeholder line under an image while it is sent.
pub fn sending(ui: &mut egui::Ui) {
    ui.horizontal(|ui| {
        ui.spinner();
        ui.label(theme::muted(tr("Envoi de l’image…", "Sending the image…")));
    });
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn exports_only_the_selected_part_of_a_pasted_image() {
        let pixels = ColorImage::from_rgba_unmultiplied([2, 1], &[255, 0, 0, 255, 0, 0, 255, 255]);
        let bytes = clipboard_png(&pixels).unwrap();
        let right = ImageCrop {
            left: 0.5,
            top: 0.,
            right: 1.,
            bottom: 1.,
        };
        let cropped = paper_picture(&bytes, Some(right)).unwrap();
        let image = image::load_from_memory(&cropped).unwrap().to_rgb8();
        assert_eq!(image.dimensions(), (1, 1));
        assert_eq!(image.get_pixel(0, 0).0, [0, 0, 255]);
    }

    #[test]
    fn scales_big_photos_down_and_keeps_small_ones() {
        let png = |w, h| {
            let mut out = std::io::Cursor::new(Vec::new());
            DynamicImage::ImageRgb8(image::RgbImage::new(w, h))
                .write_to(&mut out, ImageFormat::Png)
                .unwrap();
            out.into_inner()
        };
        let small = png(10, 10);
        assert_eq!(
            shrink(small.clone(), "image/png"),
            Some((small, "image/png"))
        );
        let (bytes, mime) = shrink(png(4000, 1000), "image/png").unwrap();
        assert_eq!(mime, "image/jpeg");
        let img = image::load_from_memory(&bytes).unwrap();
        assert_eq!((img.width(), img.height()), (2048, 512));
    }

    #[test]
    fn draws_svgs_at_twice_their_size() {
        let svg = br#"<svg xmlns="http://www.w3.org/2000/svg" width="10" height="5"><rect width="10" height="5" fill="red"/></svg>"#;
        let (pixels, size) = decode(svg).unwrap();
        assert_eq!((pixels.size, size), ([20, 10], vec2(10.0, 5.0)));
        assert!(decode(b"not an image").is_none());
    }
}
