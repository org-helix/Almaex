//! A note as a PDF (next to the Markdown export): its title, its text with headings, lists,
//! bold, code and quotes, and its images and drawings, on A4 in Geist.

use crate::editor::{Inline, inline_spans};
use crate::model::Block;
use genpdf::elements::{Break, Image, OrderedList, Paragraph, UnorderedList};
use genpdf::fonts::{Font, FontData, FontFamily};
use genpdf::style::{Color, Style};
use genpdf::{Alignment, Element, Margins};

const REGULAR: &[u8] = include_bytes!("../assets/fonts/Geist-Regular.ttf");
const BOLD: &[u8] = include_bytes!("../assets/fonts/Geist-SemiBold.ttf");
const MONO: &[u8] = include_bytes!("../assets/fonts/GeistMono-Regular.ttf");
/// Width of the text on an A4 page with 20 mm margins.
const TEXT_MM: f64 = 170.0;

/// Geist has no italic: italic text is set upright.
fn family(regular: &[u8], bold: &[u8]) -> Result<FontFamily<FontData>, genpdf::error::Error> {
    let regular = FontData::new(regular.to_vec(), None)?;
    let bold = FontData::new(bold.to_vec(), None)?;
    Ok(FontFamily {
        italic: regular.clone(),
        bold_italic: bold.clone(),
        regular,
        bold,
    })
}

/// The PDF of a note. `picture` gives an image or drawing block as PNG/JPEG bytes without
/// transparency (None: a placeholder is printed instead).
pub fn render(
    title: &str,
    blocks: &[Block],
    picture: impl Fn(&Block) -> Option<Vec<u8>>,
) -> Result<Vec<u8>, String> {
    let fail = |e: genpdf::error::Error| e.to_string();
    let mut doc = genpdf::Document::new(family(REGULAR, BOLD).map_err(fail)?);
    let mono = doc.add_font_family(family(MONO, MONO).map_err(fail)?);
    doc.set_title(if title.is_empty() { "Note" } else { title });
    doc.set_font_size(11);
    doc.set_line_spacing(1.3);
    let mut page = genpdf::SimplePageDecorator::new();
    page.set_margins(20);
    doc.set_page_decorator(page);

    if !title.is_empty() {
        doc.push(
            Paragraph::new(title)
                .styled(Style::new().bold().with_font_size(24))
                .padded(Margins::trbl(0, 0, 6, 0)),
        );
    }
    let mut i = 0;
    while i < blocks.len() {
        let b = &blocks[i];
        // A run of list items makes one list.
        let run = blocks[i..].iter().take_while(|x| x.kind == b.kind).count();
        match b.kind.as_str() {
            "bullet" => {
                let mut list = UnorderedList::new();
                for item in &blocks[i..i + run] {
                    list.push(text("", &item.text, Style::new(), mono));
                }
                doc.push(list.padded(Margins::trbl(0, 0, 2, 0)));
                i += run;
                continue;
            }
            "numbered" => {
                let mut list = OrderedList::new();
                for item in &blocks[i..i + run] {
                    list.push(text("", &item.text, Style::new(), mono));
                }
                doc.push(list.padded(Margins::trbl(0, 0, 2, 0)));
                i += run;
                continue;
            }
            "h1" | "h2" | "h3" => {
                let size = match b.kind.as_str() {
                    "h1" => 18,
                    "h2" => 15,
                    _ => 13,
                };
                doc.push(
                    text("", &b.text, Style::new().bold().with_font_size(size), mono)
                        .padded(Margins::trbl(4, 0, 2, 0)),
                );
            }
            "todo" => {
                let mark = if b.checked == Some(true) {
                    "[x] "
                } else {
                    "[ ] "
                };
                doc.push(text(mark, &b.text, Style::new(), mono).padded(Margins::trbl(0, 0, 2, 0)));
            }
            "quote" => doc.push(
                text(
                    "",
                    &b.text,
                    Style::new().with_color(Color::Greyscale(90)),
                    mono,
                )
                .padded(Margins::trbl(0, 0, 3, 8)),
            ),
            "code" => {
                for line in b.text.split('\n') {
                    doc.push(
                        Paragraph::new(line).styled(
                            Style::new()
                                .with_font_family(mono)
                                .with_font_size(9)
                                .with_color(Color::Greyscale(60)),
                        ),
                    );
                }
                doc.push(Break::new(0.5));
            }
            "divider" => doc.push(
                Paragraph::new("·  ·  ·")
                    .aligned(Alignment::Center)
                    .styled(Style::new().with_color(Color::Greyscale(150)))
                    .padded(Margins::trbl(2, 0, 2, 0)),
            ),
            "image" | "drawing" => match picture(b)
                .and_then(|bytes| fit(&bytes, b.image_layout.and_then(|layout| layout.width)))
            {
                Some(image) => doc.push(image.padded(Margins::trbl(2, 0, 4, 0))),
                None => doc.push(Paragraph::new(if b.kind == "image" {
                    "[image]"
                } else {
                    "[dessin]"
                })),
            },
            _ => doc.push(text("", &b.text, Style::new(), mono).padded(Margins::trbl(0, 0, 3, 0))),
        }
        i += 1;
    }
    let mut out = Vec::new();
    doc.render(&mut out).map_err(fail)?;
    Ok(out)
}

/// `prefix`, then inline Markdown as styled text: **bold**, `code`, [[links]]; the signs are
/// left out.
fn text(prefix: &str, s: &str, base: Style, mono: FontFamily<Font>) -> Paragraph {
    let mut p = Paragraph::default();
    if !prefix.is_empty() {
        p.push_styled(prefix, base);
    }
    for (span, kind) in inline_spans(s) {
        let style = match kind {
            Inline::Mark => continue,
            Inline::Bold => base.bold(),
            Inline::Italic => base.italic(),
            Inline::Code => base.with_font_family(mono),
            Inline::Link => base.with_color(Color::Rgb(0xA0, 0x3A, 0x2A)),
            Inline::Plain | Inline::Strike => base,
        };
        p.push_styled(span, style);
    }
    p
}

/// A picture at most as wide as the text; small ones keep their size (at 150 dpi).
fn fit(bytes: &[u8], desired_width: Option<f32>) -> Option<Image> {
    let (width, _) = image::ImageReader::new(std::io::Cursor::new(bytes))
        .with_guessed_format()
        .ok()?
        .into_dimensions()
        .ok()?;
    let dpi = (f64::from(width) / (TEXT_MM / 25.4))
        .max(desired_width.map_or(150.0, |points| f64::from(width) * 96.0 / f64::from(points)));
    let image = Image::from_reader(std::io::Cursor::new(bytes)).ok()?;
    Some(image.with_dpi(dpi).with_alignment(Alignment::Center))
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::rules;

    #[test]
    fn renders_every_kind_of_block() {
        let blocks = rules::markdown_to_blocks(
            "# Titre\n\nDu **gras**, du `code`, un [[lien]] et é à ç.\n\n- a\n- b\n\n1. un\n\n- [x] fait\n\n> cité\n\n```\nlet x = 1;\n```\n\n---\n\n![](attachment:0b8f)\n\n```helix-drawing\n{\"aspect\":0.5,\"strokes\":[{\"color\":\"accent\",\"width\":4,\"points\":[0,0,500,250]}]}\n```",
        );
        let drawing =
            |b: &Block| crate::media::drawing_picture(&crate::drawing::parse(&b.text), 400);
        let pdf = render("Une note", &blocks, |b| {
            (b.kind == "drawing").then(|| drawing(b)).flatten()
        })
        .unwrap();
        assert!(pdf.starts_with(b"%PDF"));
        assert!(pdf.len() > 1000);
    }
}
