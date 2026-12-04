//! What the server sends and receives, mirroring `packages/shared/src/{api,planning,systems}.ts`.
//! Dates stay as the server's ISO strings; screens parse them where they need a time.

use serde::{Deserialize, Serialize};
use std::collections::BTreeMap;

#[derive(Clone, Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Health {
    pub app: String,
    pub needs_setup: bool,
}

#[derive(Clone, Debug, Default, Serialize, Deserialize, PartialEq)]
pub struct Profile {
    pub level: String,
    pub field: String,
    pub subjects: Vec<String>,
    pub goals: Vec<String>,
}

#[derive(Clone, Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct User {
    pub name: String,
    pub email: String,
    pub profile: Option<Profile>,
    /// The server's owner: invite codes and accounts. Older servers don't send it.
    #[serde(default)]
    pub is_admin: bool,
}

/// A new invite code, shown once to the admin.
#[derive(Clone, Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Invite {
    pub code: String,
    pub expires_at: String,
}

#[derive(Clone, Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AdminUser {
    pub id: String,
    pub name: String,
    pub email: String,
    pub is_admin: bool,
    pub image_bytes: u64,
}

#[derive(Clone, Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AdminUsers {
    pub users: Vec<AdminUser>,
    pub max_users: u32,
    pub image_quota_bytes: u64,
}

#[derive(Clone, Debug, Deserialize)]
pub struct Session {
    pub token: String,
    pub user: User,
}

// ── Notes ───────────────────────────────────────────────────────────────────

#[derive(Clone, Debug, Serialize, Deserialize, PartialEq)]
pub struct Block {
    pub id: String,
    #[serde(rename = "type")]
    pub kind: String,
    pub text: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub checked: Option<bool>,
}

#[derive(Clone, Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Folder {
    pub id: String,
    pub name: String,
    pub parent_id: Option<String>,
}

/// Every note and the [[links]] between them (`/api/notes/graph`).
#[derive(Clone, Debug, Deserialize)]
pub struct NoteGraph {
    pub notes: Vec<GraphNote>,
    pub links: Vec<NoteLink>,
}

#[derive(Clone, Debug, Deserialize)]
pub struct GraphNote {
    pub id: String,
    pub title: String,
}

#[derive(Clone, Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct NoteLink {
    pub source_id: String,
    pub target_id: String,
}

#[derive(Clone, Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct NoteSummary {
    pub id: String,
    pub title: String,
    pub folder_id: Option<String>,
    #[serde(default)]
    pub pinned: bool,
    #[serde(default)]
    pub preview: String,
    #[serde(default)]
    pub folder_name: Option<String>,
}

#[derive(Clone, Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Note {
    pub id: String,
    pub title: String,
    pub blocks: Vec<Block>,
}

#[derive(Clone, Debug, Deserialize)]
pub struct FolderContent {
    pub folder: Option<Folder>,
    pub notes: Vec<NoteSummary>,
}

#[derive(Clone, Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TrashedNote {
    pub id: String,
    pub title: String,
    pub preview: String,
}

// ── Planning ────────────────────────────────────────────────────────────────

#[derive(Clone, Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Goal {
    pub id: String,
    pub title: String,
    pub description: String,
    pub target_date: Option<String>,
    pub done: bool,
    pub tasks_total: u32,
    pub tasks_done: u32,
}

#[derive(Clone, Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Task {
    pub id: String,
    pub title: String,
    pub due: Option<String>,
    pub goal_id: Option<String>,
    pub done: bool,
}

#[derive(Clone, Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Timeblock {
    pub id: String,
    pub title: String,
    pub start: String,
    pub end: String,
    pub task_id: Option<String>,
}

#[derive(Clone, Debug, Deserialize)]
pub struct CalendarSub {
    pub id: String,
    pub name: String,
    pub url: String,
}

#[derive(Clone, Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CalendarEvent {
    pub calendar_id: String,
    pub title: String,
    pub start: String,
    pub end: String,
    pub all_day: bool,
}

#[derive(Clone, Debug, Default, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Failed {
    pub calendar_id: String,
}

#[derive(Clone, Debug, Default, Deserialize)]
pub struct CalendarEvents {
    pub events: Vec<CalendarEvent>,
    pub failed: Vec<Failed>,
}

#[derive(Clone, Debug, Deserialize)]
pub struct FeedUrl {
    pub url: String,
}

// ── Systems ─────────────────────────────────────────────────────────────────

#[derive(Clone, Debug, Serialize, Deserialize, PartialEq)]
pub struct Step {
    pub id: String,
    pub title: String,
    #[serde(default)]
    pub detail: String,
    /// check, timer, note or rating.
    pub kind: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub minutes: Option<u32>,
}

#[derive(Clone, Debug, Default, Serialize, Deserialize, PartialEq)]
pub struct Answer {
    #[serde(skip_serializing_if = "Option::is_none")]
    pub done: Option<bool>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub value: Option<u8>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub note: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub seconds: Option<u32>,
}

#[derive(Clone, Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct System {
    pub id: String,
    pub title: String,
    pub steps: Vec<Step>,
    pub template: Option<String>,
    pub runs: u32,
}

#[derive(Clone, Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Run {
    pub id: String,
    pub started_at: String,
    pub finished_at: Option<String>,
    pub answers: BTreeMap<String, Answer>,
}

#[derive(Clone, Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SystemDetail {
    pub id: String,
    pub title: String,
    pub description: String,
    pub steps: Vec<Step>,
    pub template: Option<String>,
    pub history: Vec<Run>,
}

/// A text in both languages, as the server's templates carry them.
#[derive(Clone, Debug, Deserialize)]
pub struct Text {
    pub fr: String,
    pub en: String,
}

impl Text {
    pub fn get(&self) -> &str {
        match crate::i18n::lang() {
            crate::i18n::Lang::Fr => &self.fr,
            crate::i18n::Lang::En => &self.en,
        }
    }
}

#[derive(Clone, Debug, Deserialize)]
pub struct TemplateStep {
    pub title: Text,
    pub detail: Option<Text>,
    pub kind: String,
    pub minutes: Option<u32>,
}

#[derive(Clone, Debug, Deserialize)]
pub struct Template {
    pub id: String,
    pub title: Text,
    pub description: Text,
    pub steps: Vec<TemplateStep>,
}

impl Template {
    /// The body that creates a system from this template, in the interface language
    /// (`fromTemplate` of packages/shared/src/systems.ts).
    pub fn to_system(&self) -> serde_json::Value {
        let steps: Vec<Step> = self
            .steps
            .iter()
            .enumerate()
            .map(|(i, s)| Step {
                id: format!("s{}", i + 1),
                title: s.title.get().to_owned(),
                detail: s
                    .detail
                    .as_ref()
                    .map(|d| d.get().to_owned())
                    .unwrap_or_default(),
                kind: s.kind.clone(),
                minutes: s.minutes,
            })
            .collect();
        serde_json::json!({
            "title": self.title.get(),
            "description": self.description.get(),
            "template": self.id,
            "steps": steps,
        })
    }
}
