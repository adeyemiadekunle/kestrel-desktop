//! Streams Kestrel `HarnessEvent` items to the Desktop UI.

use kestrel_sdk::{EventSink, HarnessEvent};
use serde::Serialize;
use serde_json::Value;
use std::sync::Arc;

pub const EVENT_HARNESS: &str = "kestrel://harness-event";
pub const EVENT_TURN_ERROR: &str = "kestrel://turn-error";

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

pub trait EventForwarder: Send + Sync {
    fn emit_harness_event(&self, payload: SessionHarnessEvent);
    fn emit_turn_error(&self, payload: SessionErrorEvent);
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
        if let Ok(value) = serde_json::to_value(event) {
            self.forwarder.emit_harness_event(SessionHarnessEvent {
                session_id: self.session_id.clone(),
                event: value,
            });
        }
    }
}
