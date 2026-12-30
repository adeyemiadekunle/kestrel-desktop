pub mod backend;
pub mod commands;
pub mod environment;
pub mod pages;
pub mod terminal;

use backend::approvals::{
    ApprovalRequestPayload, InteractionClosedPayload, InteractionEmitter, QuestionRequestPayload,
    EVENT_APPROVAL_REQUEST, EVENT_INTERACTION_CLOSED, EVENT_QUESTION_REQUEST,
};
use backend::events::{
    EventForwarder, MessageStartedEvent, MessagesReturnedEvent, SessionErrorEvent,
    SessionHarnessEvent, EVENT_HARNESS, EVENT_MESSAGES_RETURNED, EVENT_MESSAGE_STARTED,
    EVENT_SESSION_CHANGED, EVENT_TURN_ERROR,
};
use backend::{EmbeddedKestrelBackend, SessionSnapshot};
use commands::AppState;
use std::sync::{Arc, OnceLock};
use tauri::{AppHandle, Emitter, Manager, RunEvent};
use terminal::TerminalManager;

struct TauriBridge {
    app: AppHandle,
}

impl InteractionEmitter for TauriBridge {
    fn emit_approval(&self, payload: ApprovalRequestPayload) {
        let _ = self.app.emit(EVENT_APPROVAL_REQUEST, payload);
    }

    fn emit_question(&self, payload: QuestionRequestPayload) {
        let _ = self.app.emit(EVENT_QUESTION_REQUEST, payload);
    }

    fn emit_closed(&self, payload: InteractionClosedPayload) {
        let _ = self.app.emit(EVENT_INTERACTION_CLOSED, payload);
    }
}

impl EventForwarder for TauriBridge {
    fn emit_harness_event(&self, payload: SessionHarnessEvent) {
        let _ = self.app.emit(EVENT_HARNESS, payload);
    }

    fn emit_turn_error(&self, payload: SessionErrorEvent) {
        let _ = self.app.emit(EVENT_TURN_ERROR, payload);
    }

    fn emit_session_changed(&self, payload: SessionSnapshot) {
        let _ = self.app.emit(EVENT_SESSION_CHANGED, payload);
    }

    fn emit_message_started(&self, payload: MessageStartedEvent) {
        let _ = self.app.emit(EVENT_MESSAGE_STARTED, payload);
    }

    fn emit_messages_returned(&self, payload: MessagesReturnedEvent) {
        let _ = self.app.emit(EVENT_MESSAGES_RETURNED, payload);
    }
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let running: Arc<OnceLock<Arc<EmbeddedKestrelBackend>>> = Arc::default();
    let terminals = Arc::new(TerminalManager::default());
    let at_exit = running.clone();
    let terminals_exit = terminals.clone();
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_process::init())
        .plugin(tauri_plugin_updater::Builder::new().build())
        .setup(move |app| {
            let bridge = Arc::new(TauriBridge {
                app: app.handle().clone(),
            });
            let backend = EmbeddedKestrelBackend::new(bridge.clone(), bridge);
            let _ = running.set(backend.clone());
            app.manage(AppState { backend, terminals });
            Ok(())
        })
        .invoke_handler(pages::only_for_the_app(tauri::generate_handler![
            commands::open_workspace,
            commands::trust_workspace,
            commands::create_session,
            commands::create_worktree_session,
            commands::merge_worktree,
            commands::remove_worktree,
            commands::open_session,
            commands::fork_session,
            commands::rename_session,
            commands::pin_session,
            commands::archive_session,
            commands::archived_sessions,
            commands::delete_session,
            commands::move_session,
            commands::add_folder,
            commands::remove_folder,
            commands::compact_session,
            commands::export_session,
            commands::get_usage_report,
            commands::send_message,
            commands::unqueue_message,
            commands::stop_turn,
            commands::switch_model,
            commands::set_permission_mode,
            commands::set_thinking_level,
            commands::undo_turn,
            commands::undo_file,
            commands::redo_turn,
            commands::earlier_messages,
            commands::go_back,
            commands::background_tasks,
            commands::stop_task,
            commands::get_inspector,
            commands::list_models,
            commands::list_workspace_files,
            commands::list_directory,
            commands::read_file,
            commands::terminal_shells,
            commands::terminal_run,
            commands::terminal_input,
            commands::terminal_kill,
            pages::open_page,
            pages::place_page,
            pages::steer_page,
            pages::page_address,
            pages::close_page,
            pages::close_pages,
            commands::open_interactions,
            commands::answer_approval,
            commands::answer_question,
            commands::search_sessions,
            commands::renew_session,
            commands::get_settings,
            commands::change_settings,
            commands::show_in_folder,
            commands::sign_in_to_server,
            commands::try_server,
            commands::auth_status,
            commands::auth_save,
            commands::auth_remove,
            commands::provider_sign_in,
            commands::set_provider_place,
            commands::provider_models,
            commands::github_status,
            commands::github_start,
            commands::github_finish,
            commands::github_cancel,
        ]))
        .build(tauri::generate_context!())
        .expect("Kestrel Desktop could not be started")
        // However the app ends: its window, its menu, or the computer shutting down.
        .run(move |_, event| {
            if let RunEvent::Exit = event {
                terminals_exit.shutdown();
                if let Some(backend) = at_exit.get() {
                    backend.shutdown();
                }
            }
        });
}
