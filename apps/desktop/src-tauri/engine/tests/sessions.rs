//! Sessions as the interface uses them, with a stand-in for the model.

use kestrel_desktop_engine::backend::approvals::*;
use kestrel_desktop_engine::backend::events::*;
use kestrel_desktop_engine::backend::*;
use kestrel_sdk::{PermissionMode, Session, ThinkingLevel};
use serde_json::{json, Value};
use std::path::Path;
use std::sync::{mpsc, Arc, Mutex, OnceLock};
use std::time::{Duration, Instant};

mod model;
use model::*;

const LONG: Duration = Duration::from_secs(20);

struct Interface(Mutex<mpsc::Sender<(String, Value)>>);

impl Interface {
    fn note(&self, kind: &str, value: impl serde::Serialize) {
        let value = serde_json::to_value(value).unwrap();
        let _ = self.0.lock().unwrap().send((kind.into(), value));
    }
}

impl InteractionEmitter for Interface {
    fn emit_approval(&self, payload: ApprovalRequestPayload) {
        self.note("approval", payload);
    }
    fn emit_question(&self, payload: QuestionRequestPayload) {
        self.note("question", payload);
    }
    fn emit_closed(&self, payload: InteractionClosedPayload) {
        self.note("closed", payload);
    }
}

impl EventForwarder for Interface {
    fn emit_harness_event(&self, payload: SessionHarnessEvent) {
        let kind = payload.event["type"].as_str().unwrap_or_default();
        self.note(kind, &payload);
    }
    fn emit_turn_error(&self, payload: SessionErrorEvent) {
        self.note("error", payload);
    }
    fn emit_session_changed(&self, payload: SessionSnapshot) {
        // The end of the work, after which the session is free again.
        if !payload.running {
            self.note("idle", payload);
        }
    }
    fn emit_message_started(&self, payload: MessageStartedEvent) {
        self.note("started", payload);
    }
    fn emit_messages_returned(&self, payload: MessagesReturnedEvent) {
        self.note("returned", payload);
    }
}

fn canonical(path: &Path) -> std::path::PathBuf {
    kestrel::paths::PathExt::canonical(path).unwrap()
}

/// What the user said last, without what Kestrel adds.
fn last_words(request: &Value) -> String {
    let messages = request["messages"].as_array().unwrap();
    let own = messages.iter().rev().find(|m| m["role"] == "user").unwrap();
    match &own["content"] {
        Value::String(text) => text.clone(),
        parts => parts[0]["text"].as_str().unwrap_or_default().into(),
    }
}

struct Desk {
    backend: Arc<EmbeddedKestrelBackend>,
    events: mpsc::Receiver<(String, Value)>,
    asked: Arc<Mutex<Vec<Value>>>,
    project: tempfile::TempDir,
    _settings: tempfile::TempDir,
}

/// Keeps the tests away from the settings and keys of whoever runs them.
fn use_empty_home() {
    static HOME: OnceLock<tempfile::TempDir> = OnceLock::new();
    HOME.get_or_init(|| {
        let home = tempfile::tempdir().unwrap();
        for name in ["HOME", "XDG_CONFIG_HOME", "XDG_DATA_HOME", "XDG_CACHE_HOME"] {
            std::env::set_var(name, home.path());
        }
        std::env::set_var("KESTREL_CREDENTIAL_STORE", "file");
        for name in ["OPENAI_API_KEY", "KESTREL_MODEL", "KESTREL_API_KEY"] {
            std::env::remove_var(name);
        }
        home
    });
}

/// For a test in which the user is asked.
const MANUAL: &str = "default_mode = \"interactive\"";

fn desk(more: &str, model: impl Fn(&Value) -> Value + Send + Sync + 'static) -> Desk {
    use_empty_home();
    let asked = Arc::new(Mutex::new(Vec::new()));
    let url = serve(Arc::new(model), asked.clone());
    let settings = tempfile::tempdir().unwrap();
    let file = settings.path().join("kestrel.toml");
    let profile = |name: &str| {
        format!("[profiles.{name}]\nprovider = \"openai\"\nmodel = \"{name}-model\"\nbase_url = \"{url}\"\napi_key = \"made-up\"\n")
    };
    let text = format!(
        "default_model = \"first\"\n{more}\n{}{}",
        profile("first"),
        profile("second")
    );
    std::fs::write(&file, text).unwrap();
    let (sender, events) = mpsc::channel();
    let interface = Arc::new(Interface(Mutex::new(sender)));
    let options = BackendOptions {
        config_path: Some(file),
        trust_store: Some(settings.path().join("trusted.json")),
    };
    Desk {
        backend: EmbeddedKestrelBackend::with_options(interface.clone(), interface, options),
        events,
        asked,
        project: tempfile::tempdir().unwrap(),
        _settings: settings,
    }
}

impl Desk {
    fn new_session(&self) -> SessionSnapshot {
        self.backend
            .create_session(self.project.path())
            .unwrap()
            .snapshot
    }

    fn send(&self, session: &SessionSnapshot, text: &str) -> Delivery {
        self.deliver(session, text, false)
    }

    fn deliver(&self, session: &SessionSnapshot, text: &str, steer: bool) -> Delivery {
        let id = &session.session_id;
        self.backend
            .send_message(id, text.into(), vec![], steer)
            .unwrap()
    }

    /// Waits for an event of this kind, and passes over others.
    fn wait(&self, kind: &str) -> Value {
        let end = Instant::now() + LONG;
        loop {
            let left = end.saturating_duration_since(Instant::now());
            let Ok((got, value)) = self.events.recv_timeout(left) else {
                panic!("`{kind}` did not come");
            };
            assert!(got != "error" || kind == "error", "{value}");
            if got == kind {
                return value;
            }
        }
    }

    fn talk(&self, session: &SessionSnapshot, text: &str) {
        assert_eq!(self.send(session, text), Delivery::Started);
        self.wait("turn_finished");
        self.wait("idle");
    }

    fn words(&self, session: &SessionSnapshot) -> Vec<String> {
        let opened = self
            .backend
            .open_session(self.project.path(), &session.session_id);
        let messages = opened.unwrap().messages.into_iter();
        messages
            .filter(|m| m.role == "user")
            .map(|m| m.text)
            .collect()
    }

    /// Whether something ends soon, and not only once a turn is over.
    fn is_quick(&self, act: impl FnOnce(&EmbeddedKestrelBackend) + Send + 'static) -> bool {
        let backend = self.backend.clone();
        let (done, ended) = mpsc::channel();
        std::thread::spawn(move || {
            act(&backend);
            let _ = done.send(());
        });
        ended.recv_timeout(Duration::from_secs(5)).is_ok()
    }
}

/// A model that works until it is told to go on.
struct Gate(Arc<(Mutex<bool>, std::sync::Condvar)>);

impl Gate {
    fn new() -> Self {
        Self(Arc::default())
    }
    fn wait(&self) {
        let open = self.0 .0.lock().unwrap();
        let _ = self.0 .1.wait_timeout_while(open, LONG, |open| !*open);
    }
    fn open(&self) {
        *self.0 .0.lock().unwrap() = true;
        self.0 .1.notify_all();
    }
}

fn gated(word: &'static str) -> (Arc<Gate>, impl Fn(&Value) -> Value + Send + Sync) {
    let gate = Arc::new(Gate::new());
    let inside = gate.clone();
    let model = move |request: &Value| {
        if last_words(request).contains(word) {
            inside.wait();
        }
        say("ok")
    };
    (gate, model)
}

#[test]
fn nothing_waits_for_a_turn_that_asks_the_user() {
    let desk = desk(MANUAL, |request| {
        if last_message(request)["role"] == "tool" {
            say("done")
        } else {
            call("write_file", json!({ "path": "a.txt", "content": "one\n" }))
        }
    });
    let session = desk.new_session();
    desk.send(&session, "write it");
    let asked = desk.wait("approval");
    assert_eq!(asked["sessionId"], *session.session_id);
    assert_eq!(asked["alwaysLabel"], "all file changes");
    assert_eq!(desk.backend.open_interactions().approvals.len(), 1);

    let (id, root) = (
        session.session_id.clone(),
        desk.project.path().to_path_buf(),
    );
    assert!(desk.is_quick(move |b| {
        b.inspector(&id).unwrap();
        b.list_models(Some(&id)).unwrap();
        b.open_session(&root, &id).unwrap();
        b.switch_model(&id, "second").unwrap();
        let level = Some(ThinkingLevel::High);
        b.set_thinking_level(&id, level).unwrap();
        b.set_permission_mode(&id, PermissionMode::WorkspaceWrite)
            .unwrap();
        let snapshot = b.open_session(&root, &id).unwrap().snapshot;
        assert!(snapshot.running);
        assert_eq!(snapshot.next_model.as_deref(), Some("second"));
        assert_eq!(snapshot.permission_mode, "workspace-write");
    }));
    let id = &session.session_id;
    assert!(!desk.backend.inspector(id).unwrap().can_undo);
    let error = desk.backend.undo(id).unwrap_err().to_string();
    assert!(error.contains("still working"), "{error}");

    let request = asked["requestId"].as_u64().unwrap();
    assert!(desk
        .backend
        .resolve_approval(request, ApprovalChoice::AllowOnce, None));
    desk.wait("turn_finished");
    let after = desk.wait("idle");
    assert_eq!(after["model"], "openai/second-model");
    assert_eq!(after["nextModel"], Value::Null);
    assert_eq!(after["permissionMode"], "workspace-write");

    let file = desk.project.path().join("a.txt");
    assert!(file.exists());
    let shown = desk.backend.inspector(id).unwrap();
    assert!(
        shown.diff.contains("diff --git a/a.txt b/a.txt"),
        "{}",
        shown.diff
    );
    assert!(shown.can_undo);
    assert!(shown.diff_note.unwrap().contains("not under Git"));
    assert_eq!(desk.backend.undo(id).unwrap().files, ["a.txt"]);
    assert!(!desk.backend.inspector(id).unwrap().can_undo);
    assert!(!file.exists());
    assert_eq!(desk.backend.redo(id).unwrap(), ["a.txt"]);
    assert!(file.exists() && desk.backend.inspector(id).unwrap().can_undo);
    assert!(desk.backend.redo(id).unwrap().is_empty());
}

#[test]
fn a_session_that_works_is_not_opened_twice() {
    let (gate, model) = gated("slow");
    let desk = desk("", model);
    let session = desk.new_session();
    desk.talk(&session, "one");
    desk.send(&session, "slow two");
    let again = desk
        .backend
        .open_session(desk.project.path(), &session.session_id)
        .unwrap();
    assert!(again.snapshot.running);
    gate.open();
    desk.wait("turn_finished");
    desk.wait("idle");
    desk.talk(&session, "three");
    // A new backend, as after a restart of the app, reads what was saved.
    assert_eq!(desk.words(&session), ["one", "slow two", "three"]);
    desk.backend.shutdown();
    assert_eq!(desk.words(&session), ["one", "slow two", "three"]);
}

#[test]
fn stop_ends_everything_and_gives_unread_messages_back() {
    let (gate, model) = gated("first");
    let desk = desk("", model);
    let session = desk.new_session();
    desk.send(&session, "first");
    let end = Instant::now() + LONG;
    while desk.asked.lock().unwrap().is_empty() && Instant::now() < end {
        std::thread::sleep(Duration::from_millis(5));
    }
    assert_eq!(
        desk.deliver(&session, "and delete the old files", true),
        Delivery::Steered
    );
    assert_eq!(desk.send(&session, "then the next thing"), Delivery::Queued);
    assert!(desk.backend.stop(&session.session_id).unwrap());
    // There, closing a connection does not wake a read that waits for it, so Kestrel only stops once
    // a model that it reaches without TLS has answered.
    if cfg!(windows) {
        gate.open();
    }
    let returned = desk.wait("returned");
    let texts: Vec<_> = returned["messages"]
        .as_array()
        .unwrap()
        .iter()
        .map(|m| &m["text"])
        .collect();
    assert_eq!(texts, ["and delete the old files", "then the next thing"]);
    let after = desk.wait("idle");
    assert_eq!(after["queue"], json!([]));
    gate.open();
    std::thread::sleep(Duration::from_millis(300));
    assert_eq!(desk.asked.lock().unwrap().len(), 1);
    assert!(!desk.backend.stop(&session.session_id).unwrap());
}

#[test]
fn stop_right_after_sending_works() {
    let desk = desk("", |_| {
        std::thread::sleep(Duration::from_secs(1));
        say("ok")
    });
    let session = desk.new_session();
    for _ in 0..5 {
        desk.send(&session, "go");
        assert!(desk.backend.stop(&session.session_id).unwrap());
        desk.wait("idle");
    }
}

#[test]
fn queued_messages_start_in_order_and_show_when() {
    let (gate, model) = gated("first");
    let desk = desk("", model);
    let session = desk.new_session();
    let id = &session.session_id;
    desk.send(&session, "first");
    assert_eq!(desk.wait("started")["text"], "first");
    for text in ["second", "never", "third"] {
        assert_eq!(desk.send(&session, text), Delivery::Queued);
    }
    let shown = desk.backend.open_session(desk.project.path(), id).unwrap();
    let queue = shown.snapshot.queue;
    assert_eq!(queue.len(), 3);
    let back = desk.backend.unqueue_message(id, queue[1].id).unwrap();
    assert_eq!(back.unwrap().text, "never");
    let again = desk.backend.unqueue_message(id, queue[1].id).unwrap();
    assert!(again.is_none());
    let picture = PromptImageInput {
        media_type: "image/png".into(),
        data_base64: "aGk=".into(),
    };
    let send = desk
        .backend
        .send_message(id, String::new(), vec![picture], true);
    assert_eq!(send.unwrap(), Delivery::Queued);
    let shown = desk.backend.open_session(desk.project.path(), id).unwrap();
    let waiting = shown.snapshot.queue.last().unwrap();
    assert_eq!(waiting.image_count, 1);
    let back = desk.backend.unqueue_message(id, waiting.id).unwrap();
    assert_eq!(back.unwrap().images[0].data_base64, "aGk=");
    gate.open();
    assert_eq!(desk.wait("started")["text"], "second");
    assert_eq!(desk.wait("started")["text"], "third");
    desk.wait("idle");
    assert_eq!(desk.words(&session), ["first", "second", "third"]);
    // Too late for the turn, so it starts the next one instead of being lost.
    assert_eq!(desk.deliver(&session, "late", true), Delivery::Started);
    desk.wait("idle");
}

#[test]
fn a_command_that_fails_does_not_block_the_session() {
    let desk = desk("", |_| say("ok"));
    let folder = desk.project.path().join(".kestrel").join("commands");
    std::fs::create_dir_all(&folder).unwrap();
    std::fs::write(folder.join("greet.md"), "Say hello to $ARGUMENTS").unwrap();
    let session = desk.new_session();
    desk.send(&session, "/mcp:none:nothing");
    // Whether this is an error or plain text, the session goes on.
    let end = Instant::now() + LONG;
    while desk.events.recv_timeout(LONG).unwrap().0 != "idle" {
        assert!(Instant::now() < end);
    }
    desk.talk(&session, "/greet Ada");
    let asked = desk.asked.lock().unwrap().last().unwrap().to_string();
    assert!(asked.contains("Say hello to Ada"), "{asked}");
    assert_eq!(desk.words(&session).last().unwrap(), "/greet Ada");
}

#[test]
fn history_and_context_show_what_is_there() {
    let desk = desk("", |_| say("hi"));
    let session = desk.new_session();
    desk.talk(&session, "Hello there");
    desk.talk(&session, "Again");
    assert_eq!(desk.words(&session), ["Hello there", "Again"]);
    let id = &session.session_id;
    let now = desk.backend.open_session(desk.project.path(), id).unwrap();
    let parts = desk.backend.inspector(id).unwrap().details.context_parts;
    let sum: usize = parts.iter().map(|part| part.tokens).sum();
    assert_eq!(now.snapshot.used_tokens, sum);
    // Two requests of 1000 tokens do not fill 2000 tokens of the context.
    assert!(sum < 1500, "{sum}");
    assert!(now.snapshot.compact_at > sum);
    assert_eq!(now.snapshot.title.as_deref(), Some("Hello there"));
}

#[test]
fn the_mode_is_the_users_choice_and_stays_strict() {
    let read_only = desk("default_mode = \"read-only\"", |_| say("ok"));
    assert_eq!(read_only.new_session().permission_mode, "read-only");
    let free = desk("default_mode = \"workspace-write\"", |_| say("ok"));
    assert_eq!(free.new_session().permission_mode, "workspace-write");
    let edits = desk("default_mode = \"accept-edits\"", |_| say("ok"));
    assert_eq!(edits.new_session().permission_mode, "accept-edits");

    let manual = desk(MANUAL, |_| say("ok"));
    assert_eq!(manual.new_session().permission_mode, "interactive");

    let desk = desk("", |_| say("ok"));
    let session = desk.new_session();
    assert_eq!(session.permission_mode, "workspace-write");
    let id = &session.session_id;
    desk.backend
        .set_permission_mode(id, PermissionMode::ReadOnly)
        .unwrap();
    desk.wait("idle");
    desk.talk(&session, "look");
    desk.backend.shutdown();
    let again = desk.backend.open_session(desk.project.path(), id).unwrap();
    assert_eq!(again.snapshot.permission_mode, "read-only");
}

#[test]
fn no_changed_setting_makes_a_session_less_careful() {
    let set = |desk: &Desk, name: &str, value: Value| {
        let wanted = json!({ "type": "set", "name": name, "value": value });
        change(desk, wanted).unwrap()
    };
    let careful = desk(MANUAL, |_| say("ok"));
    let session = careful.new_session();
    let mode = || {
        let now = careful.backend.renew_session(&session.session_id);
        now.unwrap().snapshot.permission_mode
    };
    set(&careful, "max_steps", json!(3));
    assert_eq!(mode(), "interactive");
    let other = tempfile::TempDir::new().unwrap();
    let other = kestrel::paths::PathExt::canonical(other.path()).unwrap();
    let add = json!({ "type": "addFolder", "folder": other });
    let remove = json!({ "type": "removeFolder", "folder": other, "everywhere": false });
    for wanted in [add, remove] {
        change(&careful, wanted).unwrap();
        assert_eq!(mode(), "interactive");
    }
    set(&careful, "max_steps", json!(4));
    assert_eq!(mode(), "interactive");

    // One that was made stricter stays so, also after a restart.
    let free = desk("default_mode = \"workspace-write\"", |_| say("ok"));
    let session = free.new_session();
    let id = &session.session_id;
    let strict = PermissionMode::Interactive;
    free.backend.set_permission_mode(id, strict).unwrap();
    free.wait("idle");
    free.talk(&session, "look");
    free.backend.shutdown();
    free.backend.open_session(free.project.path(), id).unwrap();
    set(&free, "max_steps", json!(3));
    let now = free.backend.renew_session(id).unwrap();
    assert_eq!(now.snapshot.permission_mode, "interactive");
}

#[test]
fn a_session_keeps_its_model_and_a_name() {
    let desk = desk("", |_| say("ok"));
    let session = desk.new_session();
    let id = &session.session_id;
    desk.backend.switch_model(id, "second").unwrap();
    desk.wait("idle");
    desk.talk(&session, "hi");
    let root = desk.project.path();
    desk.backend.rename_session(root, id, "  My work ").unwrap();
    desk.backend.shutdown();
    // Now it is not open, and can be renamed all the same.
    assert_eq!(
        desk.backend.open_workspace(root).unwrap().sessions[0].title,
        "My work"
    );
    desk.backend.rename_session(root, id, "Other").unwrap();
    let again = desk.backend.open_session(root, id).unwrap().snapshot;
    assert_eq!(again.title.as_deref(), Some("Other"));
    assert_eq!(again.model, "openai/second-model");
}

#[test]
fn a_blank_session_is_used_again_and_old_ones_are_closed() {
    let desk = desk("", |_| say("ok"));
    let first = desk.new_session();
    assert_eq!(first.session_id, desk.new_session().session_id);
    desk.talk(&first, "hi");
    let second = desk.new_session();
    assert_ne!(first.session_id, second.session_id);
    let copy = desk.backend.fork_session(&first.session_id).unwrap();
    assert_ne!(copy.snapshot.session_id, first.session_id);
    assert_eq!(copy.messages.len(), 2);
    for _ in 0..8 {
        let next = desk.new_session();
        desk.talk(&next, "hi");
    }
    assert!(desk.backend.inspector(&first.session_id).is_err());
    assert_eq!(desk.words(&first), ["hi"]);
}

#[test]
fn compacting_is_work_like_any_other() {
    let gate = Arc::new(Gate::new());
    let inside = gate.clone();
    let desk = desk("", move |request| {
        if request.to_string().contains("focus on tests") {
            inside.wait();
        }
        say("a short summary")
    });
    let session = desk.new_session();
    let id = &session.session_id;
    desk.talk(&session, "one");
    desk.talk(&session, "two");
    desk.backend
        .compact_session(id, Some("focus on tests".into()))
        .unwrap();
    assert!(desk.backend.compact_session(id, None).is_err());
    assert_eq!(desk.send(&session, "three"), Delivery::Queued);
    gate.open();
    assert_eq!(desk.wait("started")["text"], "three");
    desk.wait("idle");
}

#[test]
fn a_projects_settings_wait_for_the_user() {
    let desk = desk(MANUAL, |_| say("ok"));
    let root = desk.project.path();
    let settings = |mode: &str| {
        let text = format!("default_mode = \"{mode}\"\nverify_command = \"make-up-check\"\n");
        std::fs::write(root.join("kestrel.toml"), text).unwrap();
    };
    settings("workspace-write");
    let session = desk.new_session();
    assert_eq!(session.permission_mode, "interactive");
    let left_out = session.untrusted_settings.join("\n");
    assert!(left_out.contains("verify_command"), "{left_out}");

    // Someone changes them after the user has read them.
    std::fs::write(root.join("kestrel.toml"), "verify_command = \"other\"\n").unwrap();
    let again = desk.backend.trust_workspace(&session.session_id).unwrap();
    assert!(!again.snapshot.untrusted_settings.is_empty());
    let trusted = desk.backend.trust_workspace(&session.session_id).unwrap();
    assert_eq!(trusted.snapshot.untrusted_settings, [""; 0]);
    assert_eq!(trusted.snapshot.session_id, session.session_id);
    desk.wait("idle");
    desk.talk(&session, "hi");
    assert_eq!(desk.words(&session), ["hi"]);
}

/// Windows looks for the user's folder in another way, so the keys would be real there.
#[cfg(unix)]
#[test]
fn an_open_session_uses_a_key_that_is_saved_later() {
    let desk = desk("", |_| say("ok"));
    let url = {
        let text = std::fs::read_to_string(desk._settings.path().join("kestrel.toml")).unwrap();
        let line = text
            .lines()
            .find(|line| line.starts_with("base_url"))
            .unwrap();
        line.split('"').nth(1).unwrap().to_string()
    };
    let file = desk._settings.path().join("kestrel.toml");
    let text = format!("default_model = \"mine\"\n[profiles.mine]\nprovider = \"openai\"\nmodel = \"m\"\nbase_url = \"{url}\"\n");
    std::fs::write(&file, text).unwrap();
    let session = desk.new_session();
    desk.backend
        .auth_save("openai", "made-up-key-of-mine", Some(&url), false)
        .unwrap();
    desk.wait("idle");
    desk.talk(&session, "hi");
    let key = desk.asked.lock().unwrap()[0]["key"].to_string();
    assert!(key.contains("made-up-key-of-mine"), "{key}");
}

#[test]
fn says_what_is_wrong_with_a_folder_or_an_empty_message() {
    let desk = desk("", |_| say("ok"));
    let gone = Path::new("/no/such/folder");
    assert!(desk.backend.open_workspace(gone).is_err());
    assert!(desk.backend.create_session(gone).is_err());
    let session = desk.new_session();
    let id = &session.session_id;
    assert!(desk
        .backend
        .send_message(id, "  ".into(), vec![], false)
        .is_err());
    let error = desk.backend.inspector("other").unwrap_err().to_string();
    assert!(error.contains("not open"), "{error}");
}

fn change(desk: &Desk, change: Value) -> anyhow::Result<settings::SettingsView> {
    let change = serde_json::from_value(change).unwrap();
    desk.backend.change_settings(desk.project.path(), change)
}

#[test]
fn a_changed_setting_reaches_sessions_that_are_open() {
    let (gate, model) = gated("slow");
    let desk = desk("", model);
    let used = desk.new_session();
    desk.talk(&used, "hi");
    let own = desk.new_session();
    desk.backend
        .switch_model(&own.session_id, "second")
        .unwrap();
    let mode = PermissionMode::AcceptEdits;
    desk.backend
        .set_permission_mode(&own.session_id, mode)
        .unwrap();
    desk.talk(&own, "hi");
    desk.send(&used, "slow");

    let set = |name: &str, value: Value| {
        change(
            &desk,
            json!({ "type": "set", "name": name, "value": value }),
        )
        .unwrap()
    };
    set("max_steps", json!(3));
    let view = set("default_mode", json!("read-only"));
    assert_eq!(view.values["max_steps"].own, Some(json!(3)));
    assert_eq!(view.values["verify"].own, None);
    assert_eq!(view.values["verify"].now, json!(true));

    // What was chosen for one session stays.
    let now = desk.backend.renew_session(&own.session_id).unwrap();
    assert_eq!(now.snapshot.permission_mode, "accept-edits");
    assert_eq!(now.snapshot.model, "openai/second-model");
    assert_eq!(now.messages.len(), 2);
    // One that works follows when it is done.
    let now = desk.backend.renew_session(&used.session_id).unwrap();
    assert!(now.snapshot.running);
    assert_eq!(now.snapshot.permission_mode, "workspace-write");
    gate.open();
    while desk.wait("idle")["sessionId"] != json!(used.session_id) {}
    let now = desk.backend.renew_session(&used.session_id).unwrap();
    assert_eq!(now.snapshot.permission_mode, "read-only");
    assert_eq!(desk.words(&used), ["hi", "slow"]);
}

#[cfg(unix)]
#[test]
fn changed_server_arguments_reach_an_open_session() {
    let desk = desk("", |_| say("ok"));
    let session = desk.new_session();
    desk.talk(&session, "hi");
    let started = desk.project.path().join("started");
    // It is no server, but it notes how it was started.
    let add = |word: &str| {
        let target = format!("sh -c 'echo {word} >> {}'", started.display());
        change(
            &desk,
            json!({ "type": "addServer", "name": "own", "target": target }),
        )
        .unwrap();
        desk.backend.renew_session(&session.session_id).unwrap();
        desk.talk(&session, word);
    };
    add("first");
    let remove = json!({ "type": "removeServer", "name": "own" });
    change(&desk, remove).unwrap();
    add("second");
    let started = std::fs::read_to_string(&started).unwrap();
    assert!(started.contains("second"), "{started}");
}

#[test]
fn servers_rules_models_and_memories_can_be_changed() {
    let desk = desk("", |_| say("ok"));
    let add = json!({ "type": "addServer", "name": "docs", "target": "https://docs.test/mcp?key=made-up", "keyVariable": " " });
    let view = change(&desk, add).unwrap();
    assert_eq!(view.servers[0].target, "https://docs.test/mcp");
    assert!(view.servers[0].is_own && view.servers[0].is_remote);
    let view = change(&desk, json!({ "type": "removeServer", "name": "docs" })).unwrap();
    assert!(view.servers.is_empty());
    assert!(change(&desk, json!({ "type": "removeServer", "name": "docs" })).is_err());

    for everywhere in [true, false] {
        let rule = json!({ "type": "addRule", "command": " npm test ", "action": "allow", "network": true, "everywhere": everywhere });
        change(&desk, rule).unwrap();
    }
    let view = desk.backend.settings(desk.project.path()).unwrap();
    assert_eq!(view.rules.len(), 2);
    let elsewhere = tempfile::tempdir().unwrap();
    assert_eq!(
        desk.backend.settings(elsewhere.path()).unwrap().rules.len(),
        1
    );
    let view = change(
        &desk,
        json!({ "type": "removeRule", "command": "npm test" }),
    )
    .unwrap();
    assert!(view.rules.is_empty());

    let model = json!({ "type": "addModel", "alias": "mine", "spec": "openrouter/a/b", "address": null, "key": null });
    let view = change(&desk, model).unwrap();
    let mine = view.models.iter().find(|m| m.alias == "mine").unwrap();
    assert_eq!(mine.spec, "openrouter/a/b");
    let wrong = json!({ "type": "addModel", "alias": "mine", "spec": "nobody/x", "address": null, "key": null });
    assert!(change(&desk, wrong).is_err());
    let view = change(&desk, json!({ "type": "removeModel", "alias": "mine" })).unwrap();
    // The others, and their keys, are still there, and the keys are not shown.
    assert_eq!(view.models.len(), 2);
    assert!(!serde_json::to_string(&view).unwrap().contains("made-up"));

    let note = json!({ "type": "addMemory", "text": "Tests run with make", "everywhere": false });
    let view = change(&desk, note).unwrap();
    let id = view.memories[0].id.clone();
    let view = change(&desk, json!({ "type": "removeMemory", "id": id })).unwrap();
    assert!(view.memories.is_empty());
}

#[test]
fn a_plugin_is_trusted_as_it_was_shown() {
    let desk = desk("", |_| say("ok"));
    let folder = desk.project.path().join(".kestrel/plugins/helper");
    std::fs::create_dir_all(&folder).unwrap();
    let manifest = folder.join("kestrel-plugin.toml");
    let text = "name = \"helper\"\nversion = \"1.0.0\"\ndescription = \"Helps\"\n\n[[hooks]]\nevent = \"PostToolUse\"\ncommand = \"true\"\n";
    std::fs::write(&manifest, text).unwrap();
    let shown = desk.backend.settings(desk.project.path()).unwrap();
    let plugin = &shown.plugins[0];
    assert!(plugin.needs_trust && !plugin.runs.is_empty(), "{plugin:?}");
    let trust = json!({ "type": "trustPlugin", "name": "helper", "digest": plugin.digest });
    std::fs::write(&manifest, format!("{text}# changed\n")).unwrap();
    assert!(change(&desk, trust.clone()).is_err());
    std::fs::write(&manifest, text).unwrap();
    assert!(!change(&desk, trust).unwrap().plugins[0].needs_trust);
    let off = json!({ "type": "turnPlugin", "name": "helper", "on": false });
    assert!(!change(&desk, off).unwrap().plugins[0].is_on);
}

#[cfg(unix)]
#[test]
fn plugins_and_the_cost_history_stop_in_open_sessions() {
    let desk = desk("", |_| say("ok"));
    let folder = desk.project.path().join(".kestrel/plugins/helper");
    std::fs::create_dir_all(&folder).unwrap();
    let ran = desk.project.path().join("ran");
    let text = format!(
        "name = \"helper\"\nversion = \"1.0.0\"\ndescription = \"Helps\"\n\n[[hooks]]\nevent = \"PrePrompt\"\ncommand = \"echo x >> '{}'\"\n",
        ran.display()
    );
    std::fs::write(folder.join("kestrel-plugin.toml"), text).unwrap();
    let times = || std::fs::read_to_string(&ran).map_or(0, |text| text.lines().count());
    let session = desk.new_session();
    desk.talk(&session, "one");
    assert_eq!(times(), 0);

    // It works in a session that was open before, once it is trusted.
    let shown = desk.backend.settings(desk.project.path()).unwrap();
    let digest = &shown.plugins[0].digest;
    let trust = json!({ "type": "trustPlugin", "name": "helper", "digest": digest });
    change(&desk, trust).unwrap();
    desk.talk(&session, "two");
    assert_eq!(times(), 1);

    let turn = |on: bool| {
        let turn = json!({ "type": "turnPlugin", "name": "helper", "on": on });
        change(&desk, turn).unwrap();
    };
    turn(false);
    desk.talk(&session, "three");
    assert_eq!(times(), 1);
    turn(true);
    desk.talk(&session, "four");
    assert_eq!(times(), 2);
    assert_eq!(desk.words(&session), ["one", "two", "three", "four"]);

    let folder = kestrel::usage::default_dir().unwrap();
    let project = canonical(desk.project.path());
    let noted = || {
        let report = kestrel::usage::report(&folder, 1, Some(&project)).unwrap();
        serde_json::to_value(report.total).unwrap()
    };
    let before = noted();
    desk.talk(&session, "five");
    let after = noted();
    assert_ne!(before, after);
    let off = json!({ "type": "set", "name": "usage_log", "value": false });
    change(&desk, off).unwrap();
    desk.talk(&session, "six");
    assert_eq!(noted(), after);
}

#[test]
fn skills_are_added_and_removed_as_they_were_shown() {
    let desk = desk("", |_| say("ok"));
    let session = desk.new_session();
    desk.talk(&session, "one");
    let from = tempfile::tempdir().unwrap();
    let file = from.path().join("skills/deploy-it/SKILL.md");
    std::fs::create_dir_all(file.parent().unwrap()).unwrap();
    let text = "---\nname: deploy-it\ndescription: Deploys it\n---\nDeploy.\n";
    std::fs::write(&file, text).unwrap();
    let source = from.path().to_str().unwrap();
    let found = skills::look(source).unwrap();
    let digest = &found.skills[0].digest;
    let project = canonical(desk.project.path());
    for everywhere in [false, true] {
        let add = json!({
            "type": "addSkills",
            "source": source,
            "chosen": { "deploy-it": digest },
            "everywhere": everywhere,
        });
        // It is not what the user has seen.
        std::fs::write(&file, format!("{text}And more.\n")).unwrap();
        assert!(change(&desk, add.clone()).is_err());
        std::fs::write(&file, text).unwrap();

        let of = |view: settings::SettingsView| {
            let skill = view.skills.into_iter().find(|s| s.name == "deploy-it");
            skill.map(|s| (s.origin, s.is_own, s.is_on))
        };
        let origin = match everywhere {
            true => settings::SkillOrigin::User,
            false => settings::SkillOrigin::Project,
        };
        assert_eq!(of(change(&desk, add).unwrap()), Some((origin, true, true)));
        let in_project = project.join(".kestrel/skills/deploy-it/SKILL.md");
        assert_eq!(in_project.is_file(), !everywhere);

        // It can be used in a session that was open before.
        let is_usable = || {
            desk.backend.renew_session(&session.session_id).unwrap();
            let now = desk.backend.inspector(&session.session_id).unwrap();
            now.details
                .skills
                .iter()
                .any(|skill| skill.name == "deploy-it")
        };
        assert!(is_usable());
        let remove = json!({
            "type": "removeSkill",
            "name": "deploy-it",
            "everywhere": everywhere,
        });
        assert_eq!(of(change(&desk, remove.clone()).unwrap()), None);
        assert!(!is_usable());
        assert!(change(&desk, remove).is_err());
    }
}

#[test]
fn says_what_would_stop_with_the_app() {
    let (gate, model) = gated("slow");
    let desk = desk("", model);
    let session = desk.new_session();
    let work = || {
        let work = desk.backend.at_work();
        (work.sessions, work.commands)
    };
    assert_eq!(work(), (0, 0));
    desk.send(&session, "slow");
    assert_eq!(work(), (1, 0));
    gate.open();
    while desk.wait("idle")["sessionId"] != json!(session.session_id) {}
    assert_eq!(work(), (0, 0));
}

#[test]
fn sessions_are_found_by_what_was_said() {
    let desk = desk("", |_| say("The answer is blue"));
    let session = desk.new_session();
    desk.talk(&session, "What is the color?");
    let root = desk.project.path();
    let found = desk.backend.search_sessions(root, "ANSWER blue").unwrap();
    assert_eq!(found[0].id, session.session_id);
    assert!(found[0].excerpt.contains("blue"));
    assert!(desk
        .backend
        .search_sessions(root, "green")
        .unwrap()
        .is_empty());
}

#[test]
fn a_model_that_the_user_added_is_chosen_with_its_address_and_key() {
    let desk = desk("", |_| say("ok"));
    let text = std::fs::read_to_string(desk._settings.path().join("kestrel.toml")).unwrap();
    let address = text.lines().find(|line| line.starts_with("base_url"));
    let address = address.unwrap().split('"').nth(1).unwrap();
    let model = json!({ "type": "addModel", "alias": "house", "spec": "compatible/big", "address": address, "key": "made-up-house-key" });
    change(&desk, model).unwrap();
    let session = desk.new_session();
    let models = desk.backend.list_models(Some(&session.session_id)).unwrap();
    let own = models.iter().find(|m| m.spec == "compatible/big").unwrap();
    assert!(own.has_credentials);
    // Nobody signed in to the others.
    assert!(!models.iter().any(|m| m.provider == "anthropic"));
    desk.backend
        .switch_model(&session.session_id, &own.choice)
        .unwrap();
    desk.wait("idle");
    desk.talk(&session, "hi");
    let asked = desk.asked.lock().unwrap()[0].clone();
    assert_eq!(asked["model"], "big");
    assert!(asked["key"].to_string().contains("made-up-house-key"));
    // The key is not in the file.
    let text = std::fs::read_to_string(desk._settings.path().join("kestrel.toml")).unwrap();
    assert!(!text.contains("made-up-house-key"));
}

/// Writes a file that is named after what the user says, such as `a.txt` for "a".
fn writes(request: &Value) -> Value {
    if last_message(request)["role"] == "tool" {
        return say("done");
    }
    let words = last_words(request);
    let file = format!("{}.txt", words.lines().next().unwrap());
    call("write_file", json!({ "path": file, "content": "one\n" }))
}

#[test]
fn going_back_puts_files_back_and_keeps_a_copy() {
    let desk = desk("", writes);
    let session = desk.new_session();
    let id = &session.session_id;
    let mode = PermissionMode::WorkspaceWrite;
    desk.backend.set_permission_mode(id, mode).unwrap();
    desk.wait("idle");
    for word in ["a", "b", "c"] {
        desk.talk(&session, word);
    }
    let exists = |name: &str| desk.project.path().join(name).exists();
    let earlier = desk.backend.earlier_messages(id).unwrap();
    let texts: Vec<_> = earlier.iter().map(|m| m.text.as_str()).collect();
    assert_eq!(texts, ["c", "b", "a"]);

    // Only the message that the user saw there.
    assert!(desk.backend.go_back(id, 2, "a", false).is_err());
    assert!(desk.backend.go_back(id, 0, "c", false).is_err());
    assert!(desk.backend.go_back(id, 4, "a", false).is_err());
    assert_eq!(desk.words(&session), ["a", "b", "c"]);

    let back = desk.backend.go_back(id, 1, "c", true).unwrap();
    assert!(back.files.is_empty() && exists("c.txt"));
    // What was kept is newer than this message too, so it goes now.
    let mut back = desk.backend.go_back(id, 1, "b", false).unwrap();
    back.files.sort();
    assert_eq!(back.files, ["b.txt", "c.txt"], "{:?}", back.notes);
    let there = ["a.txt", "b.txt", "c.txt"].map(exists);
    assert_eq!(there, [true, false, false], "{:?}", back.notes);
    assert_eq!(back.opened.snapshot.session_id, *id);
    assert_eq!(back.opened.messages[0].text, "a");
    assert_eq!(desk.words(&session), ["a"]);

    // It goes on from there, and both conversations as they were are still in the list.
    desk.talk(&session, "d");
    assert_eq!(desk.words(&session), ["a", "d"]);
    let project = desk.backend.open_workspace(desk.project.path()).unwrap();
    let copies: Vec<_> = project.sessions.iter().filter(|s| s.is_copy).collect();
    assert_eq!(copies.len(), 2);
    let mut words = Vec::new();
    for copy in copies {
        let copy = desk
            .backend
            .open_session(desk.project.path(), &copy.id)
            .unwrap();
        words.push(desk.words(&copy.snapshot).join(" "));
    }
    words.sort();
    assert_eq!(words, ["a b", "a b c"]);
}

#[test]
fn a_message_is_the_same_in_the_chat_and_to_go_back_to() {
    let desk = desk("", |_| say("ok"));
    let commands = desk.project.path().join(".kestrel/commands");
    std::fs::create_dir_all(&commands).unwrap();
    std::fs::write(commands.join("greet.md"), "Say hello to $ARGUMENTS").unwrap();
    let session = desk.new_session();
    for text in ["  one\n\ntwo ", "/greet Ada", "same", "same"] {
        desk.talk(&session, text);
    }
    let earlier = desk.backend.earlier_messages(&session.session_id).unwrap();
    let mut texts: Vec<_> = earlier.into_iter().map(|m| m.text).collect();
    texts.reverse();
    assert_eq!(texts, ["one\n\ntwo", "/greet Ada", "same", "same"]);
    assert_eq!(desk.words(&session), texts);
}

#[test]
fn background_tasks_show_while_a_turn_runs_and_can_be_stopped() {
    let gate = Arc::new(Gate::new());
    let inside = gate.clone();
    let desk = desk(MANUAL, move |request| {
        let words = last_words(request);
        if words.contains("wait") {
            inside.wait();
        }
        if last_message(request)["role"] == "tool" || !words.starts_with("run ") {
            return say("ok");
        }
        call(
            "task_start",
            json!({ "command": &words[4..], "label": "a server" }),
        )
    });
    let session = desk.new_session();
    let id = &session.session_id;
    let run = |command: &str| {
        desk.send(&session, &format!("run {command}"));
        let request = desk.wait("approval")["requestId"].as_u64().unwrap();
        let once = ApprovalChoice::AllowOnce;
        assert!(desk.backend.resolve_approval(request, once, None));
        desk.wait("turn_finished");
        desk.wait("idle");
    };
    let tasks = || desk.backend.background_tasks(id).unwrap();
    assert!(tasks().is_empty());
    run("echo ready; sleep 60");
    run("echo over; exit 3");

    let end = Instant::now() + LONG;
    while tasks().iter().any(|t| t.output.is_empty()) || tasks()[1].state == "running" {
        assert!(Instant::now() < end, "{:?}", tasks());
        std::thread::sleep(Duration::from_millis(50));
    }
    // The one that runs comes first, though it is older.
    let [runs, ended] = &tasks()[..] else {
        panic!("{:?}", tasks())
    };
    assert_eq!((runs.state, runs.output.as_str()), ("running", "ready"));
    assert_eq!(runs.label.as_deref(), Some("a server"));
    assert_eq!((ended.state, ended.exit_code), ("ended", Some(3)));
    assert_eq!(ended.output, "over");

    // Another turn runs meanwhile. The model still hears of the end that the user has seen.
    desk.send(&session, "wait");
    desk.wait("started");
    let (inner, task) = (id.clone(), runs.id.clone());
    assert!(desk.is_quick(move |b| {
        let left = b.stop_task(&inner, &task).unwrap();
        assert!(left.iter().all(|task| task.state != "running"));
        assert!(b.stop_task(&inner, "nothing").is_err());
    }));
    gate.open();
    desk.wait("idle");
    let asked = desk.asked.lock().unwrap().last().unwrap().to_string();
    assert!(
        asked.contains("exit code 3") || asked.contains("exit 3"),
        "{asked}"
    );
}

#[test]
fn works_in_other_folders_that_the_user_names() {
    let other = tempfile::tempdir().unwrap();
    let other = kestrel::paths::PathExt::canonical(other.path()).unwrap();
    let file = other.join("a.txt");
    let path = file.display().to_string();
    let wanted = path.clone();
    let desk = desk(MANUAL, move |request| {
        if last_message(request)["role"] == "tool" || !last_words(request).starts_with("write") {
            return say("ok");
        }
        call("write_file", json!({ "path": wanted, "content": "new\n" }))
    });
    let session = desk.new_session();
    let id = &session.session_id;
    let read = |file: &str| desk.backend.read_file(desk.project.path(), file);
    assert!(read("a.txt").is_err());
    let now = desk.backend.add_folder(id, &other, false).unwrap();
    assert!(now.folders[0].of_session);

    desk.send(&session, "write");
    let request = desk.wait("approval")["requestId"].as_u64().unwrap();
    assert!(desk
        .backend
        .resolve_approval(request, ApprovalChoice::AllowOnce, None));
    desk.wait("idle");
    assert_eq!(std::fs::read_to_string(&file).unwrap(), "new\n");
    let shown = desk.backend.inspector(id).unwrap();
    assert!(
        shown.diff.contains(&path.replace('\\', "/")),
        "{}",
        shown.diff
    );
    assert!(read(&path).is_ok());

    // The next start has it again, but another session does not.
    let elsewhere = desk.new_session();
    assert!(elsewhere.folders.is_empty());
    desk.backend.renew_session(id).unwrap();
    change(
        &desk,
        json!({ "type": "set", "name": "verify", "value": false }),
    )
    .unwrap();
    let again = desk.backend.renew_session(id).unwrap().snapshot;
    assert_eq!(again.folders.len(), 1);

    let now = desk.backend.remove_folder(id, &other).unwrap();
    assert!(now.folders.is_empty() && read(&path).is_err());

    // For the whole project it is a setting.
    let now = desk.backend.add_folder(id, &other, true).unwrap();
    assert!(!now.folders[0].of_session);
    let other_id = &elsewhere.session_id;
    let there = desk.backend.renew_session(other_id).unwrap().snapshot;
    assert_eq!(there.folders.len(), 1);
    let view = change(
        &desk,
        json!({ "type": "removeFolder", "folder": other, "everywhere": false }),
    );
    assert!(view.unwrap().folders.is_empty());
    let now = desk.backend.renew_session(id).unwrap().snapshot;
    assert!(now.folders.is_empty(), "{:?}", now.folders);
    let notes = now.notes.join("\n");
    assert!(notes.contains("in the menu of this session"), "{notes}");
    assert!(!notes.contains("/add-dir"), "{notes}");
    let add = |folder: &Path| change(&desk, json!({ "type": "addFolder", "folder": folder }));
    assert_eq!(add(&other).unwrap().folders.len(), 1);
    assert!(add(&other.join("missing")).is_err() && add(desk.project.path()).is_err());
}

#[test]
fn sessions_are_pinned_archived_deleted_and_moved() {
    let (gate, model) = gated("long");
    let desk = desk("", model);
    let here = desk.project.path().to_path_buf();
    let b = desk.backend.clone();
    let titles = || -> Vec<_> {
        let sessions = b.open_workspace(&here).unwrap().sessions.into_iter();
        sessions.map(|s| (s.title, s.is_pinned)).collect()
    };
    let session = |text: &str| {
        let session = desk.new_session();
        desk.talk(&session, text);
        session.session_id
    };
    let (one, two) = (session("one"), session("two"));
    b.pin_session(&here, &one, true).unwrap();
    assert_eq!(titles(), [("one".into(), true), ("two".into(), false)]);

    // An open one is closed for this, and comes back with its next message.
    b.archive_session(&here, &one, true).unwrap();
    assert_eq!(titles().len(), 1);
    assert_eq!(b.archived_sessions(&here).unwrap()[0].id, one);
    let again = b.open_session(&here, &one).unwrap().snapshot;
    desk.talk(&again, "three");
    assert_eq!(titles().len(), 2);

    let other = tempfile::tempdir().unwrap();
    assert_eq!(b.move_session(&here, &two, other.path()).unwrap(), two);
    assert_eq!(titles().len(), 1);
    let moved = b.open_session(other.path(), &two).unwrap();
    assert_eq!(moved.messages[0].text, "two");

    // Not while it works.
    let again = b.open_session(&here, &one).unwrap().snapshot;
    desk.send(&again, "long");
    let error = b.delete_session(&here, &one).unwrap_err().to_string();
    assert!(error.contains("still working"), "{error}");
    gate.open();
    desk.wait("idle");
    b.delete_session(&here, &one).unwrap();
    assert!(titles().is_empty() && b.open_session(&here, &one).is_err());
}

#[test]
fn a_session_remembers_how_much_the_model_thinks() {
    let desk = desk("", |_| say("ok"));
    let session = desk.new_session();
    desk.talk(&session, "one");
    let id = &session.session_id;
    let level = Some(ThinkingLevel::High);
    desk.backend.set_thinking_level(id, level).unwrap();
    let file = Session::load(&canonical(desk.project.path()), id).unwrap();
    assert_eq!(file.thinking, level);
}

#[test]
fn session_approvals_survive_renew_after_settings_change() {
    let desk = desk(MANUAL, |request| {
        if last_message(request)["role"] == "tool" || !last_words(request).starts_with("run ") {
            return say("ok");
        }
        call("bash", json!({ "command": "echo hi" }))
    });
    let session = desk.new_session();
    let id = &session.session_id;

    // First run prompts; user allows in this session.
    desk.send(&session, "run once");
    let request = desk.wait("approval")["requestId"].as_u64().unwrap();
    assert!(desk
        .backend
        .resolve_approval(request, ApprovalChoice::AlwaysSession, None));
    desk.wait("turn_finished");
    desk.wait("idle");

    // Change a setting and renew the session — session approval must survive.
    change(
        &desk,
        json!({ "type": "set", "name": "verify", "value": false }),
    )
    .unwrap();
    desk.backend.renew_session(id).unwrap();

    // Second identical command runs without prompting again.
    desk.talk(&session, "run again");
    assert!(desk.backend.open_interactions().approvals.is_empty());
}

#[test]
fn evicted_idle_session_reloads_transparently_for_fork_and_export() {
    let desk = desk("", |_| say("ok"));
    let first = desk.new_session();
    desk.talk(&first, "remember me");
    let first_id = first.session_id.clone();

    // Create 8 more sessions so the first idle session is evicted from the 6-session cache.
    for i in 0..8 {
        let s = desk.new_session();
        desk.talk(&s, &format!("other {i}"));
    }

    // Forking and exporting the evicted session should reload it automatically instead of erroring.
    let forked = desk.backend.fork_session(&first_id).unwrap();
    assert_eq!(forked.messages[0].text, "remember me");

    let exported = desk.backend.session_text(&first_id).unwrap();
    assert!(exported.contains("remember me"), "{exported}");
}

#[test]
fn the_interface_gets_all_that_a_tool_returned() {
    let desk = desk("", |request| {
        if last_message(request)["role"] == "tool" {
            return say("done");
        }
        call("read_file", json!({ "path": "long.txt" }))
    });
    let lines: String = (0..100).map(|n| format!("line {n}\n")).collect();
    std::fs::write(desk.project.path().join("long.txt"), lines).unwrap();
    let session = desk.new_session();
    desk.send(&session, "read it");
    let event = desk.wait("tool_call_completed")["event"].take();
    assert!(!event["preview"].as_str().unwrap().contains("line 99"));
    assert!(
        event["output"].as_str().unwrap().contains("line 99"),
        "{event}"
    );
    desk.wait("idle");
}

#[test]
fn deny_with_note_delivers_user_instruction_to_model() {
    let desk = desk(MANUAL, |request| {
        if last_message(request)["role"] == "tool" {
            return say("understood");
        }
        call("bash", json!({ "command": "npm test" }))
    });
    let session = desk.new_session();
    desk.send(&session, "run tests");
    let request = desk.wait("approval")["requestId"].as_u64().unwrap();
    assert!(desk.backend.resolve_approval(
        request,
        ApprovalChoice::Deny,
        Some("use pnpm test instead".into()),
    ));
    desk.wait("turn_finished");
    desk.wait("idle");

    let asked = desk.asked.lock().unwrap().last().unwrap().to_string();
    assert!(asked.contains("use pnpm test instead"), "{asked}");
}

#[test]
fn trust_workspace_preserves_sibling_session_background_tasks() {
    let desk = desk(MANUAL, |request| {
        if last_message(request)["role"] == "tool" || !last_words(request).starts_with("bg ") {
            return say("ok");
        }
        call(
            "task_start",
            json!({ "command": "echo alive; sleep 60", "label": "watcher" }),
        )
    });
    // Put an untrusted workspace config in place so trust_workspace has work to do.
    let kestrel_dir = desk.project.path().join(".kestrel");
    std::fs::create_dir_all(&kestrel_dir).unwrap();
    std::fs::write(kestrel_dir.join("config.toml"), "verify = false\n").unwrap();

    let first = desk.new_session();
    let second = desk.new_session();
    desk.send(&first, "bg start");
    let request = desk.wait("approval")["requestId"].as_u64().unwrap();
    assert!(desk
        .backend
        .resolve_approval(request, ApprovalChoice::AllowOnce, None));
    desk.wait("turn_finished");
    desk.wait("idle");

    // Trusting via the second session must not kill the first session's running background task.
    desk.backend.trust_workspace(&second.session_id).unwrap();
    let tasks = desk.backend.background_tasks(&first.session_id).unwrap();
    assert_eq!(tasks.len(), 1);
    assert_eq!(tasks[0].state, "running");
    desk.backend
        .stop_task(&first.session_id, &tasks[0].id)
        .unwrap();
}

#[test]
fn worktree_session_tracks_history_root_forks_merges_and_removes() {
    let desk = desk("", |_| say("done"));
    let project = desk.project.path();
    for args in [
        &["init", "-q"][..],
        &["config", "user.email", "test@example.com"],
        &["config", "user.name", "Test User"],
        &["config", "core.autocrlf", "false"],
    ] {
        assert!(std::process::Command::new("git")
            .current_dir(project)
            .args(args)
            .status()
            .unwrap()
            .success());
    }
    std::fs::write(project.join("hello.txt"), "v1\n").unwrap();
    assert!(std::process::Command::new("git")
        .current_dir(project)
        .args(["add", "."])
        .status()
        .unwrap()
        .success());
    assert!(std::process::Command::new("git")
        .current_dir(project)
        .args(["commit", "-q", "-m", "init"])
        .status()
        .unwrap()
        .success());

    let opened = desk
        .backend
        .create_worktree_session(project, Some("feat".into()))
        .unwrap();
    let snap = &opened.snapshot;
    assert_eq!(
        std::path::Path::new(&snap.history_root)
            .canonicalize()
            .unwrap(),
        project.canonicalize().unwrap()
    );
    assert_ne!(snap.workspace, snap.history_root);
    assert!(snap.worktree_id.is_some());
    assert!(snap.worktree_branch.is_some());

    // Run one turn so session history is persisted, then fork it — fork must succeed via history_root.
    desk.send(snap, "hello");
    desk.wait("turn_finished");
    desk.wait("idle");
    let forked = desk.backend.fork_session(&snap.session_id).unwrap();
    assert_ne!(forked.snapshot.session_id, snap.session_id);

    // Edit a file inside the worktree and merge it back into main project.
    std::fs::write(
        std::path::Path::new(&snap.workspace).join("hello.txt"),
        "v2\n",
    )
    .unwrap();
    let merged = desk
        .backend
        .merge_worktree(&snap.session_id, false)
        .unwrap();
    assert!(merged.merged, "expected clean merge: {}", merged.summary);
    // It only offers what works here.
    for wrong in ["/undo", "git checkout"] {
        assert!(!merged.summary.contains(wrong), "{}", merged.summary);
    }
    assert!(
        merged
            .summary
            .contains("(uncommitted in your working tree)"),
        "{}",
        merged.summary
    );
    assert_eq!(
        std::fs::read_to_string(project.join("hello.txt"))
            .unwrap()
            .trim(),
        "v2"
    );

    // Create a second worktree and discard it via remove_worktree.
    let second = desk
        .backend
        .create_worktree_session(project, Some("discard".into()))
        .unwrap();
    let wt_path = std::path::PathBuf::from(&second.snapshot.workspace);
    assert!(wt_path.is_dir());
    desk.backend
        .remove_worktree(&second.snapshot.session_id)
        .unwrap();
    assert!(!wt_path.exists());
}

fn commit_all(project: &Path) {
    std::fs::write(project.join("hello.txt"), "v1\n").unwrap();
    for args in [
        &["init", "-q"][..],
        &["config", "user.email", "test@example.com"],
        &["config", "user.name", "Test User"],
        &["config", "core.autocrlf", "false"],
        &["add", "."],
        &["commit", "-q", "-m", "init"],
    ] {
        let git = std::process::Command::new("git")
            .current_dir(project)
            .args(args)
            .status();
        assert!(git.unwrap().success(), "{args:?}");
    }
}

/// Writes the file that it is told to, without being asked.
fn writer() -> Desk {
    desk("default_mode = \"workspace-write\"", |request| {
        let words = last_words(request);
        let mut words = words.split_whitespace();
        let is_told = words.next() == Some("write") && last_message(request)["role"] != "tool";
        match words.next() {
            Some(file) if is_told => call("write_file", json!({ "path": file, "content": "x\n" })),
            _ => say("done"),
        }
    })
}

/// The same project and settings, as after the app was closed.
fn restarted(desk: Desk) -> Desk {
    desk.backend.shutdown();
    let options = BackendOptions {
        config_path: Some(desk._settings.path().join("kestrel.toml")),
        trust_store: Some(desk._settings.path().join("trusted.json")),
    };
    let (sender, events) = mpsc::channel();
    let interface = Arc::new(Interface(Mutex::new(sender)));
    let backend = EmbeddedKestrelBackend::with_options(interface.clone(), interface, options);
    Desk {
        backend,
        events,
        ..desk
    }
}

#[test]
fn a_worktree_session_stays_isolated_after_a_restart_and_a_fork() {
    let desk = writer();
    let project = canonical(desk.project.path());
    commit_all(&project);
    let first = desk.backend.create_worktree_session(&project, None);
    let first = first.unwrap().snapshot;
    let worktree = std::path::PathBuf::from(&first.workspace);
    desk.talk(&first, "write one.txt");
    assert!(worktree.join("one.txt").exists() && !project.join("one.txt").exists());
    std::fs::write(worktree.join("hello.txt"), "v2\n").unwrap();

    let fork = desk.backend.fork_session(&first.session_id).unwrap();
    let fork = fork.snapshot;
    assert_ne!(fork.session_id, first.session_id);
    // It has a worktree of its own, with the same files.
    let own = std::path::PathBuf::from(&fork.workspace);
    assert!(fork.worktree_id.is_some() && own != worktree && own != project);
    assert!(own.join("one.txt").exists());
    assert_eq!(
        std::fs::read_to_string(own.join("hello.txt")).unwrap(),
        "v2\n"
    );
    desk.talk(&fork, "write two.txt");
    assert!(own.join("two.txt").exists() && !worktree.join("two.txt").exists());
    // Going back keeps the conversation as it was in another session.
    let known = |desk: &Desk| -> Vec<String> {
        let opened = desk.backend.open_workspace(&project).unwrap();
        opened.sessions.into_iter().map(|s| s.id).collect()
    };
    let before = known(&desk);
    desk.backend
        .go_back(&fork.session_id, 1, "write two.txt", true)
        .unwrap();
    let copy = known(&desk).into_iter().find(|id| !before.contains(id));
    let copy = copy.unwrap();

    let desk = restarted(desk);
    for (n, (id, before)) in [
        (&first.session_id, &first),
        (&fork.session_id, &fork),
        (&copy, &fork),
    ]
    .into_iter()
    .enumerate()
    {
        let opened = desk.backend.open_session(&project, id).unwrap().snapshot;
        assert_eq!(opened.workspace, before.workspace, "session {n}");
        assert_eq!(opened.worktree_id, before.worktree_id, "session {n}");
        assert!(opened.worktree_branch.is_some(), "session {n}");
        let file = format!("after-{n}.txt");
        desk.talk(&opened, &format!("write {file}"));
        let place = Path::new(&opened.workspace);
        assert!(place.join(&file).exists() && !project.join(&file).exists());
    }
    let merged = desk.backend.merge_worktree(&fork.session_id, false);
    let merged = merged.unwrap();
    assert!(merged.merged && merged.cleaned_up, "{}", merged.summary);
    assert!(project.join("one.txt").exists() && project.join("after-2.txt").exists());
    // The other one is still there, and can be merged as well.
    assert!(worktree.is_dir() && !project.join("after-0.txt").exists());
    let merged = desk.backend.merge_worktree(&first.session_id, false);
    let merged = merged.unwrap();
    assert!(merged.merged && merged.cleaned_up, "{}", merged.summary);
    assert!(project.join("after-0.txt").exists() && project.join("two.txt").exists());

    // Their sessions go on in the project, and say so once.
    for says_so in [true, false] {
        let opened = desk.backend.open_session(&project, &first.session_id);
        let opened = opened.unwrap().snapshot;
        assert_eq!(Path::new(&opened.workspace), project);
        assert_eq!(opened.worktree_id, None);
        let said = opened.notes.iter().any(|note| note.contains("worktree"));
        assert_eq!(said, says_so, "{:?}", opened.notes);
        desk.talk(&opened, "write later.txt");
        desk.backend
            .archive_session(&project, &first.session_id, true)
            .unwrap();
        desk.backend
            .archive_session(&project, &first.session_id, false)
            .unwrap();
    }
    assert!(project.join("later.txt").exists());
}

#[test]
fn a_session_cannot_name_a_folder_that_is_no_worktree_of_its_project() {
    let desk = writer();
    let project = canonical(desk.project.path());
    commit_all(&project);
    let first = desk.backend.create_worktree_session(&project, None);
    let first = first.unwrap().snapshot;
    let notes = project.join(".kestrel/worktrees/sessions");
    desk.talk(&first, "hello");
    desk.backend
        .archive_session(&project, &first.session_id, true)
        .unwrap();
    desk.backend
        .archive_session(&project, &first.session_id, false)
        .unwrap();
    let elsewhere = tempfile::tempdir().unwrap();
    let place = elsewhere.path().display().to_string();
    std::fs::write(notes.join(&first.session_id), place).unwrap();
    let opened = desk.backend.open_session(&project, &first.session_id);
    assert_eq!(Path::new(&opened.unwrap().snapshot.workspace), project);
}

#[test]
fn a_worktree_session_survives_a_settings_change() {
    for is_used in [true, false] {
        let desk = writer();
        let project = canonical(desk.project.path());
        commit_all(&project);
        let session = desk.backend.create_worktree_session(&project, None);
        let session = session.unwrap().snapshot;
        if is_used {
            desk.talk(&session, "write one.txt");
        }
        // With another folder in the settings, it needs a new agent.
        let folder = tempfile::tempdir().unwrap();
        let add = json!({ "type": "addFolder", "folder": folder.path() });
        change(&desk, add).unwrap();
        desk.talk(&session, "write two.txt");

        let id = &session.session_id;
        let now = desk.backend.open_session(&project, id).unwrap().snapshot;
        assert_eq!(now.workspace, session.workspace);
        assert_eq!(now.history_root, session.history_root);
        assert_eq!(now.worktree_id, session.worktree_id);
        let listed = desk.backend.open_workspace(&project).unwrap().sessions;
        assert!(listed.iter().any(|s| &s.id == id), "used: {is_used}");
        let merged = desk.backend.merge_worktree(id, false).unwrap();
        assert!(merged.merged, "{}", merged.summary);
        assert!(project.join("two.txt").exists());
    }
}

#[test]
fn a_worktree_does_not_go_while_another_session_works_in_it() {
    let (gate, model) = gated("slow");
    let desk = desk("", model);
    let project = canonical(desk.project.path());
    commit_all(&project);
    let first = desk.backend.create_worktree_session(&project, None);
    let first = first.unwrap().snapshot;
    desk.talk(&first, "hi");
    // A fork has its own, but the copy from before going back does not.
    let id = &first.session_id;
    desk.backend.go_back(id, 1, "hi", true).unwrap();
    let listed = desk.backend.open_workspace(&project).unwrap().sessions;
    let copy = listed.into_iter().find(|s| &s.id != id).unwrap();
    let copy = desk.backend.open_session(&project, &copy.id).unwrap();
    assert_eq!(copy.snapshot.workspace, first.workspace);
    desk.send(&copy.snapshot, "slow");
    assert!(desk.backend.merge_worktree(id, false).is_err());
    assert!(desk.backend.remove_worktree(id).is_err());
    assert!(Path::new(&first.workspace).is_dir());
    gate.open();
    desk.wait("turn_finished");
    desk.wait("idle");
    desk.backend.remove_worktree(id).unwrap();
    assert!(!Path::new(&first.workspace).exists());
}

#[test]
fn a_fork_takes_along_all_that_is_not_committed() {
    let desk = writer();
    let project = canonical(desk.project.path());
    std::fs::write(project.join("gone.txt"), "x\n").unwrap();
    std::fs::write(project.join("data.bin"), [0, 1, 2, 255]).unwrap();
    commit_all(&project);
    // The user's own work, which is no part of what the session did.
    std::fs::write(project.join("hello.txt"), "mine\n").unwrap();
    let first = desk.backend.create_worktree_session(&project, None);
    let first = first.unwrap().snapshot;
    let worktree = Path::new(&first.workspace);
    desk.talk(&first, "write new/one.txt");
    std::fs::remove_file(worktree.join("gone.txt")).unwrap();
    std::fs::write(worktree.join("data.bin"), [9, 0, 255]).unwrap();

    let id = &first.session_id;
    let fork = desk.backend.fork_session(id).unwrap().snapshot;
    let own = Path::new(&fork.workspace);
    assert_ne!(own, worktree);
    assert!(fork.notes.is_empty(), "{:?}", fork.notes);
    assert!(own.join("new/one.txt").exists() && !own.join("gone.txt").exists());
    assert_eq!(std::fs::read(own.join("data.bin")).unwrap(), [9, 0, 255]);
    let text = std::fs::read_to_string(own.join("hello.txt")).unwrap();
    assert_eq!(text, "mine\n");
    // It is still not committed in either of them.
    for id in [id, &fork.session_id] {
        let diff = desk.backend.inspector(id).unwrap().diff;
        assert!(diff.contains("one.txt") && diff.contains("gone.txt"));
    }
    let merged = desk.backend.merge_worktree(&fork.session_id, false);
    let merged = merged.unwrap();
    assert!(merged.merged && merged.cleaned_up, "{}", merged.summary);
    assert!(project.join("new/one.txt").exists() && !project.join("gone.txt").exists());
    let text = std::fs::read_to_string(project.join("hello.txt")).unwrap();
    assert_eq!(text, "mine\n");

    // What cannot be copied is not left out without a word.
    #[cfg(unix)]
    {
        std::os::unix::fs::symlink("hello.txt", worktree.join("link")).unwrap();
        let trees = || {
            std::fs::read_dir(worktree.parent().unwrap())
                .unwrap()
                .count()
        };
        let before = trees();
        let fork = desk.backend.fork_session(id).unwrap().snapshot;
        assert_eq!(fork.workspace, first.workspace);
        assert!(fork.notes.iter().any(|note| note.contains("link")));
        assert_eq!(trees(), before);
    }
}
