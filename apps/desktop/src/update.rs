//! Updates from inside the app: the latest release on GitHub, downloaded and put in place of
//! this one, then the app starts again. Nothing but GitHub's public API is contacted, and only
//! when the user allows it (Settings).
//!
//! - Windows: the installer runs silently once the app has closed, then starts it again.
//! - Linux: the AppImage file is replaced (only when running from an AppImage).
//! - macOS: the app in the disk image replaces this one.

use crate::i18n::tr;
use crate::theme::{self, pal};
use eframe::egui::{self, RichText, Ui};
use std::io::{Read, Write};
use std::path::PathBuf;
use std::process::Command;
use std::sync::Arc;
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::mpsc::{Receiver, channel};

const LATEST: &str = "https://api.github.com/repos/org-helix/helix-study/releases/latest";

#[derive(Clone)]
pub struct Release {
    pub version: String,
    /// The release's page, with its notes.
    pub page: String,
    /// This system's download, when the app can install it itself.
    asset: Option<(String, u64)>,
}

#[derive(Default)]
enum State {
    #[default]
    Idle,
    Checking(Receiver<Result<Option<Release>, String>>),
    UpToDate,
    Available(Release),
    Downloading {
        release: Release,
        got: Arc<AtomicU64>,
        done: Receiver<Result<Command, String>>,
    },
    /// Installed or ready to install: the app closes, and this runs as it does.
    Restarting,
    Failed(String, Option<Release>),
}

#[derive(Default)]
pub struct Updater {
    state: State,
    /// What runs once the app has closed: the installer, or the new app.
    pub on_exit: Option<Command>,
}

/// This app's version; a development build may pretend to be older (`HELIX_UPDATE_FROM`).
fn current() -> String {
    #[cfg(debug_assertions)]
    if let Ok(v) = std::env::var("HELIX_UPDATE_FROM") {
        return v;
    }
    env!("CARGO_PKG_VERSION").to_owned()
}

/// True when `latest` ("v0.5.1" or "0.5.1") is newer than `current`.
fn newer(latest: &str, current: &str) -> bool {
    let parse = |v: &str| -> Vec<u64> {
        v.trim_start_matches('v')
            .split(['.', '-'])
            .take(3)
            .map(|n| n.parse().unwrap_or(0))
            .collect()
    };
    parse(latest) > parse(current)
}

/// The download this system installs, by its name in the release.
fn asset_name() -> Option<&'static str> {
    if cfg!(windows) {
        Some("almaex-windows-setup.exe")
    } else if cfg!(target_os = "macos") {
        bundle().map(|_| "almaex-macos.dmg")
    } else if std::env::var_os("APPIMAGE").is_some() {
        Some("almaex-linux.AppImage")
    } else {
        // Built from source or packaged by a distribution: updated some other way.
        None
    }
}

/// The `.app` this runs from, on macOS.
fn bundle() -> Option<PathBuf> {
    let exe = std::env::current_exe().ok()?;
    let app = exe.ancestors().nth(3)?;
    (app.extension()? == "app").then(|| app.to_path_buf())
}

fn check() -> Result<Option<Release>, String> {
    let body: serde_json::Value = ureq::get(LATEST)
        .header("Accept", "application/vnd.github+json")
        .call()
        .map_err(|e| e.to_string())?
        .body_mut()
        .read_json()
        .map_err(|e| e.to_string())?;
    let tag = body["tag_name"].as_str().ok_or("no tag")?;
    if !newer(tag, &current()) {
        return Ok(None);
    }
    let asset = asset_name().and_then(|name| {
        body["assets"].as_array()?.iter().find_map(|a| {
            (a["name"] == name).then(|| {
                (
                    a["browser_download_url"]
                        .as_str()
                        .unwrap_or_default()
                        .to_owned(),
                    a["size"].as_u64().unwrap_or(0),
                )
            })
        })
    });
    Ok(Some(Release {
        version: tag.trim_start_matches('v').to_owned(),
        page: body["html_url"].as_str().unwrap_or_default().to_owned(),
        asset,
    }))
}

/// Downloads `url` to `to`, counting the bytes in `got`; checks the size GitHub announced.
fn download(url: &str, size: u64, to: &PathBuf, got: &AtomicU64) -> Result<(), String> {
    let mut response = ureq::get(url).call().map_err(|e| e.to_string())?;
    let mut reader = response.body_mut().as_reader();
    let mut file = std::fs::File::create(to).map_err(|e| e.to_string())?;
    let mut buf = vec![0; 1 << 16];
    loop {
        let n = reader.read(&mut buf).map_err(|e| e.to_string())?;
        if n == 0 {
            break;
        }
        file.write_all(&buf[..n]).map_err(|e| e.to_string())?;
        got.fetch_add(n as u64, Ordering::Relaxed);
    }
    file.sync_all().map_err(|e| e.to_string())?;
    if size > 0 && got.load(Ordering::Relaxed) != size {
        let _ = std::fs::remove_file(to);
        return Err(tr("Téléchargement incomplet.", "The download is incomplete.").to_owned());
    }
    Ok(())
}

/// Downloads the release and puts it in place; returns what to run once the app has closed.
fn install(url: &str, size: u64, got: &AtomicU64) -> Result<Command, String> {
    if cfg!(windows) {
        let setup = std::env::temp_dir().join("almaex-windows-setup.exe");
        download(url, size, &setup, got)?;
        let mut run = Command::new(setup);
        // /relaunch=1: the installer starts the app again once done (helix-study.iss).
        run.args([
            "/VERYSILENT",
            "/SUPPRESSMSGBOXES",
            "/NORESTART",
            "/relaunch=1",
        ]);
        Ok(run)
    } else if cfg!(target_os = "macos") {
        install_mac(url, size, got)
    } else {
        // Next to the AppImage, so the final rename swaps the file in one step.
        let target = PathBuf::from(std::env::var_os("APPIMAGE").ok_or("no AppImage")?);
        let new = target.with_extension("AppImage.new");
        download(url, size, &new, got).map_err(|e| cannot_write(&target, e))?;
        #[cfg(unix)]
        {
            use std::os::unix::fs::PermissionsExt;
            std::fs::set_permissions(&new, std::fs::Permissions::from_mode(0o755))
                .map_err(|e| e.to_string())?;
        }
        std::fs::rename(&new, &target).map_err(|e| cannot_write(&target, e.to_string()))?;
        Ok(Command::new(target))
    }
}

fn cannot_write(target: &std::path::Path, e: String) -> String {
    format!(
        "{} {} ({e})",
        tr("Impossible de remplacer", "Couldn’t replace"),
        target.display()
    )
}

fn install_mac(url: &str, size: u64, got: &AtomicU64) -> Result<Command, String> {
    let bundle = bundle().ok_or("not in an .app")?;
    let dir = bundle.parent().ok_or("no folder")?.to_path_buf();
    let dmg = std::env::temp_dir().join("almaex-macos.dmg");
    download(url, size, &dmg, got)?;
    let mount = std::env::temp_dir().join("almaex-update");
    let _ = std::fs::create_dir_all(&mount);
    let run = |cmd: &mut Command| -> Result<(), String> {
        let status = cmd.status().map_err(|e| e.to_string())?;
        status
            .success()
            .then_some(())
            .ok_or(format!("{cmd:?} failed"))
    };
    run(Command::new("hdiutil")
        .args(["attach", "-nobrowse", "-quiet", "-mountpoint"])
        .arg(&mount)
        .arg(&dmg))?;
    // Copied beside the old app first, so a failure leaves it untouched.
    let staged = dir.join(".Almaex-update.app");
    let _ = std::fs::remove_dir_all(&staged);
    let copied = run(Command::new("ditto")
        .arg(mount.join("Almaex.app"))
        .arg(&staged));
    let _ = Command::new("hdiutil")
        .args(["detach", "-quiet"])
        .arg(&mount)
        .status();
    copied.map_err(|e| cannot_write(&dir, e))?;
    // Up to 0.4 the app was "Helix Study.app": the new one takes the new name.
    let target = dir.join("Almaex.app");
    std::fs::remove_dir_all(&bundle).map_err(|e| cannot_write(&bundle, e.to_string()))?;
    if target != bundle {
        let _ = std::fs::remove_dir_all(&target);
    }
    std::fs::rename(&staged, &target).map_err(|e| cannot_write(&target, e.to_string()))?;
    let mut open = Command::new("open");
    open.arg("-n").arg(target);
    Ok(open)
}

impl Updater {
    /// Asks GitHub for the latest release, in the background.
    pub fn check(&mut self, ctx: &egui::Context) {
        if matches!(
            self.state,
            State::Checking(_) | State::Downloading { .. } | State::Restarting
        ) {
            return;
        }
        let (tx, rx) = channel();
        let ctx = ctx.clone();
        std::thread::spawn(move || {
            let _ = tx.send(check());
            ctx.request_repaint();
        });
        self.state = State::Checking(rx);
    }

    fn start(&mut self, ctx: &egui::Context, release: Release) {
        let Some((url, size)) = release.asset.clone() else {
            ctx.open_url(egui::OpenUrl::new_tab(&release.page));
            return;
        };
        let got = Arc::new(AtomicU64::new(0));
        let (tx, rx) = channel();
        let (ctx2, got2) = (ctx.clone(), got.clone());
        std::thread::spawn(move || {
            let _ = tx.send(install(&url, size, &got2));
            ctx2.request_repaint();
        });
        self.state = State::Downloading {
            release,
            got,
            done: rx,
        };
    }

    /// Moves the state on when a check or a download is done.
    fn poll(&mut self, ctx: &egui::Context) {
        match &self.state {
            State::Checking(rx) => match rx.try_recv() {
                Ok(Ok(Some(r))) => self.state = State::Available(r),
                Ok(Ok(None)) => self.state = State::UpToDate,
                Ok(Err(e)) => self.state = State::Failed(e, None),
                Err(_) => {}
            },
            State::Downloading { release, done, .. } => match done.try_recv() {
                Ok(Ok(cmd)) => {
                    self.on_exit = Some(cmd);
                    self.state = State::Restarting;
                    // Closing saves the open note first (App::on_exit), then runs `on_exit`.
                    ctx.send_viewport_cmd(egui::ViewportCommand::Close);
                }
                Ok(Err(e)) => self.state = State::Failed(e, Some(release.clone())),
                Err(_) => ctx.request_repaint_after(std::time::Duration::from_millis(100)),
            },
            _ => {}
        }
    }

    /// The card in the side menu, while there is something to say.
    pub fn banner(&mut self, ui: &mut Ui) {
        self.poll(ui.ctx());
        // A failed check stays quiet here (Settings says it); a failed install does not.
        if !matches!(
            self.state,
            State::Available(_)
                | State::Downloading { .. }
                | State::Restarting
                | State::Failed(_, Some(_))
        ) {
            return;
        }
        let c = pal();
        ui.add_space(12.0);
        egui::Frame::new()
            .fill(c.canvas)
            .corner_radius(12)
            .inner_margin(12)
            .show(ui, |ui| {
                ui.set_width(ui.available_width());
                ui.label(theme::eyebrow(tr("Mise à jour", "Update")));
                self.body(ui);
            });
    }

    /// The update line in Settings.
    pub fn settings_row(&mut self, ui: &mut Ui) {
        self.poll(ui.ctx());
        match &self.state {
            State::Idle | State::UpToDate | State::Failed(..) => {
                ui.horizontal(|ui| {
                    if theme::ghost_button(
                        ui,
                        tr("Rechercher une mise à jour", "Check for updates"),
                    )
                    .clicked()
                    {
                        self.check(ui.ctx());
                    }
                    if matches!(self.state, State::UpToDate) {
                        ui.label(theme::muted(tr(
                            "Almaex est à jour.",
                            "Almaex is up to date.",
                        )));
                    }
                });
                if let State::Failed(..) = self.state {
                    self.body(ui);
                }
            }
            State::Checking(_) => {
                ui.horizontal(|ui| {
                    ui.spinner();
                    ui.label(theme::muted(tr("Recherche…", "Checking…")));
                });
            }
            _ => self.body(ui),
        }
    }

    fn body(&mut self, ui: &mut Ui) {
        let ctx = ui.ctx().clone();
        match &self.state {
            State::Available(r) => {
                let r = r.clone();
                ui.label(theme::title(format!("Almaex {}", r.version)).size(16.0));
                ui.add_space(6.0);
                ui.horizontal_wrapped(|ui| {
                    let label = if r.asset.is_some() {
                        tr("Installer", "Install")
                    } else {
                        tr("Télécharger", "Download")
                    };
                    if theme::primary_button(ui, label).clicked() {
                        self.start(&ctx, r.clone());
                    }
                    if ui.link(tr("Nouveautés", "What’s new")).clicked() {
                        ctx.open_url(egui::OpenUrl::new_tab(&r.page));
                    }
                });
            }
            State::Downloading { release, got, .. } => {
                let total = release.asset.as_ref().map_or(0, |a| a.1).max(1);
                let f = got.load(Ordering::Relaxed) as f32 / total as f32;
                ui.label(theme::muted(format!(
                    "{} {} %",
                    tr("Téléchargement…", "Downloading…"),
                    (f * 100.0).round() as u32
                )));
                ui.add_space(4.0);
                crate::ui::progress(ui, f);
            }
            State::Restarting => {
                ui.label(theme::muted(tr("Redémarrage…", "Restarting…")));
            }
            State::Failed(e, release) => {
                ui.label(RichText::new(e).color(pal().error).size(12.0));
                let page = release.as_ref().map(|r| r.page.clone());
                if let Some(page) = page
                    && ui
                        .link(tr("Télécharger depuis GitHub", "Download from GitHub"))
                        .clicked()
                {
                    ctx.open_url(egui::OpenUrl::new_tab(page));
                }
            }
            _ => {}
        }
    }
}

#[cfg(test)]
mod tests {
    use super::newer;

    #[test]
    fn versions_compare_by_number() {
        assert!(newer("v0.5.1", "0.5.0"));
        assert!(newer("v0.10.0", "0.9.9"));
        assert!(newer("1.0.0", "0.99.0"));
        assert!(!newer("v0.5.0", "0.5.0"));
        assert!(!newer("v0.4.2", "0.5.0"));
    }
}
