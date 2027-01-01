// Prevents additional console window on Windows in release builds.
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

fn main() {
    // Required by kestrel-sdk for the Windows command sandbox child entrypoint.
    kestrel_sdk::confine_if_asked();
    kestrel_desktop_engine::environment::take_from_shell();
    kestrel_desktop_lib::run();
}
