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
    password: crate::admin::PasswordCard,
    admin: crate::admin::AdminCard,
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
                crate::brand::section_hero(
                    ui,
                    tr("Réglages", "Settings"),
                    tr("Votre espace,", "Your space,"),
                    tr("vos données.", "your data."),
                );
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
                if env.user.is_admin {
                    self.admin.show(ui, env.client);
                    ui.add_space(12.0);
                }
                self.password.show(ui, env.client);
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
                    ui.label(theme::eyebrow(tr("Couleurs", "Colours")));
                    ui.horizontal_wrapped(|ui| {
                        for tint in theme::Tint::ALL {
                            let c = pal();
                            let selected = env.settings.tint == tint;
                            let color = tint.swatch(c.dark);
                            let swatch =
                                egui::Atom::paint(egui::Vec2::splat(10.0), move |ui, a| {
                                    ui.painter().circle_filled(a.rect.center(), 5.0, color);
                                });
                            let label = RichText::new(tint.label())
                                .family(theme::medium())
                                .color(c.text);
                            let button = egui::Button::new((swatch, label))
                                .wrap_mode(egui::TextWrapMode::Extend)
                                .selected(selected)
                                .fill(if selected { c.selected } else { c.fill })
                                .corner_radius(255)
                                .min_size(egui::vec2(0.0, 32.0));
                            if ui.add(button).clicked() {
                                env.settings.tint = tint;
                                theme::set_tint(&ctx, tint);
                            }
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
                    ui.add_space(8.0);
                    ui.label(theme::eyebrow(tr(
                        "Coucher de soleil en fond",
                        "Sunset backdrop",
                    )));
                    ui.add(
                        egui::Slider::new(&mut env.settings.backdrop_opacity, 0.0..=1.0)
                            .text(tr("Opacité", "Opacity"))
                            .custom_formatter(|v, _| format!("{:.0} %", v * 100.0)),
                    );
                    ui.add(
                        egui::Slider::new(&mut env.settings.backdrop_blur, 0.0..=6.0)
                            .step_by(1.0)
                            .integer()
                            .text(tr("Flou", "Blur")),
                    );
                    ui.add_space(6.0);
                    let (rect, _) = ui.allocate_exact_size(
                        egui::vec2(ui.available_width(), 120.0),
                        egui::Sense::hover(),
                    );
                    crate::brand::backdrop(ui, rect);
                });
                ui.add_space(12.0);
                principles(ui);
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
                    theme::muted(format!("almaex {} · GPL-3.0", env!("CARGO_PKG_VERSION")))
                        .size(12.0),
                );
                ui.add_space(8.0);
                env.updates.settings_row(ui);
                ui.checkbox(
                    &mut env.settings.check_updates,
                    tr(
                        "Rechercher les mises à jour au lancement (GitHub)",
                        "Check for updates at launch (GitHub)",
                    ),
                );
            });
        if self.refresh.is_none() && env.user.profile.is_none() {
            let c = env.client.clone();
            self.refresh = Some(api::spawn(&ctx, move || c.get("/api/me")));
        }
    }
}

/// The site's Principles block: a big 0 on a dark panel, the horizon along its bottom.
fn principles(ui: &mut egui::Ui) {
    use crate::brand::{AMBER, AMBER_MUTED, horizon_panel};
    horizon_panel(ui, |ui| {
        ui.label(
            RichText::new(tr("Principes", "Principles"))
                .family(theme::medium())
                .size(12.0)
                .color(AMBER_MUTED),
        );
        ui.horizontal(|ui| {
            ui.label(
                RichText::new("0")
                    .family(theme::display())
                    .size(88.0)
                    .color(AMBER),
            );
            ui.label(
                RichText::new(tr(
                    "pisteur, pub ou dépendance.",
                    "trackers, ads or lock-in.",
                ))
                .size(16.0)
                .color(AMBER),
            );
        });
        let items = [
            (
                tr("Sur votre serveur", "On your server"),
                tr(
                    "Vos notes, votre planning et vos systèmes restent chez vous.",
                    "Your notes, planning and systems stay with you.",
                ),
            ),
            (
                tr("Sans compte Helix", "No Helix account"),
                tr(
                    "Personne d’autre que vous n’a besoin de savoir que vous étudiez.",
                    "Nobody but you needs to know you study.",
                ),
            ),
            (
                tr("Libre", "Open source"),
                tr(
                    "Le code est ouvert : chacun peut le lire, le modifier et le faire tourner.",
                    "Anyone can read, change and run the code.",
                ),
            ),
        ];
        for (title, text) in items {
            ui.separator();
            ui.label(RichText::new(title).family(theme::medium()).color(AMBER));
            ui.label(RichText::new(text).size(13.0).color(AMBER_MUTED));
        }
    });
}
