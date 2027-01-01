//! A stand-in for the model.

use serde_json::{json, Value};
use std::io::{Read, Write};
use std::sync::{Arc, Mutex};

pub type Model = Arc<dyn Fn(&Value) -> Value + Send + Sync>;

/// Answers like a company would, and keeps what it was asked.
pub fn serve(model: Model, asked: Arc<Mutex<Vec<Value>>>) -> String {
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
        // Such as for the list of models, which it does not have.
        if head.starts_with("GET ") {
            return write!(
                stream,
                "HTTP/1.1 404 Not Found\r\ncontent-length: 0\r\nconnection: close\r\n\r\n"
            );
        }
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

pub fn say(text: &str) -> Value {
    json!({ "content": text })
}

pub fn call(tool: &str, arguments: Value) -> Value {
    let function = json!({ "name": tool, "arguments": arguments.to_string() });
    json!({ "tool_calls": [{ "index": 0, "id": "c1", "type": "function", "function": function }] })
}

pub fn last_message(request: &Value) -> &Value {
    request["messages"].as_array().unwrap().last().unwrap()
}
