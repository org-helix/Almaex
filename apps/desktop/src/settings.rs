//! Settings: the account and its server, the profile, appearance, language, animations,
//! signing out.

use crate::api::{self, Pending};
use crate::app::Env;
use crate::i18n::{self, Lang, tr};
use crate::model::User;
use crate::motion;
use crate::onboarding::{Arrival, Outcome};
use crate::theme::{self, pal};
use crate::ui;
use eframe::egui::{self, RichText};

#[derive(Default)]
pub struct SettingsPage {
    profile: Option<Arrival>,
    refresh: Option<Pending<User>>,
}

impl SettingsPage {
    pub fn show(&mut self, ui: &mut egui::Ui, env: &mut Env) {
        let ctx = ui.ctx().clone();
        if let Some(result) = self.refresh.as_ref().and_then(Pending::poll) {
            self.refresh = None;
            if let Ok(user) = result {
                *env.user = user;
            }
        }
        if let Some(arrival) = &mut self.profile {
            if theme::ghost_button(ui, tr("← Réglages", "← Settings")).clicked() {
                self.profile = None;
                return;
            }
            if let Some(Outcome::Profile(user)) = arrival.show(ui, Some(env.client)) {
                *env.user = user;
                self.profile = None;
            }
            return;
        }

        let c = pal();
        egui::ScrollArea::vertical()
            .id_salt("settings")
            .show(ui, |ui| {
                ui.set_max_width(640.0);
                ui::card(ui, |ui| {
                    ui.label(theme::eyebrow(tr("Compte", "Account")));
                    ui.label(theme::title(&env.user.name));
                    ui.label(theme::muted(&env.user.email));
                    ui.label(
                        theme::muted(format!(
                            "{} : {}",
                            tr("Serveur", "Server"),
                            env.client.server
                        ))
                        .size(12.0),
                    );
                    ui.add_space(6.0);
                    if theme::ghost_button(ui, tr("Modifier mon profil", "Edit my profile"))
                        .clicked()
                    {
                        self.profile = Some(Arrival::profile(env.user.profile.clone()));
                    }
                });
                ui.add_space(12.0);
                ui::card(ui, |ui| {
                    ui.label(theme::eyebrow(tr("Apparence", "Appearance")));
                    ui.horizontal(|ui| {
                        if ui::chip(ui, tr("Sombre", "Dark"), env.settings.dark).clicked()
                            && !env.settings.dark
                        {
                            env.settings.dark = true;
                            theme::apply(&ctx, true);
                        }
                        if ui::chip(ui, tr("Clair", "Light"), !env.settings.dark).clicked()
                            && env.settings.dark
                        {
                            env.settings.dark = false;
                            theme::apply(&ctx, false);
                        }
                    });
                    ui.add_space(8.0);
                    ui.label(theme::eyebrow(tr("Langue", "Language")));
                    ui.horizontal(|ui| {
                        for lang in [Lang::Fr, Lang::En] {
                            if ui::chip(ui, lang.native_name(), env.settings.lang == lang).clicked()
                            {
                                env.settings.lang = lang;
                                i18n::set_lang(lang);
                            }
                        }
                    });
                    ui.add_space(8.0);
                    ui.label(theme::eyebrow(tr("Animations", "Animations")));
                    ui.horizontal(|ui| {
                        for (value, label) in [
                            (None, tr("Comme le système", "Like the system")),
                            (Some(true), tr("Oui", "On")),
                            (Some(false), tr("Non", "Off")),
                        ] {
                            if ui::chip(ui, label, env.settings.motion == value).clicked() {
                                env.settings.motion = value;
                                motion::set_enabled(
                                    &ctx,
                                    value.unwrap_or_else(motion::system_allows_motion),
                                );
                            }
                        }
                    });
                });
                ui.add_space(12.0);
                if theme::ghost_button(
                    ui,
                    RichText::new(tr("Se déconnecter", "Sign out")).color(c.error),
                )
                .clicked()
                {
                    *env.signed_out = true;
                }
                ui.add_space(24.0);
                ui.label(
                    theme::muted(format!(
                        "Helix Study {} · GPL-3.0",
                        env!("CARGO_PKG_VERSION")
                    ))
                    .size(12.0),
                );
            });
        if self.refresh.is_none() && env.user.profile.is_none() {
            let c = env.client.clone();
            self.refresh = Some(api::spawn(&ctx, move || c.get("/api/me")));
        }
    }
}
