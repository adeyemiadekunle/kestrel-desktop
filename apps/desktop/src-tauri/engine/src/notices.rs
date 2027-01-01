//! What is worth a notification of the system, for a user who is in another program.

use crate::backend::approvals::{EVENT_APPROVAL_REQUEST, EVENT_QUESTION_REQUEST};
use crate::backend::events::{EVENT_SESSION_CHANGED, EVENT_TURN_ERROR};
use serde_json::Value;
use std::collections::HashMap;
use std::sync::Mutex;

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Notice {
    pub title: &'static str,
    /// The name of the project. What is said in a session stays out of it, as others may see the
    /// screen.
    pub project: String,
}

/// What was last heard of a session.
#[derive(Default)]
struct Last {
    revision: u64,
    project: String,
    is_running: bool,
    is_stopping: bool,
    has_failed: bool,
}

#[derive(Default)]
pub struct Notices(Mutex<HashMap<String, Last>>);

impl Notices {
    /// Takes in every event that the window gets, and says if the user should hear of it.
    pub fn hear(&self, event: &str, payload: &Value) -> Option<Notice> {
        let id = payload["sessionId"].as_str()?;
        let mut sessions = self.0.lock().unwrap_or_else(|e| e.into_inner());
        let title = match event {
            EVENT_APPROVAL_REQUEST | EVENT_QUESTION_REQUEST => "Kestrel needs your answer",
            EVENT_TURN_ERROR => {
                sessions.entry(id.into()).or_default().has_failed = true;
                return None;
            }
            EVENT_SESSION_CHANGED => {
                let last = sessions.entry(id.into()).or_default();
                let revision = payload["revision"].as_u64()?;
                // Events can overtake each other.
                if revision <= last.revision {
                    return None;
                }
                let now = Last {
                    revision,
                    project: name_of(payload["historyRoot"].as_str().unwrap_or_default()),
                    is_running: payload["running"] == true,
                    is_stopping: payload["stopping"] == true,
                    has_failed: false,
                };
                let before = std::mem::replace(last, now);
                if !before.is_running || last.is_running {
                    return None;
                }
                match (before.has_failed, before.is_stopping) {
                    (true, _) => "Kestrel ended with an error",
                    // The user did that.
                    (false, true) => return None,
                    (false, false) => "Kestrel is done",
                }
            }
            _ => return None,
        };
        let project = sessions.get(id).map(|last| last.project.clone());
        Some(Notice {
            title,
            project: project.unwrap_or_default(),
        })
    }
}

/// The last part of a path, which can be one of Windows or of Linux.
fn name_of(folder: &str) -> String {
    let mut parts = folder.rsplit(['/', '\\']);
    parts
        .find(|part| !part.is_empty())
        .unwrap_or_default()
        .into()
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    fn changed(revision: u64, running: bool, stopping: bool) -> Value {
        json!({
            "sessionId": "s", "revision": revision, "historyRoot": "/home/me/shop",
            "running": running, "stopping": stopping,
        })
    }

    fn titles(events: &[(&str, Value)]) -> Vec<&'static str> {
        let notices = Notices::default();
        let heard = events.iter().filter_map(|(e, said)| notices.hear(e, said));
        heard.map(|notice| notice.title).collect()
    }

    #[test]
    fn the_end_of_a_turn_is_told_once() {
        let change = |r, running| (EVENT_SESSION_CHANGED, changed(r, running, false));
        // Opening a session is no end.
        assert!(titles(&[change(1, false), change(2, false)]).is_empty());
        let events = [change(1, true), change(2, true), change(3, false)];
        assert_eq!(titles(&events), ["Kestrel is done"]);
        // An older event comes late.
        let events = [change(1, true), change(3, false), change(2, true)];
        assert_eq!(titles(&events), ["Kestrel is done"]);
        let more = [&events[..], &[change(4, false)]].concat();
        assert_eq!(titles(&more), ["Kestrel is done"]);
    }

    #[test]
    fn a_stop_by_the_user_is_not_told_but_an_error_is() {
        let start = (EVENT_SESSION_CHANGED, changed(1, true, false));
        let stop = (EVENT_SESSION_CHANGED, changed(2, true, true));
        let end = (EVENT_SESSION_CHANGED, changed(3, false, false));
        let error = (EVENT_TURN_ERROR, json!({ "sessionId": "s", "error": "x" }));
        assert!(titles(&[start.clone(), stop, end.clone()]).is_empty());
        let failed = titles(&[start.clone(), error.clone(), end.clone()]);
        assert_eq!(failed, ["Kestrel ended with an error"]);
        // The next message in the queue went well.
        let next = (EVENT_SESSION_CHANGED, changed(2, true, false));
        assert_eq!(titles(&[start, error, next, end]), ["Kestrel is done"]);
    }

    #[test]
    fn a_question_is_told_with_the_name_of_the_project_only() {
        let notices = Notices::default();
        notices.hear(EVENT_SESSION_CHANGED, &changed(1, true, false));
        for event in [EVENT_APPROVAL_REQUEST, EVENT_QUESTION_REQUEST] {
            let asked = json!({ "sessionId": "s", "requestId": 1, "summary": "secret" });
            let notice = notices.hear(event, &asked).unwrap();
            assert_eq!(notice.title, "Kestrel needs your answer");
            assert_eq!(notice.project, "shop");
        }
        assert_eq!(name_of(r"\\wsl.localhost\Ubuntu\home\me\shop\"), "shop");
        assert_eq!(name_of(""), "");
    }
}
