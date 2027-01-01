//! The app has no console, so Windows opens a terminal window for each program that it starts
//! without saying otherwise. This is alone in its file, as it takes the console from all tests.
#![cfg(windows)]

use kestrel_desktop_engine::backend::BackendOptions;
use kestrel_desktop_engine::calls::Engine;
use kestrel_desktop_engine::Outlet;
use serde_json::{json, Value};
use std::process::Command;
use std::sync::{mpsc, Arc, Mutex};
use std::time::Duration;

mod model;
use model::*;

struct Window(Mutex<mpsc::Sender<(String, Value)>>);

impl Outlet for Window {
    fn emit(&self, event: &str, payload: Value) {
        let _ = self.0.lock().unwrap().send((event.into(), payload));
    }
}

#[link(name = "kernel32")]
extern "system" {
    fn FreeConsole() -> i32;
}

/// Writes the number of the window that its console has, which is 0 if there is none.
const PROBE: &str = r#"
Add-Type -Namespace Probe -Name Console -MemberDefinition '[DllImport("kernel32.dll")] public static extern IntPtr GetConsoleWindow();'
Set-Content -Path $args[0] -Value ([Probe.Console]::GetConsoleWindow().ToInt64())
"#;

#[test]
fn a_command_opens_no_terminal_window() {
    // As the installed app is.
    // SAFETY: a plain call. The output of the test goes to a file or pipe, or is lost.
    unsafe { FreeConsole() };

    let home = tempfile::tempdir().unwrap();
    std::env::set_var("KESTREL_CREDENTIAL_STORE", "file");
    let project = tempfile::tempdir().unwrap();
    std::fs::write(project.path().join("probe.ps1"), PROBE).unwrap();
    let window_of = |file: &str| {
        let text = std::fs::read_to_string(project.path().join(file));
        let text = text.unwrap_or_else(|e| panic!("{file}: {e}"));
        text.trim_start_matches('\u{feff}')
            .trim()
            .parse::<i64>()
            .unwrap()
    };
    let arguments = "-NoProfile -ExecutionPolicy Bypass -File probe.ps1";

    // Without care it does have a window, or this test would show nothing.
    let status = Command::new("powershell.exe")
        .args(arguments.split(' '))
        .arg("careless.txt")
        .current_dir(project.path())
        .status();
    assert!(status.unwrap().success());
    assert_ne!(window_of("careless.txt"), 0);

    let command = format!("powershell.exe {arguments} agent.txt");
    let asks = json!({ "command": command });
    let model = move |request: &Value| match last_message(request)["role"].as_str() {
        Some("tool") => say("done"),
        _ => call("bash", asks.clone()),
    };
    let url = serve(Arc::new(model), Arc::default());
    let settings = home.path().join("kestrel.toml");
    let text = format!(
        "default_model = \"first\"\ndefault_mode = \"interactive\"\n[profiles.first]\nprovider = \"openai\"\nmodel = \"m\"\n\
         base_url = \"{url}\"\napi_key = \"made-up\"\n"
    );
    std::fs::write(&settings, text).unwrap();
    let options = BackendOptions {
        config_path: Some(settings),
        trust_store: Some(home.path().join("trusted.json")),
    };
    let (sender, events) = mpsc::channel();
    let engine = Engine::new(Arc::new(Window(Mutex::new(sender))), options);
    let ask = |method: &str, params: Value| {
        let answer = engine.answer(method, params);
        answer.unwrap_or_else(|e| panic!("{method}: {e:#}"))
    };
    let wait = |wanted: &str| loop {
        let next = events.recv_timeout(Duration::from_secs(60));
        let (event, value) = next.unwrap_or_else(|e| panic!("{wanted}: {e}"));
        if event == wanted {
            return value;
        }
    };

    // What Kestrel runs for the model.
    let folder = project.path().display().to_string();
    let made = ask("create_session", json!({ "workspace": folder }));
    let id = &made["snapshot"]["sessionId"];
    let message = json!({ "sessionId": id, "text": "look", "images": [], "steer": false });
    ask("send_message", message);
    let request = &wait("kestrel://approval-request")["requestId"];
    let allow = json!({ "requestId": request, "choice": "allow_once", "note": null });
    assert_eq!(ask("answer_approval", allow), true);
    while wait("kestrel://session-changed")["running"] != false {}
    assert_eq!(window_of("agent.txt"), 0);

    // What the user runs in the panel.
    let command = format!("powershell.exe {arguments} panel.txt");
    let run = json!({ "terminalId": "t", "workspace": folder, "command": command });
    ask("terminal_run", run);
    assert_eq!(wait("kestrel://terminal-exit")["exitCode"], 0);
    assert_eq!(window_of("panel.txt"), 0);
    engine.shutdown();
}
