//! Projects in a Linux beside Windows. A script stands in for `wsl.exe`, and the helper is real.
#![cfg(unix)]

mod model;

use kestrel_desktop_engine::backend::BackendOptions;
use kestrel_desktop_engine::environments::Environments;
use kestrel_desktop_engine::places::seen_from_windows;
use kestrel_desktop_engine::wsl::Wsl;
use kestrel_desktop_engine::Outlet;
use model::*;
use serde_json::{json, Value};
use std::os::unix::fs::PermissionsExt;
use std::path::{Path, PathBuf};
use std::sync::{mpsc, Arc, Mutex, OnceLock};
use std::time::{Duration, Instant};

const LONG: Duration = Duration::from_secs(40);
/// Numbers above this belong to a helper.
const FIRST: u64 = 1 << 40;

struct Window(Mutex<mpsc::Sender<(String, Value)>>);

impl Outlet for Window {
    fn emit(&self, event: &str, payload: Value) {
        let event = event.trim_start_matches("kestrel://").to_string();
        let _ = self.0.lock().unwrap().send((event, payload));
    }
}

struct Computer {
    environments: Arc<Environments>,
    events: mpsc::Receiver<(String, Value)>,
    folder: tempfile::TempDir,
}

fn write_program(path: &Path, text: &str) {
    std::fs::write(path, text).unwrap();
    std::fs::set_permissions(path, std::fs::Permissions::from_mode(0o755)).unwrap();
}

/// Keeps the tests away from the settings and keys of whoever runs them.
fn use_empty_home() {
    static HOME: OnceLock<tempfile::TempDir> = OnceLock::new();
    HOME.get_or_init(|| {
        let home = tempfile::tempdir().unwrap();
        for name in ["XDG_CONFIG_HOME", "XDG_DATA_HOME", "XDG_CACHE_HOME"] {
            std::env::remove_var(name);
        }
        for name in ["OPENAI_API_KEY", "KESTREL_MODEL", "KESTREL_API_KEY"] {
            std::env::remove_var(name);
        }
        std::env::set_var("HOME", home.path());
        std::env::set_var("KESTREL_CREDENTIAL_STORE", "file");
        home
    });
}

/// A Windows with `Ubuntu` and `Debian`, whose files are in folders of their own.
fn computer(model: impl Fn(&Value) -> Value + Send + Sync + 'static) -> Computer {
    use_empty_home();
    let folder = tempfile::tempdir().unwrap();
    let root = folder.path();
    let url = serve(Arc::new(model), Arc::default());
    let settings = format!(
        "default_model = \"first\"\ndefault_mode = \"interactive\"\n[profiles.first]\nprovider = \"openai\"\nmodel = \"m\"\n\
         base_url = \"{url}\"\napi_key = \"made-up\"\n"
    );
    for distro in ["Ubuntu", "Debian"] {
        let home = root.join(distro);
        std::fs::create_dir_all(home.join(".config/kestrel")).unwrap();
        std::fs::create_dir_all(home.join("bin")).unwrap();
        std::fs::create_dir_all(home.join("project")).unwrap();
        std::fs::create_dir_all(home.join("tmp")).unwrap();
        std::fs::write(home.join(".config/kestrel/kestrel.toml"), &settings).unwrap();
        // Where the drives are is for each Linux to say.
        write_program(
            &home.join("bin/wslpath"),
            "#!/bin/sh\ncase $2 in C:/*) echo \"$HOME/c/${2#C:/}\";; *) exit 1;; esac\n",
        );
    }
    write_program(
        &root.join("wsl.exe"),
        &format!(
            "#!/bin/sh\nroot='{}'\necho \"$*\" | head -c 200 >> $root/calls\n\
             if [ \"$1\" = --list ]; then printf 'Ubuntu\\ndocker-desktop\\nDebian\\n'; exit; fi\n\
             [ \"$1\" = -d ] && [ \"$3\" = --exec ] && [ -d \"$root/$2\" ] || \
             {{ echo 'There is no distribution with the supplied name.'; exit 255; }}\n\
             export HOME=\"$root/$2\" SHELL=/bin/sh TERM=xterm TMPDIR=\"$root/$2/tmp\" PATH=\"$root/$2/bin:$PATH\"\n\
             shift 3\nexec \"$@\"\n",
            root.display()
        ),
    );
    let helper = PathBuf::from(env!("CARGO_BIN_EXE_kestrel-helper"));
    let (sender, events) = mpsc::channel();
    let window = Arc::new(Window(Mutex::new(sender)));
    let own = root.join("own.toml");
    std::fs::write(&own, &settings).unwrap();
    let options = BackendOptions {
        config_path: Some(own),
        trust_store: Some(root.join("trusted.json")),
    };
    let wsl = Wsl::new(root.join("wsl.exe"), helper);
    Computer {
        environments: Arc::new(Environments::new(window, options, Some(wsl))),
        events,
        folder,
    }
}

impl Computer {
    fn ask(&self, method: &str, params: Value) -> Value {
        let answer = self.environments.answer(method, params);
        answer.unwrap_or_else(|e| panic!("{method}: {e:#}"))
    }

    fn refuse(&self, method: &str, params: Value) -> String {
        let answer = self.environments.answer(method, params);
        format!("{:#}", answer.expect_err(method))
    }

    /// The project of a Linux, as Windows calls it.
    fn project(&self, distro: &str) -> String {
        let path = self.home(distro).join("project");
        seen_from_windows(distro, path.to_str().unwrap())
    }

    fn home(&self, distro: &str) -> PathBuf {
        let root = self.folder.path().canonicalize().unwrap();
        root.join(distro)
    }

    fn new_session(&self, project: &str) -> Value {
        self.ask("create_session", json!({ "workspace": project }))["snapshot"].take()
    }

    fn send(&self, session: &Value, text: &str) {
        let message = json!({
            "sessionId": session["sessionId"], "text": text, "images": [], "steer": false,
        });
        assert_eq!(self.ask("send_message", message), "started");
    }

    fn wait(&self, event: &str, is_it: impl Fn(&Value) -> bool) -> Value {
        let end = Instant::now() + LONG;
        loop {
            let left = end.saturating_duration_since(Instant::now());
            let Ok((got, value)) = self.events.recv_timeout(left) else {
                panic!("`{event}` did not come");
            };
            assert!(got != "turn-error" || event == got, "{value}");
            if got == event && is_it(&value) {
                return value;
            }
        }
    }

    fn wait_until_idle(&self, session: &Value) -> Value {
        self.wait("session-changed", |now| {
            now["sessionId"] == session["sessionId"] && now["running"] == false
        })
    }

    fn run(&self, distro: &str, command: &str) -> (String, Value) {
        let run = json!({
            "terminalId": distro, "workspace": self.project(distro),
            "cwd": self.project(distro), "command": command, "shell": null,
        });
        let run = self.ask("terminal_run", run)["runId"].take();
        let mut text = String::new();
        loop {
            let (event, value) = self.events.recv_timeout(LONG).unwrap();
            if value["runId"] != run {
                continue;
            }
            match event.as_str() {
                "terminal-output" => text += value["text"].as_str().unwrap(),
                "terminal-exit" => return (text, value),
                _ => {}
            }
        }
    }

    /// What helpers have in the folder for temporary files.
    fn left(&self, distro: &str) -> Vec<PathBuf> {
        let files = std::fs::read_dir(self.home(distro).join("tmp")).unwrap();
        let files = files.map(|file| file.unwrap().path());
        let is_own = |file: &PathBuf| file.to_string_lossy().contains("/kestrel-desktop-");
        files.filter(is_own).collect()
    }

    fn helpers(&self, distro: &str) -> Vec<String> {
        let folder = self.home(distro).join(".local/share/kestrel-desktop");
        let Ok(files) = std::fs::read_dir(folder) else {
            return Vec::new();
        };
        files
            .map(|file| file.unwrap().file_name().into_string().unwrap())
            .collect()
    }
}

impl Drop for Computer {
    fn drop(&mut self) {
        self.environments.shutdown();
    }
}

fn writes_a_file(request: &Value) -> Value {
    if last_message(request)["role"] == "tool" {
        return say("done");
    }
    call("write_file", json!({ "path": "a.txt", "content": "one\n" }))
}

#[test]
fn a_session_works_in_its_linux_and_another_one_here() {
    let computer = computer(writes_a_file);
    let list = computer.ask("environments", json!({}));
    assert_eq!(list["distros"], json!(["Ubuntu", "Debian"]));
    assert!(computer.helpers("Ubuntu").is_empty());

    let project = computer.project("Ubuntu");
    let summary = computer.ask("open_workspace", json!({ "path": project }));
    assert_eq!(summary["path"], *project);
    assert_eq!(summary["name"], "project");
    assert_eq!(computer.helpers("Ubuntu").len(), 1);
    assert!(computer.helpers("Debian").is_empty());

    let there = computer.new_session(&project);
    assert_eq!(there["workspace"], *project);
    assert_eq!(there["historyRoot"], *project);
    let own = tempfile::tempdir().unwrap();
    let here = computer.new_session(own.path().to_str().unwrap());
    computer.send(&there, "write it");
    computer.send(&here, "write it");
    let (mut of_there, mut of_here) = (None, None);
    while of_there.is_none() || of_here.is_none() {
        let asked = computer.wait("approval-request", |_| true);
        let is_there = asked["sessionId"] == there["sessionId"];
        let id = asked["requestId"].as_u64().unwrap();
        assert_eq!(id > FIRST, is_there, "{asked}");
        *(if is_there {
            &mut of_there
        } else {
            &mut of_here
        }) = Some(id);
    }
    // A window that opens again gets both.
    let open = computer.ask("open_interactions", json!({}));
    let open = open["approvals"].as_array().unwrap();
    let mut ids: Vec<_> = open.iter().map(|ask| ask["requestId"].as_u64()).collect();
    ids.sort();
    assert_eq!(ids, [of_here, of_there]);

    let answer = |id: Option<u64>, choice: &str| {
        let answer = json!({ "requestId": id, "choice": choice, "note": null });
        computer.ask("answer_approval", answer)
    };
    assert_eq!(answer(of_there, "allow_once"), true);
    let idle = computer.wait_until_idle(&there);
    assert_eq!(idle["workspace"], *project);
    let file = computer.home("Ubuntu").join("project/a.txt");
    assert_eq!(std::fs::read_to_string(file).unwrap(), "one\n");
    assert!(!own.path().join("a.txt").exists());
    // It was answered, and the number means nothing any more.
    assert_eq!(answer(of_there, "allow_once"), false);
    assert_eq!(answer(of_here, "allow_once"), true);
    computer.wait_until_idle(&here);
    assert!(own.path().join("a.txt").exists());

    let text = computer.ask("session_text", json!({ "sessionId": there["sessionId"] }));
    assert!(text.as_str().unwrap().contains("write it"));
    let place = json!({ "workspace": project, "what": "settings" });
    let place = computer.ask("shown_place", place);
    let start = seen_from_windows("Ubuntu", computer.home("Ubuntu").to_str().unwrap());
    assert!(place.as_str().unwrap().starts_with(&start), "{place}");
}

#[test]
fn folders_get_the_name_that_the_other_side_has() {
    let computer = computer(|_| say("ok"));
    let project = computer.project("Ubuntu");
    let home = computer.ask("environment_home", json!({ "distro": "Ubuntu" }));
    let expected = seen_from_windows("Ubuntu", computer.home("Ubuntu").to_str().unwrap());
    assert_eq!(home, *expected);

    let session = computer.new_session(&project);
    std::fs::create_dir_all(computer.home("Ubuntu").join("c/data")).unwrap();
    std::fs::create_dir_all(computer.home("Ubuntu").join("notes")).unwrap();
    let add = |folder: &str| json!({ "sessionId": session["sessionId"], "folder": folder, "forProject": false });
    computer.ask("add_folder", add(&format!(r"{expected}\notes")));
    let snapshot = computer.ask("add_folder", add(r"C:\data"));
    let folders: Vec<_> = snapshot["folders"].as_array().unwrap().iter().collect();
    let inside = |name: &str| computer.home("Ubuntu").join(name);
    assert_eq!(folders.len(), 2, "{snapshot}");
    assert_eq!(folders[0]["path"], *inside("notes").to_string_lossy());
    assert_eq!(folders[1]["path"], *inside("c/data").to_string_lossy());
    let gone = json!({ "sessionId": session["sessionId"], "folder": folders[0]["path"] });
    let snapshot = computer.ask("remove_folder", gone);
    assert_eq!(snapshot["folders"].as_array().unwrap().len(), 1);
    assert_eq!(snapshot["workspace"], *project);

    let error = computer.refuse("add_folder", add(&computer.project("Debian")));
    assert!(error.contains("another Linux than Ubuntu"), "{error}");
    let error = computer.refuse("add_folder", add(r"D:\data"));
    assert!(error.contains(r"cannot reach D:\data"), "{error}");

    // In the settings, a project can get a folder while another one is open.
    let debian = computer.project("Debian");
    std::fs::create_dir_all(computer.home("Debian").join("shared")).unwrap();
    let shared = computer.home("Debian").join("shared").display().to_string();
    let change = json!({ "type": "addFolder", "folder": shared });
    let change = json!({ "workspace": debian, "change": change });
    let view = computer.ask("change_settings", change);
    assert_eq!(view["folders"][0]["path"], *shared);
    let of_debian = computer.new_session(&debian);
    assert_eq!(of_debian["folders"][0]["path"], *shared);
    let of_ubuntu = computer.ask("get_settings", json!({ "workspace": project }));
    assert_eq!(of_ubuntu["folders"], json!([]));

    // A project on a drive of Windows can run in a Linux too.
    let on_drive = json!({ "path": r"C:\data", "distro": "Ubuntu" });
    let place = computer.ask("place_in_environment", on_drive);
    assert_eq!(place, *format!(r"{expected}\c\data"));
    assert_eq!(
        computer.new_session(place.as_str().unwrap())["workspace"],
        place
    );

    computer.send(&session, "hello");
    computer.wait_until_idle(&session);
    for to in [computer.project("Debian"), "/tmp".into()] {
        let to = json!({ "workspace": project, "sessionId": session["sessionId"], "to": to });
        let error = computer.refuse("move_session", to);
        assert!(error.contains("cannot move to another system"), "{error}");
    }
}

#[test]
fn the_terminal_and_pages_of_a_linux() {
    let computer = computer(|_| say("ok"));
    let (text, exit) = computer.run("Ubuntu", "pwd; echo \"$HOME\"; echo é€😀");
    let home = computer.home("Ubuntu").display().to_string();
    assert_eq!(text, format!("{home}/project\n{home}\né€😀\n"));
    assert_eq!(exit["cwd"], *computer.project("Ubuntu"));
    assert_eq!(computer.run("Debian", "exit 3").1["exitCode"], 3);
    let shells = json!({ "workspace": computer.project("Ubuntu") });
    assert_eq!(computer.ask("terminal_shells", shells)[0]["id"], "bash");

    // Signing in opens a page, which has to come up on Windows.
    let run = |command: &str| {
        let project = computer.project("Ubuntu");
        let run = json!({ "terminalId": "x", "workspace": project, "command": command });
        computer.ask("terminal_run", run);
    };
    run("xdg-open /etc/passwd; xdg-open 'C:\\x.exe'; xdg-open 'https://example.com/a?b=c&d'");
    let page = computer.wait("open-page", |_| true);
    assert_eq!(page, "https://example.com/a?b=c&d");

    // Something that runs there is stopped there.
    run("echo ready; sleep 60");
    computer.wait("terminal-output", |out| out["text"] == "ready\n");
    let start = Instant::now();
    assert_eq!(
        computer.ask("terminal_kill", json!({ "terminalId": "x" })),
        true
    );
    let exit = computer.wait("terminal-exit", |exit| exit["stopped"] == true);
    assert_eq!(exit["terminalId"], "x");
    assert!(start.elapsed() < Duration::from_secs(10));
}

#[test]
fn a_helper_that_ends_leaves_nothing_waiting() {
    let computer = computer(writes_a_file);
    let project = computer.project("Ubuntu");
    let session = computer.new_session(&project);
    computer.send(&session, "write it");
    let asked = computer.wait("approval-request", |_| true);
    let before = computer.left("Ubuntu");
    assert_eq!(before.len(), 1);
    // As when somebody runs `wsl --shutdown`.
    let name = computer.helpers("Ubuntu").remove(0);
    let folder = computer.home("Ubuntu").join(".local/share/kestrel-desktop");
    let end = std::process::Command::new("pkill")
        .args(["-9", "-f", folder.join(name).to_str().unwrap()])
        .status();
    assert!(end.unwrap().success());
    let closed = computer.wait("interaction-closed", |_| true);
    assert_eq!(closed["requestId"], asked["requestId"]);
    let error = computer.wait("turn-error", |_| true);
    let words = error["error"].as_str().unwrap();
    assert!(words.contains("connection to Ubuntu ended"), "{words}");
    let last = computer.wait_until_idle(&session);

    // The next call starts another one, and what it says is newer.
    let id = &session["sessionId"];
    let open = json!({ "workspace": project, "sessionId": id });
    let open = computer.ask("open_session", open);
    let after = computer.left("Ubuntu");
    assert!(after.len() == 1 && after != before, "{after:?}");
    let revision = |snapshot: &Value| snapshot["revision"].as_u64().unwrap();
    assert!(revision(&open["snapshot"]) > revision(&last));
    assert_eq!(open["snapshot"]["workspace"], *project);
    let old = json!({ "requestId": asked["requestId"], "choice": "allow_once", "note": null });
    assert_eq!(computer.ask("answer_approval", old), false);
    assert!(!computer.home("Ubuntu").join("project/a.txt").exists());
}

#[test]
fn the_helper_is_put_there_once_and_replaces_older_ones() {
    let computer = computer(|_| say("ok"));
    let folder = computer.home("Ubuntu").join(".local/share/kestrel-desktop");
    std::fs::create_dir_all(&folder).unwrap();
    std::fs::write(folder.join("helper-0000000000000000"), "old").unwrap();
    std::fs::write(folder.join("mine.txt"), "keep").unwrap();
    // Several calls at once start one helper.
    let project = json!({ "workspace": computer.project("Ubuntu") });
    let environments = &computer.environments;
    std::thread::scope(|scope| {
        for _ in 0..4 {
            scope.spawn(|| {
                let session = environments.answer("create_session", project.clone());
                session.unwrap();
            });
        }
    });
    let mut files = computer.helpers("Ubuntu");
    files.sort();
    assert_eq!(files.len(), 2, "{files:?}");
    assert!(files[0].starts_with("helper-") && files[0] != "helper-0000000000000000");
    assert_eq!(files[1], "mine.txt");
    assert_eq!(computer.left("Ubuntu").len(), 1);
    computer.environments.shutdown();
    assert!(computer.left("Ubuntu").is_empty());
    let calls = || std::fs::read_to_string(computer.folder.path().join("calls")).unwrap();
    let started = calls().matches("-d Ubuntu").count();
    assert_eq!(started, 3, "it looks, puts it there, and starts it");

    let error = computer.refuse("open_workspace", json!({ "path": r"\\wsl$\Arch\home\x" }));
    assert!(error.contains("no distribution with"), "{error}");
}

#[test]
fn a_computer_without_wsl() {
    use_empty_home();
    let folder = tempfile::tempdir().unwrap();
    let list = |program: PathBuf| Wsl::new(program, "/none".into()).distros();
    assert!(list("/no/such/wsl.exe".into()).is_empty());
    let program = folder.path().join("wsl.exe");
    write_program(
        &program,
        "#!/bin/sh\necho 'WSL is not installed.'\nexit 1\n",
    );
    assert!(list(program.clone()).is_empty());
    // Older versions write two bytes for each letter.
    let words = r"printf 'U\0b\0u\0n\0t\0u\0\r\0\n\0D\0e\0b\0i\0a\0n\0\r\0\n\0'";
    write_program(&program, &format!("#!/bin/sh\n{words}\n"));
    assert_eq!(list(program), ["Ubuntu", "Debian"]);

    let window = Arc::new(Window(Mutex::new(mpsc::channel().0)));
    let alone = Environments::new(window, BackendOptions::default(), None);
    assert_eq!(
        alone.answer("environments", json!({})).unwrap(),
        Value::Null
    );
}
