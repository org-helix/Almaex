//! The rules of `packages/shared` the desktop app needs, ported to Rust: notes to and from
//! Markdown, the day layout, task sections, run scores and streaks. They must behave like
//! the TypeScript ones: the tests read the same fixture (`packages/shared/fixtures`).

use crate::model::Block;
use std::sync::atomic::{AtomicU64, Ordering};

static COUNTER: AtomicU64 = AtomicU64::new(0);

/// Ids only need to be unique within a note.
pub fn new_id() -> String {
    let now = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_millis())
        .unwrap_or_default();
    format!("{now:x}{:x}", COUNTER.fetch_add(1, Ordering::Relaxed))
}

pub fn block(kind: &str, text: &str) -> Block {
    Block {
        id: new_id(),
        kind: kind.to_owned(),
        text: text.to_owned(),
        checked: (kind == "todo").then_some(false),
        depth: None,
        image_layout: None,
    }
}

const LISTS: [&str; 3] = ["bullet", "numbered", "todo"];

/// `applyShortcut`: the Markdown prefix of a paragraph turns it into another kind of block.
fn apply_shortcut(text: &str) -> Block {
    for (prefix, kind) in [("### ", "h3"), ("## ", "h2"), ("# ", "h1")] {
        if let Some(rest) = text.strip_prefix(prefix) {
            return block(kind, rest);
        }
    }
    for (prefix, checked) in [
        ("[] ", false),
        ("[ ] ", false),
        ("[x] ", true),
        ("[X] ", true),
    ] {
        if let Some(rest) = text.strip_prefix(prefix) {
            let mut b = block("todo", rest);
            b.checked = Some(checked);
            return b;
        }
    }
    for prefix in ["- ", "* ", "+ "] {
        if let Some(rest) = text.strip_prefix(prefix) {
            return block("bullet", rest);
        }
    }
    let digits = text.bytes().take_while(u8::is_ascii_digit).count();
    if digits > 0 {
        let after = &text[digits..];
        if let Some(rest) = after
            .strip_prefix(". ")
            .or_else(|| after.strip_prefix(") "))
        {
            return block("numbered", rest);
        }
    }
    if let Some(rest) = text.strip_prefix("> ") {
        return block("quote", rest);
    }
    match text {
        "```" => block("code", ""),
        "---" | "***" => block("divider", ""),
        _ => block("paragraph", text),
    }
}

/// `markdownToBlocks`: one block per line; blank lines are dropped (outside code).
pub fn markdown_to_blocks(markdown: &str) -> Vec<Block> {
    let text = markdown.replace("\r\n", "\n").replace('\r', "\n");
    let lines: Vec<&str> = text.split('\n').collect();
    let mut blocks = Vec::new();
    let mut i = 0;
    while i < lines.len() {
        let line = lines[i];
        if line.trim_start().starts_with("```") {
            let drawing = line.trim() == "```helix-drawing";
            let mut code = Vec::new();
            i += 1;
            while i < lines.len() && !lines[i].trim_start().starts_with("```") {
                code.push(lines[i]);
                i += 1;
            }
            blocks.push(block(
                if drawing { "drawing" } else { "code" },
                &code.join("\n"),
            ));
            i += 1;
            continue;
        }
        i += 1;
        if line.trim().is_empty() {
            continue;
        }
        // GitHub task lists: "- [ ] task".
        let trimmed = line.trim_start();
        let task = ["- ", "* ", "+ "]
            .iter()
            .find_map(|p| trimmed.strip_prefix(p))
            .and_then(|rest| {
                let mut chars = rest.chars();
                (chars.next() == Some('[')).then_some(())?;
                let mark = chars.next()?;
                let tail = chars.as_str().strip_prefix("] ")?;
                matches!(mark, ' ' | 'x' | 'X').then_some((mark != ' ', tail))
            });
        // An image: `![](attachment:<id>)`, its id kept in the block's text.
        if let Some(id) = line
            .trim()
            .strip_prefix("![](attachment:")
            .and_then(|r| r.strip_suffix(')'))
            .filter(|id| !id.is_empty() && id.chars().all(|c| c.is_ascii_hexdigit() || c == '-'))
        {
            blocks.push(block("image", id));
            continue;
        }
        let depth = (line.bytes().take_while(|b| *b == b' ').count() / 2).min(100) as u32;
        if let Some((checked, title)) = task {
            let mut b = block("todo", title);
            b.checked = Some(checked);
            b.depth = (depth > 0).then_some(depth);
            blocks.push(b);
            continue;
        }
        let mut b = apply_shortcut(line.trim());
        if depth > 0 && LISTS.contains(&b.kind.as_str()) {
            b.depth = Some(depth);
        }
        blocks.push(b);
    }
    blocks
}

/// `blocksToMarkdown`.
pub fn blocks_to_markdown(blocks: &[Block]) -> String {
    let mut out = String::new();
    let mut numbers: Vec<u32> = Vec::new();
    for (i, b) in blocks.iter().enumerate() {
        let prev = i.checked_sub(1).map(|p| &blocks[p]);
        let same = prev.is_some_and(|p| p.kind == b.kind);
        let depth = (b.depth.unwrap_or(0) as usize).min(100);
        let number = if b.kind == "numbered" {
            if numbers.len() <= depth {
                numbers.resize(depth + 1, 0);
            }
            numbers[depth] += 1;
            numbers.truncate(depth + 1);
            numbers[depth]
        } else {
            numbers.clear();
            1
        };
        if i > 0 {
            out.push_str(if same && LISTS.contains(&b.kind.as_str()) {
                "\n"
            } else {
                "\n\n"
            });
        }
        if LISTS.contains(&b.kind.as_str()) {
            out.push_str(&"  ".repeat(depth));
        }
        match b.kind.as_str() {
            "code" => out.push_str(&format!("```\n{}\n```", b.text)),
            "drawing" => out.push_str(&format!("```helix-drawing\n{}\n```", b.text)),
            "divider" => out.push_str("---"),
            "image" => out.push_str(&format!("![](attachment:{})", b.text)),
            "numbered" => out.push_str(&format!("{number}. {}", b.text)),
            "todo" => out.push_str(&format!(
                "- [{}] {}",
                if b.checked == Some(true) { 'x' } else { ' ' },
                b.text
            )),
            "h1" => out.push_str(&format!("# {}", b.text)),
            "h2" => out.push_str(&format!("## {}", b.text)),
            "h3" => out.push_str(&format!("### {}", b.text)),
            "bullet" => out.push_str(&format!("- {}", b.text)),
            "quote" => out.push_str(&format!("> {}", b.text)),
            _ => out.push_str(&b.text),
        }
    }
    out.push('\n');
    out
}

// ── Planning ────────────────────────────────────────────────────────────────

/// The Monday of the week of `day`.
pub fn week_start(day: chrono::NaiveDate) -> chrono::NaiveDate {
    use chrono::Datelike;
    day - chrono::Days::new(day.weekday().num_days_from_monday().into())
}

/// The 42 days (6 weeks from a Monday) a month's calendar shows, around `day`'s month.
pub fn month_grid(day: chrono::NaiveDate) -> Vec<chrono::NaiveDate> {
    use chrono::Datelike;
    let first = week_start(day.with_day(1).unwrap_or(day));
    (0..42).map(|i| first + chrono::Days::new(i)).collect()
}

/// Where an item of the day goes: its column, among how many in its group of overlaps.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Placed {
    pub index: usize,
    pub column: usize,
    pub columns: usize,
}

/// `layoutDay`: overlapping items side by side, each in the first free column.
/// `items` are (start, end) in any unit; the result follows their start order.
pub fn layout_day(items: &[(i64, i64)]) -> Vec<Placed> {
    let mut order: Vec<usize> = (0..items.len()).collect();
    order.sort_by(|&a, &b| {
        items[a]
            .0
            .cmp(&items[b].0)
            .then(items[b].1.cmp(&items[a].1))
    });
    let mut out: Vec<Placed> = Vec::new();
    let mut group: Vec<(usize, i64)> = Vec::new(); // (index in out, end)
    let mut group_end = i64::MIN;
    let close = |out: &mut Vec<Placed>, group: &mut Vec<(usize, i64)>| {
        let columns = group
            .iter()
            .map(|&(o, _)| out[o].column + 1)
            .max()
            .unwrap_or(1);
        for &(o, _) in group.iter() {
            out[o].columns = columns;
        }
        group.clear();
    };
    for i in order {
        let (s, e) = items[i];
        if !group.is_empty() && s >= group_end {
            close(&mut out, &mut group);
        }
        group_end = if group.is_empty() {
            e
        } else {
            group_end.max(e)
        };
        let taken: Vec<usize> = group
            .iter()
            .filter(|&&(_, end)| end > s)
            .map(|&(o, _)| out[o].column)
            .collect();
        let column = (0..).find(|c| !taken.contains(c)).unwrap_or(0);
        out.push(Placed {
            index: i,
            column,
            columns: 1,
        });
        group.push((out.len() - 1, e));
    }
    close(&mut out, &mut group);
    out
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Section {
    Late,
    Today,
    Upcoming,
    Someday,
    Done,
}

/// `taskSection`, for a given today (`YYYY-MM-DD`).
pub fn task_section(done: bool, due: Option<&str>, today: &str) -> Section {
    match due {
        _ if done => Section::Done,
        None => Section::Someday,
        Some(d) if d < today => Section::Late,
        Some(d) if d == today => Section::Today,
        Some(_) => Section::Upcoming,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    const FIXTURE: &str = include_str!("../../../packages/shared/fixtures/roundtrip.md");

    #[test]
    fn round_trips_the_fixture_shared_with_typescript() {
        let blocks = markdown_to_blocks(FIXTURE);
        let kinds: Vec<&str> = blocks.iter().map(|b| b.kind.as_str()).collect();
        assert_eq!(
            kinds,
            [
                "h1",
                "paragraph",
                "h2",
                "bullet",
                "bullet",
                "numbered",
                "numbered",
                "todo",
                "todo",
                "quote",
                "code",
                "divider",
                "drawing",
                "image",
                "h3"
            ]
        );
        assert_eq!(blocks[8].checked, Some(true));
        assert_eq!(blocks_to_markdown(&blocks), FIXTURE);
    }

    #[test]
    fn round_trips_nested_lists_like_typescript() {
        let md = "- a\n  - b\n\n1. parent\n  1. child\n    1. grandchild\n2. next\n\n- [ ] first\n  - [x] second\n";
        let blocks = markdown_to_blocks(md);
        let depths: Vec<u32> = blocks.iter().map(|b| b.depth.unwrap_or(0)).collect();
        assert_eq!(depths, [0, 1, 0, 1, 2, 0, 0, 1]);
        assert_eq!(blocks_to_markdown(&blocks), md);
        assert!(serde_json::to_string(&blocks[1]).is_ok_and(|json| json.contains("\"depth\":1")));
        let old: Block = serde_json::from_str(r#"{"id":"a","type":"bullet","text":"a"}"#).unwrap();
        assert_eq!(old.depth, None);
    }

    #[test]
    fn reads_shortcuts_like_the_editor() {
        let kinds = |md: &str| {
            markdown_to_blocks(md)
                .into_iter()
                .map(|b| (b.kind, b.text))
                .collect::<Vec<_>>()
        };
        assert_eq!(
            kinds("[] lire\n12) douze\n* puce\n***"),
            [
                ("todo".into(), "lire".into()),
                ("numbered".into(), "douze".into()),
                ("bullet".into(), "puce".into()),
                ("divider".into(), String::new()),
            ]
        );
        assert_eq!(kinds("a\r\n\r\n\r\nb").len(), 2);
    }

    #[test]
    fn finds_weeks_and_month_grids() {
        let d = |s: &str| chrono::NaiveDate::parse_from_str(s, "%Y-%m-%d").unwrap();
        // Thursday 3 December 2026 → Monday 30 November.
        assert_eq!(week_start(d("2026-12-03")), d("2026-11-30"));
        assert_eq!(week_start(d("2026-11-30")), d("2026-11-30"));
        assert_eq!(week_start(d("2026-12-06")), d("2026-11-30"));
        let grid = month_grid(d("2026-12-17"));
        assert_eq!((grid[0], grid[41]), (d("2026-11-30"), d("2027-01-10")));
        // A month starting on a Monday starts the grid.
        assert_eq!(month_grid(d("2027-02-20"))[0], d("2027-02-01"));
    }

    #[test]
    fn lays_out_the_day_like_typescript() {
        // Same case as packages/shared/src/planning.test.ts (hours).
        let items = [(8, 12), (9, 10), (9, 11), (10, 11), (13, 14)];
        let mut placed = layout_day(&items);
        placed.sort_by_key(|p| p.index);
        let got: Vec<(usize, usize)> = placed.iter().map(|p| (p.column, p.columns)).collect();
        assert_eq!(got, [(0, 3), (2, 3), (1, 3), (2, 3), (0, 1)]);
    }

    #[test]
    fn sorts_tasks() {
        assert_eq!(
            task_section(false, Some("2026-11-30"), "2026-12-01"),
            Section::Late
        );
        assert_eq!(
            task_section(false, Some("2026-12-01"), "2026-12-01"),
            Section::Today
        );
        assert_eq!(task_section(true, None, "2026-12-01"), Section::Done);
    }
}
