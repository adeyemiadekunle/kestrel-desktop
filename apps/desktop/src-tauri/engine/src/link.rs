//! The connection to a [`helper`](crate::helper): lines of JSON, through its input and output.

use anyhow::{anyhow, Context, Result};
use serde_json::{json, Value};
use std::collections::HashMap;
use std::io::{BufRead, BufReader, Read, Write};
use std::process::{Child, ChildStdin, Command, Stdio};
use std::sync::{mpsc, Arc, Mutex, MutexGuard};
use std::time::{Duration, Instant};

/// A Linux that was not in use takes a while to start.
const START: Duration = Duration::from_secs(90);
/// The helper saves its sessions first.
const END: Duration = Duration::from_secs(6);

/// Why a helper is not there, or no longer.
#[derive(Debug, Clone, Default)]
pub struct Ended {
    pub code: Option<i32>,
    /// The last that it wrote besides its answers.
    pub words: String,
}

type Answer = Result<Value, String>;

#[derive(Default)]
struct Waiting {
    ended: Option<Ended>,
    calls: HashMap<u64, mpsc::Sender<Answer>>,
    next: u64,
}

pub struct Link {
    input: Mutex<Option<ChildStdin>>,
    child: Arc<Mutex<Child>>,
    waiting: Arc<Mutex<Waiting>>,
}

impl Link {
    /// Starts a helper, and returns once it is ready. `on_end` is only called after that.
    pub fn start(
        mut command: Command,
        on_event: impl Fn(&str, Value) + Send + 'static,
        on_end: impl FnOnce(&Ended) + Send + 'static,
    ) -> Result<Self, Ended> {
        let failed = |e: std::io::Error| Ended {
            code: None,
            words: e.to_string(),
        };
        command.stdin(Stdio::piped()).stdout(Stdio::piped());
        let mut child = command.stderr(Stdio::piped()).spawn().map_err(failed)?;
        let input = child.stdin.take();
        let output = child.stdout.take();
        let words = Arc::new(Mutex::new(String::new()));
        let reader = child.stderr.take().map(|pipe| {
            let words = words.clone();
            std::thread::spawn(move || read_lines(pipe, |line| add(&words, line)))
        });
        let child = Arc::new(Mutex::new(child));
        let waiting: Arc<Mutex<Waiting>> = Arc::default();
        let (ready, is_ready) = mpsc::channel();
        let link = Self {
            input: Mutex::new(input),
            child: child.clone(),
            waiting: waiting.clone(),
        };
        std::thread::spawn(move || {
            let mut on_end = Some(on_end);
            let mut was_ready = false;
            if let Some(output) = output {
                read_lines(output, |line| {
                    let Ok(Value::Object(mut line)) = serde_json::from_slice::<Value>(line) else {
                        // Windows writes here too, such as that there is no such Linux.
                        return add(&words, line);
                    };
                    if line.contains_key("hello") {
                        was_ready = true;
                        let _ = ready.send(());
                    } else if let Some(Value::String(event)) = line.get("event") {
                        let event = event.clone();
                        on_event(&event, line.remove("payload").unwrap_or_default());
                    } else if let Some(id) = line.get("id").and_then(Value::as_u64) {
                        let answer = match line.remove("error") {
                            Some(error) => Err(error.as_str().unwrap_or_default().into()),
                            None => Ok(line.remove("result").unwrap_or_default()),
                        };
                        if let Some(caller) = lock(&waiting).calls.remove(&id) {
                            let _ = caller.send(answer);
                        }
                    }
                });
            }
            if let Some(reader) = reader {
                let _ = reader.join();
            }
            let ended = Ended {
                code: wait(&child, END).flatten(),
                words: lock(&words).trim().to_string(),
            };
            let mut waiting = lock(&waiting);
            waiting.ended = Some(ended.clone());
            // Whoever waits learns of it, as nobody can send an answer any more.
            waiting.calls.clear();
            drop(waiting);
            if let Some(on_end) = on_end.take().filter(|_| was_ready) {
                on_end(&ended);
            }
        });
        match is_ready.recv_timeout(START) {
            Ok(()) => Ok(link),
            Err(mpsc::RecvTimeoutError::Timeout) => {
                let _ = lock(&link.child).kill();
                Err(Ended {
                    code: None,
                    words: "it does not answer".into(),
                })
            }
            // The other end is gone a moment before the reason is there.
            Err(mpsc::RecvTimeoutError::Disconnected) => Err(link.reason()),
        }
    }

    pub fn is_over(&self) -> bool {
        lock(&self.waiting).ended.is_some()
    }

    fn reason(&self) -> Ended {
        let start = Instant::now();
        while start.elapsed() < END * 2 {
            if let Some(ended) = &lock(&self.waiting).ended {
                return ended.clone();
            }
            std::thread::sleep(Duration::from_millis(5));
        }
        Ended::default()
    }

    /// Asks the helper for something, and waits for its answer.
    pub fn call(&self, method: &str, params: Value) -> Result<Value> {
        let (caller, answer) = mpsc::channel();
        let id = {
            let mut waiting = lock(&self.waiting);
            anyhow::ensure!(waiting.ended.is_none(), "the connection is over");
            waiting.next += 1;
            let id = waiting.next;
            waiting.calls.insert(id, caller);
            id
        };
        let line = json!({ "id": id, "method": method, "params": params });
        let sent = {
            let mut input = lock(&self.input);
            let input = input.as_mut().context("the connection is over")?;
            writeln!(input, "{line}").and_then(|()| input.flush())
        };
        if sent.is_err() {
            lock(&self.waiting).calls.remove(&id);
        }
        sent.context("the connection is over")?;
        let answer = answer
            .recv()
            .map_err(|_| anyhow!("the connection ended before there was an answer"))?;
        answer.map_err(|text| anyhow!(text))
    }

    /// Lets the helper end, and waits until it has saved its work.
    pub fn close(&self) {
        *lock(&self.input) = None;
        if wait(&self.child, END).is_none() {
            let _ = lock(&self.child).kill();
        }
    }
}

/// Waits for the end of a program, without keeping others from ending it. `None` if it goes on.
fn wait(child: &Mutex<Child>, limit: Duration) -> Option<Option<i32>> {
    let start = Instant::now();
    loop {
        match lock(child).try_wait() {
            Ok(Some(status)) => return Some(status.code()),
            Ok(None) if start.elapsed() < limit => {}
            Ok(None) => return None,
            Err(_) => return Some(None),
        }
        std::thread::sleep(Duration::from_millis(10));
    }
}

fn read_lines(pipe: impl Read, mut take: impl FnMut(&[u8])) {
    let mut pipe = BufReader::new(pipe);
    let mut line = Vec::new();
    while matches!(pipe.read_until(b'\n', &mut line), Ok(1..)) {
        take(&line);
        line.clear();
    }
}

fn add(words: &Mutex<String>, line: &[u8]) {
    const LIMIT: usize = 2_000;
    let mut words = lock(words);
    words.push_str(&words_of(line));
    let mut from = words.len().saturating_sub(LIMIT);
    while !words.is_char_boundary(from) {
        from += 1;
    }
    words.drain(..from);
}

/// What `wsl.exe` wrote. Older versions write UTF-16, whatever they are asked for.
pub fn words_of(output: &[u8]) -> String {
    if !output.contains(&0) {
        return String::from_utf8_lossy(output).into_owned();
    }
    // A line that was split from others can begin with the second half of the line break.
    let output = output.strip_prefix(&[0]).unwrap_or(output);
    let units = output.chunks(2).map(|pair| {
        let high = pair.get(1).copied().unwrap_or(0);
        u16::from_le_bytes([pair[0], high])
    });
    let text = char::decode_utf16(units).map(|c| c.unwrap_or(char::REPLACEMENT_CHARACTER));
    text.filter(|c| *c != '\u{feff}').collect()
}

fn lock<T>(mutex: &Mutex<T>) -> MutexGuard<'_, T> {
    mutex.lock().unwrap_or_else(|e| e.into_inner())
}
