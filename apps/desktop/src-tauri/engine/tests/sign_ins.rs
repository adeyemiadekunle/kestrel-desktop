//! A key for OpenAI and a sign-in with ChatGPT, side by side. In a file of its own, as the address
//! of OpenAI is set for the whole program.

// Windows looks for the user's folder in another way, so the keys would be real there.
#![cfg(unix)]

use kestrel_desktop_engine::backend::approvals::*;
use kestrel_desktop_engine::backend::events::*;
use kestrel_desktop_engine::backend::*;
use serde_json::json;
use std::sync::{mpsc, Arc, Mutex};
use std::time::Duration;

#[allow(dead_code)]
mod model;

struct Interface(Mutex<mpsc::Sender<Option<String>>>);

impl InteractionEmitter for Interface {
    fn emit_approval(&self, _: ApprovalRequestPayload) {}
    fn emit_question(&self, _: QuestionRequestPayload) {}
    fn emit_closed(&self, _: InteractionClosedPayload) {}
}

impl EventForwarder for Interface {
    fn emit_harness_event(&self, _: SessionHarnessEvent) {}
    fn emit_turn_error(&self, payload: SessionErrorEvent) {
        let error = serde_json::to_string(&payload).unwrap();
        let _ = self.0.lock().unwrap().send(Some(error));
    }
    fn emit_session_changed(&self, payload: SessionSnapshot) {
        if !payload.running {
            let _ = self.0.lock().unwrap().send(None);
        }
    }
    fn emit_message_started(&self, _: MessageStartedEvent) {}
    fn emit_messages_returned(&self, _: MessagesReturnedEvent) {}
}

#[test]
fn a_key_and_chatgpt_are_kept_switched_and_removed_on_their_own() {
    let home = tempfile::tempdir().unwrap();
    for name in ["HOME", "XDG_CONFIG_HOME", "XDG_DATA_HOME", "XDG_CACHE_HOME"] {
        std::env::set_var(name, home.path());
    }
    for name in ["OPENAI_API_KEY", "KESTREL_MODEL", "KESTREL_API_KEY"] {
        std::env::remove_var(name);
    }
    std::env::set_var("KESTREL_CREDENTIAL_STORE", "file");
    let asked = Arc::new(Mutex::new(Vec::new()));
    let url = model::serve(Arc::new(|_| model::say("ok")), asked.clone());
    std::env::set_var("OPENAI_BASE_URL", &url);

    // What a sign-in with ChatGPT leaves, without the browser.
    let session = json!({
        "access_token": "a", "token_endpoint": url, "client_id": "c",
        "exchanged_api_key": "made-up-of-chatgpt",
    });
    let record = json!({
        "location": "file", "provider": "openai-oauth", "base_url": url,
        "key": session.to_string(),
    });
    let file = kestrel::credentials::index_path().unwrap();
    assert!(file.starts_with(home.path()));
    std::fs::create_dir_all(file.parent().unwrap()).unwrap();
    let saved = json!({ "keys": { format!("openai-oauth@{url}"): record } });
    std::fs::write(&file, saved.to_string()).unwrap();

    let config = home.path().join("kestrel.toml");
    std::fs::write(&config, "default_model = \"openai/some-model\"\n").unwrap();
    let (sender, events) = mpsc::channel();
    let interface = Arc::new(Interface(Mutex::new(sender)));
    let options = BackendOptions {
        config_path: Some(config),
        trust_store: Some(home.path().join("trusted.json")),
    };
    let backend = EmbeddedKestrelBackend::with_options(interface.clone(), interface, options);
    let project = tempfile::tempdir().unwrap();
    let id = backend.create_session(project.path()).unwrap();
    let id = id.snapshot.session_id;

    let state = || {
        let all = backend.auth_status();
        let openai = all.into_iter().find(|p| p.provider == "openai").unwrap();
        let saved = openai.saved.into_iter().map(|one| (one.name, one.is_used));
        saved.collect::<Vec<_>>()
    };
    let both = |key: bool, chatgpt: bool| {
        vec![
            ("openai".to_string(), key),
            ("chatgpt".to_string(), chatgpt),
        ]
    };
    // The key that the next message of the open session goes out with.
    let sent_with = || {
        while events.try_recv().is_ok() {}
        let before = asked.lock().unwrap().len();
        backend
            .send_message(&id, "hi".into(), vec![], false)
            .unwrap();
        while asked.lock().unwrap().len() == before {
            let event = events.recv_timeout(Duration::from_secs(20)).unwrap();
            assert_eq!(event, None);
        }
        let end = std::time::Instant::now() + Duration::from_secs(20);
        while backend
            .open_session(project.path(), &id)
            .unwrap()
            .snapshot
            .running
        {
            assert!(std::time::Instant::now() < end, "the turn did not end");
            std::thread::sleep(Duration::from_millis(20));
        }
        let asked = asked.lock().unwrap();
        let key = asked[before]["key"].as_str().unwrap();
        key.rsplit(' ').next().unwrap().to_string()
    };

    assert_eq!(state(), [("chatgpt".to_string(), true)]);
    assert_eq!(sent_with(), "made-up-of-chatgpt");

    // A key that is added is used from then on.
    backend
        .auth_save("openai", "made-up-key-of-mine", None, false)
        .unwrap();
    assert_eq!(state(), both(true, false));
    assert_eq!(sent_with(), "made-up-key-of-mine");

    backend.auth_use("chatgpt").unwrap();
    assert_eq!(state(), both(false, true));
    assert_eq!(sent_with(), "made-up-of-chatgpt");

    backend.auth_use("openai").unwrap();
    assert_eq!(state(), both(true, false));
    assert_eq!(sent_with(), "made-up-key-of-mine");

    // Without the one that is used, the other is.
    backend.auth_remove("openai").unwrap();
    assert_eq!(state(), [("chatgpt".to_string(), true)]);
    assert_eq!(sent_with(), "made-up-of-chatgpt");

    backend
        .auth_save("openai", "made-up-key-of-mine", None, false)
        .unwrap();
    backend.auth_use("chatgpt").unwrap();
    backend.auth_remove("chatgpt").unwrap();
    assert_eq!(state(), [("openai".to_string(), true)]);
    assert_eq!(sent_with(), "made-up-key-of-mine");
    assert!(backend.auth_use("chatgpt").is_err());
}
