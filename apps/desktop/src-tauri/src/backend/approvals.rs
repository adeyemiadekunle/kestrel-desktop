//! Interactive approval and `ask_user` question bridge between Kestrel worker threads
//! and the Tauri frontend.

use kestrel::policy::{ApprovalDecision, ApprovalHandler, Question};
use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::{mpsc, Arc, Mutex};

pub const EVENT_APPROVAL_REQUEST: &str = "kestrel://approval-request";
pub const EVENT_QUESTION_REQUEST: &str = "kestrel://question-request";

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ApprovalRequestPayload {
    pub request_id: u64,
    pub session_id: String,
    pub action_summary: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct QuestionRequestPayload {
    pub request_id: u64,
    pub session_id: String,
    pub text: String,
    pub options: Vec<String>,
    pub server: Option<String>,
    pub url: Option<String>,
}

#[derive(Debug, Clone, Copy, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum ApprovalChoice {
    AllowOnce,
    AlwaysSession,
    AlwaysSave,
    Deny,
}

impl From<ApprovalChoice> for ApprovalDecision {
    fn from(choice: ApprovalChoice) -> Self {
        match choice {
            ApprovalChoice::AllowOnce => ApprovalDecision::AllowOnce,
            ApprovalChoice::AlwaysSession => ApprovalDecision::AlwaysAllowCategory,
            ApprovalChoice::AlwaysSave => ApprovalDecision::AlwaysSave,
            ApprovalChoice::Deny => ApprovalDecision::Deny,
        }
    }
}

/// Sink used by [`InteractionBroker`] to deliver interactive prompts to the UI (or test harness).
pub trait InteractionEmitter: Send + Sync {
    fn emit_approval(&self, payload: ApprovalRequestPayload);
    fn emit_question(&self, payload: QuestionRequestPayload);
}

/// Coordinates pending interactive approval and question requests across all active sessions.
#[derive(Default)]
pub struct InteractionBroker {
    next_id: AtomicU64,
    approvals: Mutex<HashMap<u64, mpsc::Sender<ApprovalDecision>>>,
    questions: Mutex<HashMap<u64, mpsc::Sender<Option<String>>>>,
}

impl InteractionBroker {
    pub fn new() -> Arc<Self> {
        Arc::new(Self::default())
    }

    pub fn resolve_approval(&self, request_id: u64, choice: ApprovalChoice) -> bool {
        if let Some(tx) = self.approvals.lock().unwrap().remove(&request_id) {
            let _ = tx.send(choice.into());
            true
        } else {
            false
        }
    }

    pub fn resolve_question(&self, request_id: u64, answer: Option<String>) -> bool {
        if let Some(tx) = self.questions.lock().unwrap().remove(&request_id) {
            let clean = answer
                .map(|s| s.trim().to_string())
                .filter(|s| !s.is_empty());
            let _ = tx.send(clean);
            true
        } else {
            false
        }
    }

    /// Cancels every pending prompt cleanly (e.g. when the window closes).
    pub fn cancel_all(&self) {
        for (_, tx) in self.approvals.lock().unwrap().drain() {
            let _ = tx.send(ApprovalDecision::Deny);
        }
        for (_, tx) in self.questions.lock().unwrap().drain() {
            let _ = tx.send(None);
        }
    }
}

/// Per-session `ApprovalHandler` that routes both permission requests and `ask_user` prompts
/// to the Desktop UI while respecting mid-turn stop signals (`kestrel::turn::receive`).
pub struct DesktopApprovalHandler {
    session_id: String,
    broker: Arc<InteractionBroker>,
    emitter: Arc<dyn InteractionEmitter>,
}

impl DesktopApprovalHandler {
    pub fn new(
        session_id: String,
        broker: Arc<InteractionBroker>,
        emitter: Arc<dyn InteractionEmitter>,
    ) -> Arc<Self> {
        Arc::new(Self {
            session_id,
            broker,
            emitter,
        })
    }
}

impl ApprovalHandler for DesktopApprovalHandler {
    fn confirm(&self, action_summary: &str) -> bool {
        !matches!(self.decide(action_summary), ApprovalDecision::Deny)
    }

    fn decide(&self, action_summary: &str) -> ApprovalDecision {
        let request_id = self.broker.next_id.fetch_add(1, Ordering::Relaxed) + 1;
        let (tx, rx) = mpsc::channel();
        self.broker.approvals.lock().unwrap().insert(request_id, tx);
        self.emitter.emit_approval(ApprovalRequestPayload {
            request_id,
            session_id: self.session_id.clone(),
            action_summary: action_summary.to_string(),
        });
        match kestrel::turn::receive(&rx, None) {
            Some(decision) => decision,
            None => {
                self.broker.approvals.lock().unwrap().remove(&request_id);
                ApprovalDecision::Deny
            }
        }
    }

    fn can_ask(&self) -> bool {
        true
    }

    fn can_answer(&self) -> bool {
        true
    }

    fn ask(&self, question: &Question) -> Option<String> {
        let request_id = self.broker.next_id.fetch_add(1, Ordering::Relaxed) + 1;
        let (tx, rx) = mpsc::channel();
        self.broker.questions.lock().unwrap().insert(request_id, tx);
        self.emitter.emit_question(QuestionRequestPayload {
            request_id,
            session_id: self.session_id.clone(),
            text: question.text.clone(),
            options: question.options.clone(),
            server: question.server.clone(),
            url: question.url.clone(),
        });
        match kestrel::turn::receive(&rx, None) {
            Some(ans) => ans,
            None => {
                self.broker.questions.lock().unwrap().remove(&request_id);
                None
            }
        }
    }

    fn takes_own_words(&self) -> bool {
        true
    }

    fn opens_pages(&self) -> bool {
        false
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    struct TestEmitter {
        last_approval: Mutex<Option<ApprovalRequestPayload>>,
        last_question: Mutex<Option<QuestionRequestPayload>>,
    }

    impl InteractionEmitter for TestEmitter {
        fn emit_approval(&self, payload: ApprovalRequestPayload) {
            *self.last_approval.lock().unwrap() = Some(payload);
        }
        fn emit_question(&self, payload: QuestionRequestPayload) {
            *self.last_question.lock().unwrap() = Some(payload);
        }
    }

    #[test]
    fn broker_resolves_approval_and_question_roundtrips() {
        let broker = InteractionBroker::new();
        let emitter = Arc::new(TestEmitter {
            last_approval: Mutex::new(None),
            last_question: Mutex::new(None),
        });
        let handler = DesktopApprovalHandler::new("sess-1".into(), broker.clone(), emitter.clone());

        let broker_bg = broker.clone();
        let emitter_bg = emitter.clone();
        let t = std::thread::spawn(move || loop {
            if let Some(req) = emitter_bg.last_approval.lock().unwrap().clone() {
                broker_bg.resolve_approval(req.request_id, ApprovalChoice::AlwaysSession);
                break;
            }
            std::thread::sleep(std::time::Duration::from_millis(5));
        });
        let decision = handler.decide("run `cargo test`");
        t.join().unwrap();
        assert!(matches!(decision, ApprovalDecision::AlwaysAllowCategory));

        let broker_bg = broker.clone();
        let emitter_bg = emitter.clone();
        let t = std::thread::spawn(move || loop {
            if let Some(req) = emitter_bg.last_question.lock().unwrap().clone() {
                broker_bg.resolve_question(req.request_id, Some("PostgreSQL".into()));
                break;
            }
            std::thread::sleep(std::time::Duration::from_millis(5));
        });
        let q = Question::new("Database?", vec!["SQLite".into(), "PostgreSQL".into()]);
        let ans = handler.ask(&q);
        t.join().unwrap();
        assert_eq!(ans.as_deref(), Some("PostgreSQL"));
    }
}
