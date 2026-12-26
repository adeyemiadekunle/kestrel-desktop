//! The commands of the interface.
//!
//! None of them runs on the thread of the window: some wait for Git, for an MCP server or for the
//! system's credential store, and the window would stand still meanwhile.

use crate::backend::approvals::{ApprovalChoice, OpenInteractions};
use crate::backend::{
    Delivery, EngineBackend, InspectorSnapshot, ModelCatalogItem, OpenedSession, PromptImageInput,
    ProviderAuthStatus, SessionSnapshot, UndoneTurn, WorkspaceSummary,
};
use kestrel_sdk::{PermissionMode, ThinkingLevel, UsageReport};
use std::path::PathBuf;
use std::sync::Arc;
use tauri::State;

pub struct AppState {
    pub backend: Arc<dyn EngineBackend>,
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
) -> Reply<bool> {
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
pub async fn open_interactions(state: State<'_, AppState>) -> Reply<OpenInteractions> {
    run(state, |b| Ok(b.open_interactions())).await
}

#[tauri::command]
pub async fn answer_approval(
    state: State<'_, AppState>,
    request_id: u64,
    choice: ApprovalChoice,
) -> Reply<bool> {
    run(state, move |b| Ok(b.resolve_approval(request_id, choice))).await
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
    run(state, |b| b.auth_status()).await
}

#[tauri::command]
pub async fn auth_save(
    state: State<'_, AppState>,
    provider: String,
    api_key: String,
    base_url: Option<String>,
) -> Reply<String> {
    run(state, move |b| {
        b.auth_save(&provider, &api_key, base_url.as_deref())
    })
    .await
}

#[tauri::command]
pub async fn auth_remove(
    state: State<'_, AppState>,
    provider: String,
    base_url: Option<String>,
) -> Reply<usize> {
    run(state, move |b| {
        b.auth_remove(&provider, base_url.as_deref())
    })
    .await
}
