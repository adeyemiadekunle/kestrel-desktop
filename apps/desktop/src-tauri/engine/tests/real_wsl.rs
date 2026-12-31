//! The same with the real `wsl.exe`. It needs a Linux named `KestrelTest` and a built helper, so it
//! only runs when it is asked for: see the job `wsl` in `.github/workflows/ci.yml`.
#![cfg(windows)]

use kestrel_desktop_engine::backend::BackendOptions;
use kestrel_desktop_engine::environments::Environments;
use kestrel_desktop_engine::wsl::Wsl;
use kestrel_desktop_engine::Outlet;
use serde_json::{json, Value};
use std::path::Path;
use std::sync::{mpsc, Arc, Mutex};
use std::time::Duration;

const DISTRO: &str = "KestrelTest";

struct Window(Mutex<mpsc::Sender<(String, Value)>>);

impl Outlet for Window {
    fn emit(&self, event: &str, payload: Value) {
        let _ = self.0.lock().unwrap().send((event.into(), payload));
    }
}

#[test]
#[ignore = "needs a Linux in WSL"]
fn a_project_in_a_real_linux() {
    let helper = std::env::var_os("KESTREL_TEST_HELPER").expect("the path of the helper");
    let (sender, events) = mpsc::channel();
    let window = Arc::new(Window(Mutex::new(sender)));
    let wsl = Wsl::new("wsl.exe", helper.into());
    let environments = Environments::new(window, BackendOptions::default(), Some(wsl));
    let ask = |method: &str, params: Value| {
        let answer = environments.answer(method, params);
        answer.unwrap_or_else(|e| panic!("{method}: {e:#}"))
    };
    let run = |project: &Value, command: &str| {
        let run = json!({ "terminalId": "t", "workspace": project, "command": command });
        let run = ask("terminal_run", run)["runId"].take();
        let mut text = String::new();
        loop {
            let (event, value) = events.recv_timeout(Duration::from_secs(60)).unwrap();
            match event.as_str() {
                "kestrel://terminal-output" => text += value["text"].as_str().unwrap(),
                "kestrel://terminal-exit" if value["runId"] == run => return (text, value),
                _ => {}
            }
        }
    };

    let list = ask("environments", json!({}));
    let list = list["distros"].as_array().unwrap();
    assert!(list.iter().any(|name| name == DISTRO), "{list:?}");
    let home = ask("environment_home", json!({ "distro": DISTRO }));
    assert_eq!(home, format!(r"\\wsl.localhost\{DISTRO}\root"));

    // What the folder dialog of Windows would find there.
    let made = run(
        &home,
        "mkdir -p 'my project' && echo 'é €' > 'my project/a.txt'",
    );
    assert_eq!(made.1["exitCode"], 0, "{made:?}");
    let project = json!(format!(r"{}\my project", home.as_str().unwrap()));
    let file = Path::new(project.as_str().unwrap()).join("a.txt");
    assert_eq!(std::fs::read_to_string(file).unwrap(), "é €\n");

    let summary = ask("open_workspace", json!({ "path": project }));
    assert_eq!(summary["path"], project);
    let session = ask("create_session", json!({ "workspace": project }))["snapshot"].take();
    assert_eq!(session["workspace"], project);
    let read = ask(
        "read_file",
        json!({ "workspace": project, "file": "a.txt" }),
    );
    assert_eq!(read["text"], "é €\n");
    let (text, exit) = run(&project, "pwd; uname -s");
    assert_eq!(text, "/root/my project\nLinux\n");
    assert_eq!(exit["cwd"], project);

    // Signing in opens a page, which has to come up on Windows.
    let open = json!({
        "terminalId": "t", "workspace": project, "command": "xdg-open 'https://example.com/a?b=c&d'",
    });
    ask("terminal_run", open);
    // It can come before the command is over, so everything is looked at.
    let (mut page, mut exit) = (None, None);
    while page.is_none() || exit.is_none() {
        let next = events.recv_timeout(Duration::from_secs(30));
        let (event, value) = next.unwrap_or_else(|_| panic!("page {page:?}, exit {exit:?}"));
        match event.as_str() {
            "kestrel://open-page" => page = Some(value),
            "kestrel://terminal-exit" => exit = Some(value["exitCode"].clone()),
            _ => {}
        }
    }
    assert_eq!(page.unwrap(), "https://example.com/a?b=c&d");
    assert_eq!(exit.unwrap(), 0);

    let drive = std::env::temp_dir().join("kestrel wsl test");
    std::fs::create_dir_all(&drive).unwrap();
    std::fs::write(drive.join("b.txt"), "from Windows").unwrap();
    let place = json!({ "path": drive, "distro": DISTRO });
    let place = ask("place_in_environment", place);
    let read = ask("read_file", json!({ "workspace": place, "file": "b.txt" }));
    assert_eq!(read["text"], "from Windows");
    std::fs::remove_dir_all(drive).unwrap();

    environments.shutdown();
    let error = environments.answer("open_workspace", json!({ "path": r"\\wsl$\Nowhere\x" }));
    let error = format!("{:#}", error.unwrap_err());
    assert!(error.contains("does not start in Nowhere"), "{error}");
    println!("{error}");
}
