//! The session token, kept in the system keychain: Credential Manager on Windows, Keychain
//! on macOS, the Secret Service on Linux. A Linux desktop without a Secret Service falls back
//! to a file only the user can read, in the app's data folder.

const SERVICE: &str = "helix-study";

fn fallback_file(server: &str) -> Option<std::path::PathBuf> {
    let name: String = server
        .chars()
        .map(|c| if c.is_ascii_alphanumeric() { c } else { '_' })
        .collect();
    Some(eframe::storage_dir("helix-study")?.join(format!("token-{name}")))
}

pub fn load(server: &str) -> Option<String> {
    if let Ok(token) = keyring::Entry::new(SERVICE, server).and_then(|e| e.get_password()) {
        return Some(token);
    }
    std::fs::read_to_string(fallback_file(server)?)
        .ok()
        .map(|t| t.trim().to_owned())
}

pub fn save(server: &str, token: &str) {
    if keyring::Entry::new(SERVICE, server)
        .and_then(|e| e.set_password(token))
        .is_ok()
    {
        return;
    }
    let Some(path) = fallback_file(server) else {
        return;
    };
    if let Some(dir) = path.parent() {
        let _ = std::fs::create_dir_all(dir);
    }
    if std::fs::write(&path, token).is_ok() {
        restrict(&path);
    }
}

pub fn forget(server: &str) {
    let _ = keyring::Entry::new(SERVICE, server).and_then(|e| e.delete_credential());
    if let Some(path) = fallback_file(server) {
        let _ = std::fs::remove_file(path);
    }
}

#[cfg(unix)]
fn restrict(path: &std::path::Path) {
    use std::os::unix::fs::PermissionsExt;
    let _ = std::fs::set_permissions(path, std::fs::Permissions::from_mode(0o600));
}

#[cfg(not(unix))]
fn restrict(_path: &std::path::Path) {}
