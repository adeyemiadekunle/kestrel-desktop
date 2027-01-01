//! Turns a saved conversation into what the chat shows of it.

use super::types::{HydratedImage, HydratedMessage, HydratedTool};
use kestrel::llm::types::{Message, Role};
use kestrel::session::Said;
use kestrel_sdk::{ContentPart, Session};

/// How messages start that Kestrel writes in the user's name, for the model.
const ADDED: [&str; 2] = ["[harness", "Attached image(s) from tool output:"];
const SUMMARY: &str = "<conversation_summary>";
const KEPT: &str = "<user_message>";
const OUTPUT_LIMIT: usize = 4000;

/// The conversation as the user saw it, with the tool calls and their results.
pub fn hydrate(session: &Session) -> Vec<HydratedMessage> {
    // Kestrel knows which words are the user's own, and which command they typed. It gives them in
    // the order of the messages.
    let mut own = session.transcript().into_iter().filter_map(|said| {
        if let Said::User(text) = said {
            Some(text)
        } else {
            None
        }
    });
    let mut chat = Chat::default();
    for message in &session.messages {
        match message.role {
            Role::System => {}
            Role::User => chat.add_user(message, &mut own),
            Role::Assistant => chat.add_assistant(message),
            Role::Tool => chat.add_results(message),
        }
    }
    chat.0
}

#[derive(Default)]
struct Chat(Vec<HydratedMessage>);

impl Chat {
    fn push(&mut self, role: &str, text: String) -> &mut HydratedMessage {
        self.0.push(HydratedMessage {
            id: format!("hist-{}", self.0.len() + 1),
            role: role.into(),
            text,
            thinking: None,
            tools: Vec::new(),
            images: Vec::new(),
        });
        self.0.last_mut().expect("one was just added")
    }

    fn add_user(&mut self, message: &Message, own: &mut impl Iterator<Item = String>) {
        let mut texts = message.parts.iter().filter_map(|part| match part {
            ContentPart::Text { text } => Some(text.as_str()),
            _ => None,
        });
        let first = texts.next().unwrap_or_default();
        if first.starts_with(SUMMARY) {
            let note = "Kestrel summarized the messages before this point.";
            self.push("system", note.into());
            for _ in texts.filter(|text| holds_words(text)) {
                if let Some(text) = own.next() {
                    self.push("user", text);
                }
            }
            return;
        }
        if ADDED.iter().any(|start| first.starts_with(start)) {
            return;
        }
        let words = first.split("\n\n<hook_context>").next().unwrap_or(first);
        let text = if words.trim().is_empty() {
            String::new()
        } else {
            own.next().unwrap_or_else(|| words.trim().to_string())
        };
        let images: Vec<_> = message.parts.iter().filter_map(image).collect();
        if !text.is_empty() || !images.is_empty() {
            self.push("user", text).images = images;
        }
    }

    fn add_assistant(&mut self, message: &Message) {
        let (mut texts, mut thoughts, mut tools) = (Vec::new(), Vec::new(), Vec::new());
        for part in &message.parts {
            match part {
                ContentPart::Text { text } if !text.trim().is_empty() => texts.push(text.as_str()),
                ContentPart::Thinking { text, .. } if !text.trim().is_empty() => {
                    thoughts.push(text.as_str());
                }
                ContentPart::ToolCall(call) => tools.push(HydratedTool {
                    id: call.id.clone(),
                    name: call.name.clone(),
                    arguments: call.arguments.clone(),
                    output_text: None,
                    status: "ok".into(),
                }),
                _ => {}
            }
        }
        if texts.is_empty() && thoughts.is_empty() && tools.is_empty() {
            return;
        }
        // What is said after a tool call comes below it, so it starts a new entry.
        let goes_on = |last: &&mut HydratedMessage| {
            last.role == "assistant" && (last.tools.is_empty() || texts.is_empty())
        };
        let entry = match self.0.last_mut().filter(goes_on) {
            Some(_) => self.0.last_mut().expect("it was just there"),
            None => self.push("assistant", String::new()),
        };
        append(&mut entry.text, &texts.join("\n\n"));
        let mut thinking = entry.thinking.take().unwrap_or_default();
        append(&mut thinking, &thoughts.join("\n\n"));
        entry.thinking = (!thinking.is_empty()).then_some(thinking);
        entry.tools.extend(tools);
    }

    fn add_results(&mut self, message: &Message) {
        for part in &message.parts {
            let ContentPart::ToolResult(result) = part else {
                continue;
            };
            let calls = self.0.iter_mut().rev().flat_map(|m| m.tools.iter_mut());
            let mut open = calls.filter(|t| t.output_text.is_none());
            if let Some(tool) = open.find(|t| t.id == result.tool_call_id) {
                tool.output_text = Some(result.content.chars().take(OUTPUT_LIMIT).collect());
                tool.status = if result.is_error { "error" } else { "ok" }.into();
            }
        }
    }
}

fn holds_words(text: &str) -> bool {
    let kept = text.strip_prefix(KEPT).map(str::trim_end);
    kept.is_some_and(|t| {
        !t.strip_suffix("</user_message>")
            .unwrap_or(t)
            .trim()
            .is_empty()
    })
}

fn image(part: &ContentPart) -> Option<HydratedImage> {
    match part {
        ContentPart::Image {
            media_type,
            data_base64,
        } => Some(HydratedImage {
            media_type: media_type.clone(),
            data_base64: data_base64.clone(),
        }),
        _ => None,
    }
}

fn append(to: &mut String, more: &str) {
    if !to.is_empty() && !more.is_empty() {
        to.push_str("\n\n");
    }
    to.push_str(more);
}

#[cfg(test)]
mod tests {
    use super::*;
    use kestrel::llm::types::{ToolCall, ToolResultData};
    use serde_json::json;

    fn text(text: &str) -> ContentPart {
        ContentPart::Text { text: text.into() }
    }

    fn message(role: Role, parts: Vec<ContentPart>) -> Message {
        Message { role, parts }
    }

    fn call(id: &str, name: &str) -> ContentPart {
        ContentPart::ToolCall(ToolCall {
            id: id.into(),
            name: name.into(),
            arguments: json!({"path": "src/lib.rs"}),
            thought_signature: None,
        })
    }

    fn result(id: &str, content: &str, is_error: bool) -> Message {
        let result = ToolResultData {
            tool_call_id: id.into(),
            name: "read_file".into(),
            content: content.into(),
            is_error,
        };
        message(Role::Tool, vec![ContentPart::ToolResult(result)])
    }

    fn session(messages: Vec<Message>) -> Session {
        let mut session = Session::new("openai/made-up", std::env::temp_dir());
        session.messages = messages;
        session
    }

    #[test]
    fn shows_only_what_the_user_wrote() {
        let mut talk = session(vec![
            Message::system("rules"),
            message(
                Role::User,
                vec![
                    text("Fix the total"),
                    text("<workspace_state>\nGit branch: main\n</workspace_state>"),
                    text("<available_skills>\n- code-review\n</available_skills>"),
                ],
            ),
            Message::assistant_text("Done."),
            Message::user("[harness] Go on."),
            Message::user("Review it with care\n\n<hook_context>\nsecret\n</hook_context>"),
        ]);
        talk.remember_command("/review", "Review it with care");
        let shown = hydrate(&talk);
        let words: Vec<_> = shown.iter().map(|m| (&*m.role, &*m.text)).collect();
        let wanted = [
            ("user", "Fix the total"),
            ("assistant", "Done."),
            ("user", "/review"),
        ];
        assert_eq!(words, wanted);
    }

    #[test]
    fn a_summary_becomes_a_note_and_keeps_the_users_words() {
        let shown = hydrate(&session(vec![
            message(
                Role::User,
                vec![
                    text("<conversation_summary>\nsecret notes\n</conversation_summary>"),
                    text("<user_message>\nAdd a test\n</user_message>"),
                ],
            ),
            Message::user("And run it"),
        ]));
        let words: Vec<_> = shown.iter().map(|m| (&*m.role, &*m.text)).collect();
        assert_eq!(words[0].0, "system");
        assert!(!words[0].1.contains("secret"));
        assert_eq!(words[1..], [("user", "Add a test"), ("user", "And run it")]);
    }

    #[test]
    fn pairs_results_with_their_calls_and_keeps_the_order() {
        let thought = ContentPart::Thinking {
            text: "Look first".into(),
            signature: None,
        };
        let shown = hydrate(&session(vec![
            Message::user("Fix it"),
            message(
                Role::Assistant,
                vec![thought, text("I look."), call("a", "read_file")],
            ),
            result("a", "fn add()", false),
            message(Role::Assistant, vec![call("b", "edit_file")]),
            result("b", "no such text", true),
            Message::assistant_text("That failed."),
        ]));
        assert_eq!(shown.len(), 3);
        assert_eq!(shown[1].thinking.as_deref(), Some("Look first"));
        assert_eq!(shown[1].text, "I look.");
        let tools: Vec<_> = shown[1]
            .tools
            .iter()
            .map(|t| (&*t.name, &*t.status))
            .collect();
        assert_eq!(tools, [("read_file", "ok"), ("edit_file", "error")]);
        assert_eq!(
            shown[1].tools[1].output_text.as_deref(),
            Some("no such text")
        );
        assert_eq!(shown[2].text, "That failed.");
    }
}
