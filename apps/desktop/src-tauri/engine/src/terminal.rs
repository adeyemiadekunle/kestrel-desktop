//! Built-in terminal runner for the side panel.
//!
//! Spawns user-requested shell commands with streamed stdout/stderr, optional stdin input while a
//! command is running, persistent working-directory tracking (`cd`), and process-tree termination.
//! On Windows, every child process is started with `CREATE_NO_WINDOW` so no external console window
//! ever pops up over the desktop app.

use crate::{show, Outlet};
use anyhow::{anyhow, ensure, Context, Result};
use serde::Serialize;
use std::collections::HashMap;
use std::io::{Read, Write};
use std::path::{Path, PathBuf};
use std::process::{ChildStdin, Command, Stdio};
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::{Arc, Mutex};

pub const EVENT_TERMINAL_OUTPUT: &str = "kestrel://terminal-output";
pub const EVENT_TERMINAL_EXIT: &str = "kestrel://terminal-exit";

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct TerminalOutputEvent {
    pub terminal_id: String,
    pub run_id: u64,
    pub stream: &'static str,
    pub text: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct TerminalExitEvent {
    pub terminal_id: String,
    pub run_id: u64,
    pub exit_code: Option<i32>,
    pub cwd: String,
    pub stopped: bool,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct TerminalRunResult {
    pub run_id: u64,
    pub cwd: String,
    pub immediate_exit: bool,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct TerminalShell {
    pub id: String,
    pub label: String,
}

struct RunningCommand {
    run_id: u64,
    pid: u32,
    stdin: Arc<Mutex<Option<ChildStdin>>>,
    stopped: Arc<AtomicBool>,
}

impl RunningCommand {
    fn stop(self) {
        self.stopped.store(true, Ordering::Relaxed);
        // First the program: while it does not read, whoever writes to it holds its input.
        kill_process_tree(self.pid);
        if let Ok(mut stdin) = self.stdin.try_lock() {
            *stdin = None;
        }
    }
}

#[derive(Default)]
pub struct TerminalManager {
    running: Arc<Mutex<HashMap<String, RunningCommand>>>,
    next_run: AtomicU64,
}

impl TerminalManager {
    pub fn available_shells() -> Vec<TerminalShell> {
        #[cfg(windows)]
        {
            let mut shells = Vec::new();
            if find_windows_bash().is_some() || kestrel::process::shell().is_ok() {
                shells.push(TerminalShell {
                    id: "bash".into(),
                    label: "Bash".into(),
                });
            }
            if find_on_path("pwsh.exe").is_some() {
                shells.push(TerminalShell {
                    id: "pwsh".into(),
                    label: "PowerShell 7".into(),
                });
            }
            shells.push(TerminalShell {
                id: "powershell".into(),
                label: "PowerShell".into(),
            });
            shells.push(TerminalShell {
                id: "cmd".into(),
                label: "Command Prompt".into(),
            });
            shells
        }
        #[cfg(not(windows))]
        {
            vec![TerminalShell {
                id: "bash".into(),
                label: "bash".into(),
            }]
        }
    }

    pub fn run(
        &self,
        outlet: Arc<dyn Outlet>,
        terminal_id: String,
        workspace: PathBuf,
        cwd: Option<PathBuf>,
        command: String,
        shell_choice: Option<String>,
    ) -> Result<TerminalRunResult> {
        let workspace = canonical_dir(&workspace)?;
        let current_dir = cwd
            .as_deref()
            .and_then(|dir| canonical_dir(dir).ok())
            .unwrap_or_else(|| workspace.clone());
        let run_id = self.next_run.fetch_add(1, Ordering::Relaxed) + 1;
        let trimmed = command.trim();

        // Handle pure `cd` commands in-process so the working directory persists across commands.
        if let Some(target_arg) = parse_cd_command(trimmed) {
            let next_dir = resolve_cd_target(&workspace, &current_dir, target_arg);
            let (exit_code, final_dir) = match next_dir {
                Ok(dir) => (Some(0), dir),
                Err(msg) => {
                    show(
                        &*outlet,
                        EVENT_TERMINAL_OUTPUT,
                        TerminalOutputEvent {
                            terminal_id: terminal_id.clone(),
                            run_id,
                            stream: "stderr",
                            text: format!("{msg}\n"),
                        },
                    );
                    (Some(1), current_dir)
                }
            };
            let cwd_text = final_dir.to_string_lossy().into_owned();
            show(
                &*outlet,
                EVENT_TERMINAL_EXIT,
                TerminalExitEvent {
                    terminal_id,
                    run_id,
                    exit_code,
                    cwd: cwd_text.clone(),
                    stopped: false,
                },
            );
            return Ok(TerminalRunResult {
                run_id,
                cwd: cwd_text,
                immediate_exit: true,
            });
        }

        // Stop any earlier command still running in this terminal tab.
        self.kill(&terminal_id);

        // Where the shell says in which folder it ended. Without it, the folder stays.
        let ended_in = tempfile::NamedTempFile::new()
            .ok()
            .map(|file| file.into_temp_path());
        let mut cmd = build_shell_command(trimmed, shell_choice.as_deref(), ended_in.as_deref())?;
        cmd.current_dir(&current_dir)
            .stdin(Stdio::piped())
            .stdout(Stdio::piped())
            .stderr(Stdio::piped())
            .env("TERM", "xterm-256color")
            .env("CLICOLOR", "1");

        configure_command(&mut cmd);

        let mut child = cmd
            .spawn()
            .with_context(|| format!("could not start command: {trimmed}"))?;
        let pid = child.id();
        let stdin = Arc::new(Mutex::new(child.stdin.take()));
        let stdout = child.stdout.take();
        let stderr = child.stderr.take();
        let stopped = Arc::new(AtomicBool::new(false));

        {
            let mut map = self.running.lock().unwrap_or_else(|e| e.into_inner());
            map.insert(
                terminal_id.clone(),
                RunningCommand {
                    run_id,
                    pid,
                    stdin: stdin.clone(),
                    stopped: stopped.clone(),
                },
            );
        }

        let out_handle = spawn_pipe_reader(
            stdout,
            outlet.clone(),
            terminal_id.clone(),
            run_id,
            "stdout",
        );
        let err_handle = spawn_pipe_reader(
            stderr,
            outlet.clone(),
            terminal_id.clone(),
            run_id,
            "stderr",
        );

        let running_map = self.running.clone();
        let cwd_text = current_dir.to_string_lossy().into_owned();
        let tid_done = terminal_id.clone();

        std::thread::spawn(move || {
            let status = child.wait().ok();
            let _ = out_handle.join();
            let _ = err_handle.join();
            // Clear stdin and remove this run from the active table if still current.
            if let Ok(mut guard) = stdin.lock() {
                *guard = None;
            }
            {
                let mut map = running_map.lock().unwrap_or_else(|e| e.into_inner());
                if map
                    .get(&tid_done)
                    .is_some_and(|entry| entry.run_id == run_id)
                {
                    map.remove(&tid_done);
                }
            }
            let folder = ended_in.and_then(|file| folder_in(&file));
            let folder = folder.unwrap_or(current_dir);
            show(
                &*outlet,
                EVENT_TERMINAL_EXIT,
                TerminalExitEvent {
                    terminal_id: tid_done,
                    run_id,
                    exit_code: status.and_then(|s| s.code()),
                    cwd: folder.to_string_lossy().into_owned(),
                    stopped: stopped.load(Ordering::Relaxed),
                },
            );
        });

        Ok(TerminalRunResult {
            run_id,
            cwd: cwd_text,
            immediate_exit: false,
        })
    }

    pub fn write_input(&self, terminal_id: &str, text: &str) -> Result<bool> {
        let stdin = {
            let map = self.running.lock().unwrap_or_else(|e| e.into_inner());
            map.get(terminal_id).map(|entry| entry.stdin.clone())
        };
        let Some(stdin) = stdin else {
            return Ok(false);
        };
        let mut guard = stdin.lock().unwrap_or_else(|e| e.into_inner());
        let Some(pipe) = guard.as_mut() else {
            return Ok(false);
        };
        pipe.write_all(text.as_bytes())
            .context("could not send input to the running command")?;
        pipe.flush()
            .context("could not flush input to the running command")?;
        Ok(true)
    }

    pub fn running_count(&self) -> usize {
        self.running.lock().unwrap_or_else(|e| e.into_inner()).len()
    }

    pub fn kill(&self, terminal_id: &str) -> bool {
        let entry = {
            let mut map = self.running.lock().unwrap_or_else(|e| e.into_inner());
            map.remove(terminal_id)
        };
        let Some(entry) = entry else {
            return false;
        };
        entry.stop();
        true
    }

    pub fn shutdown(&self) {
        let entries: Vec<RunningCommand> = {
            let mut map = self.running.lock().unwrap_or_else(|e| e.into_inner());
            map.drain().map(|(_, entry)| entry).collect()
        };
        for entry in entries {
            entry.stop();
        }
    }
}

fn spawn_pipe_reader<R: Read + Send + 'static>(
    pipe: Option<R>,
    outlet: Arc<dyn Outlet>,
    terminal_id: String,
    run_id: u64,
    stream: &'static str,
) -> std::thread::JoinHandle<()> {
    std::thread::spawn(move || {
        let Some(mut pipe) = pipe else {
            return;
        };
        let show = |text: String| {
            if text.is_empty() {
                return;
            }
            show(
                &*outlet,
                EVENT_TERMINAL_OUTPUT,
                TerminalOutputEvent {
                    terminal_id: terminal_id.clone(),
                    run_id,
                    stream,
                    text,
                },
            );
        };
        let mut buf = [0u8; 4096];
        let mut output = TextPieces::default();
        loop {
            match pipe.read(&mut buf) {
                Ok(0) => break,
                Ok(n) => show(output.feed(&buf[..n])),
                Err(e) if e.kind() == std::io::ErrorKind::Interrupted => continue,
                Err(_) => break,
            }
        }
        show(output.end());
    })
}

/// Makes text of output that arrives in pieces, where a character can begin in one and end in the
/// next.
#[derive(Default)]
struct TextPieces {
    rest: Vec<u8>,
}

impl TextPieces {
    fn feed(&mut self, piece: &[u8]) -> String {
        self.rest.extend_from_slice(piece);
        // At most the last three bytes can be the beginning of a character.
        let start = self.rest.len().saturating_sub(3);
        let is_cut = |at: &usize| {
            let end = std::str::from_utf8(&self.rest[*at..]);
            matches!(end, Err(e) if e.valid_up_to() == 0 && e.error_len().is_none())
        };
        let whole = (start..self.rest.len()).find(is_cut);
        let next = self.rest.split_off(whole.unwrap_or(self.rest.len()));
        let text = String::from_utf8_lossy(&self.rest).into_owned();
        self.rest = next;
        text
    }

    fn end(&mut self) -> String {
        String::from_utf8_lossy(&std::mem::take(&mut self.rest)).into_owned()
    }
}

fn canonical_dir(path: &Path) -> Result<PathBuf> {
    let resolved = kestrel::paths::PathExt::canonical(path)
        .with_context(|| format!("{} does not exist", path.display()))?;
    ensure!(resolved.is_dir(), "{} is not a folder", path.display());
    Ok(resolved)
}

/// The folder whose name a shell wrote to `file`.
fn folder_in(file: &Path) -> Option<PathBuf> {
    let text = std::fs::read_to_string(file).ok()?;
    let name = text.strip_suffix('\n').unwrap_or(&text);
    let folder = name.strip_suffix('\r').unwrap_or(name);
    (!folder.is_empty()).then(|| canonical_dir(Path::new(folder)).ok())?
}

/// `command` for Bash and similar shells, which write to `ended_in` where they are at the end. A
/// command that is stopped, or that replaces the shell, writes nothing.
fn with_end(command: &str, ended_in: Option<&Path>) -> String {
    let Some(file) = ended_in.and_then(Path::to_str) else {
        return command.into();
    };
    // Git Bash has other names for the folders of Windows, except with `-W`.
    let (file, pwd) = match cfg!(windows) {
        true => (file.replace('\\', "/"), "pwd -W"),
        false => (file.to_string(), "pwd -P"),
    };
    let quoted = |text: &str| format!("'{}'", text.replace('\'', r"'\''"));
    let end = format!("{pwd} > {} 2> /dev/null", quoted(&file));
    format!("trap {} EXIT\n{command}", quoted(&end))
}

fn build_shell_command(
    command: &str,
    shell_choice: Option<&str>,
    ended_in: Option<&Path>,
) -> Result<Command> {
    #[cfg(windows)]
    {
        match shell_choice.unwrap_or("bash") {
            "cmd" => {
                let mut cmd = Command::new("cmd.exe");
                cmd.args(["/C", command]);
                Ok(cmd)
            }
            "pwsh" => {
                let mut cmd = Command::new("pwsh.exe");
                cmd.args(["-NoLogo", "-NoProfile", "-Command", command]);
                Ok(cmd)
            }
            "powershell" => {
                let mut cmd = Command::new("powershell.exe");
                cmd.args(["-NoLogo", "-NoProfile", "-Command", command]);
                Ok(cmd)
            }
            _ => {
                if let Some(bash) = find_windows_bash() {
                    let mut cmd = Command::new(bash);
                    cmd.args(["-c", &with_end(command, ended_in)]);
                    Ok(cmd)
                } else if let Ok(mut cmd) = kestrel::process::shell() {
                    cmd.args(["-c", &with_end(command, ended_in)]);
                    Ok(cmd)
                } else if find_on_path("pwsh.exe").is_some() {
                    let mut cmd = Command::new("pwsh.exe");
                    cmd.args(["-NoLogo", "-NoProfile", "-Command", command]);
                    Ok(cmd)
                } else {
                    let mut cmd = Command::new("powershell.exe");
                    cmd.args(["-NoLogo", "-NoProfile", "-Command", command]);
                    Ok(cmd)
                }
            }
        }
    }
    #[cfg(not(windows))]
    {
        let _ = shell_choice;
        let shell = find_on_path("bash")
            .or_else(|| {
                Path::new("/bin/bash")
                    .is_file()
                    .then(|| PathBuf::from("/bin/bash"))
            })
            .or_else(|| {
                std::env::var_os("SHELL")
                    .filter(|s| !s.is_empty())
                    .map(PathBuf::from)
            })
            .unwrap_or_else(|| PathBuf::from("/bin/sh"));
        let mut cmd = Command::new(shell);
        cmd.args(["-c", &with_end(command, ended_in)]);
        Ok(cmd)
    }
}

fn configure_command(cmd: &mut Command) {
    #[cfg(unix)]
    {
        use std::os::unix::process::CommandExt;
        cmd.process_group(0);
    }
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        const CREATE_NO_WINDOW: u32 = 0x0800_0000;
        cmd.creation_flags(CREATE_NO_WINDOW);
    }
}

fn kill_process_tree(pid: u32) {
    #[cfg(unix)]
    {
        extern "C" {
            fn kill(pid: i32, sig: i32) -> i32;
        }
        const SIGKILL: i32 = 9;
        // SAFETY: negative pid targets the isolated process group we created in `configure_command`.
        unsafe {
            kill(-(pid as i32), SIGKILL);
            kill(pid as i32, SIGKILL);
        }
    }
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        const CREATE_NO_WINDOW: u32 = 0x0800_0000;
        let _ = Command::new("taskkill")
            .args(["/T", "/F", "/PID", &pid.to_string()])
            .creation_flags(CREATE_NO_WINDOW)
            .stdin(Stdio::null())
            .stdout(Stdio::null())
            .stderr(Stdio::null())
            .status();
    }
}

/// Ends a single program, which has started no others.
pub(crate) fn kill_process(pid: u32) {
    #[cfg(unix)]
    {
        extern "C" {
            fn kill(pid: i32, sig: i32) -> i32;
        }
        // SAFETY: the caller still waits for this program, so the number is still its own.
        unsafe { kill(pid as i32, 9) };
    }
    #[cfg(windows)]
    kill_process_tree(pid);
}

fn find_on_path(binary: &str) -> Option<PathBuf> {
    let path = std::env::var_os("PATH")?;
    folders_of(&path)
        .into_iter()
        .map(|dir| dir.join(binary))
        .find(|candidate| candidate.is_file())
}

/// The folders of a `PATH`. An empty entry means the current folder, which can be anywhere, also
/// that of the `bash.exe` that starts WSL.
fn folders_of(path: &std::ffi::OsStr) -> Vec<PathBuf> {
    std::env::split_paths(path)
        .filter(|dir| dir.is_absolute())
        .collect()
}

#[cfg(windows)]
fn find_windows_bash() -> Option<PathBuf> {
    let path = std::env::var_os("PATH").unwrap_or_default();
    let on_path = folders_of(&path)
        .into_iter()
        .map(|dir| dir.join("bash.exe"))
        .find(|file| !starts_wsl(file) && file.is_file());
    if on_path.is_some() {
        return on_path;
    }
    ["ProgramFiles", "ProgramFiles(x86)", "LocalAppData"]
        .iter()
        .filter_map(std::env::var_os)
        .map(PathBuf::from)
        .flat_map(|dir| {
            [
                dir.join("Git/bin/bash.exe"),
                dir.join("Programs/Git/bin/bash.exe"),
            ]
        })
        .find(|candidate| candidate.is_file())
}

/// Whether this `bash.exe` is the one of Windows that starts WSL. Its folder comes first on the
/// `PATH`, but it is another system, with other programs and other names for the same files.
#[cfg(any(windows, test))]
fn starts_wsl(bash: &Path) -> bool {
    let folder = bash.to_string_lossy().to_lowercase().replace('\\', "/");
    ["/system32/", "/syswow64/", "/sysnative/", "/windowsapps/"]
        .iter()
        .any(|of_windows| folder.contains(of_windows))
}

/// Returns `Some(target)` when `trimmed` is a standalone `cd` invocation (no chaining/piping).
fn parse_cd_command(trimmed: &str) -> Option<&str> {
    if trimmed.contains('\n')
        || trimmed.contains("&&")
        || trimmed.contains("||")
        || trimmed.contains(';')
        || trimmed.contains('|')
    {
        return None;
    }
    if trimmed == "cd" {
        return Some("");
    }
    let rest = trimmed.strip_prefix("cd ")?;
    let rest = rest.trim();
    // Ignore flags like `cd /d ...` on cmd by stripping `/d` if present.
    let rest = rest
        .strip_prefix("/d ")
        .or_else(|| rest.strip_prefix("/D "))
        .unwrap_or(rest)
        .trim();
    Some(unquote(rest))
}

fn unquote(s: &str) -> &str {
    if s.len() >= 2
        && ((s.starts_with('"') && s.ends_with('"')) || (s.starts_with('\'') && s.ends_with('\'')))
    {
        &s[1..s.len() - 1]
    } else {
        s
    }
}

fn resolve_cd_target(workspace: &Path, current_dir: &Path, arg: &str) -> Result<PathBuf> {
    let candidate = if arg.is_empty() {
        workspace.to_path_buf()
    } else if arg == "~" {
        dirs::home_dir().ok_or_else(|| anyhow!("cd: home directory is not available"))?
    } else if let Some(rest) = arg.strip_prefix("~/").or_else(|| arg.strip_prefix("~\\")) {
        dirs::home_dir()
            .ok_or_else(|| anyhow!("cd: home directory is not available"))?
            .join(rest)
    } else {
        let p = Path::new(arg);
        if p.is_absolute() {
            p.to_path_buf()
        } else {
            current_dir.join(p)
        }
    };
    let resolved = kestrel::paths::PathExt::canonical(candidate.as_path())
        .map_err(|_| anyhow!("cd: no such directory: {arg}"))?;
    if !resolved.is_dir() {
        return Err(anyhow!("cd: not a directory: {arg}"));
    }
    Ok(resolved)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_standalone_cd_only() {
        assert_eq!(parse_cd_command("cd"), Some(""));
        assert_eq!(parse_cd_command("cd src"), Some("src"));
        assert_eq!(parse_cd_command("cd \"my folder\""), Some("my folder"));
        assert_eq!(parse_cd_command("cd /d C:\\work"), Some("C:\\work"));
        assert_eq!(parse_cd_command("cd src && ls"), None);
        assert_eq!(parse_cd_command("cd src; pwd"), None);
        assert_eq!(parse_cd_command("echo cd"), None);
    }

    #[test]
    fn characters_that_arrive_in_two_pieces_stay_whole() {
        let text = "é€😀x".repeat(3_000);
        for size in [1, 2, 3, 5, 4096] {
            let mut pieces = TextPieces::default();
            let mut shown: String = text
                .as_bytes()
                .chunks(size)
                .map(|piece| pieces.feed(piece))
                .collect();
            shown.push_str(&pieces.end());
            assert!(shown == text, "in pieces of {size}");
        }
        // What is no text does not wait for more, and nothing is lost at the end.
        let mut pieces = TextPieces::default();
        assert_eq!(pieces.feed(b"a\xffb"), "a\u{fffd}b");
        assert_eq!(pieces.feed(b"c\xe2\x82"), "c");
        assert_eq!(pieces.end(), "\u{fffd}");
    }

    #[test]
    fn programs_are_only_taken_from_folders_with_a_full_path() {
        let full = std::env::temp_dir();
        let entries = [PathBuf::new(), PathBuf::from("bin"), full.clone()];
        let path = std::env::join_paths(entries).unwrap();
        assert_eq!(folders_of(&path), [full]);
    }

    #[test]
    fn the_bash_that_starts_wsl_is_not_the_one_of_git() {
        for wsl in [
            r"C:\Windows\System32\bash.exe",
            r"C:\Users\a\AppData\Local\Microsoft\WindowsApps\bash.exe",
        ] {
            assert!(starts_wsl(Path::new(wsl)), "{wsl}");
        }
        for git in [
            r"C:\Program Files\Git\bin\bash.exe",
            r"D:\msys64\usr\bin\bash.exe",
        ] {
            assert!(!starts_wsl(Path::new(git)), "{git}");
        }
    }

    #[test]
    fn resolves_cd_relative_and_back_to_workspace() {
        let dir = tempfile::tempdir().unwrap();
        let sub = dir.path().join("nested");
        std::fs::create_dir(&sub).unwrap();
        let root = canonical_dir(dir.path()).unwrap();
        let sub_canon = canonical_dir(&sub).unwrap();

        assert_eq!(
            resolve_cd_target(&root, &root, "nested").unwrap(),
            sub_canon
        );
        assert_eq!(resolve_cd_target(&root, &sub_canon, "..").unwrap(), root);
        assert_eq!(resolve_cd_target(&root, &sub_canon, "").unwrap(), root);
        assert!(resolve_cd_target(&root, &root, "missing-folder").is_err());
    }

    /// What the window hears.
    struct Heard(Mutex<std::sync::mpsc::Sender<(String, serde_json::Value)>>);

    impl Outlet for Heard {
        fn emit(&self, event: &str, payload: serde_json::Value) {
            let _ = self.0.lock().unwrap().send((event.into(), payload));
        }
    }

    #[test]
    fn the_folder_of_a_command_with_several_parts_stays() {
        let dir = tempfile::tempdir().unwrap();
        // The name ends up between quotes.
        let inner = dir.path().join("it's here");
        std::fs::create_dir_all(inner.join("deep")).unwrap();
        let root = canonical_dir(dir.path()).unwrap();
        let inner = canonical_dir(&inner).unwrap();
        let terminals = TerminalManager::default();
        let run = |cwd: &Path, command: &str| {
            let (sender, heard) = std::sync::mpsc::channel();
            let outlet = Arc::new(Heard(Mutex::new(sender)));
            let (cwd, command) = (Some(cwd.into()), command.into());
            terminals
                .run(outlet, "t".into(), root.clone(), cwd, command, None)
                .unwrap();
            let (mut stdout, mut stderr) = (String::new(), String::new());
            loop {
                let wait = std::time::Duration::from_secs(30);
                let (event, said) = heard.recv_timeout(wait).unwrap();
                if event == EVENT_TERMINAL_EXIT {
                    let cwd = PathBuf::from(said["cwd"].as_str().unwrap());
                    return (said["exitCode"].as_i64(), cwd, stdout, stderr);
                }
                let out = match said["stream"] == "stdout" {
                    true => &mut stdout,
                    false => &mut stderr,
                };
                out.push_str(said["text"].as_str().unwrap());
            }
        };
        let (code, cwd, stdout, stderr) = run(&root, "cd \"it's here\" && echo ok");
        assert_eq!((code, stdout.trim(), stderr.as_str()), (Some(0), "ok", ""));
        assert_eq!(cwd, inner);
        // Also if it fails, leaves early, or ends with a comment.
        assert_eq!(run(&inner, "cd deep; false").0, Some(1));
        let (code, cwd, ..) = run(&inner, "cd deep; exit 3 # bye");
        assert_eq!((code, cwd), (Some(3), inner.join("deep")));
        // A part in brackets has a folder of its own.
        assert_eq!(run(&root, "(cd \"it's here\"); echo").1, root);
        // Without a word from the shell, or with a folder that is gone, it stays.
        assert_eq!(run(&root, "cd \"it's here\"; trap - EXIT").1, root);
        if cfg!(unix) {
            assert_eq!(run(&root, "mkdir gone; cd gone; rmdir ../gone").1, root);
        }
        assert!(run(&root, "if then").3.contains("syntax error"));
    }

    #[cfg(unix)]
    #[test]
    fn a_program_that_does_not_read_can_be_stopped() {
        let mut command = Command::new("sleep");
        command.arg("60").stdin(Stdio::piped());
        configure_command(&mut command);
        let mut child = command.spawn().unwrap();
        let entry = RunningCommand {
            run_id: 1,
            pid: child.id(),
            stdin: Arc::new(Mutex::new(child.stdin.take())),
            stopped: Arc::default(),
        };
        let terminals = Arc::new(TerminalManager::default());
        terminals.running.lock().unwrap().insert("t".into(), entry);
        let writer = {
            let terminals = terminals.clone();
            std::thread::spawn(move || terminals.write_input("t", &"x".repeat(1_000_000)))
        };
        std::thread::sleep(std::time::Duration::from_millis(300));
        assert!(!writer.is_finished());
        let (done, is_done) = std::sync::mpsc::channel();
        std::thread::spawn(move || done.send(terminals.kill("t")));
        let stopped = is_done.recv_timeout(std::time::Duration::from_secs(5));
        if stopped.is_err() {
            kill_process_tree(child.id());
        }
        assert_eq!(stopped, Ok(true));
        assert!(writer.join().unwrap().is_err());
        child.wait().unwrap();
    }
}
