//! One open session: its agent, the turn that runs, and the messages that wait for it.
//!
//! A turn holds the agent for as long as it runs, which can be hours. So whatever the interface
//! needs meanwhile is kept in [`Live`], which is only ever locked for a moment. The agent is never
//! locked while `Live` is.

use super::events::{
    EventForwarder, MessageStartedEvent, MessagesReturnedEvent, ReturnedMessage, SessionErrorEvent,
    SessionEventSink, SessionHarnessEvent,
};
use super::history::hydrate;
use super::types::*;
use anyhow::{anyhow, bail, Result};
use kestrel::checkpoint::CheckpointManager;
use kestrel::config::NO_MODEL;
use kestrel::plugins::PluginManager;
use kestrel::skills::SkillManager;
use kestrel::turn::{StopSignal, TurnControl};
use kestrel_sdk::{
    BackgroundTaskManager, BackgroundTaskState, ContentPart, HarnessConfig, HeadlessHarness,
    PermissionMode, TaskSummary, ThinkingLevel,
};
use serde_json::json;
use std::collections::VecDeque;
use std::io::{Read, Seek, SeekFrom};
use std::panic::AssertUnwindSafe;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::{Arc, Mutex, MutexGuard, TryLockError};
use std::time::{Duration, Instant};

const BUSY: &str = "Kestrel is still working in this session. Stop it, or wait until it is done.";

pub struct Queued {
    id: u64,
    text: String,
    images: Vec<PromptImageInput>,
}

impl Queued {
    fn returned(&self) -> ReturnedMessage {
        ReturnedMessage {
            text: self.text.clone(),
            images: self.images.iter().map(Into::into).collect(),
        }
    }
}

enum Work {
    Message(Queued),
    Compact(Option<String>),
}

/// Changes that wait for the end of the turn.
#[derive(Default)]
struct Changes {
    model: Option<String>,
    mode: Option<PermissionMode>,
    /// `Some(None)` goes back to what the settings say.
    thinking: Option<Option<ThinkingLevel>>,
}

impl Changes {
    fn is_empty(&self) -> bool {
        self.model.is_none() && self.mode.is_none() && self.thinking.is_none()
    }
}

struct Live {
    /// Set while a turn runs, or while the conversation is summarized.
    signal: Option<StopSignal>,
    queue: VecDeque<Queued>,
    next_id: u64,
    changes: Changes,
    /// What the user chose, which can be the name of a model in the settings.
    model_choice: String,
    /// What the user chose for this session alone.
    mode_choice: Option<PermissionMode>,
    thinking_choice: Option<Option<ThinkingLevel>>,
    snapshot: SessionSnapshot,
    messages: Vec<HydratedMessage>,
    details: SessionDetails,
    config: Arc<HarnessConfig>,
    checkpoints: Arc<CheckpointManager>,
    tasks: Arc<BackgroundTaskManager>,
    used_at: Instant,
    folders: Vec<PathBuf>,
}

pub struct ManagedSession {
    pub id: String,
    pub workspace: PathBuf,
    /// Parent project root where session history is stored (differs from `workspace` for worktrees).
    pub history_root: PathBuf,
    control: TurnControl,
    agent: Mutex<HeadlessHarness>,
    live: Mutex<Live>,
    /// Whether the settings have changed since its agent was made.
    is_stale: AtomicBool,
    events: Arc<dyn EventForwarder>,
}

/// Everything known about the agent, read while it is held.
struct Seen {
    snapshot: SessionSnapshot,
    messages: Vec<HydratedMessage>,
    details: SessionDetails,
    config: Arc<HarnessConfig>,
    checkpoints: Arc<CheckpointManager>,
    tasks: Arc<BackgroundTaskManager>,
    folders: Vec<PathBuf>,
}

impl ManagedSession {
    pub fn new(
        agent: HeadlessHarness,
        model_choice: String,
        events: Arc<dyn EventForwarder>,
    ) -> Arc<Self> {
        let seen = look_at(&agent);
        let inner = agent.inner();
        let session_id = inner.session.id.clone();
        let events_for_task = events.clone();
        let id_for_task = session_id.clone();
        agent.on_task_end(move |task| {
            events_for_task.emit_harness_event(SessionHarnessEvent {
                session_id: id_for_task.clone(),
                event: json!({
                    "type": "notice",
                    "text": task.news(),
                }),
            });
        });
        let history_root = inner.session.workspace_root.clone();
        Arc::new(Self {
            id: session_id,
            workspace: inner.policy.canonical_root.clone(),
            history_root,
            control: inner.control.clone(),
            agent: Mutex::new(agent),
            live: Mutex::new(Live {
                signal: None,
                queue: VecDeque::new(),
                next_id: 1,
                changes: Changes::default(),
                model_choice,
                mode_choice: None,
                thinking_choice: None,
                snapshot: seen.snapshot,
                messages: seen.messages,
                details: seen.details,
                config: seen.config,
                checkpoints: seen.checkpoints,
                tasks: seen.tasks,
                folders: seen.folders,
                used_at: Instant::now(),
            }),
            is_stale: AtomicBool::new(false),
            events,
        })
    }

    fn live(&self) -> MutexGuard<'_, Live> {
        self.live.lock().unwrap_or_else(|e| e.into_inner())
    }

    /// The agent, if no turn has it. Waits a little for something short to end.
    fn idle_agent(&self) -> Result<MutexGuard<'_, HeadlessHarness>> {
        let start = Instant::now();
        loop {
            if self.live().signal.is_some() {
                bail!(BUSY);
            }
            match self.agent.try_lock() {
                Ok(agent) => return Ok(agent),
                Err(TryLockError::Poisoned(e)) => return Ok(e.into_inner()),
                Err(TryLockError::WouldBlock) if start.elapsed() > Duration::from_secs(20) => {
                    bail!(BUSY)
                }
                Err(TryLockError::WouldBlock) => std::thread::sleep(Duration::from_millis(10)),
            }
        }
    }

    pub fn is_running(&self) -> bool {
        self.live().signal.is_some()
    }

    /// Whether it can be used in place of a new one.
    pub fn is_blank(&self) -> bool {
        if self.has_own_folders() {
            return false;
        }
        self.is_empty()
    }

    /// Whether nothing was said in it.
    pub fn is_empty(&self) -> bool {
        let live = self.live();
        live.signal.is_none() && live.messages.is_empty() && live.snapshot.turns_completed == 0
    }

    pub fn used_at(&self) -> Instant {
        self.live().used_at
    }

    pub fn touch(&self) {
        self.live().used_at = Instant::now();
    }

    /// Whether the user has given it anything that a new one would not have.
    fn has_own_folders(&self) -> bool {
        self.live()
            .snapshot
            .folders
            .iter()
            .any(|dir| dir.of_session)
    }

    /// Whether its agent has the plugins as they are now: the same ones, switched on and trusted.
    pub fn has_plugins(&self, now: &PluginManager) -> Result<bool> {
        let of = |plugins: &PluginManager| -> Vec<_> {
            let list = plugins.list().into_iter().map(|plugin| {
                let trust = plugin.trust.label().to_string();
                let text = plugin.manifest_sha256.clone();
                (plugin.manifest_path.clone(), text, plugin.enabled, trust)
            });
            list.collect()
        };
        Ok(of(&self.idle_agent()?.plugins()) == of(now))
    }

    /// Whether its agent has the skills as they are now. Those that are only switched on or off do
    /// not count, as the settings do that.
    pub fn has_skills(&self, config: &HarnessConfig) -> Result<bool> {
        let agent = self.idle_agent()?;
        let folders = agent.plugins().enabled_skill_dirs();
        let now = SkillManager::discover(&self.workspace, &folders);
        let of = |skills: SkillManager| -> Vec<_> {
            let skills = skills.chosen(config);
            let files = skills.list().into_iter().filter(|s| s.remote.is_none());
            let files = files.map(|s| {
                let about = s.meta.description.clone();
                (s.skill_file.clone(), about, s.body.clone())
            });
            files.collect()
        };
        Ok(of((*agent.skills()).clone()) == of(now))
    }

    /// Whether closing it would end something that the user counts on.
    pub fn has_background_work(&self) -> bool {
        self.tasks().running_count() > 0
    }

    /// The commands that the agent has started in the background. They can be asked for while a
    /// turn runs.
    pub fn tasks(&self) -> Arc<BackgroundTaskManager> {
        self.live().tasks.clone()
    }

    pub fn background_tasks(&self) -> Vec<BackgroundTask> {
        let mut tasks = self.tasks().list();
        // The latest first, and those that run before all others.
        tasks.sort_by(|a, b| {
            let key = |task: &TaskSummary| {
                let runs = task.state == BackgroundTaskState::Running;
                (runs, task.started_at, task.id.clone())
            };
            key(b).cmp(&key(a))
        });
        tasks.into_iter().map(shown_task).collect()
    }

    /// The messages of the user that the conversation can go back to, the last one first.
    pub fn earlier_messages(&self) -> Result<Vec<EarlierMessage>> {
        let earlier = self.idle_agent()?.earlier_messages().into_iter();
        let earlier = earlier.map(|message| EarlierMessage {
            text: message.text,
            image_count: message.images,
        });
        Ok(earlier.collect())
    }

    /// Goes back to before a message, counted from the last one, which is 1. `text` is what the user
    /// saw there, so that it is never another one.
    pub fn go_back(&self, number: usize, text: &str, keep_files: bool) -> Result<WentBack> {
        let mut rewound = self.with_agent(|agent| {
            let earlier = agent.earlier_messages();
            let target = number.checked_sub(1).and_then(|at| earlier.get(at));
            if target.is_none_or(|message| message.text != text) {
                bail!("The conversation has changed meanwhile. Try again.");
            }
            agent.rewind(number, keep_files)
        })?;
        if let Some(copy) = &rewound.copy {
            let noted = super::worktrees::remember(&self.history_root, copy, &self.workspace);
            rewound.notes.extend(noted.err().map(|e| format!("{e:#}")));
        }
        Ok(WentBack {
            opened: OpenedSession {
                snapshot: self.snapshot(),
                messages: self.messages(),
            },
            files: self.names_of(&rewound.restored),
            notes: rewound.notes,
        })
    }

    /// Files as the user knows them, from the folder of the project on.
    pub fn names_of(&self, files: &[PathBuf]) -> Vec<String> {
        let name = |path: &PathBuf| {
            let path = path.strip_prefix(&self.workspace).unwrap_or(path);
            path.display().to_string()
        };
        files.iter().map(name).collect()
    }

    pub fn snapshot(&self) -> SessionSnapshot {
        self.live().shown()
    }

    pub fn messages(&self) -> Vec<HydratedMessage> {
        self.live().messages.clone()
    }

    pub fn details(&self) -> SessionDetails {
        self.live().details.clone()
    }

    pub fn config(&self) -> Arc<HarnessConfig> {
        self.live().config.clone()
    }

    pub fn checkpoints(&self) -> Arc<CheckpointManager> {
        self.live().checkpoints.clone()
    }

    /// The folders it works in besides the project.
    pub fn folders(&self) -> Vec<PathBuf> {
        self.live().folders.clone()
    }

    /// Shows the interface what the session is like now.
    pub fn tell(&self) {
        self.events.emit_session_changed(self.snapshot());
    }

    /// Notes what the agent is like now.
    fn note(&self, agent: &HeadlessHarness) {
        let seen = look_at(agent);
        let mut live = self.live();
        live.snapshot = seen.snapshot;
        live.messages = seen.messages;
        live.details = seen.details;
        live.config = seen.config;
        live.checkpoints = seen.checkpoints;
        live.tasks = seen.tasks;
        live.folders = seen.folders;
    }

    /// Does something short with the agent while no turn runs.
    pub fn with_agent<T>(&self, act: impl FnOnce(&mut HeadlessHarness) -> Result<T>) -> Result<T> {
        let mut agent = self.idle_agent()?;
        let result = act(&mut agent);
        self.note(&agent);
        drop(agent);
        self.tell();
        result
    }

    pub fn mark_stale(&self) {
        self.is_stale.store(true, Ordering::Relaxed);
    }

    pub fn is_stale(&self) -> bool {
        self.is_stale.load(Ordering::Relaxed)
    }

    /// Updates live harness settings in place (`4e`) without tearing down session approvals,
    /// background tasks, or `undone` history.
    pub fn apply_settings(&self, config: HarnessConfig) -> Result<()> {
        let mut agent = self.idle_agent()?;
        let (is_own_model, mode_choice, thinking_choice) = {
            let live = self.live();
            (
                live.model_choice != live.config.default_model,
                live.mode_choice,
                live.thinking_choice,
            )
        };
        let new_default_model = config.default_model.clone();
        let new_mode = config.default_mode;
        let new_thinking = config.thinking_level;
        agent.apply_settings(config);
        if mode_choice.is_none() {
            agent.set_permission_mode(new_mode);
        }
        if thinking_choice.is_none() {
            agent.set_thinking_level(new_thinking);
        }
        if !is_own_model
            && new_default_model != self.live().model_choice
            && agent.switch_model(&new_default_model).is_ok()
        {
            self.live().model_choice = new_default_model;
        }
        self.is_stale.store(false, Ordering::Relaxed);
        self.note(&agent);
        drop(agent);
        self.tell();
        Ok(())
    }

    /// Puts another agent in place of this one, for the same session. The settings have changed, but
    /// what the user chose for this session stays.
    pub fn replace_agent(&self, mut new: HeadlessHarness, mut model: String) -> Result<()> {
        let mut agent = self.idle_agent()?;
        let (choice, mode, thinking) = {
            let live = self.live();
            let is_own = live.model_choice != live.config.default_model;
            let choice = is_own.then(|| live.model_choice.clone());
            (choice, live.mode_choice, live.thinking_choice)
        };
        // A model that is gone from the settings cannot stay.
        if let Some(choice) = choice.filter(|choice| new.switch_model(choice).is_ok()) {
            model = choice;
        }
        if let Some(mode) = mode {
            new.set_permission_mode(mode);
        }
        if let Some(level) = thinking {
            new.set_thinking_level(level);
        }
        new.inner_mut().session.id.clone_from(&self.id);
        // One that is not saved yet had them only in the old agent.
        for folder in agent.inner().session_folders().to_vec() {
            // If it is gone, the session says so when the model looks for it.
            let _ = new.inner_mut().add_folder(&folder);
        }
        new.inner_mut().control = self.control.clone();
        let old = std::mem::replace(&mut *agent, new);
        self.live().model_choice = model;
        self.is_stale.store(false, Ordering::Relaxed);
        self.note(&agent);
        drop(agent);
        // Its MCP servers may take a while to end.
        std::thread::spawn(move || drop(old));
        self.tell();
        Ok(())
    }

    pub fn deliver(
        self: &Arc<Self>,
        text: String,
        images: Vec<PromptImageInput>,
        steer: bool,
    ) -> Delivery {
        let mut live = self.live();
        live.used_at = Instant::now();
        if live.signal.is_some() {
            // Images cannot reach a turn that runs already.
            if steer && images.is_empty() && !live.is_stopping() && self.control.steer(&*text) {
                return Delivery::Steered;
            }
            let message = live.new_message(text, images);
            live.queue.push_back(message);
            drop(live);
            self.tell();
            return Delivery::Queued;
        }
        let message = live.new_message(text, images);
        self.start(live, Work::Message(message));
        Delivery::Started
    }

    /// Takes a message back that has not started a turn yet.
    pub fn unqueue(&self, id: u64) -> Option<ReturnedMessage> {
        let mut live = self.live();
        let at = live.queue.iter().position(|message| message.id == id)?;
        let message = live.queue.remove(at)?;
        drop(live);
        self.tell();
        Some(message.returned())
    }

    pub fn compact(self: &Arc<Self>, focus: Option<String>) -> Result<()> {
        let live = self.live();
        if live.signal.is_some() {
            bail!(BUSY);
        }
        self.start(live, Work::Compact(focus));
        Ok(())
    }

    /// Returns whether something was running.
    pub fn stop(&self) -> bool {
        let signal = self.live().signal.clone();
        let Some(signal) = signal else {
            return false;
        };
        signal.stop();
        self.tell();
        true
    }

    pub fn switch_model(&self, choice: &str) -> Result<()> {
        if self.change_later(|changes| changes.model = Some(choice.into())) {
            return Ok(());
        }
        self.with_agent(|agent| agent.switch_model(choice).map(|_| ()))?;
        self.live().model_choice = choice.into();
        Ok(())
    }

    /// Uses keys that were saved or removed since.
    pub fn renew_keys(&self) -> Result<()> {
        let choice = self.live().model_choice.clone();
        if choice == NO_MODEL {
            return Ok(());
        }
        if self.change_later(|changes| {
            changes.model.get_or_insert(choice.clone());
        }) {
            return Ok(());
        }
        self.with_agent(|agent| agent.switch_model(&choice).map(|_| ()))
    }

    /// Keeps the mode that a saved session came with when the settings change.
    pub fn keep_mode(&self, mode: PermissionMode) {
        self.live().mode_choice = Some(mode);
    }

    pub fn set_mode(&self, mode: PermissionMode) -> Result<()> {
        // A running turn follows this from its next step on.
        self.control.set_mode(mode);
        self.live().mode_choice = Some(mode);
        if self.change_later(|changes| changes.mode = Some(mode)) {
            return Ok(());
        }
        self.with_agent(|agent| {
            agent.set_permission_mode(mode);
            Ok(())
        })
    }

    pub fn set_thinking(&self, level: Option<ThinkingLevel>) -> Result<()> {
        self.live().thinking_choice = Some(level);
        if self.change_later(|changes| changes.thinking = Some(level)) {
            return Ok(());
        }
        self.with_agent(|agent| {
            agent.set_thinking_level(level);
            // So that the session still has it when it is opened again.
            match agent.inner().session.turns_completed {
                0 => Ok(()),
                _ => agent.inner().session.save().map(|_| ()),
            }
        })
    }

    /// Keeps a change for the end of the turn. Returns whether there is one.
    fn change_later(&self, note: impl FnOnce(&mut Changes)) -> bool {
        let mut live = self.live();
        let runs = live.signal.is_some();
        if runs {
            note(&mut live.changes);
            drop(live);
            self.tell();
        }
        runs
    }

    /// Starts to work on another thread. `live` is still held, so nothing else can start.
    fn start(self: &Arc<Self>, mut live: MutexGuard<'_, Live>, work: Work) {
        let signal = StopSignal::for_project(Some(&self.workspace));
        live.signal = Some(signal.clone());
        drop(live);
        self.tell();
        let session = self.clone();
        std::thread::spawn(move || {
            let mut next = Some((work, signal));
            while let Some((work, signal)) = next {
                next = session.work(work, signal);
            }
        });
    }

    /// Does one thing, and returns the next one.
    fn work(&self, work: Work, signal: StopSignal) -> Option<(Work, StopSignal)> {
        if let Work::Message(message) = &work {
            self.events.emit_message_started(MessageStartedEvent {
                session_id: self.id.clone(),
                text: message.text.clone(),
                images: message.images.iter().map(Into::into).collect(),
            });
        }
        let done = {
            let _turn = kestrel::turn::join(Some(signal.clone()));
            let mut agent = self.agent.lock().unwrap_or_else(|e| e.into_inner());
            let act = AssertUnwindSafe(|| match work {
                Work::Message(message) => self.run_turn(&mut agent, message, &signal),
                Work::Compact(focus) => self
                    .run_compact(&mut agent, focus.as_deref())
                    .map(|()| kestrel_sdk::TurnOutcome::Finished),
            });
            let done = std::panic::catch_unwind(act)
                .unwrap_or_else(|_| Err(anyhow!("Kestrel ran into a mistake of its own")));
            self.note(&agent);
            done
        };
        let ended_at_limit = matches!(
            done,
            Ok(kestrel_sdk::TurnOutcome::SpendingLimit | kestrel_sdk::TurnOutcome::StepLimit)
        );
        let mut problem = done.err().filter(|_| !signal.is_stopped());
        let is_over = problem.is_some() || signal.is_stopped() || ended_at_limit;
        loop {
            let mut live = self.live();
            if !live.changes.is_empty() {
                let changes = std::mem::take(&mut live.changes);
                drop(live);
                if let Err(e) = self.apply(changes) {
                    problem.get_or_insert(e);
                }
                continue;
            }
            // Messages for the turn that the model did not get to see come first.
            for text in self.control.take_unsent().into_iter().rev() {
                let message = live.new_message(text, Vec::new());
                live.queue.push_front(message);
            }
            let returned: Vec<Queued> = if is_over {
                live.queue.drain(..).collect()
            } else {
                Vec::new()
            };
            let next = live.queue.pop_front().map(|message| {
                let signal = StopSignal::for_project(Some(&self.workspace));
                (Work::Message(message), signal)
            });
            live.signal = next.as_ref().map(|(_, signal)| signal.clone());
            live.used_at = Instant::now();
            drop(live);
            if let Some(problem) = problem {
                self.events.emit_turn_error(SessionErrorEvent {
                    session_id: self.id.clone(),
                    error: format!("{problem:#}"),
                });
            }
            if !returned.is_empty() {
                let messages = returned.iter().map(Queued::returned);
                self.events.emit_messages_returned(MessagesReturnedEvent {
                    session_id: self.id.clone(),
                    messages: messages.collect(),
                });
            }
            self.tell();
            return next;
        }
    }

    fn run_turn(
        &self,
        agent: &mut HeadlessHarness,
        message: Queued,
        signal: &StopSignal,
    ) -> Result<kestrel_sdk::TurnOutcome> {
        let mut prompt = message.text;
        let mut images: Vec<ContentPart> = message
            .images
            .into_iter()
            .map(|image| ContentPart::Image {
                media_type: image.media_type,
                data_base64: image.data_base64,
            })
            .collect();
        if prompt.trim_start().starts_with('/') {
            // This may ask an MCP server.
            if let Some((_, text, more)) = agent.try_expand_command(&prompt)? {
                let typed = std::mem::replace(&mut prompt, text);
                agent.inner_mut().session.remember_command(&typed, &prompt);
                images.extend(more);
            }
        }
        if signal.is_stopped() {
            return Ok(kestrel_sdk::TurnOutcome::Stopped);
        }
        let sink = SessionEventSink::new(self.id.clone(), self.events.clone());
        let result = agent.inner_mut().run_prompt(&prompt, images, &sink);
        let outcome = agent.inner().outcome;
        let saved = agent.inner().session.save();
        result?;
        saved.map_err(|e| e.context("this session could not be saved"))?;
        Ok(outcome)
    }

    fn run_compact(&self, agent: &mut HeadlessHarness, focus: Option<&str>) -> Result<()> {
        let (before, after) = agent.compact(focus)?;
        agent.inner().session.save()?;
        self.events.emit_harness_event(SessionHarnessEvent {
            session_id: self.id.clone(),
            event: json!({
                "type": "context_compacted",
                "before_est_tokens": before,
                "after_est_tokens": after,
            }),
        });
        Ok(())
    }

    fn apply(&self, changes: Changes) -> Result<()> {
        let mut agent = self.agent.lock().unwrap_or_else(|e| e.into_inner());
        let mut result = Ok(());
        if let Some(choice) = changes.model {
            match agent.switch_model(&choice) {
                Ok(_) => self.live().model_choice = choice,
                Err(e) => result = Err(e),
            }
        }
        if let Some(mode) = changes.mode {
            agent.set_permission_mode(mode);
        }
        if let Some(level) = changes.thinking {
            agent.set_thinking_level(level);
            agent.inner().session.save()?;
        }
        self.note(&agent);
        result
    }
}

impl Live {
    fn is_stopping(&self) -> bool {
        self.signal.as_ref().is_some_and(StopSignal::is_stopped)
    }

    fn new_message(&mut self, text: String, images: Vec<PromptImageInput>) -> Queued {
        let id = self.next_id;
        self.next_id += 1;
        Queued { id, text, images }
    }

    fn shown(&self) -> SessionSnapshot {
        static REVISION: AtomicU64 = AtomicU64::new(0);
        let mut snapshot = self.snapshot.clone();
        snapshot.revision = REVISION.fetch_add(1, Ordering::Relaxed) + 1;
        snapshot.running = self.signal.is_some();
        snapshot.stopping = self.is_stopping();
        let waiting = self.queue.iter().map(|message| QueuedMessage {
            id: message.id,
            text: message.text.clone(),
            image_count: message.images.len(),
        });
        snapshot.queue = waiting.collect();
        snapshot.next_model = self.changes.model.clone();
        if let Some(mode) = self.changes.mode {
            snapshot.permission_mode = mode.as_str().into();
        }
        if let Some(level) = self.changes.thinking {
            snapshot.thinking_level = level.map(|level| level.as_str().into());
        }
        snapshot
    }
}

/// The end of a log is read from its file. Asking for it would count as if the model had seen it, and
/// then the model is not told that the command has ended.
fn shown_task(task: TaskSummary) -> BackgroundTask {
    BackgroundTask {
        output: last_lines(&task.log_path).unwrap_or_default(),
        id: task.id,
        label: task.label,
        command: task.command,
        state: task.state.as_str(),
        exit_code: task.exit_code,
        started_at: task.started_at,
        finished_at: task.finished_at,
    }
}

fn last_lines(log: &Path) -> std::io::Result<String> {
    const BYTES: u64 = 16 * 1024;
    const LINES: usize = 50;
    let mut file = std::fs::File::open(log)?;
    let size = file.metadata()?.len();
    file.seek(SeekFrom::Start(size.saturating_sub(BYTES)))?;
    let mut end = Vec::new();
    file.take(BYTES).read_to_end(&mut end)?;
    let end = String::from_utf8_lossy(&end);
    let lines: Vec<&str> = end.trim_end().lines().collect();
    let lines = &lines[lines.len().saturating_sub(LINES)..];
    Ok(plain(&lines.join("\n")))
}

/// Without the colors that programs write for a terminal, and other characters that do not show.
fn plain(text: &str) -> String {
    let mut shown = String::with_capacity(text.len());
    let mut chars = text.chars().peekable();
    while let Some(c) = chars.next() {
        match c {
            '\u{1b}' if chars.next_if_eq(&'[').is_some() => {
                while chars.next().is_some_and(|c| !('@'..='~').contains(&c)) {}
            }
            '\n' | '\t' => shown.push(c),
            c if c.is_control() => {}
            c => shown.push(c),
        }
    }
    shown
}

/// Kestrel names a command of the terminal for this.
fn for_the_app(note: &str) -> String {
    match note.split_once("type /add-dir ") {
        Some((note, folder)) => format!("{note}add {folder} in the menu of this session."),
        None => note.to_string(),
    }
}

fn worktree_meta(workspace: &Path, history_root: &Path) -> (Option<String>, Option<String>) {
    if workspace == history_root {
        return (None, None);
    }
    let id = workspace
        .file_name()
        .and_then(|n| n.to_str())
        .filter(|n| !n.is_empty())
        .map(ToString::to_string);
    let branch = id.as_deref().and_then(|id| {
        kestrel::worktree::WorktreeManager::resolve(history_root, id)
            .ok()
            .map(|wt| wt.branch)
    });
    (id, branch)
}

fn look_at(agent: &HeadlessHarness) -> Seen {
    let inner = agent.inner();
    let session = &inner.session;
    let spec = &inner.client.spec;
    let parts = agent.context_parts();
    let model = spec.canonical_id();
    let thinking_level = inner.thinking_level().and_then(|(_, got)| got);
    let (worktree_id, worktree_branch) =
        worktree_meta(&inner.policy.canonical_root, &session.workspace_root);
    let snapshot = SessionSnapshot {
        session_id: session.id.clone(),
        revision: 0,
        workspace: inner.policy.canonical_root.display().to_string(),
        history_root: session.workspace_root.display().to_string(),
        worktree_id,
        worktree_branch,
        title: session.title(),
        needs_model: model == NO_MODEL,
        model,
        next_model: None,
        permission_mode: inner.policy.mode.as_str().into(),
        thinking_level: thinking_level.map(|level| level.as_str().into()),
        thinking_levels: ThinkingLevel::of_model(spec)
            .into_iter()
            .map(|level| level.as_str().into())
            .collect(),
        context_window: inner.client.capabilities.context_window,
        used_tokens: parts.iter().map(|part| part.tokens).sum(),
        compact_at: inner.compact_at(),
        total_cost_usd: session.total_cost_usd,
        turns_completed: session.turns_completed,
        running: false,
        stopping: false,
        queue: Vec::new(),
        folders: agent
            .folders()
            .iter()
            .map(|dir| FolderSummary {
                path: dir.display().to_string(),
                of_session: inner.session_folders().contains(dir),
            })
            .collect(),
        mcp_problems: agent.mcp_problems().to_vec(),
        notes: inner.notes.iter().map(|note| for_the_app(note)).collect(),
        untrusted_settings: agent.config().ignored_workspace_settings.clone(),
    };
    let details = SessionDetails {
        context_parts: parts
            .iter()
            .map(|part| ContextPartSummary {
                name: part.name.to_string(),
                tokens: part.tokens,
            })
            .collect(),
        skills: skills(agent),
        plugins: plugins(agent),
        commands: commands(agent),
        mcp_servers: mcp_servers(agent.config()),
        mcp_problems: agent.mcp_problems().to_vec(),
    };
    Seen {
        snapshot,
        messages: hydrate(session),
        details,
        config: Arc::new(agent.config().clone()),
        checkpoints: inner.checkpoints.clone(),
        tasks: inner.tasks.clone(),
        folders: agent.folders().to_vec(),
    }
}

fn skills(agent: &HeadlessHarness) -> Vec<SkillSummary> {
    let skills = agent.skills();
    let list = skills.list().into_iter().map(|skill| SkillSummary {
        name: skill.meta.name.clone(),
        description: skill.meta.description.clone(),
        source: skill.source.label(),
    });
    list.collect()
}

fn plugins(agent: &HeadlessHarness) -> Vec<PluginSummary> {
    let plugins = agent.plugins();
    let list = plugins.list().into_iter().map(|plugin| PluginSummary {
        name: plugin.manifest.name.clone(),
        version: plugin.manifest.version.clone(),
        description: plugin.manifest.description.clone(),
        enabled: plugin.enabled,
        trust: plugin.trust.label().to_string(),
    });
    list.collect()
}

fn commands(agent: &HeadlessHarness) -> Vec<CommandSummary> {
    let commands = agent.commands();
    let list = commands.list().into_iter().map(|command| CommandSummary {
        name: command.name.clone(),
        description: command.description.clone(),
        source: command.source.label(),
    });
    list.collect()
}

fn mcp_servers(config: &HarnessConfig) -> Vec<McpSummary> {
    let list = config.mcp_servers.iter().map(|server| McpSummary {
        name: server.name.clone(),
        target: match (&server.url, &server.command) {
            // What follows the path can hold a key.
            (Some(url), _) => url.split(['?', '#']).next().unwrap_or(url).to_string(),
            (None, Some(command)) => Path::new(command).file_name().map_or_else(
                || command.clone(),
                |name| name.to_string_lossy().into_owned(),
            ),
            (None, None) => String::new(),
        },
    });
    list.collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn shows_the_end_of_a_log_without_colors() {
        let folder = tempfile::tempdir().unwrap();
        let log = folder.path().join("a.log");
        assert!(last_lines(&log).is_err());
        let long: String = (0..9000).map(|n| format!("line {n}\n")).collect();
        std::fs::write(&log, long + "\u{1b}[1;32mready\u{1b}[0m\ton 3000\u{7}\n\n").unwrap();
        let shown = last_lines(&log).unwrap();
        assert!(shown.ends_with("line 8999\nready\ton 3000"), "{shown}");
        assert_eq!(shown.lines().count(), 50);
    }
}
