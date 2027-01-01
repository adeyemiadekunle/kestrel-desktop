pub mod commands;
pub mod pages;

use commands::AppState;
use kestrel_desktop_engine::backend::BackendOptions;
use kestrel_desktop_engine::environments::Environments;
use kestrel_desktop_engine::helper::EVENT_OPEN_PAGE;
use kestrel_desktop_engine::wsl::Wsl;
use kestrel_desktop_engine::Outlet;
use serde_json::Value;
use std::sync::Arc;
use tauri::ipc::Invoke;
use tauri::path::BaseDirectory;
use tauri::{App, AppHandle, Emitter, Manager, RunEvent, Wry};
use tauri_plugin_opener::OpenerExt;

struct Window(AppHandle);

impl Outlet for Window {
    fn emit(&self, event: &str, payload: Value) {
        if event == EVENT_OPEN_PAGE {
            if let Some(page) = payload.as_str() {
                let _ = self.0.opener().open_url(page, None::<&str>);
            }
            return;
        }
        let _ = self.0.emit(event, payload);
    }
}

/// Only Windows has Linux systems beside itself.
fn wsl(app: &App) -> Option<Wsl> {
    if !cfg!(windows) {
        return None;
    }
    let helper = app
        .path()
        .resolve("kestrel-helper", BaseDirectory::Resource);
    Some(Wsl::new("wsl.exe", helper.unwrap_or_default()))
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    // There is a window, so the user can answer when macOS asks for a saved key.
    kestrel_desktop_engine::let_system_ask();
    let of_pages: Box<dyn Fn(Invoke<Wry>) -> bool + Send + Sync> =
        Box::new(tauri::generate_handler![
            pages::open_page,
            pages::place_page,
            pages::steer_page,
            pages::page_address,
            pages::close_page,
            pages::close_pages,
        ]);
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_process::init())
        .plugin(tauri_plugin_updater::Builder::new().build())
        .setup(|app| {
            let window = Arc::new(Window(app.handle().clone()));
            let environments = Environments::new(window, BackendOptions::default(), wsl(app));
            app.manage(AppState(Arc::new(environments)));
            Ok(())
        })
        .invoke_handler(pages::only_for_the_app(move |invoke| {
            if pages::COMMANDS.contains(&invoke.message.command()) {
                return of_pages(invoke);
            }
            commands::answer(invoke)
        }))
        .build(tauri::generate_context!())
        .expect("Kestrel Desktop could not be started")
        // However the app ends: its window, its menu, or the computer shutting down.
        .run(|app, event| {
            if let RunEvent::Exit = event {
                if let Some(state) = app.try_state::<AppState>() {
                    state.0.shutdown();
                }
            }
        });
}
