//! Typed Tauri IPC commands delegating cleanly to [`EngineBackend`].

use crate::backend::approvals::ApprovalChoice;
use crate::backend::{
    CompactionSummary, EngineBackend, HydratedMessage, InspectorSnapshot, ModelCatalogItem,
    PromptImageInput, ProviderAuthStatus, ResumedSessionPayload, SessionSnapshot, WorkspaceSummary,
};
use kestrel_sdk::{PermissionMode, ThinkingLevel};
use serde_json::Value;
use std::path::PathBuf;
use std::sync::Arc;
use tauri::State;

pub struct AppState {
    pub backend: Arc<dyn EngineBackend>,
}

fn parse_mode(raw: &str) -> Result<PermissionMode, String> {
    match raw.trim().to_ascii_lowercase().as_str() {
        "read-only" | "readonly" => Ok(PermissionMode::ReadOnly),
        "workspace-write" | "workspacewrite" => Ok(PermissionMode::WorkspaceWrite),
        "interactive" => Ok(PermissionMode::Interactive),
        other => Err(format!("unknown permission mode '{other}'")),
    }
}

fn parse_thinking(raw: Option<String>) -> Result<Option<ThinkingLevel>, String> {
    let Some(s) = raw
        .map(|v| v.trim().to_ascii_lowercase())
        .filter(|v| !v.is_empty() && v != "default")
    else {
        return Ok(None);
    };
    s.parse::<ThinkingLevel>()
        .map(Some)
        .map_err(|e| format!("{e:#}"))
}

#[tauri::command]
pub fn open_workspace(
    state: State<'_, AppState>,
    path: String,
) -> Result<WorkspaceSummary, String> {
    state
        .backend
        .open_workspace(&PathBuf::from(path))
        .map_err(|e| format!("{e:#}"))
}

#[tauri::command]
pub fn create_session(
    state: State<'_, AppState>,
    workspace: String,
    model: Option<String>,
    permission_mode: Option<String>,
) -> Result<SessionSnapshot, String> {
    let mode = match permission_mode {
        Some(m) => Some(parse_mode(&m)?),
        None => None,
    };
    state
        .backend
        .create_session(&PathBuf::from(workspace), model, mode)
        .map_err(|e| format!("{e:#}"))
}

#[tauri::command]
pub fn resume_session(
    state: State<'_, AppState>,
    workspace: String,
    session_id: String,
) -> Result<ResumedSessionPayload, String> {
    state
        .backend
        .resume_session(&PathBuf::from(workspace), &session_id)
        .map_err(|e| format!("{e:#}"))
}

#[tauri::command]
pub fn get_session_messages(
    state: State<'_, AppState>,
    session_id: String,
) -> Result<Vec<HydratedMessage>, String> {
    state
        .backend
        .session_messages(&session_id)
        .map_err(|e| format!("{e:#}"))
}

#[tauri::command]
pub fn fork_session(
    state: State<'_, AppState>,
    session_id: String,
) -> Result<ResumedSessionPayload, String> {
    state
        .backend
        .fork_session(&session_id)
        .map_err(|e| format!("{e:#}"))
}

#[tauri::command]
pub fn rename_session(
    state: State<'_, AppState>,
    session_id: String,
    name: String,
) -> Result<String, String> {
    state
        .backend
        .rename_session(&session_id, &name)
        .map_err(|e| format!("{e:#}"))
}

#[tauri::command]
pub fn compact_session(
    state: State<'_, AppState>,
    session_id: String,
    focus: Option<String>,
) -> Result<CompactionSummary, String> {
    state
        .backend
        .compact_session(&session_id, focus.as_deref())
        .map_err(|e| format!("{e:#}"))
}

#[tauri::command]
pub fn export_session_markdown(
    state: State<'_, AppState>,
    session_id: String,
) -> Result<String, String> {
    state
        .backend
        .export_session_markdown(&session_id)
        .map_err(|e| format!("{e:#}"))
}

#[tauri::command]
pub fn get_usage_report(
    state: State<'_, AppState>,
    session_id: String,
    days: Option<u32>,
    only_here: Option<bool>,
) -> Result<Value, String> {
    state
        .backend
        .usage_report(&session_id, days.unwrap_or(30), only_here.unwrap_or(false))
        .map_err(|e| format!("{e:#}"))
}

#[tauri::command]
pub fn session_snapshot(
    state: State<'_, AppState>,
    session_id: String,
) -> Result<SessionSnapshot, String> {
    state
        .backend
        .session_snapshot(&session_id)
        .map_err(|e| format!("{e:#}"))
}

#[tauri::command]
pub fn send_prompt(
    state: State<'_, AppState>,
    session_id: String,
    prompt: String,
    images: Option<Vec<PromptImageInput>>,
) -> Result<(), String> {
    state
        .backend
        .send_prompt(&session_id, prompt, images.unwrap_or_default())
        .map_err(|e| format!("{e:#}"))
}

#[tauri::command]
pub fn steer_turn(
    state: State<'_, AppState>,
    session_id: String,
    message: String,
) -> Result<bool, String> {
    state
        .backend
        .steer(&session_id, message)
        .map_err(|e| format!("{e:#}"))
}

#[tauri::command]
pub fn queue_message(
    state: State<'_, AppState>,
    session_id: String,
    message: String,
    images: Option<Vec<PromptImageInput>>,
) -> Result<usize, String> {
    state
        .backend
        .queue(&session_id, message, images.unwrap_or_default())
        .map_err(|e| format!("{e:#}"))
}

#[tauri::command]
pub fn stop_turn(state: State<'_, AppState>, session_id: String) -> Result<bool, String> {
    state
        .backend
        .stop(&session_id)
        .map_err(|e| format!("{e:#}"))
}

#[tauri::command]
pub fn switch_model(
    state: State<'_, AppState>,
    session_id: String,
    model: String,
) -> Result<SessionSnapshot, String> {
    state
        .backend
        .switch_model(&session_id, &model)
        .map_err(|e| format!("{e:#}"))
}

#[tauri::command]
pub fn set_permission_mode(
    state: State<'_, AppState>,
    session_id: String,
    mode: String,
) -> Result<SessionSnapshot, String> {
    let parsed = parse_mode(&mode)?;
    state
        .backend
        .set_permission_mode(&session_id, parsed)
        .map_err(|e| format!("{e:#}"))
}

#[tauri::command]
pub fn set_thinking_level(
    state: State<'_, AppState>,
    session_id: String,
    level: Option<String>,
) -> Result<SessionSnapshot, String> {
    let parsed = parse_thinking(level)?;
    state
        .backend
        .set_thinking_level(&session_id, parsed)
        .map_err(|e| format!("{e:#}"))
}

#[tauri::command]
pub fn undo_turn(state: State<'_, AppState>, session_id: String) -> Result<Vec<String>, String> {
    state
        .backend
        .undo(&session_id)
        .map_err(|e| format!("{e:#}"))
}

#[tauri::command]
pub fn get_inspector(
    state: State<'_, AppState>,
    session_id: String,
) -> Result<InspectorSnapshot, String> {
    state
        .backend
        .inspector(&session_id)
        .map_err(|e| format!("{e:#}"))
}

#[tauri::command]
pub fn list_models(
    state: State<'_, AppState>,
    session_id: Option<String>,
) -> Result<Vec<ModelCatalogItem>, String> {
    state
        .backend
        .list_models(session_id.as_deref())
        .map_err(|e| format!("{e:#}"))
}

#[tauri::command]
pub fn list_workspace_files(
    state: State<'_, AppState>,
    workspace: String,
    query: String,
) -> Result<Vec<String>, String> {
    state
        .backend
        .list_files(&PathBuf::from(workspace), &query)
        .map_err(|e| format!("{e:#}"))
}

#[tauri::command]
pub fn answer_approval(
    state: State<'_, AppState>,
    request_id: u64,
    choice: ApprovalChoice,
) -> bool {
    state.backend.resolve_approval(request_id, choice)
}

#[tauri::command]
pub fn answer_question(
    state: State<'_, AppState>,
    request_id: u64,
    answer: Option<String>,
) -> bool {
    state.backend.resolve_question(request_id, answer)
}

#[tauri::command]
pub fn auth_status(state: State<'_, AppState>) -> Result<Vec<ProviderAuthStatus>, String> {
    state.backend.auth_status().map_err(|e| format!("{e:#}"))
}

#[tauri::command]
pub fn auth_save(
    state: State<'_, AppState>,
    provider: String,
    api_key: String,
    base_url: Option<String>,
) -> Result<String, String> {
    state
        .backend
        .auth_save(&provider, &api_key, base_url.as_deref())
        .map_err(|e| format!("{e:#}"))
}

#[tauri::command]
pub fn auth_remove(
    state: State<'_, AppState>,
    provider: String,
    base_url: Option<String>,
) -> Result<usize, String> {
    state
        .backend
        .auth_remove(&provider, base_url.as_deref())
        .map_err(|e| format!("{e:#}"))
}
