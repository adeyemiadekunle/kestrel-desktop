pub mod backend;
pub mod commands;

use backend::approvals::{
    ApprovalRequestPayload, InteractionEmitter, QuestionRequestPayload, EVENT_APPROVAL_REQUEST,
    EVENT_QUESTION_REQUEST,
};
use backend::events::{
    EventForwarder, SessionErrorEvent, SessionHarnessEvent, EVENT_HARNESS, EVENT_TURN_ERROR,
};
use backend::EmbeddedKestrelBackend;
use commands::AppState;
use std::sync::Arc;
use tauri::{AppHandle, Emitter, Manager};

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
}

impl EventForwarder for TauriBridge {
    fn emit_harness_event(&self, payload: SessionHarnessEvent) {
        let _ = self.app.emit(EVENT_HARNESS, payload);
    }

    fn emit_turn_error(&self, payload: SessionErrorEvent) {
        let _ = self.app.emit(EVENT_TURN_ERROR, payload);
    }
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_opener::init())
        .setup(|app| {
            let bridge = Arc::new(TauriBridge {
                app: app.handle().clone(),
            });
            let backend = EmbeddedKestrelBackend::new(bridge.clone(), bridge);
            let shutdown_backend = backend.clone();
            app.manage(AppState { backend });

            if let Some(win) = app.get_webview_window("main") {
                win.on_window_event(move |event| {
                    if matches!(event, tauri::WindowEvent::CloseRequested { .. }) {
                        shutdown_backend.shutdown();
                    }
                });
            }
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            commands::open_workspace,
            commands::create_session,
            commands::resume_session,
            commands::get_session_messages,
            commands::fork_session,
            commands::rename_session,
            commands::compact_session,
            commands::export_session_markdown,
            commands::get_usage_report,
            commands::session_snapshot,
            commands::send_prompt,
            commands::steer_turn,
            commands::queue_message,
            commands::stop_turn,
            commands::switch_model,
            commands::set_permission_mode,
            commands::set_thinking_level,
            commands::undo_turn,
            commands::get_inspector,
            commands::list_models,
            commands::list_workspace_files,
            commands::answer_approval,
            commands::answer_question,
            commands::auth_status,
            commands::auth_save,
            commands::auth_remove,
        ])
        .run(tauri::generate_context!())
        .expect("error while running Kestrel Desktop");
}
