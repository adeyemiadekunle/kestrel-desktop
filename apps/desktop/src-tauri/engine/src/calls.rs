//! What the interface can ask for, by name and with JSON.
//!
//! It is the same for the engine in the app and for one in WSL, so there is one list of it.

use crate::backend::approvals::{
    ApprovalChoice, ApprovalRequestPayload, InteractionClosedPayload, InteractionEmitter,
    QuestionRequestPayload, EVENT_APPROVAL_REQUEST, EVENT_INTERACTION_CLOSED,
    EVENT_QUESTION_REQUEST,
};
use crate::backend::events::{
    EventForwarder, MessageStartedEvent, MessagesReturnedEvent, SessionErrorEvent,
    SessionHarnessEvent, EVENT_HARNESS, EVENT_MESSAGES_RETURNED, EVENT_MESSAGE_STARTED,
    EVENT_SESSION_CHANGED, EVENT_TURN_ERROR,
};
use crate::backend::settings::SettingsChange;
use crate::backend::{
    BackendOptions, EmbeddedKestrelBackend, EngineBackend, PromptImageInput, SessionSnapshot,
};
use crate::terminal::TerminalManager;
use crate::{show, Outlet};
use anyhow::{anyhow, bail, Result};
use kestrel_sdk::{PermissionMode, ThinkingLevel};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::path::{Path, PathBuf};
use std::sync::Arc;

#[derive(Deserialize)]
#[serde(
    tag = "method",
    content = "params",
    rename_all = "snake_case",
    rename_all_fields = "camelCase"
)]
enum Call {
    OpenWorkspace {
        path: PathBuf,
    },
    TrustWorkspace {
        session_id: String,
    },
    CreateSession {
        workspace: PathBuf,
    },
    CreateWorktreeSession {
        workspace: PathBuf,
        label: Option<String>,
    },
    MergeWorktree {
        session_id: String,
        commit: bool,
    },
    RemoveWorktree {
        session_id: String,
    },
    OpenSession {
        workspace: PathBuf,
        session_id: String,
    },
    ForkSession {
        session_id: String,
    },
    RenameSession {
        workspace: PathBuf,
        session_id: String,
        name: String,
    },
    PinSession {
        workspace: PathBuf,
        session_id: String,
        on: bool,
    },
    ArchiveSession {
        workspace: PathBuf,
        session_id: String,
        on: bool,
    },
    ArchivedSessions {
        workspace: PathBuf,
    },
    DeleteSession {
        workspace: PathBuf,
        session_id: String,
    },
    MoveSession {
        workspace: PathBuf,
        session_id: String,
        to: PathBuf,
    },
    AddFolder {
        session_id: String,
        folder: PathBuf,
        for_project: bool,
    },
    RemoveFolder {
        session_id: String,
        folder: PathBuf,
    },
    CompactSession {
        session_id: String,
        focus: Option<String>,
    },
    SessionText {
        session_id: String,
    },
    GetUsageReport {
        days: u32,
    },
    SendMessage {
        session_id: String,
        text: String,
        images: Vec<PromptImageInput>,
        steer: bool,
    },
    UnqueueMessage {
        session_id: String,
        message_id: u64,
    },
    StopTurn {
        session_id: String,
    },
    SwitchModel {
        session_id: String,
        model: String,
    },
    SetPermissionMode {
        session_id: String,
        mode: String,
    },
    SetThinkingLevel {
        session_id: String,
        level: Option<String>,
    },
    UndoTurn {
        session_id: String,
    },
    UndoFile {
        session_id: String,
        path: String,
    },
    RedoTurn {
        session_id: String,
    },
    EarlierMessages {
        session_id: String,
    },
    GoBack {
        session_id: String,
        number: usize,
        text: String,
        keep_files: bool,
    },
    BackgroundTasks {
        session_id: String,
    },
    StopTask {
        session_id: String,
        task: String,
    },
    GetInspector {
        session_id: String,
    },
    ListModels {
        session_id: Option<String>,
    },
    ListWorkspaceFiles {
        workspace: PathBuf,
        query: String,
    },
    ListDirectory {
        workspace: PathBuf,
        dir: String,
    },
    ReadFile {
        workspace: PathBuf,
        file: String,
    },
    TerminalShells {},
    TerminalRun {
        terminal_id: String,
        workspace: PathBuf,
        cwd: Option<PathBuf>,
        command: String,
        shell: Option<String>,
    },
    TerminalInput {
        terminal_id: String,
        text: String,
    },
    TerminalKill {
        terminal_id: String,
    },
    OpenInteractions {},
    AnswerApproval {
        request_id: u64,
        choice: ApprovalChoice,
        note: Option<String>,
    },
    AnswerQuestion {
        request_id: u64,
        answer: Option<String>,
    },
    SearchSessions {
        workspace: PathBuf,
        words: String,
    },
    RenewSession {
        session_id: String,
    },
    GetSettings {
        workspace: PathBuf,
    },
    /// What could be added from a folder or an address. Adds nothing. The workspace that comes with
    /// it only says on which system to look.
    FindSkills {
        source: String,
    },
    ChangeSettings {
        workspace: PathBuf,
        change: SettingsChange,
    },
    ShownPlace {
        workspace: PathBuf,
        what: Shown,
    },
    SignInToServer {
        workspace: PathBuf,
        server: String,
    },
    TryServer {
        workspace: PathBuf,
        server: String,
    },
    AuthStatus {},
    AuthSave {
        provider: String,
        key: String,
        check: bool,
    },
    AuthRemove {
        name: String,
    },
    AuthUse {
        name: String,
    },
    ProviderSignIn {
        provider: String,
    },
    SetProviderPlace {
        provider: String,
        value: String,
    },
    ProviderModels {
        provider: String,
    },
    GithubStatus {},
    GithubStart {},
    GithubFinish {},
    GithubCancel {},
    GithubSignOut {},
    GitlabStatus {},
    GitlabStart {
        host: String,
    },
    GitlabFinish {},
    GitlabCancel {},
    GitlabSignOut {
        host: String,
    },
    /// What would stop with the app.
    AtWork {},
}

#[derive(Debug, Clone, Copy, Deserialize)]
#[serde(rename_all = "camelCase")]
enum Shown {
    Settings,
    Sessions,
}

/// The agent and the terminals of one environment.
pub struct Engine {
    backend: Arc<EmbeddedKestrelBackend>,
    terminals: TerminalManager,
    outlet: Arc<dyn Outlet>,
}

impl Engine {
    pub fn new(outlet: Arc<dyn Outlet>, options: BackendOptions) -> Self {
        let bridge = Arc::new(Bridge(outlet.clone()));
        Self {
            backend: EmbeddedKestrelBackend::with_options(bridge.clone(), bridge, options),
            terminals: TerminalManager::default(),
            outlet,
        }
    }

    pub fn shutdown(&self) {
        self.terminals.shutdown();
        self.backend.shutdown();
    }

    /// Does what was asked for, and waits until it is done.
    pub fn answer(&self, method: &str, params: Value) -> Result<Value> {
        let call = serde_json::from_value(json!({ "method": method, "params": params }))?;
        self.carry_out(call)
    }

    fn carry_out(&self, call: Call) -> Result<Value> {
        let b = &*self.backend;
        match call {
            Call::OpenWorkspace { path } => reply(b.open_workspace(&path)?),
            Call::TrustWorkspace { session_id } => reply(b.trust_workspace(&session_id)?),
            Call::CreateSession { workspace } => reply(b.create_session(&workspace)?),
            Call::CreateWorktreeSession { workspace, label } => {
                reply(b.create_worktree_session(&workspace, label)?)
            }
            Call::MergeWorktree { session_id, commit } => {
                reply(b.merge_worktree(&session_id, commit)?)
            }
            Call::RemoveWorktree { session_id } => reply(b.remove_worktree(&session_id)?),
            Call::OpenSession {
                workspace,
                session_id,
            } => reply(b.open_session(&workspace, &session_id)?),
            Call::ForkSession { session_id } => reply(b.fork_session(&session_id)?),
            Call::RenameSession {
                workspace,
                session_id,
                name,
            } => reply(b.rename_session(&workspace, &session_id, &name)?),
            Call::PinSession {
                workspace,
                session_id,
                on,
            } => reply(b.pin_session(&workspace, &session_id, on)?),
            Call::ArchiveSession {
                workspace,
                session_id,
                on,
            } => reply(b.archive_session(&workspace, &session_id, on)?),
            Call::ArchivedSessions { workspace } => reply(b.archived_sessions(&workspace)?),
            Call::DeleteSession {
                workspace,
                session_id,
            } => reply(b.delete_session(&workspace, &session_id)?),
            Call::MoveSession {
                workspace,
                session_id,
                to,
            } => reply(b.move_session(&workspace, &session_id, &to)?),
            Call::AddFolder {
                session_id,
                folder,
                for_project,
            } => reply(b.add_folder(&session_id, &folder, for_project)?),
            Call::RemoveFolder { session_id, folder } => {
                reply(b.remove_folder(&session_id, &folder)?)
            }
            Call::CompactSession { session_id, focus } => {
                reply(b.compact_session(&session_id, focus)?)
            }
            Call::SessionText { session_id } => reply(b.session_text(&session_id)?),
            Call::GetUsageReport { days } => reply(b.usage_report(days)?),
            Call::SendMessage {
                session_id,
                text,
                images,
                steer,
            } => reply(b.send_message(&session_id, text, images, steer)?),
            Call::UnqueueMessage {
                session_id,
                message_id,
            } => reply(b.unqueue_message(&session_id, message_id)?),
            Call::StopTurn { session_id } => reply(b.stop(&session_id)?),
            Call::SwitchModel { session_id, model } => reply(b.switch_model(&session_id, &model)?),
            Call::SetPermissionMode { session_id, mode } => {
                reply(b.set_permission_mode(&session_id, parse_mode(&mode)?)?)
            }
            Call::SetThinkingLevel { session_id, level } => {
                let level = level.map(|level| level.parse::<ThinkingLevel>());
                let level = level.transpose().map_err(|e| anyhow!("{e:#}"))?;
                reply(b.set_thinking_level(&session_id, level)?)
            }
            Call::UndoTurn { session_id } => reply(b.undo(&session_id)?),
            Call::UndoFile { session_id, path } => reply(b.undo_file(&session_id, &path)?),
            Call::RedoTurn { session_id } => reply(b.redo(&session_id)?),
            Call::EarlierMessages { session_id } => reply(b.earlier_messages(&session_id)?),
            Call::GoBack {
                session_id,
                number,
                text,
                keep_files,
            } => reply(b.go_back(&session_id, number, &text, keep_files)?),
            Call::BackgroundTasks { session_id } => reply(b.background_tasks(&session_id)?),
            Call::StopTask { session_id, task } => reply(b.stop_task(&session_id, &task)?),
            Call::GetInspector { session_id } => reply(b.inspector(&session_id)?),
            Call::ListModels { session_id } => reply(b.list_models(session_id.as_deref())?),
            Call::ListWorkspaceFiles { workspace, query } => {
                reply(b.list_files(&workspace, &query)?)
            }
            Call::ListDirectory { workspace, dir } => reply(b.list_directory(&workspace, &dir)?),
            Call::ReadFile { workspace, file } => reply(b.read_file(&workspace, &file)?),
            Call::TerminalShells {} => reply(TerminalManager::available_shells()),
            Call::TerminalRun {
                terminal_id,
                workspace,
                cwd,
                command,
                shell,
            } => reply(self.terminals.run(
                self.outlet.clone(),
                terminal_id,
                workspace,
                cwd,
                command,
                shell,
            )?),
            Call::TerminalInput { terminal_id, text } => {
                reply(self.terminals.write_input(&terminal_id, &text)?)
            }
            Call::TerminalKill { terminal_id } => reply(self.terminals.kill(&terminal_id)),
            Call::OpenInteractions {} => reply(b.open_interactions()),
            Call::AnswerApproval {
                request_id,
                choice,
                note,
            } => reply(b.resolve_approval(request_id, choice, note)),
            Call::AnswerQuestion { request_id, answer } => {
                reply(b.resolve_question(request_id, answer))
            }
            Call::SearchSessions { workspace, words } => {
                reply(b.search_sessions(&workspace, &words)?)
            }
            Call::RenewSession { session_id } => reply(b.renew_session(&session_id)?),
            Call::GetSettings { workspace } => reply(b.settings(&workspace)?),
            Call::FindSkills { source } => {
                let found = crate::backend::skills::look(&source)?;
                reply(json!({ "skills": found.skills, "problems": found.problems }))
            }
            Call::ChangeSettings { workspace, change } => {
                reply(b.change_settings(&workspace, change)?)
            }
            Call::ShownPlace { workspace, what } => reply(self.shown_place(&workspace, what)?),
            Call::SignInToServer { workspace, server } => reply(b.sign_in(&workspace, &server)?),
            Call::TryServer { workspace, server } => reply(b.try_server(&workspace, &server)?),
            Call::AuthStatus {} => reply(b.auth_status()),
            Call::AuthSave {
                provider,
                key,
                check,
            } => reply(b.auth_save(&provider, &key, None, check)?),
            Call::AuthRemove { name } => reply(b.auth_remove(&name)?),
            Call::AuthUse { name } => reply(b.auth_use(&name)?),
            Call::ProviderSignIn { provider } => reply(b.provider_sign_in(&provider)?),
            Call::SetProviderPlace { provider, value } => {
                reply(b.set_provider_place(&provider, &value)?)
            }
            Call::ProviderModels { provider } => reply(b.provider_models(&provider)?),
            Call::GithubStatus {} => reply(b.github().status()?),
            Call::GithubStart {} => reply(b.github().start()?),
            Call::GithubFinish {} => reply(b.github().finish()?),
            Call::GithubCancel {} => {
                b.github().cancel();
                reply(())
            }
            Call::GithubSignOut {} => reply(b.github().sign_out()?),
            Call::GitlabStatus {} => reply(b.gitlab().status()?),
            Call::GitlabStart { host } => reply(b.gitlab().start(&host)?),
            Call::GitlabFinish {} => reply(b.gitlab().finish()?),
            Call::GitlabCancel {} => {
                b.gitlab().cancel();
                reply(())
            }
            Call::GitlabSignOut { host } => reply(b.gitlab().sign_out(&host)?),
            Call::AtWork {} => {
                let mut work = b.at_work();
                work.commands += self.terminals.running_count();
                reply(work)
            }
        }
    }

    /// Where something is that the user wants to see. It exists afterwards.
    fn shown_place(&self, workspace: &Path, what: Shown) -> Result<PathBuf> {
        let place = match what {
            Shown::Settings => self.backend.settings_file(workspace),
            Shown::Sessions => kestrel_sdk::Session::sessions_dir(workspace),
        };
        if !place.exists() {
            if let Some(folder) = place.parent() {
                std::fs::create_dir_all(folder)?;
            }
            match what {
                Shown::Settings => std::fs::write(&place, "")?,
                Shown::Sessions => std::fs::create_dir(&place)?,
            }
        }
        Ok(place)
    }
}

fn reply(value: impl Serialize) -> Result<Value> {
    Ok(serde_json::to_value(value)?)
}

fn parse_mode(raw: &str) -> Result<PermissionMode> {
    Ok(match raw {
        "read-only" => PermissionMode::ReadOnly,
        "workspace-write" => PermissionMode::WorkspaceWrite,
        "accept-edits" => PermissionMode::AcceptEdits,
        "interactive" => PermissionMode::Interactive,
        other => bail!("unknown permission mode '{other}'"),
    })
}

/// Gives every event of the backend the name that the interface knows it by.
struct Bridge(Arc<dyn Outlet>);

impl InteractionEmitter for Bridge {
    fn emit_approval(&self, payload: ApprovalRequestPayload) {
        show(&*self.0, EVENT_APPROVAL_REQUEST, payload);
    }

    fn emit_question(&self, payload: QuestionRequestPayload) {
        show(&*self.0, EVENT_QUESTION_REQUEST, payload);
    }

    fn emit_closed(&self, payload: InteractionClosedPayload) {
        show(&*self.0, EVENT_INTERACTION_CLOSED, payload);
    }
}

impl EventForwarder for Bridge {
    fn emit_harness_event(&self, payload: SessionHarnessEvent) {
        show(&*self.0, EVENT_HARNESS, payload);
    }

    fn emit_turn_error(&self, payload: SessionErrorEvent) {
        show(&*self.0, EVENT_TURN_ERROR, payload);
    }

    fn emit_session_changed(&self, payload: SessionSnapshot) {
        show(&*self.0, EVENT_SESSION_CHANGED, payload);
    }

    fn emit_message_started(&self, payload: MessageStartedEvent) {
        show(&*self.0, EVENT_MESSAGE_STARTED, payload);
    }

    fn emit_messages_returned(&self, payload: MessagesReturnedEvent) {
        show(&*self.0, EVENT_MESSAGES_RETURNED, payload);
    }
}
