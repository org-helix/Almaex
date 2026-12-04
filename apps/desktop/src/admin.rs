//! Settings cards for the account: changing the password and, for the server's owner,
//! invite codes and the accounts. Same as the mobile app's Administration screen.

use crate::api::{self, ApiError, Client, Pending};
use crate::i18n::tr;
use crate::model::{AdminUsers, Invite};
use crate::theme::{self, pal};
use crate::ui::{self, Action, Load};
use chrono::{DateTime, Local};
use eframe::egui::{self, RichText};
use serde_json::{Value, json};

#[derive(Default)]
pub struct PasswordCard {
    current: String,
    next: String,
    saving: Action,
    done: bool,
    error: Option<String>,
}

impl PasswordCard {
    pub fn show(&mut self, ui: &mut egui::Ui, client: &Client) {
        if let Some(result) = self.saving.poll() {
            match result {
                Ok(_) => {
                    self.current.clear();
                    self.next.clear();
                    self.done = true;
                }
                // 403: the current password is wrong (401 would sign out).
                Err(ApiError::Status(403, _)) => {
                    self.error =
                        Some(tr("Mot de passe actuel incorrect.", "Wrong current password.").into())
                }
                Err(e) => self.error = Some(e.message()),
            }
        }
        ui::card(ui, |ui| {
            ui.label(theme::eyebrow(tr(
                "Changer mon mot de passe",
                "Change my password",
            )));
            ui::password(
                ui,
                tr("Mot de passe actuel", "Current password"),
                &mut self.current,
            );
            ui::password(
                ui,
                tr("Nouveau mot de passe", "New password"),
                &mut self.next,
            );
            ui.label(theme::muted(tr(
                "8 caractères minimum",
                "At least 8 characters",
            )));
            ui.add_space(6.0);
            let ready = !self.current.is_empty() && self.next.chars().count() >= 8;
            let go = ui
                .add_enabled_ui(ready && !self.saving.busy(), |ui| {
                    theme::ghost_button(ui, tr("Enregistrer", "Save"))
                })
                .inner
                .clicked();
            if go {
                self.done = false;
                self.error = None;
                let c = client.clone();
                let body = json!({ "current": self.current, "next": self.next });
                self.saving.start(api::spawn(ui.ctx(), move || {
                    c.post("/api/me/password", &body)
                }));
            }
            if self.done {
                ui.label(theme::muted(tr(
                    "Mot de passe changé. Vos autres appareils sont déconnectés.",
                    "Password changed. Your other devices are signed out.",
                )));
            }
            ui::error(ui, &self.error);
        });
    }
}

#[derive(Default)]
pub struct AdminCard {
    users: Load<AdminUsers>,
    invite: Option<Invite>,
    creating: Option<Pending<Invite>>,
    action: Action,
    /// The account whose deletion waits for a second click.
    confirm_delete: Option<String>,
    /// The temporary password just given, and to whom.
    temp: Option<(String, String)>,
    pending_temp: Option<(String, Pending<Value>)>,
    error: Option<String>,
}

impl AdminCard {
    pub fn show(&mut self, ui: &mut egui::Ui, client: &Client) {
        let ctx = ui.ctx().clone();
        if self.users.data.is_none() && !self.users.loading() && self.users.error.is_none() {
            self.reload(&ctx, client);
        }
        self.users.poll();
        if let Some(result) = self.creating.as_ref().and_then(Pending::poll) {
            self.creating = None;
            match result {
                Ok(invite) => self.invite = Some(invite),
                Err(e) => self.error = Some(e.message()),
            }
        }
        if let Some(result) = self.action.poll() {
            match result {
                Ok(_) => self.reload(&ctx, client),
                Err(e) => self.error = Some(e.message()),
            }
        }
        if let Some(result) = self.pending_temp.as_ref().and_then(|(_, p)| p.poll()) {
            let name = self.pending_temp.take().map(|(n, _)| n).unwrap_or_default();
            match result {
                Ok(v) => {
                    let password = v.get("password").and_then(Value::as_str).unwrap_or("");
                    self.temp = Some((name, password.to_owned()));
                }
                Err(e) => self.error = Some(e.message()),
            }
        }

        ui::card(ui, |ui| {
            ui.label(theme::eyebrow(tr("Administration", "Administration")));
            let creating = self.creating.is_some();
            if ui
                .add_enabled_ui(!creating, |ui| {
                    theme::primary_button(
                        ui,
                        tr("Créer un code d’invitation", "Create an invite code"),
                    )
                })
                .inner
                .clicked()
            {
                self.error = None;
                let c = client.clone();
                self.creating = Some(api::spawn(&ctx, move || {
                    c.post("/api/admin/invites", &json!({}))
                }));
            }
            if let Some(invite) = &self.invite {
                ui.add_space(8.0);
                ui.horizontal(|ui| {
                    ui.label(
                        RichText::new(&invite.code)
                            .family(theme::display())
                            .size(28.0)
                            .color(pal().text),
                    );
                    if theme::ghost_button(ui, tr("Copier", "Copy")).clicked() {
                        ui.ctx().copy_text(invite.code.clone());
                    }
                });
                let until = DateTime::parse_from_rfc3339(&invite.expires_at)
                    .map(|d| d.with_timezone(&Local).format("%H:%M").to_string())
                    .unwrap_or_default();
                ui.label(theme::muted(format!(
                    "{} {until}.",
                    tr("Valable une seule fois, jusqu’à", "Works once, until")
                )));
            }
            if let Some((name, password)) = &self.temp {
                ui.add_space(8.0);
                ui.label(format!(
                    "{} {name} : {password}",
                    tr("Mot de passe temporaire de", "Temporary password for")
                ));
                ui.horizontal(|ui| {
                    if theme::ghost_button(ui, tr("Copier", "Copy")).clicked() {
                        ui.ctx().copy_text(password.clone());
                    }
                    ui.label(theme::muted(tr(
                        "Il pourra le changer dans Réglages.",
                        "They can change it in Settings.",
                    )));
                });
            }
            ui::error(ui, &self.error);
            ui::error(ui, &self.users.error);
            let Some(data) = &self.users.data else {
                ui.spinner();
                return;
            };
            ui.add_space(10.0);
            ui.label(theme::eyebrow(format!(
                "{} : {} / {}",
                tr("Comptes", "Accounts"),
                data.users.len(),
                data.max_users
            )));
            let busy = self.action.busy() || self.pending_temp.is_some();
            let mut delete = None;
            let mut temp = None;
            for u in &data.users {
                ui.horizontal(|ui| {
                    ui.vertical(|ui| {
                        ui.label(RichText::new(&u.name).color(pal().text));
                        let detail = if u.is_admin {
                            tr("Administrateur", "Administrator").to_owned()
                        } else {
                            format!(
                                "{} · {} {} / {}",
                                u.email,
                                tr("Images", "Images"),
                                mb(u.image_bytes),
                                mb(data.image_quota_bytes)
                            )
                        };
                        ui.label(theme::muted(detail).size(12.0));
                    });
                    if u.is_admin {
                        return;
                    }
                    ui.with_layout(egui::Layout::right_to_left(egui::Align::Center), |ui| {
                        let confirming = self.confirm_delete.as_deref() == Some(u.id.as_str());
                        let label = if confirming {
                            tr("Confirmer la suppression", "Confirm deletion")
                        } else {
                            tr("Supprimer", "Delete")
                        };
                        if ui
                            .add_enabled_ui(!busy, |ui| {
                                theme::ghost_button(ui, RichText::new(label).color(pal().error))
                            })
                            .inner
                            .clicked()
                        {
                            delete = Some((u.id.clone(), confirming));
                        }
                        if ui
                            .add_enabled_ui(!busy, |ui| {
                                theme::ghost_button(
                                    ui,
                                    tr("Mot de passe temporaire", "Temporary password"),
                                )
                            })
                            .inner
                            .clicked()
                        {
                            temp = Some((u.id.clone(), u.name.clone()));
                        }
                    });
                });
            }
            if let Some((id, confirmed)) = delete {
                if confirmed {
                    self.confirm_delete = None;
                    let c = client.clone();
                    self.action.start(api::spawn(&ctx, move || {
                        c.delete(&format!("/api/admin/users/{id}"))
                    }));
                } else {
                    self.confirm_delete = Some(id);
                }
            }
            if let Some((id, name)) = temp {
                self.error = None;
                let c = client.clone();
                let pending = api::spawn(&ctx, move || {
                    c.post(&format!("/api/admin/users/{id}/password"), &json!({}))
                });
                self.pending_temp = Some((name, pending));
            }
        });
    }

    fn reload(&mut self, ctx: &egui::Context, client: &Client) {
        let c = client.clone();
        self.users
            .start(api::spawn(ctx, move || c.get("/api/admin/users")));
    }
}

fn mb(bytes: u64) -> String {
    format!("{:.1} {}", bytes as f64 / 1024.0 / 1024.0, tr("Mo", "MB"))
}
