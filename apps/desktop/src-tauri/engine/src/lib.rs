//! What Kestrel Desktop does behind its window.
//!
//! It knows nothing of the window, so that it can also run where there is none: in the Linux of a
//! Windows computer, see [`environments`].

pub mod backend;
pub mod calls;
pub mod environment;
pub mod environments;
pub mod helper;
mod link;
pub mod notices;
pub mod places;
pub mod terminal;
pub mod wsl;

pub use kestrel::credentials::let_system_ask;
use serde::Serialize;
use serde_json::Value;

/// Where events go: to the window, or to whoever passes them on to it.
pub trait Outlet: Send + Sync {
    fn emit(&self, event: &str, payload: Value);
}

fn show(outlet: &dyn Outlet, event: &str, payload: impl Serialize) {
    if let Ok(payload) = serde_json::to_value(payload) {
        outlet.emit(event, payload);
    }
}
