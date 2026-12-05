//! Last-read JSON, private to one normalized server and one account. The session token never
//! enters this module: only GET response bodies and the last `/api/me` response are persisted.

use crate::api::{Method, normalize_server};
use crate::model::User;
use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::collections::{HashMap, HashSet};
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex, MutexGuard};

const VERSION: u32 = 1;

pub fn app_dir() -> Option<PathBuf> {
    eframe::storage_dir("helix-study").map(|dir| dir.join("cache-v1"))
}

#[derive(Clone)]
pub struct Cache {
    inner: Arc<Mutex<Inner>>,
}

struct Inner {
    root: Option<PathBuf>,
    server: String,
    user_id: String,
    entries: HashMap<String, Value>,
    paths: HashSet<String>,
    revision: u64,
    active: bool,
}

/// A read is allowed to write its response only if no mutation or sign-out happened meanwhile.
#[derive(Clone, Copy)]
pub struct Ticket(u64);

#[derive(Serialize, Deserialize)]
struct Entry {
    version: u32,
    server: String,
    #[serde(rename = "userId")]
    user_id: String,
    path: String,
    data: Value,
}

#[derive(Default, Serialize, Deserialize)]
struct Paths {
    #[serde(default)]
    version: u32,
    #[serde(default)]
    server: String,
    #[serde(default, rename = "userId")]
    user_id: String,
    #[serde(default)]
    paths: Vec<String>,
}

#[derive(Serialize, Deserialize)]
struct LastUser {
    version: u32,
    server: String,
    user: Value,
}

impl Cache {
    pub fn new(root: Option<PathBuf>, server: &str, user_id: &str) -> Self {
        let server = normalize_server(server);
        let mut inner = Inner {
            root,
            server,
            user_id: user_id.to_owned(),
            entries: HashMap::new(),
            paths: HashSet::new(),
            revision: 0,
            active: true,
        };
        inner.paths = read_paths(&inner).into_iter().collect();
        Cache {
            inner: Arc::new(Mutex::new(inner)),
        }
    }

    fn lock(&self) -> MutexGuard<'_, Inner> {
        self.inner.lock().unwrap_or_else(|e| e.into_inner())
    }

    pub fn belongs(&self, server: &str, user_id: &str) -> bool {
        let inner = self.lock();
        inner.server == normalize_server(server) && inner.user_id == user_id
    }

    /// The cached body of a GET path. Disk is read lazily, then kept in memory.
    pub fn get(&self, path: &str) -> Option<Value> {
        let mut inner = self.lock();
        if !inner.active {
            return None;
        }
        read_entry(&mut inner, path)
    }

    pub fn ticket(&self) -> Ticket {
        Ticket(self.lock().revision)
    }

    /// Commits a network read if it still belongs to the current revision of this session.
    pub fn commit(&self, ticket: Ticket, path: &str, data: Value) -> bool {
        let mut inner = self.lock();
        if !inner.active || inner.revision != ticket.0 {
            return false;
        }
        write_entry(&mut inner, path, &data);
        true
    }

    pub fn remember_user(&self, user: &User) {
        let Ok(data) = serde_json::to_value(user) else {
            return;
        };
        let mut inner = self.lock();
        if !inner.active || inner.user_id != user.id {
            return;
        }
        write_entry(&mut inner, "/api/me", &data);
        write_last_user(&inner, &data);
    }

    /// Applies a successful write to the cache. Unsuccessful writes never reach this method.
    /// Lists that can be updated from the response are written through; the others are removed.
    pub fn mutated(&self, method: Method, path: &str, response: &Value) {
        let mut inner = self.lock();
        if !inner.active {
            return;
        }
        inner.revision = inner.revision.wrapping_add(1);
        let route = path.split('?').next().unwrap_or(path);

        if route == "/api/me" {
            if response.get("id").and_then(Value::as_str) == Some(inner.user_id.as_str()) {
                write_entry(&mut inner, "/api/me", response);
                write_last_user(&inner, response);
            }
            return;
        }
        if is_notes(route) {
            mutate_notes(&mut inner, method, route, response);
            return;
        }
        if is_planning(route) {
            mutate_planning(&mut inner, method, route, response);
            return;
        }
        if route == "/api/runs" || route.starts_with("/api/runs/") {
            remove_matching(&mut inner, |p| {
                p == "/api/systems" || (p.starts_with("/api/systems/") && !p.ends_with("/runs"))
            });
            return;
        }
        if route == "/api/systems" || route.starts_with("/api/systems/") {
            if route == "/api/systems" || !route.ends_with("/runs") {
                update_cached_list(
                    &mut inner,
                    "/api/systems",
                    method,
                    response,
                    matches!(method, Method::Delete),
                );
            }
            remove_matching(&mut inner, |p| {
                p.starts_with("/api/systems/") && !p.ends_with("/runs")
            });
        }
    }

    /// Forgets the in-memory session without deleting what another sign-in can restore.
    pub fn deactivate(&self) {
        let mut inner = self.lock();
        inner.active = false;
        inner.revision = inner.revision.wrapping_add(1);
        inner.entries.clear();
        inner.paths.clear();
    }

    /// Sign-out: old responses cannot write again, and this account leaves nothing on disk.
    pub fn clear(&self) {
        let mut inner = self.lock();
        inner.active = false;
        inner.revision = inner.revision.wrapping_add(1);
        inner.entries.clear();
        inner.paths.clear();
        if let Some(dir) = scope_dir(&inner) {
            let _ = std::fs::remove_dir_all(dir);
        }
        remove_last_user(&inner);
    }
}

/// Restores the last account only for the exact normalized server in the saved settings.
pub fn restore_user(root: Option<&Path>, server: &str) -> Option<User> {
    let root = root?;
    let text = std::fs::read_to_string(root.join("last-user.json")).ok()?;
    let last: LastUser = serde_json::from_str(&text).ok()?;
    if last.version != VERSION || last.server != normalize_server(server) {
        return None;
    }
    let user: User = serde_json::from_value(last.user).ok()?;
    (!user.id.is_empty()).then_some(user)
}

fn scope_dir(inner: &Inner) -> Option<PathBuf> {
    Some(
        inner
            .root
            .as_ref()?
            .join(hash(&format!("{}\0{}", inner.server, inner.user_id))),
    )
}

fn entry_path(inner: &Inner, path: &str) -> Option<PathBuf> {
    Some(scope_dir(inner)?.join(format!("{}.json", hash(path))))
}

fn index_path(inner: &Inner) -> Option<PathBuf> {
    Some(scope_dir(inner)?.join("paths.json"))
}

/// Stable filenames without a hashing dependency; the envelope detects the unlikely collision.
fn hash(text: &str) -> String {
    let mut hash = 0xcbf29ce484222325u64;
    for byte in text.as_bytes() {
        hash ^= u64::from(*byte);
        hash = hash.wrapping_mul(0x100000001b3);
    }
    format!("{hash:016x}")
}

fn read_json<T: for<'de> Deserialize<'de>>(path: &Path) -> Option<T> {
    serde_json::from_slice(&std::fs::read(path).ok()?).ok()
}

fn read_paths(inner: &Inner) -> Vec<String> {
    let Some(path) = index_path(inner) else {
        return Vec::new();
    };
    let Some(index) = read_json::<Paths>(&path) else {
        return Vec::new();
    };
    if index.version != VERSION || index.server != inner.server || index.user_id != inner.user_id {
        return Vec::new();
    }
    index.paths
}

fn write_paths(inner: &Inner) {
    let Some(path) = index_path(inner) else {
        return;
    };
    let mut paths: Vec<_> = inner.paths.iter().cloned().collect();
    paths.sort();
    write_json(
        &path,
        &Paths {
            version: VERSION,
            server: inner.server.clone(),
            user_id: inner.user_id.clone(),
            paths,
        },
    );
}

fn read_entry(inner: &mut Inner, path: &str) -> Option<Value> {
    if let Some(data) = inner.entries.get(path) {
        return Some(data.clone());
    }
    let entry: Entry = read_json(&entry_path(inner, path)?)?;
    if entry.version != VERSION
        || entry.server != inner.server
        || entry.user_id != inner.user_id
        || entry.path != path
    {
        return None;
    }
    inner.paths.insert(path.to_owned());
    inner.entries.insert(path.to_owned(), entry.data.clone());
    Some(entry.data)
}

fn write_json<T: Serialize>(path: &Path, value: &T) {
    let Some(dir) = path.parent() else {
        return;
    };
    if std::fs::create_dir_all(dir).is_err() {
        return;
    }
    let Ok(bytes) = serde_json::to_vec(value) else {
        return;
    };
    let tmp = path.with_extension("tmp");
    if std::fs::write(&tmp, bytes).is_err() {
        return;
    }
    if std::fs::rename(&tmp, path).is_err() {
        let _ = std::fs::remove_file(path);
        let _ = std::fs::rename(&tmp, path);
    }
}

fn write_entry(inner: &mut Inner, path: &str, data: &Value) {
    inner.entries.insert(path.to_owned(), data.clone());
    if inner.paths.insert(path.to_owned()) {
        write_paths(inner);
    }
    let Some(file) = entry_path(inner, path) else {
        return;
    };
    write_json(
        &file,
        &Entry {
            version: VERSION,
            server: inner.server.clone(),
            user_id: inner.user_id.clone(),
            path: path.to_owned(),
            data: data.clone(),
        },
    );
}

fn remove_entry(inner: &mut Inner, path: &str) {
    inner.entries.remove(path);
    if inner.paths.remove(path) {
        write_paths(inner);
    }
    if let Some(file) = entry_path(inner, path) {
        let _ = std::fs::remove_file(file);
    }
}

enum Edit {
    Keep,
    Write(Value),
    Remove,
}

fn edit_matching(
    inner: &mut Inner,
    matches: impl Fn(&str) -> bool,
    mut edit: impl FnMut(&str, &Value) -> Edit,
) {
    let paths: Vec<String> = inner
        .paths
        .iter()
        .filter(|path| matches(path))
        .cloned()
        .collect();
    for path in paths {
        let Some(value) = read_entry(inner, &path) else {
            continue;
        };
        match edit(&path, &value) {
            Edit::Keep => {}
            Edit::Write(data) => write_entry(inner, &path, &data),
            Edit::Remove => remove_entry(inner, &path),
        }
    }
}

fn remove_matching(inner: &mut Inner, matches: impl Fn(&str) -> bool) {
    edit_matching(inner, matches, |_, _| Edit::Remove);
}

fn write_last_user(inner: &Inner, data: &Value) {
    let Some(root) = &inner.root else {
        return;
    };
    write_json(
        &root.join("last-user.json"),
        &LastUser {
            version: VERSION,
            server: inner.server.clone(),
            user: data.clone(),
        },
    );
}

fn remove_last_user(inner: &Inner) {
    let Some(root) = &inner.root else {
        return;
    };
    let path = root.join("last-user.json");
    let matches = read_json::<LastUser>(&path).is_some_and(|last| {
        last.server == inner.server
            && last.user.get("id").and_then(Value::as_str) == Some(inner.user_id.as_str())
    });
    if matches {
        let _ = std::fs::remove_file(path);
    }
}

fn is_notes(route: &str) -> bool {
    ["/api/notes", "/api/folders", "/api/trash"]
        .iter()
        .any(|base| route == *base || route.starts_with(&format!("{base}/")))
}

fn is_planning(route: &str) -> bool {
    [
        "/api/tasks",
        "/api/goals",
        "/api/timeblocks",
        "/api/calendars",
    ]
    .iter()
    .any(|base| route == *base || route.starts_with(&format!("{base}/")))
}

fn mutate_notes(inner: &mut Inner, method: Method, route: &str, response: &Value) {
    if route == "/api/trash" && matches!(method, Method::Delete) {
        write_entry(inner, "/api/trash", &Value::Array(Vec::new()));
        return;
    }
    if route.starts_with("/api/trash/") {
        if matches!(method, Method::Delete)
            && let Some(id) = route.rsplit('/').next()
        {
            remove_from_list(inner, "/api/trash", id);
        }
        return;
    }
    if is_folder_mutation(route) {
        remove_matching(inner, |p| {
            p == "/api/folders"
                || p.starts_with("/api/folders/")
                || (matches!(method, Method::Delete) && p.starts_with("/api/notes/"))
                || p == "/api/notes/recent"
                || p == "/api/notes/graph"
                || p == "/api/trash"
        });
        return;
    }

    let deleted = matches!(method, Method::Delete)
        && route.starts_with("/api/notes/")
        && !route.ends_with("/restore");
    let live_note = (!deleted)
        .then(|| response.get("id").and_then(Value::as_str))
        .flatten()
        .filter(|_| response.get("blocks").is_some());
    let deleted_id = deleted.then(|| route.rsplit('/').next()).flatten();
    let Some(id) = live_note.or(deleted_id) else {
        return;
    };
    let id = id.to_owned();
    let target = format!(
        "/api/folders/{}",
        response
            .get("folderId")
            .and_then(Value::as_str)
            .unwrap_or("root")
    );
    let summary = note_summary(response);
    let folder_name = response
        .get("folderId")
        .and_then(Value::as_str)
        .and_then(|id| {
            read_entry(inner, &target)
                .and_then(|content| content["folder"]["name"].as_str().map(str::to_owned))
                .or_else(|| {
                    let folders = read_entry(inner, "/api/folders")?;
                    folders
                        .as_array()?
                        .iter()
                        .find(|folder| folder["id"] == id)?["name"]
                        .as_str()
                        .map(str::to_owned)
                })
        });

    edit_matching(
        inner,
        |path| {
            path == "/api/notes/recent"
                || path == "/api/trash"
                || path == "/api/notes/graph"
                || path.starts_with("/api/folders/")
        },
        |path, value| {
            if path == "/api/notes/graph" || (deleted && path == "/api/trash") {
                return Edit::Remove;
            }
            let mut next = value.clone();
            let Some(items) = (if path.starts_with("/api/folders/") {
                next.get_mut("notes").and_then(Value::as_array_mut)
            } else {
                next.as_array_mut()
            }) else {
                return Edit::Keep;
            };
            if path == "/api/trash" && !route.ends_with("/restore") {
                return Edit::Keep;
            }
            remove_id(items, &id);
            if let Some(mut summary) = summary.clone() {
                if path == "/api/notes/recent" {
                    let previous_name = value
                        .as_array()
                        .and_then(|notes| {
                            notes.iter().find(|note| {
                                note["id"] == id && note["folderId"] == summary["folderId"]
                            })
                        })
                        .map(|note| note["folderName"].clone())
                        .unwrap_or(Value::Null);
                    summary["folderName"] = folder_name
                        .clone()
                        .map(Value::String)
                        .unwrap_or(previous_name);
                    items.push(summary);
                } else if path == target {
                    items.push(summary);
                }
            }
            if path != "/api/trash" {
                items.sort_by_cached_key(|note| {
                    std::cmp::Reverse((
                        note["pinned"].as_bool().unwrap_or(false),
                        note["updatedAt"].as_str().unwrap_or("").to_owned(),
                    ))
                });
                if path == "/api/notes/recent" {
                    items.truncate(50);
                }
            }
            Edit::Write(next)
        },
    );
    if deleted {
        remove_entry(inner, &format!("/api/notes/{id}"));
    } else {
        write_entry(inner, &format!("/api/notes/{id}"), response);
    }
}

fn is_folder_mutation(route: &str) -> bool {
    route == "/api/folders" || (route.starts_with("/api/folders/") && route != "/api/folders/root")
}

fn mutate_planning(inner: &mut Inner, method: Method, route: &str, response: &Value) {
    if route == "/api/calendars/feed" {
        // The private feed URL is deliberately never persisted.
        return;
    }
    if route == "/api/tasks" || route.starts_with("/api/tasks/") {
        update_cached_list(
            inner,
            "/api/tasks",
            method,
            response,
            matches!(method, Method::Delete),
        );
        remove_matching(inner, |p| {
            p == "/api/goals" || p.starts_with("/api/timeblocks")
        });
        return;
    }
    if route == "/api/goals" || route.starts_with("/api/goals/") {
        update_cached_list(
            inner,
            "/api/goals",
            method,
            response,
            matches!(method, Method::Delete),
        );
        if matches!(method, Method::Delete) {
            remove_entry(inner, "/api/tasks");
        }
        return;
    }
    if route == "/api/timeblocks" || route.starts_with("/api/timeblocks/") {
        remove_matching(inner, |p| p.starts_with("/api/timeblocks"));
        return;
    }
    if route == "/api/calendars" || route.starts_with("/api/calendars/") {
        update_cached_list(
            inner,
            "/api/calendars",
            method,
            response,
            matches!(method, Method::Delete),
        );
        remove_matching(inner, |p| p.starts_with("/api/calendars/events?"));
    }
}

/// Writes a returned entity into an already cached list, or removes it after a DELETE.
/// An absent list stays absent: a mutation must not manufacture a partial complete listing.
fn update_cached_list(
    inner: &mut Inner,
    path: &str,
    method: Method,
    response: &Value,
    delete: bool,
) {
    // Empty DELETE responses invalidate the whole list; a returned id permits a precise removal.
    let id = response.get("id").and_then(Value::as_str);
    if let Some(id) = id {
        if delete {
            remove_from_list(inner, path, id);
        } else {
            edit_matching(
                inner,
                |p| p == path,
                |_, value| {
                    upsert_array(value, response)
                        .map(Edit::Write)
                        .unwrap_or(Edit::Keep)
                },
            );
        }
    } else if !matches!(method, Method::Get) {
        remove_entry(inner, path);
    }
}

fn remove_from_list(inner: &mut Inner, path: &str, id: &str) {
    edit_matching(
        inner,
        |p| p == path,
        |_, value| without_id(value, id).map(Edit::Write).unwrap_or(Edit::Keep),
    );
}

fn without_id(value: &Value, id: &str) -> Option<Value> {
    let mut value = value.clone();
    if let Some(items) = value.as_array_mut() {
        remove_id(items, id);
        return Some(value);
    }
    let items = value.get_mut("notes")?.as_array_mut()?;
    remove_id(items, id);
    Some(value)
}

fn remove_id(items: &mut Vec<Value>, id: &str) {
    items.retain(|item| item.get("id").and_then(Value::as_str) != Some(id));
}

fn upsert_array(value: &Value, entity: &Value) -> Option<Value> {
    let id = entity.get("id").and_then(Value::as_str)?;
    let mut value = value.clone();
    let items = value.as_array_mut()?;
    remove_id(items, id);
    items.insert(0, entity.clone());
    Some(value)
}

fn note_summary(note: &Value) -> Option<Value> {
    let mut summary = note.as_object()?.clone();
    let blocks = summary.remove("blocks")?;
    if !summary.get("preview").is_some_and(Value::is_string) {
        use crate::editor::{Inline, inline_spans};

        let plain = blocks
            .as_array()?
            .iter()
            .filter(|block| {
                !matches!(
                    block["type"].as_str(),
                    Some("drawing" | "image" | "divider" | "code")
                )
            })
            .filter_map(|block| block["text"].as_str())
            .map(|text| {
                inline_spans(text)
                    .into_iter()
                    .filter(|(_, style)| *style != Inline::Mark)
                    .map(|(span, _)| span)
                    .collect::<String>()
            })
            .collect::<Vec<_>>()
            .join(" ");
        let text = plain.split_whitespace().collect::<Vec<_>>().join(" ");
        let preview = match text.char_indices().nth(159) {
            Some((end, _)) if text.chars().count() > 160 => format!("{}…", text[..end].trim_end()),
            _ => text,
        };
        summary.insert("preview".into(), Value::String(preview));
    }
    Some(Value::Object(summary))
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;
    use std::sync::atomic::{AtomicU64, Ordering};

    static NEXT: AtomicU64 = AtomicU64::new(0);

    struct Dir(PathBuf);
    impl Dir {
        fn new() -> Self {
            let path = std::env::temp_dir().join(format!(
                "helix-study-cache-test-{}-{}",
                std::process::id(),
                NEXT.fetch_add(1, Ordering::Relaxed)
            ));
            let _ = std::fs::remove_dir_all(&path);
            std::fs::create_dir_all(&path).unwrap();
            Dir(path)
        }
    }
    impl Drop for Dir {
        fn drop(&mut self) {
            let _ = std::fs::remove_dir_all(&self.0);
        }
    }

    fn put(cache: &Cache, path: &str, value: Value) {
        assert!(cache.commit(cache.ticket(), path, value));
    }

    #[test]
    fn isolates_accounts_and_normalized_servers_on_disk() {
        let dir = Dir::new();
        let a = Cache::new(Some(dir.0.clone()), "example.test/", "alice");
        let b = Cache::new(Some(dir.0.clone()), "example.test", "bob");
        let other = Cache::new(Some(dir.0.clone()), "other.test", "alice");
        put(&a, "/api/tasks", json!(["alice"]));
        put(&b, "/api/tasks", json!(["bob"]));
        put(&other, "/api/tasks", json!(["other"]));

        let reopened = Cache::new(Some(dir.0.clone()), "https://example.test/", "alice");
        assert_eq!(reopened.get("/api/tasks"), Some(json!(["alice"])));
        assert_eq!(b.get("/api/tasks"), Some(json!(["bob"])));
        assert_eq!(other.get("/api/tasks"), Some(json!(["other"])));
    }

    #[test]
    fn deletion_removes_a_note_from_memory_disk_and_every_list() {
        let dir = Dir::new();
        let cache = Cache::new(Some(dir.0.clone()), "example.test", "alice");
        let first = json!({"id":"n1","title":"gone","folderId":null,"blocks":[]});
        let second = json!({"id":"n2","title":"kept","folderId":null});
        put(&cache, "/api/notes/n1", first.clone());
        put(&cache, "/api/trash", json!([{"id": "another"}]));
        put(&cache, "/api/notes/recent", json!([first, second.clone()]));
        put(
            &cache,
            "/api/folders/root",
            json!({"folder":null,"notes":[second.clone()]}),
        );
        put(&cache, "/api/notes/graph", json!({"notes":[],"links":[]}));

        cache.mutated(
            Method::Patch,
            "/api/notes/n1",
            &json!({"id":"n1","title":"new","folderId":null,"blocks":[]}),
        );
        cache.mutated(Method::Delete, "/api/notes/n1", &Value::Null);

        assert_eq!(cache.get("/api/notes/n1"), None);
        assert_eq!(cache.get("/api/trash"), None);
        assert_eq!(
            cache.get("/api/notes/recent"),
            Some(json!([second.clone()]))
        );
        assert_eq!(cache.get("/api/notes/graph"), None);
        let reopened = Cache::new(Some(dir.0.clone()), "example.test", "alice");
        assert_eq!(reopened.get("/api/notes/n1"), None);
        assert_eq!(reopened.get("/api/trash"), None);
        assert_eq!(reopened.get("/api/notes/recent"), Some(json!([second])));
    }

    #[test]
    fn note_writes_keep_list_summaries_in_pinned_and_modified_order() {
        let cache = Cache::new(None, "example.test", "alice");
        let pinned =
            json!({"id": "pinned", "pinned": true, "updatedAt": "2026-12-01T00:00:00.000Z"});
        let later =
            json!({"id": "later", "pinned": false, "updatedAt": "2026-12-04T00:00:00.000Z"});
        let note = json!({
            "id": "n1", "title": "Edited", "folderId": "f1", "pinned": false,
            "updatedAt": "2026-12-03T00:00:00.000Z",
            "blocks": [{"id": "b1", "type": "paragraph", "text": "**New** text"}],
        });
        let folder = json!({"id": "f1", "name": "Study", "parentId": null});
        put(
            &cache,
            "/api/folders/root",
            json!({"folder": null, "notes": [{"id": "n1"}]}),
        );
        put(
            &cache,
            "/api/folders/f1",
            json!({"folder": folder, "notes": [pinned, later]}),
        );
        put(
            &cache,
            "/api/notes/recent",
            json!([pinned, later, {"id": "n1"}]),
        );

        cache.mutated(Method::Patch, "/api/notes/n1", &note);

        let mut summary = note.clone();
        summary.as_object_mut().unwrap().remove("blocks");
        summary["preview"] = json!("New text");
        assert_eq!(cache.get("/api/notes/n1"), Some(note));
        assert_eq!(
            cache.get("/api/folders/root"),
            Some(json!({"folder": null, "notes": []}))
        );
        assert_eq!(
            cache.get("/api/folders/f1"),
            Some(json!({"folder": folder, "notes": [pinned, later, summary]}))
        );
        summary["folderName"] = json!("Study");
        assert_eq!(
            cache.get("/api/notes/recent"),
            Some(json!([pinned, later, summary]))
        );
    }

    #[test]
    fn a_read_started_before_a_mutation_cannot_restore_old_json() {
        let cache = Cache::new(None, "example.test", "alice");
        put(&cache, "/api/tasks", json!(["new"]));
        let old_read = cache.ticket();
        cache.mutated(Method::Delete, "/api/tasks/t1", &Value::Null);
        assert!(!cache.commit(old_read, "/api/tasks", json!(["old"])));
        assert_eq!(cache.get("/api/tasks"), None);
    }

    #[test]
    fn clear_forgets_memory_disk_and_last_user_but_not_other_accounts() {
        let dir = Dir::new();
        let cache = Cache::new(Some(dir.0.clone()), "example.test", "alice");
        let other = Cache::new(Some(dir.0.clone()), "example.test", "bob");
        let user = User {
            id: "alice".into(),
            name: "Alice".into(),
            email: "alice@example.test".into(),
            profile: None,
            is_admin: false,
        };
        cache.remember_user(&user);
        put(&cache, "/api/tasks", json!(["alice"]));
        put(&other, "/api/tasks", json!(["bob"]));
        let old_read = cache.ticket();
        assert!(restore_user(Some(&dir.0), "example.test/").is_some());

        cache.clear();
        assert_eq!(cache.get("/api/tasks"), None);
        assert!(!cache.commit(old_read, "/api/tasks", json!(["old"])));
        assert!(restore_user(Some(&dir.0), "example.test").is_none());
        let reopened = Cache::new(Some(dir.0.clone()), "example.test", "alice");
        assert_eq!(reopened.get("/api/tasks"), None);
        assert_eq!(other.get("/api/tasks"), Some(json!(["bob"])));
    }

    #[test]
    fn removal_is_pure_and_preserves_the_other_values() {
        let mut items = vec![json!({"id":"a"}), json!({"id":"b"}), json!({"id":"a"})];
        remove_id(&mut items, "a");
        assert_eq!(items, vec![json!({"id":"b"})]);
    }
}
