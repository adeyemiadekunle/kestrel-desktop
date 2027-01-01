//! The engine without a window. It runs in a Linux, for the app on the Windows around it.
//!
//! It gets calls as lines of JSON from its input, and writes answers and events to its output. It
//! ends with its input, so it never outlives the app.

use crate::backend::BackendOptions;
use crate::calls::Engine;
use crate::Outlet;
use anyhow::{ensure, Context, Result};
use serde::Deserialize;
use serde_json::{json, Value};
use std::io::{BufRead, Write};
use std::path::{Path, PathBuf};
use std::process::Command;
use std::sync::{Arc, Mutex};
use std::time::Duration;

/// The page is to be opened where the user's browser is.
pub const EVENT_OPEN_PAGE: &str = "kestrel://open-page";

/// What the helper is called in a Linux. Another build has another name, so each app finds its own.
pub fn linux_program_name(program: &[u8]) -> String {
    use std::hash::{DefaultHasher, Hasher};
    let mut hasher = DefaultHasher::new();
    hasher.write(program);
    format!("helper-{:016x}", hasher.finish())
}

#[derive(Deserialize)]
struct Request {
    id: u64,
    method: String,
    #[serde(default)]
    params: Value,
}

struct Output<W>(Mutex<W>);

impl<W: Write + Send> Output<W> {
    fn write(&self, line: Value) {
        let mut output = self.0.lock().unwrap_or_else(|e| e.into_inner());
        // If nobody reads it any more, the input ends as well.
        let _ = writeln!(output, "{line}").and_then(|()| output.flush());
    }
}

impl<W: Write + Send> Outlet for Output<W> {
    fn emit(&self, event: &str, payload: Value) {
        self.write(json!({ "event": event, "payload": payload }));
    }
}

/// Answers until the input is over, and then saves what is open.
pub fn serve(
    input: impl BufRead,
    output: impl Write + Send + 'static,
    options: BackendOptions,
) -> Result<()> {
    let output = Arc::new(Output(Mutex::new(output)));
    #[cfg(unix)]
    let _pages = pages::listen(output.clone());
    let engine = Arc::new(Engine::new(output.clone(), options));
    output.write(json!({ "hello": env!("CARGO_PKG_VERSION") }));
    for line in input.lines() {
        let Ok(line) = line else { break };
        let Ok(request) = serde_json::from_str::<Request>(&line) else {
            continue;
        };
        let (engine, output) = (engine.clone(), output.clone());
        // Some wait for a program or for the user, and others must not wait for them.
        std::thread::spawn(move || {
            let Request { id, method, params } = request;
            let answer = match method.as_str() {
                "linux_path" => linux_path(params["path"].as_str().unwrap_or_default()),
                _ => engine.answer(&method, params),
            };
            output.write(match answer {
                Ok(result) => json!({ "id": id, "result": result }),
                Err(e) => json!({ "id": id, "error": format!("{e:#}") }),
            });
        });
    }
    engine.shutdown();
    Ok(())
}

/// What a folder of Windows is called here. The user can have chosen where the drives are.
fn linux_path(windows: &str) -> Result<Value> {
    let mut command = Command::new("wslpath");
    command.args(["-u", &windows.replace('\\', "/")]);
    let answer = kestrel::process::run_captured(command, None, Duration::from_secs(20))
        .context("this Linux cannot reach the drives of Windows")?;
    let path = answer.stdout.trim_end_matches('\n');
    ensure!(
        answer.success() && Path::new(path).is_absolute(),
        "this Linux cannot reach {windows}"
    );
    Ok(PathBuf::from(path).to_string_lossy().into())
}

/// From now on, what is written to the output goes to where errors go.
#[cfg(unix)]
pub fn send_output_to_errors() -> std::io::Result<()> {
    extern "C" {
        fn dup2(from: i32, to: i32) -> i32;
    }
    // SAFETY: both are open, and the standard library does not mind where they lead.
    if unsafe { dup2(2, 1) } < 0 {
        return Err(std::io::Error::last_os_error());
    }
    Ok(())
}

/// Opens the pages that programs here want to show, such as to sign in, in the browser of Windows.
///
/// Such programs start `xdg-open`, which most Linux systems in WSL lack or that finds no browser.
/// So the first `xdg-open` on the `PATH` is this program under another name.
#[cfg(unix)]
pub mod pages {
    use super::{Output, EVENT_OPEN_PAGE};
    use crate::Outlet;
    use std::io::{ErrorKind, Read, Write};
    use std::os::unix::fs::{symlink, DirBuilderExt};
    use std::os::unix::net::{UnixListener, UnixStream};
    use std::path::{Path, PathBuf};
    use std::sync::{Arc, OnceLock};
    use std::time::{Duration, SystemTime, UNIX_EPOCH};

    const NAME: &str = "xdg-open";
    const FOLDERS: &str = "kestrel-desktop-";
    const SOCKET: &str = "pages";
    static FOLDER: OnceLock<PathBuf> = OnceLock::new();

    /// Puts the other name on the `PATH`. Call this before other threads start.
    pub fn prepare() -> std::io::Result<()> {
        remove_left_behind();
        // A Linux that starts again gives out the same numbers again, so the time is in it too.
        let now = SystemTime::now().duration_since(UNIX_EPOCH);
        let now = now.map_or(0, |time| time.as_nanos());
        let name = format!("{FOLDERS}{}-{now}", std::process::id());
        let folder = std::env::temp_dir().join(name);
        // Only for this user, or others could have pages opened.
        std::fs::DirBuilder::new().mode(0o700).create(&folder)?;
        symlink(std::env::current_exe()?, folder.join(NAME))?;
        let path = std::env::var_os("PATH").unwrap_or_default();
        let all = std::iter::once(folder.clone()).chain(std::env::split_paths(&path));
        if let Ok(path) = std::env::join_paths(all) {
            std::env::set_var("PATH", path);
        }
        let _ = FOLDER.set(folder);
        Ok(())
    }

    /// Removes the folders of helpers that were ended from outside, as by `wsl --shutdown`.
    fn remove_left_behind() {
        let Ok(files) = std::fs::read_dir(std::env::temp_dir()) else {
            return;
        };
        for file in files.flatten() {
            let is_one = file.file_name().to_string_lossy().starts_with(FOLDERS);
            // One that is just starting has no socket yet, and stays.
            let is_over = || {
                let socket = UnixStream::connect(file.path().join(SOCKET));
                socket.is_err_and(|e| e.kind() == ErrorKind::ConnectionRefused)
            };
            if is_one && is_over() {
                let _ = std::fs::remove_dir_all(file.path());
            }
        }
    }

    /// If this program was started as `xdg-open`, passes the page on. Returns the exit code.
    pub fn pass_on_if_asked() -> Option<i32> {
        let mut arguments = std::env::args_os();
        let name = PathBuf::from(arguments.next()?);
        if name.file_name()? != NAME {
            return None;
        }
        let page = arguments.next()?;
        let send = |folder: &Path| -> std::io::Result<()> {
            let mut socket = UnixStream::connect(folder.join(SOCKET))?;
            socket.write_all(page.as_encoded_bytes())
        };
        // Started by its name alone, it does not know its folder.
        let path = std::env::var_os("PATH").unwrap_or_default();
        let folders = name.parent().map(PathBuf::from).into_iter();
        let is_sent = folders
            .chain(std::env::split_paths(&path))
            .any(|folder| send(&folder).is_ok());
        Some(if is_sent { 0 } else { 3 })
    }

    pub(super) struct Listening;

    impl Drop for Listening {
        fn drop(&mut self) {
            if let Some(folder) = FOLDER.get() {
                let _ = std::fs::remove_dir_all(folder);
            }
        }
    }

    pub(super) fn listen<W: Write + Send + 'static>(output: Arc<Output<W>>) -> Option<Listening> {
        let listener = UnixListener::bind(FOLDER.get()?.join(SOCKET)).ok()?;
        std::thread::spawn(move || {
            for stream in listener.incoming().flatten() {
                let _ = stream.set_read_timeout(Some(Duration::from_secs(5)));
                let mut page = String::new();
                let is_read = stream.take(16_384).read_to_string(&mut page).is_ok();
                if is_read && is_page(&page) {
                    output.emit(EVENT_OPEN_PAGE, page.into());
                }
            }
        });
        Some(Listening)
    }

    /// Windows opens files and programs too, and those are not for a Linux to choose.
    pub fn is_page(address: &str) -> bool {
        let start = address.get(..8).unwrap_or(address).to_ascii_lowercase();
        (start.starts_with("https://") || start.starts_with("http://"))
            && !address.contains(|c: char| c.is_control() || c.is_whitespace())
    }
}
