//! Asks before the app closes while Kestrel works.

use crate::commands::AppState;
use serde_json::json;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::mpsc;
use std::time::Duration;
use tauri::{AppHandle, Manager, Runtime};
use tauri_plugin_dialog::{DialogExt, MessageDialogButtons, MessageDialogKind};

static IS_CLOSING: AtomicBool = AtomicBool::new(false);

/// Ends the app, if the user still wants that when they know what stops. Returns at once.
pub fn close<R: Runtime>(app: &AppHandle<R>) {
    if IS_CLOSING.swap(true, Ordering::SeqCst) {
        return;
    }
    let app = app.clone();
    std::thread::spawn(move || {
        if !may_close(&app) {
            IS_CLOSING.store(false, Ordering::SeqCst);
            return;
        }
        let window = app.get_window("main");
        if let Some(window) = &window {
            let _ = window.hide();
        }
        // Messages that nobody has read yet go back to the page, which is still there to keep them.
        if let Some(state) = app.try_state::<AppState>() {
            state.0.shutdown();
        }
        std::thread::sleep(Duration::from_millis(900));
        app.exit(0);
    });
}

fn may_close<R: Runtime>(app: &AppHandle<R>) -> bool {
    let Some(state) = app.try_state::<AppState>() else {
        return true;
    };
    let environments = state.0.clone();
    let (sender, answer) = mpsc::channel();
    std::thread::spawn(move || sender.send(environments.answer("at_work", json!({}))));
    // Without an answer, something is going on.
    let work = answer.recv_timeout(Duration::from_secs(3));
    let count = |name: &str| match &work {
        Ok(Ok(work)) => work[name].as_u64().unwrap_or(0),
        _ => 0,
    };
    let (sessions, commands) = (count("sessions"), count("commands"));
    if sessions + commands == 0 && matches!(work, Ok(Ok(_))) {
        return true;
    }
    let mut dialog = app
        .dialog()
        .message(words(sessions, commands))
        .title("Close Kestrel?")
        .kind(MessageDialogKind::Warning)
        .buttons(MessageDialogButtons::OkCancelCustom(
            "Close".into(),
            "Keep working".into(),
        ));
    if let Some(window) = app.get_window("main") {
        let _ = window.unminimize();
        let _ = window.set_focus();
        dialog = dialog.parent(&window);
    }
    dialog.blocking_show()
}

fn words(sessions: u64, commands: u64) -> String {
    let count = |count: u64, name: &str| match count {
        0 => None,
        1 => Some(format!("1 {name}")),
        _ => Some(format!("{count} {name}s")),
    };
    let parts = [count(sessions, "session"), count(commands, "command")];
    let parts: Vec<_> = parts.into_iter().flatten().collect();
    let what = match parts.len() {
        0 => "Kestrel may still be working.".into(),
        _ => format!("Still running: {}.", parts.join(" and ")),
    };
    format!("{what} Closing stops that. Messages that you have not sent are kept.")
}

#[cfg(test)]
mod tests {
    use super::words;

    #[test]
    fn says_what_would_stop() {
        assert!(words(1, 0).starts_with("Still running: 1 session. "));
        assert!(words(2, 1).starts_with("Still running: 2 sessions and 1 command. "));
        assert!(words(0, 0).starts_with("Kestrel may still be working. "));
    }
}
