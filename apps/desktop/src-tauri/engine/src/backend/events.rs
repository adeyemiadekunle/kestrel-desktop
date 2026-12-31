//! Tells the interface what happens in the sessions.

use super::types::{PromptImageInput, SessionSnapshot};
use kestrel_sdk::{EventSink, HarnessEvent};
use serde::Serialize;
use serde_json::Value;
use std::sync::Arc;

pub const EVENT_HARNESS: &str = "kestrel://harness-event";
pub const EVENT_TURN_ERROR: &str = "kestrel://turn-error";
pub const EVENT_SESSION_CHANGED: &str = "kestrel://session-changed";
pub const EVENT_MESSAGE_STARTED: &str = "kestrel://message-started";
pub const EVENT_MESSAGES_RETURNED: &str = "kestrel://messages-returned";

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SessionHarnessEvent {
    pub session_id: String,
    pub event: Value,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SessionErrorEvent {
    pub session_id: String,
    pub error: String,
}

/// A message of the user starts a turn.
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct MessageStartedEvent {
    pub session_id: String,
    pub text: String,
    pub images: Vec<PromptImageOutput>,
}

/// Messages that the model never saw, because the turn before them was stopped or failed.
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct MessagesReturnedEvent {
    pub session_id: String,
    pub messages: Vec<ReturnedMessage>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ReturnedMessage {
    pub text: String,
    pub images: Vec<PromptImageOutput>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PromptImageOutput {
    pub media_type: String,
    pub data_base64: String,
}

impl From<&PromptImageInput> for PromptImageOutput {
    fn from(image: &PromptImageInput) -> Self {
        Self {
            media_type: image.media_type.clone(),
            data_base64: image.data_base64.clone(),
        }
    }
}

pub trait EventForwarder: Send + Sync {
    fn emit_harness_event(&self, payload: SessionHarnessEvent);
    fn emit_turn_error(&self, payload: SessionErrorEvent);
    fn emit_session_changed(&self, payload: SessionSnapshot);
    fn emit_message_started(&self, payload: MessageStartedEvent);
    fn emit_messages_returned(&self, payload: MessagesReturnedEvent);
}

pub struct SessionEventSink {
    session_id: String,
    forwarder: Arc<dyn EventForwarder>,
}

impl SessionEventSink {
    pub fn new(session_id: String, forwarder: Arc<dyn EventForwarder>) -> Self {
        Self {
            session_id,
            forwarder,
        }
    }
}

impl EventSink for SessionEventSink {
    fn on_event(&self, event: &HarnessEvent) {
        if let Ok(value) = with_output(event) {
            self.forwarder.emit_harness_event(SessionHarnessEvent {
                session_id: self.session_id.clone(),
                event: value,
            });
        }
    }
}

/// The JSON of an event, in which Kestrel has only the start of what a tool returned, with all of it.
fn with_output(event: &HarnessEvent) -> serde_json::Result<Value> {
    let mut value = serde_json::to_value(event)?;
    match event {
        HarnessEvent::ToolCallCompleted { output, .. } => value["output"] = output.as_str().into(),
        HarnessEvent::Subagent { event, .. } => value["event"] = with_output(event)?,
        _ => {}
    }
    Ok(value)
}
