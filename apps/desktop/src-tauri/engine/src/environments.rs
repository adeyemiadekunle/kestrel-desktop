//! Where projects can be: on this computer, or in a Linux that a Windows computer has in WSL.
//!
//! The interface speaks to one engine and knows projects by their folder. For a project in a Linux,
//! [`Environments`] passes the call on to a helper there, and changes what the two sides name
//! differently: folders, and the numbers that each engine counts for itself.

use crate::backend::approvals::{
    EVENT_APPROVAL_REQUEST, EVENT_INTERACTION_CLOSED, EVENT_QUESTION_REQUEST,
};
use crate::backend::events::{EVENT_SESSION_CHANGED, EVENT_TURN_ERROR};
use crate::backend::BackendOptions;
use crate::calls::Engine;
use crate::link::{Ended, Link};
use crate::places::{in_wsl, is_on_a_drive, seen_from_windows};
use crate::terminal::EVENT_TERMINAL_EXIT;
use crate::wsl::Wsl;
use crate::Outlet;
use anyhow::{bail, ensure, Context, Result};
use serde_json::{json, Value};
use std::collections::HashMap;
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::{Arc, Mutex, MutexGuard};

/// Every helper gets a range of numbers of this size. They stay exact in JavaScript.
const RANGE: u64 = 1 << 40;

pub struct Environments {
    local: Engine,
    outlet: Arc<dyn Outlet>,
    /// Only on Windows.
    wsl: Option<Wsl>,
    /// By the name of the Linux, in lower case. Whoever starts one holds its lock.
    links: Mutex<HashMap<String, Arc<Slot>>>,
    known: Arc<Mutex<Known>>,
    started: AtomicU64,
}

/// Has the helper of a Linux, once it was needed.
type Slot = Mutex<Option<Arc<Remote>>>;

/// A helper that runs.
struct Remote {
    distro: String,
    /// Where its range of numbers begins.
    first: u64,
    link: Link,
}

/// What belongs to which Linux. What is not here belongs to this computer.
#[derive(Default)]
struct Known {
    /// With the last that was said about each.
    sessions: HashMap<String, (String, Value)>,
    /// What agents ask: the Linux, and the session.
    requests: HashMap<u64, (String, String)>,
    terminals: HashMap<String, String>,
}

impl Environments {
    pub fn new(outlet: Arc<dyn Outlet>, options: BackendOptions, wsl: Option<Wsl>) -> Self {
        Self {
            local: Engine::new(outlet.clone(), options),
            outlet,
            wsl,
            links: Mutex::default(),
            known: Arc::default(),
            started: AtomicU64::new(0),
        }
    }

    /// Does what the interface asks for, wherever that is, and waits until it is done.
    pub fn answer(&self, method: &str, params: Value) -> Result<Value> {
        match method {
            "environments" => return Ok(self.list()),
            "environment_home" => {
                let distro = params["distro"].as_str().unwrap_or_default();
                return Ok(self.wsl()?.home(distro)?.into());
            }
            "place_in_environment" => return self.place(&params),
            "open_interactions" => return self.open_interactions(params),
            "at_work" => return self.at_work(params),
            "versions" => {
                return Ok(json!({
                    "app": env!("CARGO_PKG_VERSION"),
                    "kestrel": env!("KESTREL_VERSION"),
                }))
            }
            _ => {}
        }
        let target = self.target(&params);
        if let Some(to) = params["to"].as_str() {
            let to = in_wsl(to).map(|(distro, _)| distro.to_lowercase());
            ensure!(
                self.wsl.is_none() || to == target.as_deref().map(str::to_lowercase),
                "A session cannot move to another system, as its files are not there."
            );
        }
        match target {
            Some(distro) => self.ask(&distro, method, params),
            None => self.local.answer(method, params),
        }
    }

    pub fn shutdown(&self) {
        let slots: Vec<_> = lock(&self.links).values().cloned().collect();
        std::thread::scope(|scope| {
            for slot in slots {
                // One that is just starting ends with its input, when the app is gone.
                scope.spawn(move || {
                    let remote = slot.try_lock().ok().and_then(|mut slot| slot.take());
                    if let Some(remote) = remote {
                        remote.link.close();
                    }
                });
            }
            self.local.shutdown();
        });
    }

    /// `null` where there is only this computer.
    fn list(&self) -> Value {
        let distros = self.wsl.as_ref().map(Wsl::distros);
        distros.map_or(Value::Null, |distros| json!({ "distros": distros }))
    }

    fn wsl(&self) -> Result<&Wsl> {
        self.wsl.as_ref().context("WSL is only on Windows")
    }

    /// How a folder is called if a project in it is to run in this Linux.
    fn place(&self, params: &Value) -> Result<Value> {
        let path = params["path"].as_str().unwrap_or_default();
        let distro = params["distro"].as_str().unwrap_or_default();
        if in_wsl(path).is_some() {
            return Ok(path.into());
        }
        ensure!(is_on_a_drive(path), "{distro} cannot reach {path}");
        let inside = self.remote(distro)?.inside(path)?;
        Ok(seen_from_windows(distro, &inside).into())
    }

    /// The Linux that a call is for. `None` is this computer.
    fn target(&self, params: &Value) -> Option<String> {
        self.wsl.as_ref()?;
        let text = |name: &str| params[name].as_str();
        if let Some(folder) = text("workspace").or_else(|| {
            // The path of a call about a session is one of its files.
            text("path").filter(|_| params["sessionId"].is_null())
        }) {
            return in_wsl(folder).map(|(distro, _)| distro.to_string());
        }
        let known = lock(&self.known);
        if let Some(session) = text("sessionId") {
            return known
                .sessions
                .get(session)
                .map(|(distro, _)| distro.clone());
        }
        if let Some(terminal) = text("terminalId") {
            return known.terminals.get(terminal).cloned();
        }
        let request = params["requestId"].as_u64()?;
        known
            .requests
            .get(&request)
            .map(|(distro, _)| distro.clone())
    }

    fn ask(&self, distro: &str, method: &str, mut params: Value) -> Result<Value> {
        let remote = self.remote(distro)?;
        for name in ["workspace", "path", "folder", "to", "cwd"] {
            if let Some(path) = params[name].as_str() {
                params[name] = remote.inside(path)?.into();
            }
        }
        if let Some(request) = params["requestId"].as_u64() {
            lock(&self.known).requests.remove(&request);
            // One of a helper that has ended.
            let Some(own) = request.checked_sub(remote.first) else {
                return Ok(false.into());
            };
            params["requestId"] = own.into();
        }
        if method == "terminal_run" {
            if let Some(terminal) = params["terminalId"].as_str() {
                let mut known = lock(&self.known);
                known.terminals.insert(terminal.into(), distro.into());
            }
        }
        let mut result = remote.link.call(method, params)?;
        let names: &[&str] = match method {
            "open_workspace" => &["path"],
            "terminal_run" => &["cwd"],
            _ => &[],
        };
        for name in names {
            rename(distro, &mut result[*name]);
        }
        if method == "shown_place" {
            rename(distro, &mut result);
        }
        take_snapshots(&self.known, distro, remote.first, &mut result);
        Ok(result)
    }

    fn open_interactions(&self, params: Value) -> Result<Value> {
        let mut all = self.local.answer("open_interactions", params)?;
        // Another one has nobody who could ask.
        for remote in self.running() {
            let Ok(mut there) = remote.link.call("open_interactions", json!({})) else {
                continue;
            };
            for kind in ["approvals", "questions"] {
                let Some(asked) = there[kind].as_array_mut() else {
                    continue;
                };
                for ask in asked.iter_mut() {
                    number(&self.known, &remote.distro, remote.first, ask);
                }
                if let Some(all) = all[kind].as_array_mut() {
                    all.append(asked);
                }
            }
        }
        Ok(all)
    }

    /// The helpers that run now.
    fn running(&self) -> Vec<Arc<Remote>> {
        let slots: Vec<_> = lock(&self.links).values().cloned().collect();
        let running = slots
            .iter()
            .filter_map(|slot| slot.try_lock().ok()?.clone());
        running.collect()
    }

    /// How much would stop with the app, here and in each Linux.
    fn at_work(&self, params: Value) -> Result<Value> {
        let mut all = self.local.answer("at_work", params)?;
        for remote in self.running() {
            let Ok(there) = remote.link.call("at_work", json!({})) else {
                continue;
            };
            for kind in ["sessions", "commands"] {
                let count = |of: &Value| of[kind].as_u64().unwrap_or(0);
                all[kind] = (count(&all) + count(&there)).into();
            }
        }
        Ok(all)
    }

    /// The helper in a Linux. It starts if it does not run yet, or no longer.
    fn remote(&self, distro: &str) -> Result<Arc<Remote>> {
        let slot = {
            let mut links = lock(&self.links);
            links.entry(distro.to_lowercase()).or_default().clone()
        };
        let mut slot = lock(&slot);
        if let Some(remote) = slot.as_ref().filter(|remote| !remote.link.is_over()) {
            return Ok(remote.clone());
        }
        let first = (self.started.fetch_add(1, Ordering::Relaxed) + 1) * RANGE;
        let link = self.wsl()?.start(
            distro,
            {
                let (known, outlet) = (self.known.clone(), self.outlet.clone());
                let distro = distro.to_string();
                move |event: &str, mut payload: Value| {
                    change_event(&known, &distro, first, event, &mut payload);
                    outlet.emit(event, payload);
                }
            },
            {
                let (known, outlet) = (self.known.clone(), self.outlet.clone());
                let distro = distro.to_string();
                move |ended: &Ended| give_up(&known, &*outlet, &distro, ended)
            },
        )?;
        let remote = Arc::new(Remote {
            distro: distro.into(),
            first,
            link,
        });
        *slot = Some(remote.clone());
        Ok(remote)
    }
}

impl Remote {
    /// What a folder is called in this Linux.
    fn inside(&self, path: &str) -> Result<String> {
        if let Some((distro, inside)) = in_wsl(path) {
            if !distro.eq_ignore_ascii_case(&self.distro) {
                bail!("{path} is in another Linux than {}.", self.distro);
            }
            return Ok(inside);
        }
        if !is_on_a_drive(path) {
            return Ok(path.into());
        }
        let there = self.link.call("linux_path", json!({ "path": path }))?;
        Ok(there.as_str().unwrap_or_default().into())
    }
}

fn rename(distro: &str, path: &mut Value) {
    if let Some(inside) = path.as_str() {
        *path = seen_from_windows(distro, inside).into();
    }
}

fn change_event(known: &Mutex<Known>, distro: &str, first: u64, event: &str, payload: &mut Value) {
    match event {
        EVENT_APPROVAL_REQUEST | EVENT_QUESTION_REQUEST => number(known, distro, first, payload),
        EVENT_INTERACTION_CLOSED => {
            if let Some(own) = payload["requestId"].as_u64() {
                lock(known).requests.remove(&(first + own));
                payload["requestId"] = (first + own).into();
            }
        }
        EVENT_TERMINAL_EXIT => rename(distro, &mut payload["cwd"]),
        EVENT_SESSION_CHANGED => take_snapshots(known, distro, first, payload),
        _ => {}
    }
}

/// Gives something that an agent asks a number that no other engine uses.
fn number(known: &Mutex<Known>, distro: &str, first: u64, ask: &mut Value) {
    let (Some(own), Some(session)) = (ask["requestId"].as_u64(), ask["sessionId"].as_str()) else {
        return;
    };
    let request = (distro.to_string(), session.to_string());
    lock(known).requests.insert(first + own, request);
    ask["requestId"] = (first + own).into();
}

/// Changes what is said about sessions, and remembers where they are.
fn take_snapshots(known: &Mutex<Known>, distro: &str, first: u64, value: &mut Value) {
    for place in ["", "/snapshot", "/opened/snapshot"] {
        let Some(snapshot) = value.pointer_mut(place) else {
            continue;
        };
        let (Some(session), Some(revision)) = (
            snapshot["sessionId"].as_str().map(String::from),
            snapshot["revision"].as_u64(),
        ) else {
            continue;
        };
        rename(distro, &mut snapshot["workspace"]);
        rename(distro, &mut snapshot["historyRoot"]);
        // A helper that started again counts from the beginning, and what it says is newer.
        snapshot["revision"] = (first + revision).into();
        let mut known = lock(known);
        let last = known.sessions.entry(session).or_default();
        let is_newer = last.1["revision"].as_u64().unwrap_or(0) < first + revision;
        if is_newer {
            *last = (distro.into(), snapshot.clone());
        }
    }
}

/// Says in every session of a Linux that nobody works there any more.
fn give_up(known: &Mutex<Known>, outlet: &dyn Outlet, distro: &str, ended: &Ended) {
    let (sessions, requests) = {
        let mut known = lock(known);
        known.terminals.retain(|_, there| there != distro);
        let mut requests = Vec::new();
        known.requests.retain(|id, (there, session)| {
            if there == distro {
                requests.push((*id, session.clone()));
            }
            there != distro
        });
        let sessions = known.sessions.values_mut();
        let working = sessions.filter(|(there, last)| there == distro && last["running"] == true);
        let sessions: Vec<Value> = working
            .map(|(_, last)| {
                last["running"] = false.into();
                last["stopping"] = false.into();
                last["queue"] = json!([]);
                last["revision"] = (last["revision"].as_u64().unwrap_or(0) + 1).into();
                last.clone()
            })
            .collect();
        (sessions, requests)
    };
    for (request, session) in requests {
        let closed = json!({ "requestId": request, "sessionId": session });
        outlet.emit(EVENT_INTERACTION_CLOSED, closed);
    }
    let words = match ended.words.as_str() {
        "" => String::new(),
        words => format!(" {words}"),
    };
    for snapshot in sessions {
        let error = format!("The connection to {distro} ended while Kestrel worked.{words}");
        let failed = json!({ "sessionId": snapshot["sessionId"], "error": error });
        outlet.emit(EVENT_TURN_ERROR, failed);
        outlet.emit(EVENT_SESSION_CHANGED, snapshot);
    }
}

fn lock<T>(mutex: &Mutex<T>) -> MutexGuard<'_, T> {
    mutex.lock().unwrap_or_else(|e| e.into_inner())
}
