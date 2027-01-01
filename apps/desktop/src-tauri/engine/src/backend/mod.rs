//! The agent behind the interface.
//!
//! [`EngineBackend`] is what the commands of the interface use. [`EmbeddedKestrelBackend`] runs
//! Kestrel in this process, through `kestrel-sdk`. Another one could talk to `kestrel acp` or to
//! `kestrel serve --http`, and the interface would not change.

pub mod approvals;
pub mod events;
pub mod github;
mod history;
mod project;
mod providers;
mod session;
pub mod settings;
pub mod types;
mod worktrees;

use anyhow::{anyhow, ensure, Context, Result};
use approvals::{
    ApprovalChoice, DesktopApprovalHandler, InteractionBroker, InteractionEmitter, OpenInteractions,
};
use events::{EventForwarder, ReturnedMessage};
use github::GitHub;
use kestrel::config::NO_MODEL;
use kestrel::plugins::TrustedPluginsStore;
use kestrel::trust::{workspace_digest, WorkspaceTrust};
use kestrel::turn::StopSignal;
use kestrel_sdk::{
    HarnessConfig, HeadlessHarness, PermissionMode, Session, ThinkingLevel, UsageReport,
};
use session::ManagedSession;
use settings::{Place, SettingsChange, SettingsView};
use std::collections::{HashMap, HashSet};
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex, MutexGuard};
use std::time::{Duration, Instant};
pub use types::*;

/// So many sessions stay open besides those that work. Each has its own MCP servers.
const IDLE_SESSIONS: usize = 6;

pub trait EngineBackend: Send + Sync {
    fn open_workspace(&self, path: &Path) -> Result<WorkspaceSummary>;
    /// Accepts the settings of the project that the user was shown.
    fn trust_workspace(&self, session_id: &str) -> Result<OpenedSession>;
    fn create_session(&self, workspace: &Path) -> Result<OpenedSession>;
    /// Starts a new session in an isolated Git worktree while storing history in the main project (`2B`).
    fn create_worktree_session(
        &self,
        workspace: &Path,
        label: Option<String>,
    ) -> Result<OpenedSession>;
    /// Merges a worktree session's changes back into its parent project workspace.
    fn merge_worktree(&self, session_id: &str, commit: bool) -> Result<WorktreeMergeResult>;
    /// Removes a worktree session's isolated directory and ephemeral branch.
    fn remove_worktree(&self, session_id: &str) -> Result<()>;
    fn open_session(&self, workspace: &Path, session_id: &str) -> Result<OpenedSession>;
    fn fork_session(&self, session_id: &str) -> Result<OpenedSession>;
    fn rename_session(&self, workspace: &Path, session_id: &str, name: &str) -> Result<()>;
    /// Keeps a session at the top of the list, or no longer.
    fn pin_session(&self, workspace: &Path, session_id: &str, on: bool) -> Result<()>;
    /// Takes a session out of the list, or brings it back. An open one is closed.
    fn archive_session(&self, workspace: &Path, session_id: &str, on: bool) -> Result<()>;
    fn archived_sessions(&self, workspace: &Path) -> Result<Vec<SessionListItem>>;
    fn delete_session(&self, workspace: &Path, session_id: &str) -> Result<()>;
    /// Moves a session to another project, and returns its ID there.
    fn move_session(&self, workspace: &Path, session_id: &str, to: &Path) -> Result<String>;
    /// Lets a session work in another folder too, or all sessions of its project.
    fn add_folder(
        &self,
        session_id: &str,
        folder: &Path,
        for_project: bool,
    ) -> Result<SessionSnapshot>;
    /// Takes a folder away again that was added to this session.
    fn remove_folder(&self, session_id: &str, folder: &Path) -> Result<SessionSnapshot>;
    fn compact_session(&self, session_id: &str, focus: Option<String>) -> Result<()>;
    /// The conversation as Markdown.
    fn session_text(&self, session_id: &str) -> Result<String>;
    fn usage_report(&self, days: u32) -> Result<UsageReport>;
    fn send_message(
        &self,
        session_id: &str,
        text: String,
        images: Vec<PromptImageInput>,
        steer: bool,
    ) -> Result<Delivery>;
    /// Gives a waiting message back, with its images. `None` if it is no longer waiting.
    fn unqueue_message(&self, session_id: &str, message_id: u64)
        -> Result<Option<ReturnedMessage>>;
    fn stop(&self, session_id: &str) -> Result<bool>;
    fn switch_model(&self, session_id: &str, model: &str) -> Result<SessionSnapshot>;
    fn set_permission_mode(
        &self,
        session_id: &str,
        mode: PermissionMode,
    ) -> Result<SessionSnapshot>;
    fn set_thinking_level(
        &self,
        session_id: &str,
        level: Option<ThinkingLevel>,
    ) -> Result<SessionSnapshot>;
    fn undo(&self, session_id: &str) -> Result<UndoneTurn>;
    fn undo_file(&self, session_id: &str, path: &str) -> Result<UndoneTurn>;
    /// Brings back what was undone last, and says which files that changed.
    fn redo(&self, session_id: &str) -> Result<Vec<String>>;
    /// The messages of the user that the conversation can go back to, the last one first.
    fn earlier_messages(&self, session_id: &str) -> Result<Vec<EarlierMessage>>;
    /// Goes back to before one of them, where 1 is the last one, and keeps a copy of all.
    fn go_back(
        &self,
        session_id: &str,
        number: usize,
        text: &str,
        keep_files: bool,
    ) -> Result<WentBack>;
    fn background_tasks(&self, session_id: &str) -> Result<Vec<BackgroundTask>>;
    fn stop_task(&self, session_id: &str, task: &str) -> Result<Vec<BackgroundTask>>;
    fn inspector(&self, session_id: &str) -> Result<InspectorSnapshot>;
    fn list_models(&self, session_id: Option<&str>) -> Result<Vec<ModelCatalogItem>>;
    fn list_files(&self, workspace: &Path, query: &str) -> Result<Vec<String>>;
    fn list_directory(&self, workspace: &Path, dir: &str) -> Result<Vec<DirEntry>>;
    fn read_file(&self, workspace: &Path, file: &str) -> Result<ShownFile>;
    fn open_interactions(&self) -> OpenInteractions;
    fn resolve_approval(
        &self,
        request_id: u64,
        choice: ApprovalChoice,
        note: Option<String>,
    ) -> bool;
    fn resolve_question(&self, request_id: u64, answer: Option<String>) -> bool;
    /// The sessions of a project in which all of these words were said.
    fn search_sessions(&self, workspace: &Path, words: &str) -> Result<Vec<FoundInSession>>;
    /// Uses the settings as they are now, if they have changed.
    fn renew_session(&self, session_id: &str) -> Result<OpenedSession>;
    fn settings(&self, workspace: &Path) -> Result<SettingsView>;
    fn settings_file(&self, workspace: &Path) -> PathBuf;
    fn change_settings(&self, workspace: &Path, change: SettingsChange) -> Result<SettingsView>;
    /// Lets the user sign in to an MCP server in their browser, and waits for that.
    fn sign_in(&self, workspace: &Path, server: &str) -> Result<()>;
    /// Starts an MCP server, and says what it offers or why it does not work.
    fn try_server(&self, workspace: &Path, server: &str) -> Result<Vec<String>>;
    fn auth_status(&self) -> Vec<ProviderAuthStatus>;
    /// `address` is for a server of its own. With `check`, only a key that works is saved.
    fn auth_save(
        &self,
        provider: &str,
        key: &str,
        address: Option<&str>,
        check: bool,
    ) -> Result<()>;
    /// `name` is a provider, or `chatgpt`.
    fn auth_remove(&self, name: &str) -> Result<()>;
    /// Uses this one of two that are saved, such as `openai` and `chatgpt`.
    fn auth_use(&self, name: &str) -> Result<()>;
    /// Lets the user sign in with their browser, and waits for that.
    fn provider_sign_in(&self, provider: &str) -> Result<()>;
    /// Says where the user's models are, such as in which region.
    fn set_provider_place(&self, provider: &str, value: &str) -> Result<()>;
    /// All models that the provider has for this user.
    fn provider_models(&self, provider: &str) -> Result<Vec<ModelCatalogItem>>;
    fn github(&self) -> &GitHub;
}

/// Where the settings come from. The defaults are those of the user.
#[derive(Debug, Clone, Default)]
pub struct BackendOptions {
    /// Settings that come on top of the user's own.
    pub config_path: Option<PathBuf>,
    pub trust_store: Option<PathBuf>,
}

pub struct EmbeddedKestrelBackend {
    sessions: Mutex<HashMap<String, Arc<ManagedSession>>>,
    /// Per-session / per-workspace open locks (`4a`): one slow MCP server never blocks other
    /// sessions or projects.
    opening_keys: Mutex<HashMap<String, Arc<Mutex<()>>>>,
    /// The project of every opened session, so that evicted (>6) idle sessions reload on demand.
    history_roots: Mutex<HashMap<String, PathBuf>>,
    /// Session-scoped "Allow in this session" rules kept outside individual agents (`4d`).
    session_approvals: Mutex<HashMap<String, Arc<Mutex<HashSet<String>>>>>,
    /// The settings of each project that the user was shown, as a hash.
    shown_settings: Mutex<HashMap<PathBuf, String>>,
    broker: Arc<InteractionBroker>,
    interactions: Arc<dyn InteractionEmitter>,
    events: Arc<dyn EventForwarder>,
    options: BackendOptions,
    github: GitHub,
}

impl EmbeddedKestrelBackend {
    pub fn new(
        interactions: Arc<dyn InteractionEmitter>,
        events: Arc<dyn EventForwarder>,
    ) -> Arc<Self> {
        Self::with_options(interactions, events, BackendOptions::default())
    }

    pub fn with_options(
        interactions: Arc<dyn InteractionEmitter>,
        events: Arc<dyn EventForwarder>,
        options: BackendOptions,
    ) -> Arc<Self> {
        Arc::new(Self {
            sessions: Mutex::default(),
            opening_keys: Mutex::default(),
            history_roots: Mutex::default(),
            session_approvals: Mutex::default(),
            shown_settings: Mutex::default(),
            broker: InteractionBroker::new(),
            interactions,
            events,
            options,
            github: GitHub::default(),
        })
    }

    /// Stops all work, waits a moment until it is saved, and ends the MCP servers and commands.
    pub fn shutdown(&self) {
        self.github.cancel();
        let sessions = std::mem::take(&mut *self.sessions());
        for session in sessions.values() {
            session.stop();
        }
        self.broker.cancel_all();
        let start = Instant::now();
        while sessions.values().any(|session| session.is_running())
            && start.elapsed() < Duration::from_secs(4)
        {
            std::thread::sleep(Duration::from_millis(20));
        }
    }

    fn open_lock(&self, key: &str) -> Arc<Mutex<()>> {
        let mut locks = self.opening_keys.lock().unwrap_or_else(|e| e.into_inner());
        locks.entry(key.to_string()).or_default().clone()
    }

    fn approvals_for(&self, session_id: &str) -> Arc<Mutex<HashSet<String>>> {
        let mut map = self
            .session_approvals
            .lock()
            .unwrap_or_else(|e| e.into_inner());
        map.entry(session_id.to_string()).or_default().clone()
    }

    fn sessions(&self) -> MutexGuard<'_, HashMap<String, Arc<ManagedSession>>> {
        self.sessions.lock().unwrap_or_else(|e| e.into_inner())
    }

    fn session(&self, id: &str) -> Result<Arc<ManagedSession>> {
        self.sessions()
            .get(id)
            .cloned()
            .ok_or_else(|| anyhow!("this session is not open any more. Choose it again."))
    }

    /// Returns the open session, or transparently reloads an idle session evicted past
    /// `IDLE_SESSIONS` so user actions like fork, export, or folder edits never fail (`4f`).
    fn session_or_reload(&self, id: &str) -> Result<Arc<ManagedSession>> {
        if let Some(session) = self.sessions().get(id).cloned() {
            return Ok(session);
        }
        let remembered = self
            .history_roots
            .lock()
            .unwrap_or_else(|e| e.into_inner())
            .get(id)
            .cloned();
        if let Some(history_root) = remembered {
            let lock = self.open_lock(id);
            let _guard = lock.lock().unwrap_or_else(|e| e.into_inner());
            if let Some(session) = self.sessions().get(id).cloned() {
                return Ok(session);
            }
            if let Ok(earlier) = Session::find(&history_root, id) {
                return self.reopen(&history_root, earlier);
            }
        }
        Err(anyhow!(
            "this session is not open any more. Choose it again."
        ))
    }

    /// Opens a saved session where it worked before, which can be a worktree.
    fn reopen(&self, project: &Path, earlier: Session) -> Result<Arc<ManagedSession>> {
        let id = earlier.id.clone();
        let (folder, note) = worktrees::folder_of(project, &id)?;
        let (mut agent, model) = self.build(&folder, Some(earlier))?;
        let inner = agent.inner_mut();
        inner.session.workspace_root = project.to_path_buf();
        inner.notes.extend(note.map(String::from));
        let mode = inner.policy.mode;
        let session = self.add(agent, model)?;
        if mode != self.first_mode(&folder, &session.config()) {
            session.keep_mode(mode);
        }
        if note.is_some() {
            // It was said now.
            worktrees::forget(project, &id);
        }
        Ok(session)
    }

    fn trust(&self) -> WorkspaceTrust {
        match &self.options.trust_store {
            Some(path) => WorkspaceTrust::Store(TrustedPluginsStore::new(path.clone())),
            None => WorkspaceTrust::default(),
        }
    }

    /// An agent with the settings as they are now, and the model it was told to use.
    fn build(
        &self,
        workspace: &Path,
        earlier: Option<Session>,
    ) -> Result<(HeadlessHarness, String)> {
        // Before the settings are read, so that a change in between is not taken for known.
        let digest = workspace_digest(workspace);
        let config = HarnessConfig::load_with_trust(
            self.options.config_path.as_deref(),
            workspace,
            &self.trust(),
        )?;
        self.shown_settings
            .lock()
            .unwrap()
            .insert(workspace.into(), digest);

        let of_session = earlier.as_ref();
        let of_session = of_session.and_then(|s| config.model_of_session(&s.model_spec));
        let model = of_session.unwrap_or_else(|| config.default_model.clone());
        let model = if model == NO_MODEL {
            providers::first_ready_default_model().unwrap_or(model)
        } else {
            model
        };
        let mut mode = self.first_mode(workspace, &config);
        // The file of a session can come with the project, so it can only make this stricter.
        if let Some(earlier) = earlier.as_ref().and_then(|s| s.mode) {
            if earlier.is_stricter_than(mode) {
                mode = earlier;
            }
        }
        let mut builder = HeadlessHarness::builder(workspace)
            .note_usage(true)
            .permission_mode(mode)
            .model(&model)
            // Tells MCP servers that somebody is there to ask. The real handler comes below.
            .on_question(|_| None);
        if let Some(path) = &self.options.config_path {
            builder = builder.config_path(path);
        }
        if let Some(path) = &self.options.trust_store {
            builder = builder.trust_store_path(path);
        }
        let mut agent = builder.build()?;
        let inner = agent.inner_mut();
        // Saves after each step, so that nothing is lost if the computer goes off, and lets the user
        // undo a turn after a restart.
        inner.save_each_step = true;
        inner.undo_dir = kestrel::undo_store::default_dir();
        inner.folder_store = Some(Default::default());
        if let Some(earlier) = earlier {
            inner.resume(earlier);
        }
        let id = inner.session.id.clone();
        let allowed = self.approvals_for(&id);
        inner.policy.approval = DesktopApprovalHandler::with_allowed(
            id,
            self.broker.clone(),
            self.interactions.clone(),
            allowed,
        );
        Ok((agent, model))
    }

    /// The mode of a new session: the user's own choice, or one that asks before it changes files.
    fn first_mode(&self, workspace: &Path, config: &HarnessConfig) -> PermissionMode {
        let careful = PermissionMode::Interactive;
        let user_file = HarnessConfig::default_user_config_path(workspace, false);
        let files = [Some(user_file), self.options.config_path.clone()];
        let has_choice = files.into_iter().flatten().any(|file| {
            std::fs::read_to_string(file).is_ok_and(|text| {
                text.lines()
                    .filter_map(|line| line.split_once('='))
                    .any(|(name, _)| name.trim() == "default_mode")
            })
        });
        // The settings of a project do not make it less careful.
        if has_choice || config.default_mode.is_stricter_than(careful) {
            config.default_mode
        } else {
            careful
        }
    }

    fn add(&self, agent: HeadlessHarness, model: String) -> Result<Arc<ManagedSession>> {
        let session = ManagedSession::new(agent, model, self.events.clone());
        worktrees::remember(&session.history_root, &session.id, &session.workspace)?;
        self.history_roots
            .lock()
            .unwrap_or_else(|e| e.into_inner())
            .insert(session.id.clone(), session.history_root.clone());
        let mut sessions = self.sessions();
        sessions.insert(session.id.clone(), session.clone());
        let mut idle: Vec<_> = sessions
            .values()
            .filter(|other| other.id != session.id && !other.is_running())
            .cloned()
            .collect();
        idle.sort_by_key(|other| std::cmp::Reverse(other.used_at()));
        let mut old: Vec<_> = idle.split_off(idle.len().min(IDLE_SESSIONS));
        old.retain(|other| !other.has_background_work());
        for other in &old {
            sessions.remove(&other.id);
        }
        drop(sessions);
        // Their MCP servers may take a while to end.
        std::thread::spawn(move || drop(old));
        Ok(session)
    }

    /// Whether no session works in the worktree of this one, which is about to go.
    fn ensure_worktree_is_idle(&self, session: &ManagedSession) -> Result<()> {
        let is_busy = |other: &Arc<ManagedSession>| {
            other.id != session.id && other.workspace == session.workspace && other.is_running()
        };
        ensure!(
            !self.sessions().values().any(is_busy),
            "Another session still works in this worktree. Stop it, or wait until it is done."
        );
        Ok(())
    }

    /// Closes the sessions of a worktree that is gone. They open in the project the next time.
    fn close_sessions_in(&self, project: &Path, worktree: &Path) {
        let mut closed = Vec::new();
        self.sessions().retain(|_, session| {
            let stays = session.workspace != worktree;
            if !stays {
                closed.push(session.clone());
            }
            stays
        });
        let ids: Vec<String> = closed.iter().map(|session| session.id.clone()).collect();
        drop(closed);
        for id in ids {
            wait_until_free(project, &id);
        }
    }
}

/// Its MCP servers may take a moment to end, and something may still read from it.
fn wait_until_free(project: &Path, id: &str) {
    let start = Instant::now();
    while Session::is_open(project, id) && start.elapsed() < Duration::from_secs(10) {
        std::thread::sleep(Duration::from_millis(20));
    }
}

fn list_item(session: kestrel::session::SessionInfo) -> SessionListItem {
    let modified = session.modified.duration_since(std::time::UNIX_EPOCH);
    SessionListItem {
        id: session.id,
        title: session.title,
        model: session.model,
        turns: session.turns,
        is_copy: session.is_copy,
        is_pinned: session.pinned,
        modified_at: modified.unwrap_or_default().as_secs(),
    }
}

fn opened(session: &ManagedSession) -> OpenedSession {
    session.touch();
    OpenedSession {
        snapshot: session.snapshot(),
        messages: session.messages(),
    }
}

fn canonical(path: &Path) -> Result<PathBuf> {
    let folder = kestrel::paths::PathExt::canonical(path)
        .with_context(|| format!("the folder {} cannot be opened", path.display()))?;
    ensure!(folder.is_dir(), "{} is not a folder", path.display());
    Ok(folder)
}

impl EngineBackend for EmbeddedKestrelBackend {
    fn open_workspace(&self, path: &Path) -> Result<WorkspaceSummary> {
        let folder = canonical(path)?;
        let name = folder.file_name().map(|name| name.to_string_lossy().into());
        let sessions = Session::overview(&folder)?.into_iter().map(list_item);
        Ok(WorkspaceSummary {
            path: folder.display().to_string(),
            name: name.unwrap_or_else(|| folder.display().to_string()),
            branch: project::branch(&folder),
            sessions: sessions.collect(),
        })
    }

    fn trust_workspace(&self, session_id: &str) -> Result<OpenedSession> {
        let session = self.session(session_id)?;
        let lock = self.open_lock(session_id);
        let _opening = lock.lock().unwrap_or_else(|e| e.into_inner());
        ensure!(
            !session.is_running(),
            "Kestrel is still working in this session. Trust the project when it is done."
        );
        let folder = session.workspace.clone();
        let shown = self.shown_settings.lock().unwrap().get(&folder).cloned();
        let shown = shown.context("the settings of this project were not shown yet")?;
        if let WorkspaceTrust::Store(store) = self.trust() {
            // If they have changed since, they stay untrusted, and are shown again.
            store.trust_workspace(&folder, &shown)?;
        }
        let same_project: Vec<_> = self
            .sessions()
            .values()
            .filter(|other| other.workspace == folder)
            .cloned()
            .collect();
        for other in same_project {
            // Mark stale and use `renew_if_stale` so active background commands in sibling
            // sessions are never killed (`4g`).
            other.mark_stale();
            self.renew_if_stale(&other)?;
        }
        Ok(opened(&session))
    }

    fn create_session(&self, workspace: &Path) -> Result<OpenedSession> {
        let folder = canonical(workspace)?;
        let key = format!("new:{}", folder.display());
        let lock = self.open_lock(&key);
        let _opening = lock.lock().unwrap_or_else(|e| e.into_inner());
        let blank = self
            .sessions()
            .values()
            .find(|s| s.workspace == folder && s.is_blank())
            .cloned();
        let session = match blank {
            Some(session) => {
                self.renew_if_stale(&session)?;
                session
            }
            None => {
                let (agent, model) = self.build(&folder, None)?;
                self.add(agent, model)?
            }
        };
        Ok(opened(&session))
    }

    fn create_worktree_session(
        &self,
        workspace: &Path,
        label: Option<String>,
    ) -> Result<OpenedSession> {
        let main_folder = canonical(workspace)?;
        ensure!(
            kestrel::worktree::WorktreeManager::is_git_repo(&main_folder),
            "Isolated worktree sessions require a Git repository."
        );
        let key = format!("wt:{}", main_folder.display());
        let lock = self.open_lock(&key);
        let _opening = lock.lock().unwrap_or_else(|e| e.into_inner());
        let label_ref = label.as_deref().map(str::trim).filter(|s| !s.is_empty());
        let (wt, _) =
            kestrel::worktree::WorktreeManager::create_with_current_work(&main_folder, label_ref)?;
        let (mut agent, model) = self.build(&wt.path, None)?;
        // Store session history in the main project root so it survives worktree removal (`2B`).
        agent.inner_mut().session.workspace_root = main_folder;
        let session = self.add(agent, model)?;
        Ok(opened(&session))
    }

    fn merge_worktree(&self, session_id: &str, commit: bool) -> Result<WorktreeMergeResult> {
        let session = self.session_or_reload(session_id)?;
        ensure!(
            !session.is_running(),
            "Wait for Kestrel to finish or stop the turn before merging this worktree."
        );
        let wt_id = session
            .snapshot()
            .worktree_id
            .context("this session is not running in an isolated worktree")?;
        self.ensure_worktree_is_idle(&session)?;
        let _ = kestrel::worktree::WorktreeManager::commit_all_if_dirty(
            &session.workspace,
            "kestrel desktop worktree changes",
        );
        let outcome = kestrel::worktree::WorktreeManager::merge_with_options(
            &session.history_root,
            &wt_id,
            true,
            commit,
            &|_| Ok(()),
        )?;
        if outcome.cleaned_up {
            let (project, worktree) = (session.history_root.clone(), session.workspace.clone());
            drop(session);
            self.close_sessions_in(&project, &worktree);
        }
        Ok(WorktreeMergeResult {
            merged: outcome.merged,
            cleaned_up: outcome.cleaned_up,
            // Neither works here. The first knows only of what this session wrote, and the second
            // would also take what the user had changed in these files.
            summary: outcome
                .summary
                .replace("; use `/undo` or `git checkout` to revert", ""),
            conflicts: outcome.conflicts,
        })
    }

    fn remove_worktree(&self, session_id: &str) -> Result<()> {
        let session = self.session_or_reload(session_id)?;
        ensure!(
            !session.is_running(),
            "Wait for Kestrel to finish or stop the turn before discarding this worktree."
        );
        let wt_id = session
            .snapshot()
            .worktree_id
            .context("this session is not running in an isolated worktree")?;
        self.ensure_worktree_is_idle(&session)?;
        kestrel::worktree::WorktreeManager::remove(&session.history_root, &wt_id, true)?;
        let (project, worktree) = (session.history_root.clone(), session.workspace.clone());
        drop(session);
        self.close_sessions_in(&project, &worktree);
        Ok(())
    }

    fn open_session(&self, workspace: &Path, session_id: &str) -> Result<OpenedSession> {
        let folder = canonical(workspace)?;
        let lock = self.open_lock(session_id);
        let _opening = lock.lock().unwrap_or_else(|e| e.into_inner());
        if let Some(session) = self.sessions().get(session_id).cloned() {
            self.renew_if_stale(&session)?;
            return Ok(opened(&session));
        }
        let earlier = Session::find(&folder, session_id)?;
        Ok(opened(&*self.reopen(&folder, earlier)?))
    }

    fn fork_session(&self, session_id: &str) -> Result<OpenedSession> {
        let session = self.session_or_reload(session_id)?;
        let copy = session.with_agent(HeadlessHarness::fork)?;
        let project = &session.history_root;
        // With a worktree of its own, neither is in the way of the other.
        let (own, note) = match worktrees::copy_of(project, &session.workspace) {
            Ok(own) => (own, None),
            Err(e) => (None, Some(format!("{}: {e:#}", worktrees::IS_SHARED))),
        };
        let folder = own.as_ref().map_or(&session.workspace, |tree| &tree.path);
        worktrees::remember(project, &copy, folder).inspect_err(|_| {
            let _ = Session::delete(project, &copy);
            if let Some(own) = &own {
                let _ = kestrel::worktree::WorktreeManager::remove(project, &own.id, true);
            }
        })?;
        let fork = self.open_session(project, &copy)?;
        let Some(note) = note else {
            return Ok(fork);
        };
        let fork = self.session(&copy)?;
        fork.with_agent(|agent| {
            agent.inner_mut().notes.push(note);
            Ok(())
        })?;
        Ok(opened(&fork))
    }

    fn rename_session(&self, workspace: &Path, session_id: &str, name: &str) -> Result<()> {
        let name = name.trim();
        ensure!(!name.is_empty(), "a session needs a name");
        if let Ok(session) = self.session(session_id) {
            session.with_agent(|agent| agent.save_session(Some(name)))?;
            return Ok(());
        }
        Session::set_name(&canonical(workspace)?, session_id, name)?;
        Ok(())
    }

    fn pin_session(&self, workspace: &Path, session_id: &str, on: bool) -> Result<()> {
        if let Ok(session) = self.session(session_id) {
            session.with_agent(|agent| agent.inner_mut().pin_session("", on))?;
            return Ok(());
        }
        Session::set_pinned(&canonical(workspace)?, session_id, on)
    }

    fn archive_session(&self, workspace: &Path, session_id: &str, on: bool) -> Result<()> {
        let folder = canonical(workspace)?;
        self.close(&folder, session_id)?;
        Session::set_archived(&folder, session_id, on)
    }

    fn archived_sessions(&self, workspace: &Path) -> Result<Vec<SessionListItem>> {
        let archived = Session::archived(&canonical(workspace)?)?;
        Ok(archived.into_iter().map(list_item).collect())
    }

    fn delete_session(&self, workspace: &Path, session_id: &str) -> Result<()> {
        let folder = canonical(workspace)?;
        self.close(&folder, session_id)?;
        Session::delete(&folder, session_id)?;
        worktrees::forget(&folder, session_id);
        Ok(())
    }

    fn move_session(&self, workspace: &Path, session_id: &str, to: &Path) -> Result<String> {
        let folder = canonical(workspace)?;
        let to = canonical(to)?;
        self.close(&folder, session_id)?;
        let there = Session::move_to(&folder, session_id, &to)?;
        worktrees::forget(&folder, session_id);
        Ok(there)
    }

    fn add_folder(
        &self,
        session_id: &str,
        folder: &Path,
        for_project: bool,
    ) -> Result<SessionSnapshot> {
        let session = self.session_or_reload(session_id)?;
        session.with_agent(|agent| {
            let agent = agent.inner_mut();
            let real = agent.add_folder(folder)?;
            if for_project {
                let file = self.settings_file(&session.workspace);
                settings::add_folder(&file, &session.workspace, &real)?;
                agent.leave_folder_to_settings(&real);
            }
            Ok(())
        })?;
        if for_project {
            self.settings_changed();
            self.renew_if_stale(&session)?;
        }
        Ok(session.snapshot())
    }

    fn remove_folder(&self, session_id: &str, folder: &Path) -> Result<SessionSnapshot> {
        let session = self.session_or_reload(session_id)?;
        session.with_agent(|agent| {
            agent.inner_mut().remove_folder(folder);
            Ok(())
        })?;
        Ok(session.snapshot())
    }

    fn compact_session(&self, session_id: &str, focus: Option<String>) -> Result<()> {
        self.session_or_reload(session_id)?.compact(focus)
    }

    fn session_text(&self, session_id: &str) -> Result<String> {
        let session = self.session_or_reload(session_id)?;
        session.with_agent(|agent| Ok(agent.export_markdown()))
    }

    fn usage_report(&self, days: u32) -> Result<UsageReport> {
        let dir = kestrel::usage::default_dir().context("there is no folder for local data")?;
        kestrel::usage::report(&dir, days, None)
    }

    fn send_message(
        &self,
        session_id: &str,
        text: String,
        images: Vec<PromptImageInput>,
        steer: bool,
    ) -> Result<Delivery> {
        let session = self.session(session_id)?;
        if session.is_stale() {
            let lock = self.open_lock(session_id);
            let _opening = lock.lock().unwrap_or_else(|e| e.into_inner());
            self.renew_if_stale(&session)?;
        }
        ensure!(
            !text.trim().is_empty() || !images.is_empty(),
            "there is nothing to send"
        );
        ensure!(
            !session.snapshot().needs_model,
            "Choose a model first, then send your message."
        );
        Ok(session.deliver(text, images, steer))
    }

    fn unqueue_message(
        &self,
        session_id: &str,
        message_id: u64,
    ) -> Result<Option<ReturnedMessage>> {
        Ok(self.session(session_id)?.unqueue(message_id))
    }

    fn stop(&self, session_id: &str) -> Result<bool> {
        Ok(self.session(session_id)?.stop())
    }

    fn switch_model(&self, session_id: &str, model: &str) -> Result<SessionSnapshot> {
        let session = self.session(session_id)?;
        session.config().check_model(model)?;
        let is_first = session.snapshot().needs_model;
        session.switch_model(model)?;
        if is_first && self.options.config_path.is_none() {
            // As when Kestrel is set up in the terminal: the first choice holds for all sessions.
            let file = HarnessConfig::default_user_config_path(&session.workspace, false);
            HarnessConfig::set_default_model(&file, model)?;
        }
        Ok(session.snapshot())
    }

    fn set_permission_mode(
        &self,
        session_id: &str,
        mode: PermissionMode,
    ) -> Result<SessionSnapshot> {
        let session = self.session(session_id)?;
        session.set_mode(mode)?;
        Ok(session.snapshot())
    }

    fn set_thinking_level(
        &self,
        session_id: &str,
        level: Option<ThinkingLevel>,
    ) -> Result<SessionSnapshot> {
        let session = self.session(session_id)?;
        session.set_thinking(level)?;
        Ok(session.snapshot())
    }

    fn undo(&self, session_id: &str) -> Result<UndoneTurn> {
        let session = self.session(session_id)?;
        let undone = session.with_agent(|agent| agent.inner_mut().undo())?;
        Ok(UndoneTurn {
            files: session.names_of(&undone.restored),
            note: undone.note(),
        })
    }

    fn undo_file(&self, session_id: &str, path: &str) -> Result<UndoneTurn> {
        let session = self.session(session_id)?;
        let undone = session.with_agent(|agent| agent.inner_mut().undo_file(path))?;
        Ok(UndoneTurn {
            files: session.names_of(&undone.restored),
            note: undone.note(),
        })
    }

    fn redo(&self, session_id: &str) -> Result<Vec<String>> {
        let session = self.session(session_id)?;
        let files = session.with_agent(|agent| agent.inner_mut().redo())?;
        Ok(session.names_of(&files))
    }

    fn earlier_messages(&self, session_id: &str) -> Result<Vec<EarlierMessage>> {
        self.session(session_id)?.earlier_messages()
    }

    fn go_back(
        &self,
        session_id: &str,
        number: usize,
        text: &str,
        keep_files: bool,
    ) -> Result<WentBack> {
        self.session(session_id)?.go_back(number, text, keep_files)
    }

    fn background_tasks(&self, session_id: &str) -> Result<Vec<BackgroundTask>> {
        Ok(self.session(session_id)?.background_tasks())
    }

    fn stop_task(&self, session_id: &str, task: &str) -> Result<Vec<BackgroundTask>> {
        let session = self.session(session_id)?;
        session.tasks().stop(task)?;
        Ok(session.background_tasks())
    }

    fn inspector(&self, session_id: &str) -> Result<InspectorSnapshot> {
        let session = self.session(session_id)?;
        let checkpoints = session.checkpoints();
        let of_session = checkpoints.changes_of_session();
        let changes = project::all_changes(&session.workspace, &session.folders(), &of_session);
        Ok(InspectorSnapshot {
            diff: changes.diff,
            diff_note: changes.note,
            can_undo: checkpoints.last_turn_summary().is_some(),
            details: session.details(),
        })
    }

    fn list_models(&self, session_id: Option<&str>) -> Result<Vec<ModelCatalogItem>> {
        let session = session_id.and_then(|id| self.session(id).ok());
        // A project can have keys of its own.
        let project = session.as_ref().map(|session| session.workspace.as_path());
        let _project = kestrel::turn::join(Some(StopSignal::for_project(project)));
        let config = session.map(|session| session.config()).unwrap_or_default();
        Ok(providers::usable(config.available_models()))
    }

    fn list_files(&self, workspace: &Path, query: &str) -> Result<Vec<String>> {
        Ok(project::find_files(&canonical(workspace)?, query, 40))
    }

    fn list_directory(&self, workspace: &Path, dir: &str) -> Result<Vec<DirEntry>> {
        project::list_directory(&canonical(workspace)?, dir)
    }

    fn read_file(&self, workspace: &Path, file: &str) -> Result<ShownFile> {
        let workspace = canonical(workspace)?;
        let sessions: Vec<_> = self.sessions().values().cloned().collect();
        let here = sessions.iter().filter(|s| s.workspace == workspace);
        let folders: Vec<_> = here.flat_map(|session| session.folders()).collect();
        project::read_file(&workspace, &folders, file)
    }

    fn open_interactions(&self) -> OpenInteractions {
        self.broker.open()
    }

    fn resolve_approval(
        &self,
        request_id: u64,
        choice: ApprovalChoice,
        note: Option<String>,
    ) -> bool {
        self.broker.resolve_approval(request_id, choice, note)
    }

    fn resolve_question(&self, request_id: u64, answer: Option<String>) -> bool {
        self.broker.resolve_question(request_id, answer)
    }

    fn search_sessions(&self, workspace: &Path, words: &str) -> Result<Vec<FoundInSession>> {
        let found = Session::search(&canonical(workspace)?, words)?.into_iter();
        Ok(found
            .map(|found| FoundInSession {
                id: found.session.id,
                excerpt: found.excerpt,
            })
            .collect())
    }

    fn renew_session(&self, session_id: &str) -> Result<OpenedSession> {
        let session = self.session(session_id)?;
        let lock = self.open_lock(session_id);
        let _opening = lock.lock().unwrap_or_else(|e| e.into_inner());
        self.renew_if_stale(&session)?;
        Ok(opened(&session))
    }

    fn settings(&self, workspace: &Path) -> Result<SettingsView> {
        self.place(&canonical(workspace)?)?.view()
    }

    fn settings_file(&self, workspace: &Path) -> PathBuf {
        let own = || HarnessConfig::default_user_config_path(workspace, false);
        self.options.config_path.clone().unwrap_or_else(own)
    }

    fn change_settings(&self, workspace: &Path, change: SettingsChange) -> Result<SettingsView> {
        let folder = canonical(workspace)?;
        self.place(&folder)?.change(change)?;
        self.settings_changed();
        self.settings(&folder)
    }

    fn sign_in(&self, workspace: &Path, server: &str) -> Result<()> {
        let folder = canonical(workspace)?;
        let options = kestrel::mcp::keys::LoginOptions {
            no_verify: false,
            // There is no terminal to type a key into.
            force_oauth: true,
            force_token: false,
            no_browser: false,
        };
        kestrel::mcp::keys::login(&self.place(&folder)?.config, server, options)?;
        self.settings_changed();
        Ok(())
    }

    fn try_server(&self, workspace: &Path, server: &str) -> Result<Vec<String>> {
        let folder = canonical(workspace)?;
        let config = self.place(&folder)?.config;
        let wanted = config.mcp_servers.iter().find(|s| s.name == server);
        let wanted = wanted.context("this server is gone")?.clone();
        let lines = kestrel::mcp::keys::try_out(&config, wanted);
        // The first two are its name and its address.
        let lines = lines.iter().skip(2).map(|line| line.trim().to_string());
        Ok(lines.collect())
    }

    fn auth_status(&self) -> Vec<ProviderAuthStatus> {
        providers::all()
    }

    fn auth_save(
        &self,
        provider: &str,
        key: &str,
        address: Option<&str>,
        check: bool,
    ) -> Result<()> {
        providers::save_key(provider, key, address, check)?;
        self.apply_default_on_connect(provider);
        self.renew_keys();
        Ok(())
    }

    fn auth_remove(&self, name: &str) -> Result<()> {
        providers::remove(name)?;
        self.renew_keys();
        Ok(())
    }

    fn auth_use(&self, name: &str) -> Result<()> {
        providers::use_saved(name)?;
        self.renew_keys();
        Ok(())
    }

    fn provider_sign_in(&self, provider: &str) -> Result<()> {
        providers::sign_in(provider)?;
        self.apply_default_on_connect(provider);
        self.renew_keys();
        Ok(())
    }

    fn set_provider_place(&self, provider: &str, value: &str) -> Result<()> {
        providers::set_place(provider, value)?;
        self.settings_changed();
        Ok(())
    }

    fn provider_models(&self, provider: &str) -> Result<Vec<ModelCatalogItem>> {
        providers::models(provider)
    }

    fn github(&self) -> &GitHub {
        &self.github
    }
}

impl EmbeddedKestrelBackend {
    fn place<'a>(&self, workspace: &'a Path) -> Result<Place<'a>> {
        let own = self.options.config_path.as_deref();
        let trust_store = &self.options.trust_store;
        let trust_store = trust_store.clone();
        let config = HarnessConfig::load_with_trust(own, workspace, &self.trust())?;
        Ok(Place {
            file: self.settings_file(workspace),
            workspace,
            first_mode: self.first_mode(workspace, &config),
            config,
            plugin_trust: TrustedPluginsStore::new(
                trust_store.unwrap_or_else(TrustedPluginsStore::default_path),
            ),
        })
    }

    /// Closes a session, if it is open and nothing goes on in it, and waits until its file is free.
    fn close(&self, workspace: &Path, id: &str) -> Result<()> {
        let lock = self.open_lock(id);
        let _opening = lock.lock().unwrap_or_else(|e| e.into_inner());
        let open = self.sessions().get(id).cloned();
        if let Some(session) = &open {
            ensure!(
                !session.is_running(),
                "Kestrel is still working in this session. Stop it, or wait until it is done."
            );
            ensure!(
                !session.has_background_work(),
                "A command of this session still runs in the background. Stop it first."
            );
            self.sessions().remove(id);
        }
        self.history_roots
            .lock()
            .unwrap_or_else(|e| e.into_inner())
            .remove(id);
        self.session_approvals
            .lock()
            .unwrap_or_else(|e| e.into_inner())
            .remove(id);
        drop(open);
        wait_until_free(workspace, id);
        Ok(())
    }

    /// Open sessions follow the new settings the next time they are used.
    fn settings_changed(&self) {
        for session in self.sessions().values() {
            session.mark_stale();
        }
    }

    fn renew_if_stale(&self, session: &ManagedSession) -> Result<()> {
        // A command in the background would end with the old agent.
        if !session.is_stale() || session.is_running() || session.has_background_work() {
            return Ok(());
        }
        self.renew(session)
    }

    fn renew(&self, session: &ManagedSession) -> Result<()> {
        let current = session.config();
        let trust = self.trust();
        if let Ok(fresh) = HarnessConfig::load_with_trust(
            self.options.config_path.as_deref(),
            &session.workspace,
            &trust,
        ) {
            // All of it: another argument, header or key makes another server.
            let same_mcp = serde_json::to_value(&fresh.mcp_servers).ok()
                == serde_json::to_value(&current.mcp_servers).ok();
            let same_folders = fresh.folders == current.folders
                && fresh.project_folders.len() == current.project_folders.len()
                && fresh
                    .project_folders
                    .iter()
                    .zip(&current.project_folders)
                    .all(|(a, b)| a.project == b.project && a.folder == b.folder);
            if same_mcp
                && same_folders
                && fresh.ignored_workspace_settings == current.ignored_workspace_settings
            {
                let first_mode = self.first_mode(&session.workspace, &fresh);
                return session.apply_settings(fresh, first_mode);
            }
        }
        let earlier = (!session.is_empty())
            .then(|| Session::find(&session.history_root, &session.id))
            .transpose()?;
        let (mut agent, model) = self.build(&session.workspace, earlier)?;
        agent.inner_mut().session.workspace_root = session.history_root.clone();
        session.replace_agent(agent, model)
    }

    /// When a provider (such as OpenRouter) is connected and no default model is configured yet,
    /// persists that provider's starter model and switches any open `NO_MODEL` sessions to it.
    fn apply_default_on_connect(&self, provider_name: &str) {
        let Ok(provider) = providers::parse(provider_name) else {
            return;
        };
        let Some(default_model) = providers::default_model_for(provider) else {
            return;
        };
        let sessions: Vec<_> = self.sessions().values().cloned().collect();
        let workspace = sessions
            .first()
            .map(|s| s.workspace.clone())
            .or_else(|| std::env::current_dir().ok());
        if let Some(workspace) = workspace {
            let needs_default = HarnessConfig::load_with_trust(
                self.options.config_path.as_deref(),
                &workspace,
                &self.trust(),
            )
            .is_ok_and(|cfg| cfg.default_model == NO_MODEL);
            if needs_default {
                let file = self.settings_file(&workspace);
                let _ = HarnessConfig::set_default_model(&file, &default_model);
            }
        }
        for session in sessions {
            if session.snapshot().needs_model && session.switch_model(&default_model).is_ok() {
                session.tell();
            }
        }
    }

    /// Sessions that are open already use a key from now on, too.
    fn renew_keys(&self) {
        let sessions: Vec<_> = self.sessions().values().cloned().collect();
        for session in sessions {
            // The key is saved. A session that cannot use it says so with its next message.
            let _ = session.renew_keys();
        }
    }
}
