//! Interactive approval and `ask_user` question bridge between Kestrel worker threads
//! and the Tauri frontend.

use kestrel::policy::{ApprovalDecision, ApprovalHandler, ChannelApprovalHandler, Question};
use serde::{Deserialize, Serialize};
use std::collections::{BTreeMap, HashSet};
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::{mpsc, Arc, Mutex};

pub const EVENT_APPROVAL_REQUEST: &str = "kestrel://approval-request";
pub const EVENT_QUESTION_REQUEST: &str = "kestrel://question-request";
pub const EVENT_INTERACTION_CLOSED: &str = "kestrel://interaction-closed";

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ApprovalRequestPayload {
    pub request_id: u64,
    pub session_id: String,
    pub action_summary: String,
    /// What "always" covers for the rest of the session, such as "this exact command".
    pub always_label: String,
    /// What can be saved for good. `None` if this cannot.
    pub save_label: Option<String>,
    /// Estimated risk level ("high", "medium", "low") derived from the action summary.
    pub risk: Option<String>,
    /// Whether this action requests network access or opens an external website.
    pub uses_network: bool,
    /// Target file path when approving a file write or deletion.
    pub target_path: Option<String>,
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

/// Nobody waits for this answer any more: it was given, or the turn is over.
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct InteractionClosedPayload {
    pub request_id: u64,
    pub session_id: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct OpenInteractions {
    pub approvals: Vec<ApprovalRequestPayload>,
    pub questions: Vec<QuestionRequestPayload>,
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

/// Delivers what the agent asks to the interface, or to a test.
pub trait InteractionEmitter: Send + Sync {
    fn emit_approval(&self, payload: ApprovalRequestPayload);
    fn emit_question(&self, payload: QuestionRequestPayload);
    fn emit_closed(&self, payload: InteractionClosedPayload);
}

type Waiting<Request, Answer> = Mutex<BTreeMap<u64, (Request, mpsc::Sender<Answer>)>>;

/// Everything that agents of all sessions ask right now.
#[derive(Default)]
pub struct InteractionBroker {
    next_id: AtomicU64,
    approvals: Waiting<ApprovalRequestPayload, ApprovalDecision>,
    questions: Waiting<QuestionRequestPayload, Option<String>>,
}

impl InteractionBroker {
    pub fn new() -> Arc<Self> {
        Arc::new(Self::default())
    }

    fn new_id(&self) -> u64 {
        self.next_id.fetch_add(1, Ordering::Relaxed) + 1
    }

    /// Returns whether somebody still waited for this.
    pub fn resolve_approval(
        &self,
        request_id: u64,
        choice: ApprovalChoice,
        note: Option<String>,
    ) -> bool {
        let decision = match choice {
            ApprovalChoice::Deny => {
                match note.as_deref().map(str::trim).filter(|s| !s.is_empty()) {
                    Some(text) => ApprovalDecision::DenyWithNote(text.to_string()),
                    None => ApprovalDecision::Deny,
                }
            }
            other => other.into(),
        };
        let waiting = self.approvals.lock().unwrap().remove(&request_id);
        waiting.is_some_and(|(_, reply)| reply.send(decision).is_ok())
    }

    pub fn resolve_question(&self, request_id: u64, answer: Option<String>) -> bool {
        let answer = answer.map(|s| s.trim().to_string());
        let answer = answer.filter(|s| !s.is_empty());
        let waiting = self.questions.lock().unwrap().remove(&request_id);
        waiting.is_some_and(|(_, reply)| reply.send(answer).is_ok())
    }

    pub fn open(&self) -> OpenInteractions {
        let approvals = self.approvals.lock().unwrap();
        let questions = self.questions.lock().unwrap();
        OpenInteractions {
            approvals: approvals.values().map(|(ask, _)| ask.clone()).collect(),
            questions: questions.values().map(|(ask, _)| ask.clone()).collect(),
        }
    }

    /// Declines everything, as when the window closes.
    pub fn cancel_all(&self) {
        for (_, reply) in std::mem::take(&mut *self.approvals.lock().unwrap()).into_values() {
            let _ = reply.send(ApprovalDecision::Deny);
        }
        for (_, reply) in std::mem::take(&mut *self.questions.lock().unwrap()).into_values() {
            let _ = reply.send(None);
        }
    }
}

/// Asks the user on behalf of one session, and stops waiting when its turn is stopped.
pub struct DesktopApprovalHandler {
    session_id: String,
    broker: Arc<InteractionBroker>,
    emitter: Arc<dyn InteractionEmitter>,
    /// What the user allowed for the rest of the session (shared across agent rebuilds, `4d`).
    always_allowed: Arc<Mutex<HashSet<String>>>,
}

impl DesktopApprovalHandler {
    pub fn new(
        session_id: String,
        broker: Arc<InteractionBroker>,
        emitter: Arc<dyn InteractionEmitter>,
    ) -> Arc<Self> {
        Self::with_allowed(session_id, broker, emitter, Arc::default())
    }

    pub fn with_allowed(
        session_id: String,
        broker: Arc<InteractionBroker>,
        emitter: Arc<dyn InteractionEmitter>,
        always_allowed: Arc<Mutex<HashSet<String>>>,
    ) -> Arc<Self> {
        Arc::new(Self {
            session_id,
            broker,
            emitter,
            always_allowed,
        })
    }

    fn close(&self, request_id: u64) {
        self.emitter.emit_closed(InteractionClosedPayload {
            request_id,
            session_id: self.session_id.clone(),
        });
    }
}

/// Shows characters that could hide a part of what the user is asked to approve.
fn visible(text: &str) -> String {
    let mut out = String::with_capacity(text.len());
    for c in text.chars() {
        let hides = matches!(c, '\u{200b}'..='\u{200f}' | '\u{202a}'..='\u{202e}' | '\u{2060}'..='\u{2069}' | '\u{feff}');
        match c {
            '\n' | '\t' => out.push(c),
            _ if c.is_control() || hides => out.extend(c.escape_unicode()),
            _ => out.push(c),
        }
    }
    out
}

/// Derives structured risk, network, and path metadata for `ApprovalCard` badges.
fn classify_approval(summary: &str) -> (Option<String>, bool, Option<String>) {
    let lower = summary.to_ascii_lowercase();
    let uses_network = lower.contains("with network access")
        || lower.starts_with("open website")
        || lower.contains("https://")
        || lower.contains("http://");
    let target_path = summary
        .strip_prefix("write to trusted config ")
        .or_else(|| summary.strip_prefix("write to "))
        .and_then(|rest| rest.lines().next())
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(ToString::to_string);
    let is_high = lower.contains("[destructive]")
        || lower.contains("deletes the file")
        || lower.contains("trusted config")
        || lower.contains("rm -rf")
        || lower.contains("git push")
        || lower.contains("git reset --hard")
        || lower.contains("sudo ")
        || lower.contains("curl ")
        || lower.contains("wget ");
    let is_medium = uses_network
        || lower.starts_with("run ")
        || lower.starts_with("use external tool")
        || target_path.is_some();
    let risk = if is_high {
        Some("high".to_string())
    } else if is_medium {
        Some("medium".to_string())
    } else {
        Some("low".to_string())
    };
    (risk, uses_network, target_path)
}

impl ApprovalHandler for DesktopApprovalHandler {
    fn confirm(&self, action_summary: &str) -> bool {
        self.decide(action_summary).is_allowed()
    }

    fn decide(&self, action_summary: &str) -> ApprovalDecision {
        let category = ChannelApprovalHandler::category_for_summary(action_summary);
        if self.always_allowed.lock().unwrap().contains(&category) {
            return ApprovalDecision::AllowOnce;
        }
        let request_id = self.broker.new_id();
        let (reply, answer) = mpsc::channel();
        let cleaned = visible(action_summary);
        let (risk, uses_network, target_path) = classify_approval(&cleaned);
        let ask = ApprovalRequestPayload {
            request_id,
            session_id: self.session_id.clone(),
            action_summary: cleaned,
            always_label: ChannelApprovalHandler::always_label(action_summary).into(),
            save_label: ChannelApprovalHandler::save_label(action_summary).map(Into::into),
            risk,
            uses_network,
            target_path,
        };
        let waiting = (ask.clone(), reply);
        let mut approvals = self.broker.approvals.lock().unwrap();
        approvals.insert(request_id, waiting);
        drop(approvals);
        self.emitter.emit_approval(ask);
        let decision = kestrel::turn::receive(&answer, None);
        self.broker.approvals.lock().unwrap().remove(&request_id);
        self.close(request_id);
        match decision {
            // Kestrel leaves it to the handler to remember this.
            Some(ApprovalDecision::AlwaysAllowCategory) => {
                self.always_allowed.lock().unwrap().insert(category);
                ApprovalDecision::AllowOnce
            }
            Some(decision) => decision,
            None => ApprovalDecision::Deny,
        }
    }

    fn can_ask(&self) -> bool {
        true
    }

    fn can_answer(&self) -> bool {
        true
    }

    fn ask(&self, question: &Question) -> Option<String> {
        let request_id = self.broker.new_id();
        let (reply, answer) = mpsc::channel();
        let ask = QuestionRequestPayload {
            request_id,
            session_id: self.session_id.clone(),
            text: visible(&question.text),
            options: question.options.clone(),
            server: question.server.clone(),
            url: question.url.clone(),
        };
        let waiting = (ask.clone(), reply);
        let mut questions = self.broker.questions.lock().unwrap();
        questions.insert(request_id, waiting);
        drop(questions);
        self.emitter.emit_question(ask);
        let answer = kestrel::turn::receive(&answer, None);
        self.broker.questions.lock().unwrap().remove(&request_id);
        self.close(request_id);
        answer?
    }

    fn takes_own_words(&self) -> bool {
        true
    }

    /// The interface opens the page when the user chooses to.
    fn opens_pages(&self) -> bool {
        false
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::time::Duration;

    /// Answers by itself, and counts what it was asked.
    struct User {
        broker: Arc<InteractionBroker>,
        choice: ApprovalChoice,
        asked: Mutex<Vec<String>>,
        closed: Mutex<Vec<u64>>,
    }

    impl InteractionEmitter for User {
        fn emit_approval(&self, ask: ApprovalRequestPayload) {
            assert_eq!(self.broker.open().approvals.len(), 1);
            self.asked.lock().unwrap().push(ask.action_summary);
            self.broker
                .resolve_approval(ask.request_id, self.choice, None);
        }
        fn emit_question(&self, ask: QuestionRequestPayload) {
            let last = ask.options.last().cloned();
            self.broker.resolve_question(ask.request_id, last);
        }
        fn emit_closed(&self, closed: InteractionClosedPayload) {
            self.closed.lock().unwrap().push(closed.request_id);
        }
    }

    fn user(choice: ApprovalChoice) -> (Arc<User>, Arc<DesktopApprovalHandler>) {
        let broker = InteractionBroker::new();
        let user = Arc::new(User {
            broker: broker.clone(),
            choice,
            asked: Mutex::default(),
            closed: Mutex::default(),
        });
        let handler = DesktopApprovalHandler::new("s".into(), broker, user.clone());
        (user, handler)
    }

    #[test]
    fn always_for_the_session_is_remembered_for_that_command_only() {
        let (user, handler) = user(ApprovalChoice::AlwaysSession);
        for _ in 0..2 {
            assert!(handler.confirm("run command `cargo test`"));
        }
        assert_eq!(user.asked.lock().unwrap().len(), 1);
        assert!(handler.confirm("run command `cargo publish`"));
        assert_eq!(user.asked.lock().unwrap().len(), 2);
        assert_eq!(*user.closed.lock().unwrap(), [1, 2]);
        assert!(handler.broker.open().approvals.is_empty());
    }

    #[test]
    fn answers_questions_and_shows_hidden_characters() {
        let (user, handler) = user(ApprovalChoice::Deny);
        let question = Question::new("Database?", vec!["SQLite".into(), "PostgreSQL".into()]);
        assert_eq!(handler.ask(&question).as_deref(), Some("PostgreSQL"));
        assert!(!handler.confirm("run command `ls \u{202e}fr- mr`"));
        assert!(user.asked.lock().unwrap()[0].contains("\\u{202e}"));
    }

    #[test]
    fn a_stopped_turn_closes_what_it_asked() {
        struct Nobody(Mutex<mpsc::Sender<u64>>, Mutex<Vec<u64>>);
        impl InteractionEmitter for Nobody {
            fn emit_approval(&self, ask: ApprovalRequestPayload) {
                self.0.lock().unwrap().send(ask.request_id).unwrap();
            }
            fn emit_question(&self, _: QuestionRequestPayload) {}
            fn emit_closed(&self, closed: InteractionClosedPayload) {
                self.1.lock().unwrap().push(closed.request_id);
            }
        }
        let (asked, ids) = mpsc::channel();
        let nobody = Arc::new(Nobody(Mutex::new(asked), Mutex::default()));
        let broker = InteractionBroker::new();
        let handler = DesktopApprovalHandler::new("s".into(), broker.clone(), nobody.clone());
        let signal = kestrel::turn::StopSignal::for_project(None);
        let turn = signal.clone();
        let agent = std::thread::spawn(move || {
            let _turn = kestrel::turn::join(Some(turn));
            handler.confirm("run command `sleep 9`")
        });
        let id = ids.recv_timeout(Duration::from_secs(5)).unwrap();
        signal.stop();
        assert!(!agent.join().unwrap());
        assert_eq!(*nobody.1.lock().unwrap(), [id]);
        assert!(!broker.resolve_approval(id, ApprovalChoice::AllowOnce, None));
    }

    #[test]
    fn deny_with_note_delivers_user_instruction() {
        struct Denier(Arc<InteractionBroker>);
        impl InteractionEmitter for Denier {
            fn emit_approval(&self, ask: ApprovalRequestPayload) {
                self.0.resolve_approval(
                    ask.request_id,
                    ApprovalChoice::Deny,
                    Some("use pnpm instead".into()),
                );
            }
            fn emit_question(&self, _: QuestionRequestPayload) {}
            fn emit_closed(&self, _: InteractionClosedPayload) {}
        }
        let broker = InteractionBroker::new();
        let handler =
            DesktopApprovalHandler::new("s".into(), broker.clone(), Arc::new(Denier(broker)));
        assert_eq!(
            handler.decide("run command `npm install`"),
            ApprovalDecision::DenyWithNote("use pnpm instead".into())
        );
    }
}
