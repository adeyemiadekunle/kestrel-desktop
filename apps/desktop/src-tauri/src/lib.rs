pub mod closing;
pub mod commands;
pub mod pages;

use commands::AppState;
use kestrel_desktop_engine::backend::BackendOptions;
use kestrel_desktop_engine::environments::Environments;
use kestrel_desktop_engine::helper::EVENT_OPEN_PAGE;
use kestrel_desktop_engine::notices::{Notice, Notices};
use kestrel_desktop_engine::wsl::Wsl;
use kestrel_desktop_engine::Outlet;
use serde_json::Value;
use std::sync::Arc;
use tauri::ipc::Invoke;
use tauri::path::BaseDirectory;
use tauri::{App, AppHandle, Emitter, Manager, RunEvent, WindowEvent, Wry};
use tauri_plugin_opener::OpenerExt;

struct Window {
    app: AppHandle,
    notices: Notices,
}

impl Outlet for Window {
    fn emit(&self, event: &str, payload: Value) {
        if event == EVENT_OPEN_PAGE {
            if let Some(page) = payload.as_str() {
                let _ = self.app.opener().open_url(page, None::<&str>);
            }
            return;
        }
        let notice = self.notices.hear(event, &payload);
        let _ = self.app.emit(event, payload);
        if let Some(notice) = notice {
            let app = self.app.clone();
            // The thread of the window answers whether it is in front, and can be busy.
            std::thread::spawn(move || tell(&app, &notice));
        }
    }
}

/// Shows a notification of the system, unless the user is looking at the app.
fn tell(app: &AppHandle, notice: &Notice) {
    let window = app.get_window("main");
    if window.is_some_and(|window| window.is_focused().unwrap_or(false)) {
        return;
    }
    let mut notification = notify_rust::Notification::new();
    notification.summary(notice.title).body(&notice.project);
    show(app, notification);
}

/// A click brings the app to the front, which macOS does by itself.
#[cfg(target_os = "macos")]
fn show(app: &AppHandle, notification: notify_rust::Notification) {
    // An app that is not built yet has no name of its own there.
    let name = match tauri::is_dev() {
        true => "com.apple.Terminal",
        false => &app.config().identifier,
    };
    // Fails if it is set already.
    let _ = notify_rust::set_application(name);
    let _ = notification.show();
}

#[cfg(not(target_os = "macos"))]
fn show(app: &AppHandle, mut notification: notify_rust::Notification) {
    // Windows shows nothing for a name that no installed app has.
    #[cfg(windows)]
    if !tauri::is_dev() {
        notification.app_id(&app.config().identifier);
    }
    // Linux tells of a click only if there is an action for it.
    #[cfg(not(windows))]
    notification.auto_icon().action("default", "Open");
    let Ok(shown) = notification.show() else {
        return;
    };
    let _ = shown.wait_for_response(|response: &notify_rust::NotificationResponse| {
        if let notify_rust::NotificationResponse::Default = response {
            if let Some(window) = app.get_window("main") {
                let _ = window.unminimize();
                let _ = window.set_focus();
            }
        }
    });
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

#[cfg(target_os = "macos")]
const QUIT: &str = "quit";
#[cfg(target_os = "macos")]
const CLOSE: &str = "close";

/// The usual menu. Only Quit asks first if Kestrel works, and Close takes what is in front first.
#[cfg(target_os = "macos")]
fn menu(app: &AppHandle) -> tauri::Result<tauri::menu::Menu<Wry>> {
    use tauri::menu::{Menu, MenuItem};
    let menu = Menu::default(app)?;
    let name = &app.package_info().name;
    for part in menu.items()? {
        let Some(part) = part.as_submenu() else {
            continue;
        };
        let title = part.text()?;
        let (id, text, keys) = match title.as_str() {
            "File" | "Window" => (CLOSE, "Close".to_string(), "Cmd+W"),
            title if title == name => (QUIT, format!("Quit {name}"), "Cmd+Q"),
            _ => continue,
        };
        // It is the last one in each of them.
        let last = part.items()?.len() - 1;
        part.remove_at(last)?;
        if title == "Window" {
            // One with the same keys is enough, and the line above it goes too.
            part.remove_at(last - 1)?;
            continue;
        }
        part.append(&MenuItem::with_id(app, id, text, true, Some(keys))?)?;
    }
    Ok(menu)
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
    let builder = tauri::Builder::default();
    #[cfg(target_os = "macos")]
    let builder = builder.menu(menu).on_menu_event(|app, event| {
        if event.id() == QUIT {
            closing::close(app);
        } else if event.id() == CLOSE {
            let _ = app.emit("kestrel://close", ());
        }
    });
    builder
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_process::init())
        .plugin(tauri_plugin_updater::Builder::new().build())
        .setup(|app| {
            let window = Arc::new(Window {
                app: app.handle().clone(),
                notices: Notices::default(),
            });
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
        .run(|app, event| match event {
            RunEvent::WindowEvent {
                event: WindowEvent::CloseRequested { api, .. },
                ..
            } => {
                api.prevent_close();
                closing::close(app);
            }
            // However the app ends: its window, its menu, or the computer shutting down.
            RunEvent::Exit => {
                if let Some(state) = app.try_state::<AppState>() {
                    state.0.shutdown();
                }
            }
            _ => {}
        });
}
