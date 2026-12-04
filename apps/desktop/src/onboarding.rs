//! Arrival: welcome, joining the shared almaex server with an invite code (or hosting one's
//! own: the guide to install a server on Vercel, connecting and creating the owner's
//! account), then the profile questions. Same flow as the mobile app.

use crate::api::{self, ApiError, Client, Pending};
use crate::i18n::tr;
use crate::model::{Profile, Session, User};
use crate::rules;
use crate::theme::{self, pal};
use crate::{brand, ui};
use eframe::egui::{self, RichText, vec2};
use serde_json::json;

/// Vercel's clone flow: copies the repository, adds a Neon Postgres, deploys apps/server.
const DEPLOY_URL: &str = "https://vercel.com/new/clone?repository-url=https%3A%2F%2Fgithub.com%2Forg-helix%2FAlmaex&root-directory=apps%2Fserver&project-name=almaex&repository-name=almaex&products=%5B%7B%22type%22%3A%22integration%22%2C%22protocol%22%3A%22storage%22%2C%22productSlug%22%3A%22neon%22%2C%22integrationSlug%22%3A%22neon%22%7D%5D";

pub enum Outcome {
    SignedIn(String, Session),
    Profile(User),
}

#[derive(PartialEq)]
enum Mode {
    Address,
    Setup,
    Login,
}

#[derive(PartialEq)]
enum Join {
    Code,
    Register,
    Login,
}

enum Step {
    Welcome,
    Join,
    SelfHost,
    Install,
    Connect,
    Profile,
}

pub struct Arrival {
    step: Step,
    address: String,
    mode: Mode,
    name: String,
    email: String,
    password: String,
    check: Option<Pending<bool>>,
    submit: Option<Pending<Session>>,
    join: Join,
    code: String,
    code_check: Option<Pending<serde_json::Value>>,
    level: String,
    field: String,
    subjects: String,
    goals: Vec<String>,
    first: bool,
    saving: Option<Pending<User>>,
    error: Option<String>,
}

const LEVELS: [(&str, &str, &str); 5] = [
    ("highschool", "Lycée", "High school"),
    ("bachelor", "Licence", "Bachelor"),
    ("master", "Master", "Master"),
    ("phd", "Doctorat", "PhD"),
    ("other", "Autre", "Other"),
];
const GOALS: [(&str, &str, &str); 5] = [
    ("organize", "M’organiser", "Get organised"),
    ("revise", "Mieux réviser", "Revise better"),
    ("notes", "Prendre de meilleures notes", "Take better notes"),
    ("focus", "Rester concentré", "Stay focused"),
    ("projects", "Mener mes projets", "Run my projects"),
];

impl Arrival {
    pub fn new(server: Option<String>) -> Self {
        let global = server.is_some() && server == api::global_server();
        let step = match (&server, global) {
            (_, true) => Step::Join,
            (Some(_), false) => Step::Connect,
            (None, _) => Step::Welcome,
        };
        Arrival {
            step,
            join: if global { Join::Login } else { Join::Code },
            code: String::new(),
            code_check: None,
            address: server.unwrap_or_default(),
            mode: Mode::Address,
            name: String::new(),
            email: String::new(),
            password: String::new(),
            check: None,
            submit: None,
            level: "bachelor".into(),
            field: String::new(),
            subjects: String::new(),
            goals: Vec::new(),
            first: true,
            saving: None,
            error: None,
        }
    }

    /// The profile questions: first time (`None`), or to edit an existing profile.
    pub fn profile(existing: Option<Profile>) -> Self {
        let mut a = Arrival::new(None);
        a.step = Step::Profile;
        if let Some(p) = existing {
            a.first = false;
            a.level = p.level;
            a.field = p.field;
            a.subjects = p.subjects.join(", ");
            a.goals = p.goals;
        }
        a
    }

    pub fn show(&mut self, ui: &mut egui::Ui, client: Option<&Client>) -> Option<Outcome> {
        let mut outcome = None;
        if matches!(self.step, Step::Welcome) {
            brand::backdrop(ui, ui.max_rect());
        }
        egui::ScrollArea::vertical().show(ui, |ui| {
            ui.vertical_centered(|ui| {
                ui.set_max_width(if matches!(self.step, Step::Welcome) {
                    1040.0
                } else {
                    560.0
                });
                ui.add_space(48.0);
                ui.with_layout(egui::Layout::top_down(egui::Align::Min), |ui| {
                    match self.step {
                        Step::Welcome => self.welcome(ui),
                        Step::Join => outcome = self.join(ui),
                        Step::SelfHost => self.self_host(ui),
                        Step::Install => self.install(ui),
                        Step::Connect => outcome = self.connect(ui),
                        Step::Profile => outcome = self.questions(ui, client),
                    }
                });
            });
        });
        outcome
    }

    fn welcome(&mut self, ui: &mut egui::Ui) {
        let show = brand::rise(ui, egui::Id::unique("welcome"), 0.0);
        let width = ui.available_width();
        // The sunset is the window's backdrop now; the text keeps the left of it.
        let art = width * 0.4;
        ui.horizontal_top(|ui| {
            ui.allocate_ui_with_layout(
                vec2(width - art - 32.0, art),
                egui::Layout::top_down(egui::Align::Min),
                |ui| {
                    ui.multiply_opacity(show);
                    ui.add_space(40.0 + 12.0 * (1.0 - show));
                    ui.label(theme::eyebrow(tr(
                        "Libre · Sans pub · Sans pistage",
                        "Free · No ads · No tracking",
                    )));
                    ui.add_space(4.0);
                    brand::two_tone(ui, tr("Vos études,", "Your studies,"), tr("organisées.", "organised."), 46.0);
                    ui.add_space(10.0);
                    ui.label(
                        RichText::new(tr(
                            "Notes, planning et systèmes de travail, au même endroit. Sans pub, sans pistage.",
                            "Notes, planning and study systems, in one place. No ads, no tracking.",
                        ))
                        .size(16.0),
                    );
                    ui.add_space(28.0);
                    ui.horizontal(|ui| {
                        if theme::primary_button(ui, tr("Rejoindre almaex", "Join almaex")).clicked() {
                            self.error = None;
                            self.step = Step::Join;
                        }
                        if theme::ghost_button(ui, tr("Héberger moi-même", "Host it myself")).clicked() {
                            self.step = Step::SelfHost;
                        }
                    });
                    ui.add_space(6.0);
                    ui.label(
                        theme::muted(tr(
                            "Avec un code d’invitation, prêt en une minute",
                            "With an invite code, ready in a minute",
                        ))
                        .size(12.5),
                    );
                },
            );
        });
    }

    fn install(&mut self, ui: &mut egui::Ui) {
        ui.label(theme::title(tr(
            "Installer votre serveur",
            "Install your server",
        )));
        ui.label(tr(
            "Votre serveur tourne sur votre propre compte Vercel, gratuitement. Vos données restent chez vous.",
            "Your server runs on your own Vercel account, for free. Your data stays yours.",
        ));
        ui.add_space(12.0);
        let steps = [
            tr(
                "Cliquez sur « Déployer sur Vercel » et connectez-vous avec GitHub.",
                "Click “Deploy to Vercel” and sign in with GitHub.",
            ),
            tr(
                "Acceptez la base de données Neon proposée (gratuite), puis « Deploy ».",
                "Accept the Neon database it offers (free), then “Deploy”.",
            ),
            tr(
                "Dans le projet, Settings → Deployment Protection : désactivez « Vercel Authentication », sinon l’app ne peut pas joindre le serveur.",
                "In the project, Settings → Deployment Protection: turn “Vercel Authentication” off, or the app can’t reach the server.",
            ),
            tr(
                "Copiez l’adresse de production (Settings → Domains, en .vercel.app), revenez ici et créez votre compte tout de suite.",
                "Copy the production address (Settings → Domains, ending in .vercel.app), come back and create your account right away.",
            ),
        ];
        ui::card(ui, |ui| {
            for (i, step) in steps.iter().enumerate() {
                ui.horizontal_wrapped(|ui| {
                    ui.label(
                        RichText::new(format!("{}", i + 1))
                            .family(theme::medium())
                            .color(pal().accent),
                    );
                    ui.label(*step);
                });
                ui.add_space(6.0);
            }
        });
        ui.add_space(16.0);
        if theme::primary_button(ui, tr("Déployer sur Vercel", "Deploy to Vercel")).clicked() {
            ui.ctx().open_url(egui::OpenUrl::new_tab(DEPLOY_URL));
        }
        if theme::ghost_button(
            ui,
            tr("C’est déployé, continuer", "It’s deployed, continue"),
        )
        .clicked()
        {
            self.step = Step::Connect;
        }
    }

    fn connect(&mut self, ui: &mut egui::Ui) -> Option<Outcome> {
        let ctx = ui.ctx().clone();
        if let Some(result) = self.check.as_ref().and_then(Pending::poll) {
            self.check = None;
            match result {
                Ok(needs_setup) => {
                    self.mode = if needs_setup {
                        Mode::Setup
                    } else {
                        Mode::Login
                    }
                }
                Err(e) => self.error = Some(e.message()),
            }
        }
        if let Some(outcome) = self.signed_in() {
            return Some(outcome);
        }

        ui.label(theme::title(tr(
            "Connexion au serveur",
            "Connect to the server",
        )));
        ui.add_space(12.0);
        let before = self.address.clone();
        let r = ui::field(
            ui,
            tr("Adresse du serveur", "Server address"),
            &mut self.address,
            "mon-serveur.vercel.app",
        );
        if self.address != before {
            self.mode = Mode::Address;
        }
        let busy = self.check.is_some() || self.submit.is_some();
        if self.mode == Mode::Address {
            ui.add_space(12.0);
            let go = theme::primary_button(ui, tr("Continuer", "Continue")).clicked()
                || (r.lost_focus() && ui.input(|i| i.key_pressed(egui::Key::Enter)));
            if go && !busy && !self.address.trim().is_empty() {
                self.error = None;
                let client = Client::new(&self.address, None);
                self.check = Some(api::spawn(&ctx, move || client.check()));
            }
        } else {
            ui.add_space(16.0);
            let setup = self.mode == Mode::Setup;
            ui.label(
                RichText::new(if setup {
                    tr("Créez votre compte", "Create your account")
                } else {
                    tr("Connectez-vous", "Sign in")
                })
                .family(theme::display())
                .size(19.0)
                .color(pal().text),
            );
            if setup {
                ui.label(theme::muted(tr(
                    "Ce serveur est neuf : ce compte en sera le propriétaire.",
                    "This server is new: this account will own it.",
                )));
                ui::field(ui, tr("Prénom", "First name"), &mut self.name, "");
            }
            ui::field(ui, tr("E-mail", "Email"), &mut self.email, "");
            let pw = ui::password(ui, tr("Mot de passe", "Password"), &mut self.password);
            if setup {
                ui.label(theme::muted(tr(
                    "8 caractères minimum",
                    "At least 8 characters",
                )));
            }
            ui.add_space(12.0);
            let ready = !self.email.is_empty()
                && if setup {
                    self.password.chars().count() >= 8 && !self.name.trim().is_empty()
                } else {
                    !self.password.is_empty()
                };
            let label = if setup {
                tr("Créer mon compte", "Create my account")
            } else {
                tr("Se connecter", "Sign in")
            };
            let go = ui
                .add_enabled_ui(ready && !busy, |ui| theme::primary_button(ui, label))
                .inner
                .clicked()
                || (pw.lost_focus() && ui.input(|i| i.key_pressed(egui::Key::Enter)) && ready);
            if go && !busy {
                self.error = None;
                let client = Client::new(&self.address, None);
                let body = if setup {
                    json!({ "name": self.name.trim(), "email": self.email.trim(), "password": self.password })
                } else {
                    json!({ "email": self.email.trim(), "password": self.password })
                };
                let path = if setup {
                    "/api/setup"
                } else {
                    "/api/auth/login"
                };
                self.submit = Some(api::spawn(&ctx, move || client.post(path, &body)));
            }
        }
        if busy {
            ui.spinner();
        }
        ui::error(ui, &self.error);
        None
    }

    /// The session asked for by `connect` or `join`, once it arrives.
    fn signed_in(&mut self) -> Option<Outcome> {
        let result = self.submit.as_ref().and_then(Pending::poll)?;
        self.submit = None;
        match result {
            Ok(session) => Some(Outcome::SignedIn(
                api::normalize_server(&self.address),
                session,
            )),
            Err(e) => {
                self.error = Some(e.message());
                None
            }
        }
    }

    fn self_host(&mut self, ui: &mut egui::Ui) {
        ui.label(theme::title(tr("Votre propre serveur", "Your own server")));
        ui.label(tr(
            "Gratuit sur votre compte Vercel. Vos données restent chez vous, sans code d’invitation.",
            "Free on your Vercel account. Your data stays yours, no invite code needed.",
        ));
        ui.add_space(16.0);
        if theme::primary_button(ui, tr("Installer mon serveur", "Install my server")).clicked() {
            self.step = Step::Install;
        }
        ui.label(
            theme::muted(tr("Gratuit, environ 3 minutes", "Free, about 3 minutes")).size(12.5),
        );
        ui.add_space(8.0);
        if theme::ghost_button(ui, tr("J’ai déjà un serveur", "I already have a server")).clicked()
        {
            self.step = Step::Connect;
        }
        if theme::ghost_button(ui, tr("← Retour", "← Back")).clicked() {
            self.step = Step::Welcome;
        }
    }

    /// Joining the shared server: an invite code, then the account; or signing in.
    fn join(&mut self, ui: &mut egui::Ui) -> Option<Outcome> {
        let ctx = ui.ctx().clone();
        ui.label(theme::title(tr("Rejoindre almaex", "Join almaex")));
        let Some(server) = api::global_server() else {
            ui.label(tr(
                "Le serveur almaex n’est pas encore ouvert. Hébergez le vôtre en attendant.",
                "The almaex server isn’t open yet. Host your own in the meantime.",
            ));
            ui.add_space(12.0);
            if theme::primary_button(ui, tr("Héberger moi-même", "Host it myself")).clicked() {
                self.step = Step::SelfHost;
            }
            return None;
        };
        if let Some(result) = self.code_check.as_ref().and_then(Pending::poll) {
            self.code_check = None;
            match result {
                Ok(_) => self.join = Join::Register,
                Err(e) => self.error = Some(e.message()),
            }
        }
        if let Some(outcome) = self.signed_in() {
            return Some(outcome);
        }
        let busy = self.code_check.is_some() || self.submit.is_some();
        ui.add_space(12.0);
        if self.join == Join::Code {
            ui.label(theme::muted(tr(
                "Saisissez le code d’invitation qu’on vous a donné. Il est valable une heure.",
                "Enter the invite code you were given. It is valid for one hour.",
            )));
            let r = ui::field(
                ui,
                tr("Code d’invitation", "Invite code"),
                &mut self.code,
                "K7QXM-3RTPW",
            );
            ui.add_space(12.0);
            let go = theme::primary_button(ui, tr("Continuer", "Continue")).clicked()
                || (r.lost_focus() && ui.input(|i| i.key_pressed(egui::Key::Enter)));
            if go && !busy && !self.code.trim().is_empty() {
                self.error = None;
                let client = Client::new(&server, None);
                let body = json!({ "code": self.code.trim() });
                self.code_check = Some(api::spawn(&ctx, move || {
                    client.post("/api/invites/check", &body)
                }));
            }
        } else {
            let register = self.join == Join::Register;
            ui.label(
                RichText::new(if register {
                    tr("Créez votre compte", "Create your account")
                } else {
                    tr("Connectez-vous", "Sign in")
                })
                .family(theme::display())
                .size(19.0)
                .color(pal().text),
            );
            if register {
                ui::field(ui, tr("Prénom", "First name"), &mut self.name, "");
            }
            ui::field(ui, tr("E-mail", "Email"), &mut self.email, "");
            let pw = ui::password(ui, tr("Mot de passe", "Password"), &mut self.password);
            if register {
                ui.label(theme::muted(tr(
                    "8 caractères minimum",
                    "At least 8 characters",
                )));
                ui.add_space(6.0);
                ui.label(theme::muted(tr(
                    "Vos notes et votre planning sont conservés sur le serveur almaex, géré par son administrateur. Il peut supprimer votre compte à votre demande.",
                    "Your notes and planning are kept on the almaex server, run by its administrator. They can delete your account if you ask.",
                )).size(12.0));
            }
            ui.add_space(12.0);
            let ready = !self.email.is_empty()
                && if register {
                    self.password.chars().count() >= 8 && !self.name.trim().is_empty()
                } else {
                    !self.password.is_empty()
                };
            let label = if register {
                tr("Créer mon compte", "Create my account")
            } else {
                tr("Se connecter", "Sign in")
            };
            let go = ui
                .add_enabled_ui(ready && !busy, |ui| theme::primary_button(ui, label))
                .inner
                .clicked()
                || (pw.lost_focus() && ui.input(|i| i.key_pressed(egui::Key::Enter)) && ready);
            if go && !busy {
                self.error = None;
                self.address = server.clone();
                let client = Client::new(&server, None);
                let (path, body) = if register {
                    (
                        "/api/auth/register",
                        json!({ "code": self.code.trim(), "name": self.name.trim(), "email": self.email.trim(), "password": self.password }),
                    )
                } else {
                    (
                        "/api/auth/login",
                        json!({ "email": self.email.trim(), "password": self.password }),
                    )
                };
                self.submit = Some(api::spawn(&ctx, move || client.post(path, &body)));
            }
        }
        if busy {
            ui.spinner();
        }
        ui::error(ui, &self.error);
        ui.add_space(8.0);
        let (switch, next) = if self.join == Join::Login {
            (
                tr("Je n’ai pas de compte", "I don’t have an account"),
                Join::Code,
            )
        } else {
            (
                tr("J’ai déjà un compte", "I already have an account"),
                Join::Login,
            )
        };
        if theme::ghost_button(ui, switch).clicked() && !busy {
            self.error = None;
            self.join = next;
        }
        if theme::ghost_button(ui, tr("← Retour", "← Back")).clicked() && !busy {
            self.error = None;
            self.step = Step::Welcome;
        }
        None
    }

    fn questions(&mut self, ui: &mut egui::Ui, client: Option<&Client>) -> Option<Outcome> {
        if let Some(result) = self.saving.as_ref().and_then(Pending::poll) {
            self.saving = None;
            match result {
                Ok(user) => return Some(Outcome::Profile(user)),
                Err(e) => self.error = Some(e.message()),
            }
        }
        ui.label(theme::title(tr(
            "Faisons connaissance",
            "Let’s get to know you",
        )));
        ui.label(theme::muted(tr(
            "Quelques questions pour préparer votre espace. Tout se modifie plus tard.",
            "A few questions to prepare your space. You can change everything later.",
        )));
        ui.add_space(16.0);
        ui.label(
            RichText::new(tr("Niveau d’études", "Level of study"))
                .family(theme::medium())
                .color(pal().text),
        );
        ui.horizontal_wrapped(|ui| {
            for (id, fr, en) in LEVELS {
                if ui::chip(ui, tr(fr, en), self.level == id).clicked() {
                    self.level = id.into();
                }
            }
        });
        ui.add_space(12.0);
        ui::field(
            ui,
            tr("Domaine", "Field"),
            &mut self.field,
            tr(
                "Médecine, droit, informatique…",
                "Medicine, law, computer science…",
            ),
        );
        ui.add_space(8.0);
        ui::field(
            ui,
            tr("Matières", "Subjects"),
            &mut self.subjects,
            tr(
                "Anatomie, Biochimie, Anglais",
                "Anatomy, Biochemistry, French",
            ),
        );
        ui.label(theme::muted(tr(
            "Séparées par des virgules. Chacune aura son dossier de notes.",
            "Separated by commas. Each gets its own notes folder.",
        )));
        ui.add_space(12.0);
        ui.label(
            RichText::new(tr("Vos objectifs", "Your goals"))
                .family(theme::medium())
                .color(pal().text),
        );
        ui.horizontal_wrapped(|ui| {
            for (id, fr, en) in GOALS {
                let on = self.goals.iter().any(|g| g == id);
                if ui::chip(ui, tr(fr, en), on).clicked() {
                    if on {
                        self.goals.retain(|g| g != id);
                    } else {
                        self.goals.push(id.into());
                    }
                }
            }
        });
        ui.add_space(20.0);
        ui::error(ui, &self.error);
        let busy = self.saving.is_some();
        let finish = ui
            .add_enabled_ui(!busy, |ui| {
                theme::primary_button(
                    ui,
                    if self.first {
                        tr("Terminer", "Finish")
                    } else {
                        tr("Enregistrer", "Save")
                    },
                )
            })
            .inner
            .clicked();
        let skip = self.first
            && ui
                .add_enabled_ui(!busy, |ui| theme::ghost_button(ui, tr("Passer", "Skip")))
                .inner
                .clicked();
        if (finish || skip)
            && let Some(client) = client
        {
            let profile = if skip {
                Profile {
                    level: "other".into(),
                    ..Default::default()
                }
            } else {
                let mut subjects: Vec<String> = Vec::new();
                for s in self
                    .subjects
                    .split([',', '\n'])
                    .map(|s| s.trim().chars().take(60).collect::<String>())
                {
                    if !s.is_empty() && !subjects.contains(&s) && subjects.len() < 20 {
                        subjects.push(s);
                    }
                }
                Profile {
                    level: self.level.clone(),
                    field: self.field.trim().into(),
                    subjects,
                    goals: self.goals.clone(),
                }
            };
            let client = client.clone();
            let first = self.first;
            let goal_names: Vec<String> = GOALS
                .iter()
                .filter(|(id, ..)| profile.goals.iter().any(|g| g == id))
                .map(|(_, fr, en)| tr(fr, en).to_owned())
                .collect();
            let welcome = welcome_note(&goal_names);
            let title = tr("Bienvenue dans almaex", "Welcome to almaex");
            self.saving = Some(api::spawn(ui.ctx(), move || {
                // Saved first, so a retry after a failed seeding can't create the folders twice.
                let user: User = client.patch("/api/me", &json!({ "profile": profile }))?;
                if first {
                    for name in &profile.subjects {
                        client
                            .post::<serde_json::Value>("/api/folders", &json!({ "name": name }))?;
                    }
                    client.post::<serde_json::Value>(
                        "/api/notes",
                        &json!({ "title": title, "blocks": rules::markdown_to_blocks(&welcome) }),
                    )?;
                }
                Ok::<User, ApiError>(user)
            }));
        }
        if busy {
            ui.spinner();
        }
        None
    }
}

/// The welcome note, in the interface language (the mobile app writes the same one).
fn welcome_note(goals: &[String]) -> String {
    let mut lines: Vec<String> = vec![
        tr("# Bienvenue 👋", "# Welcome 👋").into(),
        tr(
            "Chaque ligne est un bloc. Sur ordinateur, écrivez en Markdown : la mise en forme s’affiche au fil de la frappe.",
            "Each line is a block. On a computer, write in Markdown: the formatting shows as you type.",
        )
        .into(),
        tr("- `# ` titre, `## ` sous-titre", "- `# ` heading, `## ` subheading").into(),
        tr("- `- ` liste, `1. ` liste numérotée, `- [ ] ` case à cocher", "- `- ` list, `1. ` numbered list, `- [ ] ` checkbox").into(),
        tr("- `**gras**`, `*italique*`, `~~barré~~`", "- `**bold**`, `*italic*`, `~~strike~~`").into(),
    ];
    if !goals.is_empty() {
        lines.push(tr("## Vos objectifs", "## Your goals").into());
        lines.extend(goals.iter().map(|g| format!("- [ ] {g}")));
    }
    lines.join("\n")
}
