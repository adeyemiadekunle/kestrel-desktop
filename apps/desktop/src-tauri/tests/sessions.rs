//! Sessions as the interface uses them, with a stand-in for the model.

use kestrel_desktop_lib::backend::approvals::*;
use kestrel_desktop_lib::backend::events::*;
use kestrel_desktop_lib::backend::*;
use kestrel_sdk::{PermissionMode, ThinkingLevel};
use serde_json::{json, Value};
use std::io::{Read, Write};
use std::path::Path;
use std::sync::{mpsc, Arc, Mutex, OnceLock};
use std::time::{Duration, Instant};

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

type Model = Arc<dyn Fn(&Value) -> Value + Send + Sync>;

/// Answers like a company would, and keeps what it was asked.
fn serve(model: Model, asked: Arc<Mutex<Vec<Value>>>) -> String {
    let listener = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
    let url = format!("http://{}/v1", listener.local_addr().unwrap());
    std::thread::spawn(move || {
        for stream in listener.incoming() {
            let (model, asked) = (model.clone(), asked.clone());
            std::thread::spawn(move || {
                let _ = answer(stream.unwrap(), &model, &asked);
            });
        }
    });
    url
}

fn answer(
    mut stream: std::net::TcpStream,
    model: &Model,
    asked: &Mutex<Vec<Value>>,
) -> std::io::Result<()> {
    let mut got = Vec::new();
    let mut part = [0; 8192];
    let mut request = loop {
        let count = stream.read(&mut part)?;
        if count == 0 {
            return Ok(());
        }
        got.extend_from_slice(&part[..count]);
        let text = String::from_utf8_lossy(&got).into_owned();
        let Some((head, body)) = text.split_once("\r\n\r\n") else {
            continue;
        };
        if let Ok(mut body) = serde_json::from_str::<Value>(body) {
            let is_key = |line: &&str| line.to_lowercase().starts_with("authorization:");
            body["key"] = head.lines().find(is_key).unwrap_or_default().into();
            break body;
        }
    };
    asked.lock().unwrap().push(request.clone());
    let delta = model(&request.take());
    let event = json!({
        "choices": [{ "delta": delta, "finish_reason": "stop" }],
        "usage": { "prompt_tokens": 1000, "completion_tokens": 5 },
    });
    let body = format!("data: {event}\n\ndata: [DONE]\n\n");
    write!(
        stream,
        "HTTP/1.1 200 OK\r\ncontent-type: text/event-stream\r\ncontent-length: {}\r\n\
         connection: close\r\n\r\n{body}",
        body.len()
    )
}

fn say(text: &str) -> Value {
    json!({ "content": text })
}

fn call(tool: &str, arguments: Value) -> Value {
    let function = json!({ "name": tool, "arguments": arguments.to_string() });
    json!({ "tool_calls": [{ "index": 0, "id": "c1", "type": "function", "function": function }] })
}

fn last_message(request: &Value) -> &Value {
    request["messages"].as_array().unwrap().last().unwrap()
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
    let desk = desk("", |request| {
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
    let error = desk.backend.undo(id).unwrap_err().to_string();
    assert!(error.contains("still working"), "{error}");

    let request = asked["requestId"].as_u64().unwrap();
    assert!(desk
        .backend
        .resolve_approval(request, ApprovalChoice::AllowOnce));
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
    assert!(shown.diff_note.unwrap().contains("not under Git"));
    assert_eq!(desk.backend.undo(id).unwrap().files, ["a.txt"]);
    assert!(!file.exists());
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
    assert!(desk.backend.unqueue_message(id, queue[1].id).unwrap());
    assert!(!desk.backend.unqueue_message(id, queue[1].id).unwrap());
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

    let desk = desk("", |_| say("ok"));
    let session = desk.new_session();
    assert_eq!(session.permission_mode, "interactive");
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
    let desk = desk("", |_| say("ok"));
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
        .auth_save("openai", "made-up-key-of-mine", Some(&url))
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
