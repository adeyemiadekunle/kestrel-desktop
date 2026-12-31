//! See [`kestrel_desktop_engine::helper`].

#[cfg(unix)]
fn main() -> anyhow::Result<()> {
    use kestrel_desktop_engine::{backend::BackendOptions, environment, helper};
    use std::os::fd::AsFd;

    kestrel_sdk::confine_if_asked();
    if let Some(code) = helper::pages::pass_on_if_asked() {
        std::process::exit(code);
    }
    // Windows passes on the one of its own window, though nobody has a terminal here.
    std::env::remove_var("TERM");
    environment::take_from_shell();
    if let Err(e) = helper::pages::prepare() {
        eprintln!("pages cannot be opened from here: {e}");
    }
    // Nothing else that writes to the output may end up between the answers.
    let output = std::io::stdout().as_fd().try_clone_to_owned()?;
    helper::send_output_to_errors()?;
    helper::serve(
        std::io::stdin().lock(),
        std::fs::File::from(output),
        BackendOptions::default(),
    )?;
    // Some threads may still wait for an answer that cannot come.
    std::process::exit(0)
}

#[cfg(not(unix))]
fn main() {
    eprintln!("This part of Kestrel Desktop is for Linux.");
    std::process::exit(1);
}
