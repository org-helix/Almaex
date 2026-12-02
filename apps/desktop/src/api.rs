//! The server's API. Every call runs on a worker thread so the window never waits for the
//! network; its result comes back through a channel and wakes the interface.

use crate::i18n::tr;
use serde::de::DeserializeOwned;
use serde_json::Value;
use std::sync::mpsc::{Receiver, channel};
use std::time::Duration;

#[derive(Clone, Debug, PartialEq)]
pub enum ApiError {
    /// No answer: wrong address, no network, server down.
    Unreachable,
    /// The server answered, but not like a Helix Study server.
    NotHelix,
    Status(u16, String),
}

impl ApiError {
    /// The message to show, in the interface language.
    pub fn message(&self) -> String {
        match self {
            ApiError::Unreachable => tr(
                "Serveur injoignable. Vérifiez l’adresse et votre connexion.",
                "Can’t reach the server. Check the address and your connection.",
            )
            .into(),
            ApiError::NotHelix => tr(
                "Cette adresse ne répond pas comme un serveur Helix Study. Si c’est le vôtre, vérifiez que la protection Vercel (Deployment Protection) est désactivée.",
                "This address doesn’t answer like a Helix Study server. If it is yours, check that Vercel’s Deployment Protection is off.",
            )
            .into(),
            ApiError::Status(401, _) => tr("E-mail ou mot de passe incorrect.", "Wrong email or password.").into(),
            ApiError::Status(409, _) => tr(
                "Ce serveur a déjà un propriétaire. Connectez-vous.",
                "This server already has an owner. Sign in instead.",
            )
            .into(),
            ApiError::Status(429, _) => {
                tr("Trop d’essais. Réessayez dans 15 minutes.", "Too many attempts. Try again in 15 minutes.").into()
            }
            ApiError::Status(_, message) => message.clone(),
        }
    }
}

pub type Result<T> = std::result::Result<T, ApiError>;

/// A call in flight. `poll` gives its result once, when it has arrived.
pub struct Pending<T>(Receiver<Result<T>>);

impl<T> Pending<T> {
    pub fn poll(&self) -> Option<Result<T>> {
        self.0.try_recv().ok()
    }
}

/// Runs `work` on a worker thread and repaints the window when it is done.
pub fn spawn<T: Send + 'static>(
    ctx: &eframe::egui::Context,
    work: impl FnOnce() -> Result<T> + Send + 'static,
) -> Pending<T> {
    let (tx, rx) = channel();
    let ctx = ctx.clone();
    std::thread::spawn(move || {
        let _ = tx.send(work());
        ctx.request_repaint();
    });
    Pending(rx)
}

#[derive(Clone)]
pub struct Client {
    pub server: String,
    pub token: Option<String>,
    agent: ureq::Agent,
}

#[derive(Clone, Copy)]
pub enum Method {
    Get,
    Post,
    Patch,
    Delete,
}

impl Client {
    pub fn new(server: &str, token: Option<String>) -> Self {
        let agent = ureq::Agent::config_builder()
            // Error statuses carry the server's message in their body: read them ourselves.
            .http_status_as_error(false)
            .timeout_global(Some(Duration::from_secs(25)))
            .build()
            .into();
        Client {
            server: normalize_server(server),
            token,
            agent,
        }
    }

    pub fn call<T: DeserializeOwned>(
        &self,
        method: Method,
        path: &str,
        body: Option<&Value>,
    ) -> Result<T> {
        let url = format!("{}{}", self.server, path);
        let auth = self.token.as_ref().map(|t| format!("Bearer {t}"));
        let response = match (method, body) {
            (Method::Get, _) => with_auth(self.agent.get(&url), &auth).call(),
            (Method::Delete, _) => with_auth(self.agent.delete(&url), &auth).call(),
            (Method::Post, b) => with_auth(self.agent.post(&url), &auth)
                .send_json(b.unwrap_or(&Value::Object(Default::default()))),
            (Method::Patch, b) => with_auth(self.agent.patch(&url), &auth)
                .send_json(b.unwrap_or(&Value::Object(Default::default()))),
        };
        let mut response = response.map_err(|_| ApiError::Unreachable)?;
        let status = response.status().as_u16();
        let text = response
            .body_mut()
            .read_to_string()
            .map_err(|_| ApiError::Unreachable)?;
        if !(200..300).contains(&status) {
            let message = serde_json::from_str::<Value>(&text)
                .ok()
                .and_then(|v| v.get("error")?.as_str().map(str::to_owned))
                .unwrap_or_else(|| format!("HTTP {status}"));
            return Err(ApiError::Status(status, message));
        }
        serde_json::from_str(&text).map_err(|_| ApiError::NotHelix)
    }

    pub fn get<T: DeserializeOwned>(&self, path: &str) -> Result<T> {
        self.call(Method::Get, path, None)
    }
    pub fn post<T: DeserializeOwned>(&self, path: &str, body: &Value) -> Result<T> {
        self.call(Method::Post, path, Some(body))
    }
    pub fn patch<T: DeserializeOwned>(&self, path: &str, body: &Value) -> Result<T> {
        self.call(Method::Patch, path, Some(body))
    }
    pub fn delete(&self, path: &str) -> Result<Value> {
        self.call(Method::Delete, path, None)
    }

    /// Checks that the address is a Helix Study server; true when it still needs its owner.
    pub fn check(&self) -> Result<bool> {
        let health: crate::model::Health = self.get("/api/health")?;
        if health.app != "helix-study" {
            return Err(ApiError::NotHelix);
        }
        Ok(health.needs_setup)
    }
}

fn with_auth<B>(req: ureq::RequestBuilder<B>, auth: &Option<String>) -> ureq::RequestBuilder<B> {
    match auth {
        Some(a) => req.header("authorization", a),
        None => req,
    }
}

/// `mon-serveur.vercel.app/` → `https://mon-serveur.vercel.app` (like the mobile app).
pub fn normalize_server(input: &str) -> String {
    let s = input.trim().trim_end_matches('/');
    if s.starts_with("http://") || s.starts_with("https://") {
        s.to_owned()
    } else {
        format!("https://{s}")
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn normalizes_addresses() {
        assert_eq!(
            normalize_server(" almae-tau.vercel.app/ "),
            "https://almae-tau.vercel.app"
        );
        assert_eq!(
            normalize_server("http://localhost:3000"),
            "http://localhost:3000"
        );
    }
}
