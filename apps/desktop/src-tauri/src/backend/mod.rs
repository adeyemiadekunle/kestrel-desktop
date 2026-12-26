//! The agent behind the interface.
//!
//! [`EngineBackend`] is what the commands of the interface use. [`EmbeddedKestrelBackend`] runs
//! Kestrel in this process, through `kestrel-sdk`. Another one could talk to `kestrel acp` or to
//! `kestrel serve --http`, and the interface would not change.

pub mod approvals;
pub mod events;
mod history;
mod project;
mod session;
pub mod types;

use anyhow::{anyhow, bail, ensure, Context, Result};
use approvals::{
    ApprovalChoice, DesktopApprovalHandler, InteractionBroker, InteractionEmitter, OpenInteractions,
};
use events::EventForwarder;
use kestrel::config::NO_MODEL;
use kestrel::llm::capabilities::{ModelCapabilities, ModelSpec, ProviderKind};
use kestrel::llm::has_provider_credentials;
use kestrel::plugins::TrustedPluginsStore;
use kestrel::trust::{workspace_digest, WorkspaceTrust};
use kestrel_sdk::{
    CatalogItem, HarnessConfig, HeadlessHarness, PermissionMode, Session, ThinkingLevel,
    UsageReport,
};
use session::ManagedSession;
use std::collections::HashMap;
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
    fn open_session(&self, workspace: &Path, session_id: &str) -> Result<OpenedSession>;
    fn fork_session(&self, session_id: &str) -> Result<OpenedSession>;
    fn rename_session(&self, workspace: &Path, session_id: &str, name: &str) -> Result<()>;
    fn compact_session(&self, session_id: &str, focus: Option<String>) -> Result<()>;
    fn export_session(&self, session_id: &str, to: &Path) -> Result<()>;
    fn usage_report(&self, days: u32) -> Result<UsageReport>;
    fn send_message(
        &self,
        session_id: &str,
        text: String,
        images: Vec<PromptImageInput>,
        steer: bool,
    ) -> Result<Delivery>;
    fn unqueue_message(&self, session_id: &str, message_id: u64) -> Result<bool>;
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
    fn inspector(&self, session_id: &str) -> Result<InspectorSnapshot>;
    fn list_models(&self, session_id: Option<&str>) -> Result<Vec<ModelCatalogItem>>;
    fn list_files(&self, workspace: &Path, query: &str) -> Result<Vec<String>>;
    fn open_interactions(&self) -> OpenInteractions;
    fn resolve_approval(&self, request_id: u64, choice: ApprovalChoice) -> bool;
    fn resolve_question(&self, request_id: u64, answer: Option<String>) -> bool;
    fn auth_status(&self) -> Result<Vec<ProviderAuthStatus>>;
    fn auth_save(&self, provider: &str, api_key: &str, base_url: Option<&str>) -> Result<String>;
    fn auth_remove(&self, provider: &str, base_url: Option<&str>) -> Result<usize>;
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
    /// Held while sessions open, so that one is not opened twice.
    opening: Mutex<()>,
    /// The settings of each project that the user was shown, as a hash.
    shown_settings: Mutex<HashMap<PathBuf, String>>,
    broker: Arc<InteractionBroker>,
    interactions: Arc<dyn InteractionEmitter>,
    events: Arc<dyn EventForwarder>,
    options: BackendOptions,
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
            opening: Mutex::default(),
            shown_settings: Mutex::default(),
            broker: InteractionBroker::new(),
            interactions,
            events,
            options,
        })
    }

    /// Stops all work, waits a moment until it is saved, and ends the MCP servers and commands.
    pub fn shutdown(&self) {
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

    fn sessions(&self) -> MutexGuard<'_, HashMap<String, Arc<ManagedSession>>> {
        self.sessions.lock().unwrap_or_else(|e| e.into_inner())
    }

    fn session(&self, id: &str) -> Result<Arc<ManagedSession>> {
        let session = self.sessions().get(id).cloned();
        session.ok_or_else(|| anyhow!("this session is not open any more. Choose it again."))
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
        if let Some(earlier) = earlier {
            inner.resume(earlier);
        }
        let id = inner.session.id.clone();
        inner.policy.approval =
            DesktopApprovalHandler::new(id, self.broker.clone(), self.interactions.clone());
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

    fn add(&self, agent: HeadlessHarness, model: String) -> Arc<ManagedSession> {
        let session = ManagedSession::new(agent, model, self.events.clone());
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
        session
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

fn parse_provider(name: &str) -> Result<ProviderKind> {
    let mut all = ProviderKind::all().iter().copied();
    all.find(|p| p.as_str().eq_ignore_ascii_case(name.trim()))
        .ok_or_else(|| anyhow!("unknown provider '{name}'"))
}

fn catalog_item(item: CatalogItem) -> ModelCatalogItem {
    let spec = ModelSpec::parse(&item.spec);
    let caps = ModelCapabilities::infer(&spec);
    ModelCatalogItem {
        provider: spec.provider.as_str().to_string(),
        context_window: item.context_window,
        supports_vision: caps.supports_vision,
        supports_thinking: caps.supports_thinking,
        has_credentials: has_provider_credentials(spec.provider),
        notes: item.notes,
        spec: item.spec,
    }
}

impl EngineBackend for EmbeddedKestrelBackend {
    fn open_workspace(&self, path: &Path) -> Result<WorkspaceSummary> {
        let folder = canonical(path)?;
        let name = folder.file_name().map(|name| name.to_string_lossy().into());
        let sessions = Session::overview(&folder)?.into_iter().map(|s| {
            let modified = s.modified.duration_since(std::time::UNIX_EPOCH);
            SessionListItem {
                id: s.id,
                title: s.title,
                model: s.model,
                turns: s.turns,
                is_copy: s.is_copy,
                modified_at: modified.unwrap_or_default().as_secs(),
            }
        });
        Ok(WorkspaceSummary {
            path: folder.display().to_string(),
            name: name.unwrap_or_else(|| folder.display().to_string()),
            branch: project::branch(&folder),
            sessions: sessions.collect(),
        })
    }

    fn trust_workspace(&self, session_id: &str) -> Result<OpenedSession> {
        let session = self.session(session_id)?;
        let _opening = self.opening.lock().unwrap_or_else(|e| e.into_inner());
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
            .filter(|other| other.workspace == folder && !other.is_running())
            .cloned()
            .collect();
        for other in same_project {
            let earlier = (!other.is_blank())
                .then(|| Session::find(&folder, &other.id))
                .transpose()?;
            other.replace_agent(self.build(&folder, earlier)?.0)?;
        }
        Ok(opened(&session))
    }

    fn create_session(&self, workspace: &Path) -> Result<OpenedSession> {
        let folder = canonical(workspace)?;
        let _opening = self.opening.lock().unwrap_or_else(|e| e.into_inner());
        let blank = self
            .sessions()
            .values()
            .find(|s| s.workspace == folder && s.is_blank())
            .cloned();
        let session = match blank {
            Some(session) => session,
            None => {
                let (agent, model) = self.build(&folder, None)?;
                self.add(agent, model)
            }
        };
        Ok(opened(&session))
    }

    fn open_session(&self, workspace: &Path, session_id: &str) -> Result<OpenedSession> {
        let folder = canonical(workspace)?;
        let _opening = self.opening.lock().unwrap_or_else(|e| e.into_inner());
        if let Ok(session) = self.session(session_id) {
            return Ok(opened(&session));
        }
        let earlier = Session::find(&folder, session_id)?;
        let (agent, model) = self.build(&folder, Some(earlier))?;
        Ok(opened(&self.add(agent, model)))
    }

    fn fork_session(&self, session_id: &str) -> Result<OpenedSession> {
        let session = self.session(session_id)?;
        let copy = session.with_agent(HeadlessHarness::fork)?;
        self.open_session(&session.workspace, &copy)
    }

    fn rename_session(&self, workspace: &Path, session_id: &str, name: &str) -> Result<()> {
        let name = name.trim();
        ensure!(!name.is_empty(), "a session needs a name");
        if let Ok(session) = self.session(session_id) {
            session.with_agent(|agent| agent.save_session(Some(name)))?;
            return Ok(());
        }
        let mut session = Session::find(&canonical(workspace)?, session_id)?;
        session.name = Some(name.into());
        session.save()?;
        Ok(())
    }

    fn compact_session(&self, session_id: &str, focus: Option<String>) -> Result<()> {
        self.session(session_id)?.compact(focus)
    }

    fn export_session(&self, session_id: &str, to: &Path) -> Result<()> {
        let session = self.session(session_id)?;
        let text = session.with_agent(|agent| Ok(agent.export_markdown()))?;
        std::fs::write(to, text).with_context(|| format!("{} cannot be written", to.display()))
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

    fn unqueue_message(&self, session_id: &str, message_id: u64) -> Result<bool> {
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
        let files = undone.restored.iter().map(|path| {
            let path = path.strip_prefix(&session.workspace).unwrap_or(path);
            path.display().to_string()
        });
        Ok(UndoneTurn {
            files: files.collect(),
            note: undone.note(),
        })
    }

    fn inspector(&self, session_id: &str) -> Result<InspectorSnapshot> {
        let session = self.session(session_id)?;
        let (diff, diff_note) = match project::changes(&session.workspace) {
            Ok(Some(changes)) => (changes.diff, changes.note),
            Ok(None) => {
                let changes = session.checkpoints().changes_of_last_turn();
                let diff = project::changes_of_turn(&session.workspace, &changes);
                let note = "This folder is not under Git, so only the last turn is shown.";
                (diff, Some(note.into()))
            }
            Err(e) => (String::new(), Some(format!("{e:#}"))),
        };
        Ok(InspectorSnapshot {
            diff,
            diff_note,
            details: session.details(),
        })
    }

    fn list_models(&self, session_id: Option<&str>) -> Result<Vec<ModelCatalogItem>> {
        let session = session_id.and_then(|id| self.session(id).ok());
        let models = match session {
            Some(session) => session.config().all_models(),
            None => HarnessConfig::default().all_models(),
        };
        let models = models.into_iter().filter(|item| item.spec != NO_MODEL);
        Ok(models.map(catalog_item).collect())
    }

    fn list_files(&self, workspace: &Path, query: &str) -> Result<Vec<String>> {
        Ok(project::find_files(&canonical(workspace)?, query, 40))
    }

    fn open_interactions(&self) -> OpenInteractions {
        self.broker.open()
    }

    fn resolve_approval(&self, request_id: u64, choice: ApprovalChoice) -> bool {
        self.broker.resolve_approval(request_id, choice)
    }

    fn resolve_question(&self, request_id: u64, answer: Option<String>) -> bool {
        self.broker.resolve_question(request_id, answer)
    }

    fn auth_status(&self) -> Result<Vec<ProviderAuthStatus>> {
        let has_key = |provider: &ProviderKind| {
            !matches!(
                provider,
                ProviderKind::Ollama
                    | ProviderKind::Command
                    | ProviderKind::Mock
                    | ProviderKind::OpenAiResponses
            )
        };
        let all = ProviderKind::all().iter().copied().filter(has_key);
        Ok(all
            .map(|provider| {
                let base = provider.default_base_url();
                let saved = base.and_then(|url| kestrel::credentials::find(provider, url));
                ProviderAuthStatus {
                    provider: provider.as_str().to_string(),
                    has_credentials: has_provider_credentials(provider),
                    saved_location: saved.map(|key| key.location),
                    default_base_url: base.map(str::to_string),
                }
            })
            .collect())
    }

    fn auth_save(&self, provider: &str, api_key: &str, base_url: Option<&str>) -> Result<String> {
        let kind = parse_provider(provider)?;
        let key = kestrel::credentials::clean_key(api_key)?;
        let Some(url) = base_url.or_else(|| kind.default_base_url()) else {
            bail!("{provider} needs the address of its server too");
        };
        let saved = kestrel::credentials::save(kind, url, &key)?;
        self.renew_keys();
        Ok(saved.location)
    }

    fn auth_remove(&self, provider: &str, base_url: Option<&str>) -> Result<usize> {
        let removed = kestrel::credentials::remove(parse_provider(provider)?, base_url)?;
        self.renew_keys();
        Ok(removed.len())
    }
}

impl EmbeddedKestrelBackend {
    /// Sessions that are open already use a key from now on, too.
    fn renew_keys(&self) {
        let sessions: Vec<_> = self.sessions().values().cloned().collect();
        for session in sessions {
            // The key is saved. A session that cannot use it says so with its next message.
            let _ = session.renew_keys();
        }
    }
}
