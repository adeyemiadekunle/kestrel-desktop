//! The commands of the interface.
//!
//! None of them runs on the thread of the window: some wait for Git, for an MCP server or for the
//! system's credential store, and the window would stand still meanwhile.

use crate::backend::approvals::{ApprovalChoice, OpenInteractions};
use crate::backend::events::ReturnedMessage;
use crate::backend::github::{GitHubCode, GitHubStatus};
use crate::backend::settings::{SettingsChange, SettingsView};
use crate::backend::{
    BackgroundTask, Delivery, DirEntry, EarlierMessage, EngineBackend, FoundInSession,
    InspectorSnapshot, ModelCatalogItem, OpenedSession, PromptImageInput, ProviderAuthStatus,
    SessionListItem, SessionSnapshot, ShownFile, UndoneTurn, WentBack, WorkspaceSummary,
    WorktreeMergeResult,
};
use crate::terminal::{TerminalManager, TerminalRunResult, TerminalShell};
use kestrel_sdk::{PermissionMode, ThinkingLevel, UsageReport};
use std::path::PathBuf;
use std::sync::Arc;
use tauri::State;
use tauri_plugin_opener::OpenerExt;

pub struct AppState {
    pub backend: Arc<dyn EngineBackend>,
    pub terminals: Arc<TerminalManager>,
}

type Reply<T> = Result<T, String>;

async fn run<T: Send + 'static>(
    state: State<'_, AppState>,
    act: impl FnOnce(&dyn EngineBackend) -> anyhow::Result<T> + Send + 'static,
) -> Reply<T> {
    let backend = state.backend.clone();
    tauri::async_runtime::spawn_blocking(move || act(&*backend))
        .await
        .map_err(|_| "Kestrel ran into a mistake of its own".to_string())?
        .map_err(|e| format!("{e:#}"))
}

fn parse_mode(raw: &str) -> Reply<PermissionMode> {
    match raw {
        "read-only" => Ok(PermissionMode::ReadOnly),
        "workspace-write" => Ok(PermissionMode::WorkspaceWrite),
        "interactive" => Ok(PermissionMode::Interactive),
        other => Err(format!("unknown permission mode '{other}'")),
    }
}

#[tauri::command]
pub async fn open_workspace(state: State<'_, AppState>, path: PathBuf) -> Reply<WorkspaceSummary> {
    run(state, move |b| b.open_workspace(&path)).await
}

#[tauri::command]
pub async fn trust_workspace(
    state: State<'_, AppState>,
    session_id: String,
) -> Reply<OpenedSession> {
    run(state, move |b| b.trust_workspace(&session_id)).await
}

#[tauri::command]
pub async fn create_session(
    state: State<'_, AppState>,
    workspace: PathBuf,
) -> Reply<OpenedSession> {
    run(state, move |b| b.create_session(&workspace)).await
}

#[tauri::command]
pub async fn create_worktree_session(
    state: State<'_, AppState>,
    workspace: PathBuf,
    label: Option<String>,
) -> Reply<OpenedSession> {
    run(state, move |b| b.create_worktree_session(&workspace, label)).await
}

#[tauri::command]
pub async fn merge_worktree(
    state: State<'_, AppState>,
    session_id: String,
    commit: bool,
) -> Reply<WorktreeMergeResult> {
    run(state, move |b| b.merge_worktree(&session_id, commit)).await
}

#[tauri::command]
pub async fn remove_worktree(state: State<'_, AppState>, session_id: String) -> Reply<()> {
    run(state, move |b| b.remove_worktree(&session_id)).await
}

#[tauri::command]
pub async fn open_session(
    state: State<'_, AppState>,
    workspace: PathBuf,
    session_id: String,
) -> Reply<OpenedSession> {
    run(state, move |b| b.open_session(&workspace, &session_id)).await
}

#[tauri::command]
pub async fn fork_session(state: State<'_, AppState>, session_id: String) -> Reply<OpenedSession> {
    run(state, move |b| b.fork_session(&session_id)).await
}

#[tauri::command]
pub async fn rename_session(
    state: State<'_, AppState>,
    workspace: PathBuf,
    session_id: String,
    name: String,
) -> Reply<()> {
    run(state, move |b| {
        b.rename_session(&workspace, &session_id, &name)
    })
    .await
}

#[tauri::command]
pub async fn pin_session(
    state: State<'_, AppState>,
    workspace: PathBuf,
    session_id: String,
    on: bool,
) -> Reply<()> {
    run(state, move |b| b.pin_session(&workspace, &session_id, on)).await
}

#[tauri::command]
pub async fn archive_session(
    state: State<'_, AppState>,
    workspace: PathBuf,
    session_id: String,
    on: bool,
) -> Reply<()> {
    run(state, move |b| {
        b.archive_session(&workspace, &session_id, on)
    })
    .await
}

#[tauri::command]
pub async fn archived_sessions(
    state: State<'_, AppState>,
    workspace: PathBuf,
) -> Reply<Vec<SessionListItem>> {
    run(state, move |b| b.archived_sessions(&workspace)).await
}

#[tauri::command]
pub async fn delete_session(
    state: State<'_, AppState>,
    workspace: PathBuf,
    session_id: String,
) -> Reply<()> {
    run(state, move |b| b.delete_session(&workspace, &session_id)).await
}

#[tauri::command]
pub async fn move_session(
    state: State<'_, AppState>,
    workspace: PathBuf,
    session_id: String,
    to: PathBuf,
) -> Reply<String> {
    run(state, move |b| b.move_session(&workspace, &session_id, &to)).await
}

#[tauri::command]
pub async fn add_folder(
    state: State<'_, AppState>,
    session_id: String,
    folder: PathBuf,
    for_project: bool,
) -> Reply<SessionSnapshot> {
    run(state, move |b| {
        b.add_folder(&session_id, &folder, for_project)
    })
    .await
}

#[tauri::command]
pub async fn remove_folder(
    state: State<'_, AppState>,
    session_id: String,
    folder: PathBuf,
) -> Reply<SessionSnapshot> {
    run(state, move |b| b.remove_folder(&session_id, &folder)).await
}

#[tauri::command]
pub async fn compact_session(
    state: State<'_, AppState>,
    session_id: String,
    focus: Option<String>,
) -> Reply<()> {
    run(state, move |b| b.compact_session(&session_id, focus)).await
}

#[tauri::command]
pub async fn export_session(
    state: State<'_, AppState>,
    session_id: String,
    path: PathBuf,
) -> Reply<()> {
    run(state, move |b| b.export_session(&session_id, &path)).await
}

#[tauri::command]
pub async fn get_usage_report(state: State<'_, AppState>, days: u32) -> Reply<UsageReport> {
    run(state, move |b| b.usage_report(days)).await
}

#[tauri::command]
pub async fn send_message(
    state: State<'_, AppState>,
    session_id: String,
    text: String,
    images: Vec<PromptImageInput>,
    steer: bool,
) -> Reply<Delivery> {
    run(state, move |b| {
        b.send_message(&session_id, text, images, steer)
    })
    .await
}

#[tauri::command]
pub async fn unqueue_message(
    state: State<'_, AppState>,
    session_id: String,
    message_id: u64,
) -> Reply<Option<ReturnedMessage>> {
    run(state, move |b| b.unqueue_message(&session_id, message_id)).await
}

#[tauri::command]
pub async fn stop_turn(state: State<'_, AppState>, session_id: String) -> Reply<bool> {
    run(state, move |b| b.stop(&session_id)).await
}

#[tauri::command]
pub async fn switch_model(
    state: State<'_, AppState>,
    session_id: String,
    model: String,
) -> Reply<SessionSnapshot> {
    run(state, move |b| b.switch_model(&session_id, &model)).await
}

#[tauri::command]
pub async fn set_permission_mode(
    state: State<'_, AppState>,
    session_id: String,
    mode: String,
) -> Reply<SessionSnapshot> {
    let mode = parse_mode(&mode)?;
    run(state, move |b| b.set_permission_mode(&session_id, mode)).await
}

#[tauri::command]
pub async fn set_thinking_level(
    state: State<'_, AppState>,
    session_id: String,
    level: Option<String>,
) -> Reply<SessionSnapshot> {
    let level = level.map(|level| level.parse::<ThinkingLevel>());
    let level = level.transpose().map_err(|e| format!("{e:#}"))?;
    run(state, move |b| b.set_thinking_level(&session_id, level)).await
}

#[tauri::command]
pub async fn undo_turn(state: State<'_, AppState>, session_id: String) -> Reply<UndoneTurn> {
    run(state, move |b| b.undo(&session_id)).await
}

#[tauri::command]
pub async fn undo_file(
    state: State<'_, AppState>,
    session_id: String,
    path: String,
) -> Reply<UndoneTurn> {
    run(state, move |b| b.undo_file(&session_id, &path)).await
}

#[tauri::command]
pub async fn redo_turn(state: State<'_, AppState>, session_id: String) -> Reply<Vec<String>> {
    run(state, move |b| b.redo(&session_id)).await
}

#[tauri::command]
pub async fn earlier_messages(
    state: State<'_, AppState>,
    session_id: String,
) -> Reply<Vec<EarlierMessage>> {
    run(state, move |b| b.earlier_messages(&session_id)).await
}

#[tauri::command]
pub async fn go_back(
    state: State<'_, AppState>,
    session_id: String,
    number: usize,
    text: String,
    keep_files: bool,
) -> Reply<WentBack> {
    run(state, move |b| {
        b.go_back(&session_id, number, &text, keep_files)
    })
    .await
}

#[tauri::command]
pub async fn background_tasks(
    state: State<'_, AppState>,
    session_id: String,
) -> Reply<Vec<BackgroundTask>> {
    run(state, move |b| b.background_tasks(&session_id)).await
}

#[tauri::command]
pub async fn stop_task(
    state: State<'_, AppState>,
    session_id: String,
    task: String,
) -> Reply<Vec<BackgroundTask>> {
    run(state, move |b| b.stop_task(&session_id, &task)).await
}

#[tauri::command]
pub async fn get_inspector(
    state: State<'_, AppState>,
    session_id: String,
) -> Reply<InspectorSnapshot> {
    run(state, move |b| b.inspector(&session_id)).await
}

#[tauri::command]
pub async fn list_models(
    state: State<'_, AppState>,
    session_id: Option<String>,
) -> Reply<Vec<ModelCatalogItem>> {
    run(state, move |b| b.list_models(session_id.as_deref())).await
}

#[tauri::command]
pub async fn list_workspace_files(
    state: State<'_, AppState>,
    workspace: PathBuf,
    query: String,
) -> Reply<Vec<String>> {
    run(state, move |b| b.list_files(&workspace, &query)).await
}

#[tauri::command]
pub async fn list_directory(
    state: State<'_, AppState>,
    workspace: PathBuf,
    dir: String,
) -> Reply<Vec<DirEntry>> {
    run(state, move |b| b.list_directory(&workspace, &dir)).await
}

#[tauri::command]
pub async fn read_file(
    state: State<'_, AppState>,
    workspace: PathBuf,
    file: String,
) -> Reply<ShownFile> {
    run(state, move |b| b.read_file(&workspace, &file)).await
}

#[tauri::command]
pub async fn open_interactions(state: State<'_, AppState>) -> Reply<OpenInteractions> {
    run(state, |b| Ok(b.open_interactions())).await
}

#[tauri::command]
pub async fn answer_approval(
    state: State<'_, AppState>,
    request_id: u64,
    choice: ApprovalChoice,
    note: Option<String>,
) -> Reply<bool> {
    run(state, move |b| {
        Ok(b.resolve_approval(request_id, choice, note))
    })
    .await
}

#[tauri::command]
pub async fn answer_question(
    state: State<'_, AppState>,
    request_id: u64,
    answer: Option<String>,
) -> Reply<bool> {
    run(state, move |b| Ok(b.resolve_question(request_id, answer))).await
}

#[tauri::command]
pub async fn auth_status(state: State<'_, AppState>) -> Reply<Vec<ProviderAuthStatus>> {
    run(state, |b| Ok(b.auth_status())).await
}

#[tauri::command]
pub async fn auth_save(
    state: State<'_, AppState>,
    provider: String,
    key: String,
    check: bool,
) -> Reply<()> {
    run(state, move |b| b.auth_save(&provider, &key, None, check)).await
}

#[tauri::command]
pub async fn auth_remove(state: State<'_, AppState>, provider: String) -> Reply<()> {
    run(state, move |b| b.auth_remove(&provider)).await
}

#[tauri::command]
pub async fn provider_sign_in(state: State<'_, AppState>, provider: String) -> Reply<()> {
    run(state, move |b| b.provider_sign_in(&provider)).await
}

#[tauri::command]
pub async fn set_provider_place(
    state: State<'_, AppState>,
    provider: String,
    value: String,
) -> Reply<()> {
    run(state, move |b| b.set_provider_place(&provider, &value)).await
}

#[tauri::command]
pub async fn provider_models(
    state: State<'_, AppState>,
    provider: String,
) -> Reply<Vec<ModelCatalogItem>> {
    run(state, move |b| b.provider_models(&provider)).await
}

#[tauri::command]
pub async fn github_status(state: State<'_, AppState>) -> Reply<GitHubStatus> {
    run(state, |b| b.github().status()).await
}

#[tauri::command]
pub async fn github_start(state: State<'_, AppState>) -> Reply<GitHubCode> {
    run(state, |b| b.github().start()).await
}

#[tauri::command]
pub async fn github_finish(state: State<'_, AppState>) -> Reply<GitHubStatus> {
    run(state, |b| b.github().finish()).await
}

#[tauri::command]
pub async fn github_cancel(state: State<'_, AppState>) -> Reply<()> {
    run(state, |b| {
        b.github().cancel();
        Ok(())
    })
    .await
}

#[tauri::command]
pub async fn search_sessions(
    state: State<'_, AppState>,
    workspace: PathBuf,
    words: String,
) -> Reply<Vec<FoundInSession>> {
    run(state, move |b| b.search_sessions(&workspace, &words)).await
}

#[tauri::command]
pub async fn renew_session(state: State<'_, AppState>, session_id: String) -> Reply<OpenedSession> {
    run(state, move |b| b.renew_session(&session_id)).await
}

#[tauri::command]
pub async fn get_settings(state: State<'_, AppState>, workspace: PathBuf) -> Reply<SettingsView> {
    run(state, move |b| b.settings(&workspace)).await
}

#[tauri::command]
pub async fn change_settings(
    state: State<'_, AppState>,
    workspace: PathBuf,
    change: SettingsChange,
) -> Reply<SettingsView> {
    run(state, move |b| b.change_settings(&workspace, change)).await
}

#[derive(Debug, Clone, Copy, serde::Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum Shown {
    Settings,
    Sessions,
}

/// Shows where something is in the Finder, or whatever shows files here.
#[tauri::command]
pub async fn show_in_folder(
    app: tauri::AppHandle,
    state: State<'_, AppState>,
    workspace: PathBuf,
    what: Shown,
) -> Reply<()> {
    run(state, move |b| {
        let place = match what {
            Shown::Settings => b.settings_file(&workspace),
            Shown::Sessions => kestrel_sdk::Session::sessions_dir(&workspace),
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
        Ok(app.opener().reveal_item_in_dir(place)?)
    })
    .await
}

#[tauri::command]
pub async fn sign_in_to_server(
    state: State<'_, AppState>,
    workspace: PathBuf,
    server: String,
) -> Reply<()> {
    run(state, move |b| b.sign_in(&workspace, &server)).await
}

#[tauri::command]
pub async fn try_server(
    state: State<'_, AppState>,
    workspace: PathBuf,
    server: String,
) -> Reply<Vec<String>> {
    run(state, move |b| b.try_server(&workspace, &server)).await
}

#[tauri::command]
pub async fn terminal_shells() -> Reply<Vec<TerminalShell>> {
    Ok(TerminalManager::available_shells())
}

#[tauri::command]
pub async fn terminal_run(
    app: tauri::AppHandle,
    state: State<'_, AppState>,
    terminal_id: String,
    workspace: PathBuf,
    cwd: Option<PathBuf>,
    command: String,
    shell: Option<String>,
) -> Reply<TerminalRunResult> {
    let terminals = state.terminals.clone();
    tauri::async_runtime::spawn_blocking(move || {
        terminals.run(app, terminal_id, workspace, cwd, command, shell)
    })
    .await
    .map_err(|_| "Kestrel ran into a mistake of its own".to_string())?
    .map_err(|e| format!("{e:#}"))
}

#[tauri::command]
pub async fn terminal_input(
    state: State<'_, AppState>,
    terminal_id: String,
    text: String,
) -> Reply<bool> {
    let terminals = state.terminals.clone();
    tauri::async_runtime::spawn_blocking(move || terminals.write_input(&terminal_id, &text))
        .await
        .map_err(|_| "Kestrel ran into a mistake of its own".to_string())?
        .map_err(|e| format!("{e:#}"))
}

#[tauri::command]
pub async fn terminal_kill(state: State<'_, AppState>, terminal_id: String) -> Reply<bool> {
    let terminals = state.terminals.clone();
    tauri::async_runtime::spawn_blocking(move || terminals.kill(&terminal_id))
        .await
        .map_err(|_| "Kestrel ran into a mistake of its own".to_string())
}
