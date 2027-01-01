//! Passes the commands of the interface on to the engine.
//!
//! None of them runs on the thread of the window: some wait for Git, for an MCP server or for the
//! system's credential store, and the window would stand still meanwhile.

use anyhow::{Context, Result};
use kestrel_desktop_engine::environments::Environments;
use serde_json::{json, Value};
use std::panic::{catch_unwind, AssertUnwindSafe};
use std::sync::Arc;
use tauri::ipc::{Invoke, InvokeBody};
use tauri::{AppHandle, Manager, Runtime};
use tauri_plugin_opener::OpenerExt;

pub struct AppState(pub Arc<Environments>);

pub fn answer<R: Runtime>(invoke: Invoke<R>) -> bool {
    let Invoke {
        message, resolver, ..
    } = invoke;
    let InvokeBody::Json(params) = message.payload().clone() else {
        resolver.reject("Commands are JSON.");
        return true;
    };
    let app = message.webview_ref().app_handle().clone();
    let command = message.command().to_string();
    tauri::async_runtime::spawn_blocking(move || {
        let work = AssertUnwindSafe(|| carry_out(&app, &command, params));
        match catch_unwind(work) {
            Ok(Ok(result)) => resolver.resolve(result),
            Ok(Err(e)) => resolver.reject(format!("{e:#}")),
            Err(_) => resolver.reject("Kestrel ran into a mistake of its own"),
        }
    });
    true
}

fn carry_out<R: Runtime>(app: &AppHandle<R>, command: &str, params: Value) -> Result<Value> {
    let environments = app.state::<AppState>().0.clone();
    match command {
        // The user chose where in a dialog of this computer.
        "export_session" => {
            let file = params["path"].as_str().context("there is no file")?;
            let session = json!({ "sessionId": params["sessionId"] });
            let text = environments.answer("session_text", session)?;
            std::fs::write(file, text.as_str().unwrap_or_default())
                .with_context(|| format!("{file} cannot be written"))?;
            Ok(Value::Null)
        }
        // In the Finder, or whatever shows files here.
        "show_in_folder" => {
            let place = environments.answer("shown_place", params)?;
            let place = place.as_str().unwrap_or_default();
            app.opener().reveal_item_in_dir(place)?;
            Ok(Value::Null)
        }
        _ => environments.answer(command, params),
    }
}
