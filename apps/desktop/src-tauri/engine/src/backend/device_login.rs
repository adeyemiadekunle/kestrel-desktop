//! Signing in with the browser through the program of a website for code, such as `gh`: it gives a
//! code that the user types in on a page, and ends once they are done there.

use anyhow::{bail, ensure, Context, Result};
use serde::Serialize;
use std::ffi::OsStr;
use std::io::Read;
use std::process::{Child, Command, Stdio};
use std::sync::{Arc, Mutex, MutexGuard};
use std::time::{Duration, Instant};

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PageCode {
    /// What the user types in on the page.
    pub code: String,
    pub page: String,
}

struct Login {
    child: Child,
    output: Arc<Mutex<String>>,
}

/// The sign-in that goes on, if there is one.
#[derive(Default)]
pub struct DeviceLogin(Mutex<Option<Login>>);

impl DeviceLogin {
    fn login(&self) -> MutexGuard<'_, Option<Login>> {
        self.0.lock().unwrap_or_else(|e| e.into_inner())
    }

    /// Starts to sign in, and returns what `find` finds in the output.
    pub fn start(
        &self,
        mut command: Command,
        find: impl Fn(&str) -> Option<PageCode>,
    ) -> Result<PageCode> {
        self.cancel();
        command.stdin(Stdio::null()).stdout(Stdio::piped());
        let name = command.get_program().to_string_lossy().into_owned();
        let mut child = command
            .stderr(Stdio::piped())
            .spawn()
            .with_context(|| format!("`{name}` does not start"))?;
        let output = Arc::new(Mutex::new(String::new()));
        let pipes: [Option<Box<dyn Read + Send>>; 2] = [
            child.stdout.take().map(|pipe| Box::new(pipe) as _),
            child.stderr.take().map(|pipe| Box::new(pipe) as _),
        ];
        for mut pipe in pipes.into_iter().flatten() {
            let output = output.clone();
            std::thread::spawn(move || {
                let mut part = [0; 1024];
                while let Ok(count @ 1..) = pipe.read(&mut part) {
                    let text = String::from_utf8_lossy(&part[..count]);
                    output.lock().unwrap().push_str(&text);
                }
            });
        }
        let end = Instant::now() + Duration::from_secs(20);
        loop {
            // Whether it has ended comes first, as it can say something and end right after.
            let has_ended = child.try_wait()?.is_some();
            if has_ended {
                std::thread::sleep(Duration::from_millis(50));
            }
            let text = output.lock().unwrap().clone();
            if let Some(found) = find(&text) {
                *self.login() = Some(Login { child, output });
                return Ok(found);
            }
            if has_ended || Instant::now() > end {
                let _ = child.kill();
                let _ = child.wait();
                bail!("{}", reason(&text));
            }
            std::thread::sleep(Duration::from_millis(50));
        }
    }

    /// Waits until the user is done on the page.
    pub fn finish(&self) -> Result<()> {
        let id = self.login().as_ref().map(|login| login.child.id());
        ensure!(id.is_some(), "the sign-in was cancelled");
        loop {
            {
                let mut now = self.login();
                let login = now.as_mut().filter(|login| Some(login.child.id()) == id);
                let login = login.context("the sign-in was cancelled")?;
                if let Some(end) = login.child.try_wait()? {
                    let text = login.output.lock().unwrap().clone();
                    *now = None;
                    drop(now);
                    ensure!(end.success(), "{}", reason(&text));
                    return Ok(());
                }
            }
            std::thread::sleep(Duration::from_millis(250));
        }
    }

    pub fn cancel(&self) {
        if let Some(mut login) = self.login().take() {
            let _ = login.child.kill();
            let _ = login.child.wait();
        }
    }
}

/// A command of such a program that asks nothing in a terminal.
pub fn command(program: &OsStr, arguments: &[&str]) -> Command {
    let mut command = Command::new(program);
    command.args(arguments);
    // Not in a project, whose files could change what the program does.
    command.current_dir(dirs::home_dir().unwrap_or_else(std::env::temp_dir));
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        const CREATE_NO_WINDOW: u32 = 0x0800_0000;
        command.creation_flags(CREATE_NO_WINDOW);
    }
    command
}

pub fn reason(output: &str) -> String {
    let mut lines = output.lines().map(str::trim);
    let line = lines.rfind(|line| !line.is_empty());
    line.unwrap_or("There was no answer").to_string()
}

#[cfg(all(test, unix))]
pub mod tests {
    use std::path::PathBuf;
    use std::process::Command;

    /// A program for a test, in a folder of its own, which it starts in.
    pub fn program(name: &str, text: &str) -> (tempfile::TempDir, PathBuf) {
        use std::os::unix::fs::PermissionsExt;
        let folder = tempfile::tempdir().unwrap();
        let path = folder.path().join(name);
        let draft = folder.path().join("draft");
        let text = format!("#!/bin/sh\ncd \"$(dirname \"$0\")\"\n{text}\n");
        std::fs::write(&draft, text).unwrap();
        // Linux starts no program that is open for writing. If this process wrote it, one that
        // another test starts at the same moment could still have it open.
        let copied = Command::new("cp").args([&draft, &path]).status();
        assert!(copied.unwrap().success());
        std::fs::set_permissions(&path, std::fs::Permissions::from_mode(0o755)).unwrap();
        (folder, path)
    }
}
