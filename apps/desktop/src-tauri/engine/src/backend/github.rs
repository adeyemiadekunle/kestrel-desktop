//! The user's sign-in to GitHub. Kestrel works with issues and pull requests through GitHub's own
//! program, `gh`, so this is the sign-in of that program, which terminals use too.

use anyhow::{bail, ensure, Context, Result};
use kestrel::process::run_captured;
use serde::Serialize;
use serde_json::Value;
use std::ffi::OsString;
use std::io::Read;
use std::process::{Child, Command, Stdio};
use std::sync::{Arc, Mutex, MutexGuard};
use std::time::{Duration, Instant};

const HOST: &str = "github.com";
const PAGE: &str = "https://github.com/login/device";

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(tag = "state", rename_all = "camelCase")]
pub enum GitHubStatus {
    /// `gh` is not installed.
    Missing,
    SignedOut,
    SignedIn {
        name: String,
    },
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct GitHubCode {
    /// What the user types in on the page.
    pub code: String,
    pub page: &'static str,
}

struct Login {
    child: Child,
    output: Arc<Mutex<String>>,
}

pub struct GitHub {
    program: OsString,
    login: Mutex<Option<Login>>,
}

impl Default for GitHub {
    fn default() -> Self {
        Self::new("gh")
    }
}

impl GitHub {
    pub fn new(program: impl Into<OsString>) -> Self {
        Self {
            program: program.into(),
            login: Mutex::default(),
        }
    }

    fn login(&self) -> MutexGuard<'_, Option<Login>> {
        self.login.lock().unwrap_or_else(|e| e.into_inner())
    }

    fn command(&self, arguments: &[&str]) -> Command {
        let mut command = Command::new(&self.program);
        command.args(arguments).env("GH_PROMPT_DISABLED", "1");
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

    pub fn status(&self) -> Result<GitHubStatus> {
        let ask = |arguments: &[&str]| {
            run_captured(self.command(arguments), None, Duration::from_secs(20))
        };
        let answer = match ask(&["auth", "status", "--hostname", HOST, "--json", "hosts"]) {
            Ok(answer) => answer,
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => return Ok(GitHubStatus::Missing),
            Err(e) => return Err(e).context("GitHub's program `gh` does not start"),
        };
        if let Ok(answer) = serde_json::from_str::<Value>(&answer.stdout) {
            let accounts = answer["hosts"][HOST].as_array();
            let mut accounts = accounts.into_iter().flatten();
            let active = accounts.find(|a| a["active"] == true && a["state"] != "error");
            let name = active.and_then(|account| account["login"].as_str());
            return Ok(
                name.map_or(GitHubStatus::SignedOut, |name| GitHubStatus::SignedIn {
                    name: name.into(),
                }),
            );
        }
        // Older versions only have an answer for people.
        let answer = ask(&["auth", "status", "--hostname", HOST])?;
        if !answer.success() {
            return Ok(GitHubStatus::SignedOut);
        }
        let text = answer.stdout + &answer.stderr;
        let mut words = text.split_whitespace();
        words.find(|word| matches!(*word, "account" | "as"));
        let name = words.next().unwrap_or_default().to_string();
        Ok(GitHubStatus::SignedIn { name })
    }

    /// Starts to sign in, and returns the code for GitHub's page.
    pub fn start(&self) -> Result<GitHubCode> {
        self.cancel();
        let mut command = self.command(&["auth", "login", "--hostname", HOST, "--web"]);
        command.stdin(Stdio::null()).stdout(Stdio::piped());
        let mut child = command
            .stderr(Stdio::piped())
            .spawn()
            .context("GitHub's program `gh` does not start")?;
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
            if let Some(code) = find_code(&text) {
                *self.login() = Some(Login { child, output });
                return Ok(GitHubCode { code, page: PAGE });
            }
            if has_ended || Instant::now() > end {
                let _ = child.kill();
                let _ = child.wait();
                bail!("{}", reason(&text));
            }
            std::thread::sleep(Duration::from_millis(50));
        }
    }

    /// Waits until the user is done on GitHub's page. A code is good for 15 minutes.
    pub fn finish(&self) -> Result<GitHubStatus> {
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
                    return self.status();
                }
            }
            std::thread::sleep(Duration::from_millis(250));
        }
    }

    /// Signs the account out that is in use. That is so in terminals too, as they use the same one.
    pub fn sign_out(&self) -> Result<GitHubStatus> {
        self.cancel();
        let GitHubStatus::SignedIn { name } = self.status()? else {
            return self.status();
        };
        let sign_out = |more: &[&str]| {
            let all = [&["auth", "logout", "--hostname", HOST], more].concat();
            // It asks GitHub to forget the sign-in, and must not end halfway.
            run_captured(self.command(&all), None, Duration::from_secs(120))
        };
        let mut answer = sign_out(&["--user", &name])?;
        if answer.stderr.contains("unknown flag") {
            // Older versions only have one account.
            answer = sign_out(&[])?;
        }
        ensure!(
            answer.success(),
            "{}",
            reason(&(answer.stdout + &answer.stderr))
        );
        self.status()
    }

    pub fn cancel(&self) {
        if let Some(mut login) = self.login().take() {
            let _ = login.child.kill();
            let _ = login.child.wait();
        }
    }
}

/// Finds what looks like `AB12-CD34`.
fn find_code(text: &str) -> Option<String> {
    let is_half = |half: &str| {
        half.len() == 4
            && half
                .chars()
                .all(|c| c.is_ascii_uppercase() || c.is_ascii_digit())
    };
    let mut words = text.split(|c: char| !c.is_ascii_alphanumeric() && c != '-');
    let code = words.find(|word| {
        word.split_once('-')
            .is_some_and(|(a, b)| is_half(a) && is_half(b))
    });
    code.map(str::to_string)
}

fn reason(output: &str) -> String {
    let mut lines = output.lines().map(str::trim);
    let line = lines.rfind(|line| !line.is_empty());
    line.unwrap_or("GitHub did not answer").to_string()
}

#[cfg(all(test, unix))]
mod tests {
    use super::*;
    use std::os::unix::fs::PermissionsExt;

    fn program(text: &str) -> (tempfile::TempDir, GitHub) {
        let folder = tempfile::tempdir().unwrap();
        let path = folder.path().join("gh");
        let draft = folder.path().join("draft");
        let text = format!("#!/bin/sh\ncd \"$(dirname \"$0\")\"\n{text}\n");
        std::fs::write(&draft, text).unwrap();
        // Linux starts no program that is open for writing. If this process wrote it, one that
        // another test starts at the same moment could still have it open.
        let copied = Command::new("cp").args([&draft, &path]).status();
        assert!(copied.unwrap().success());
        std::fs::set_permissions(&path, std::fs::Permissions::from_mode(0o755)).unwrap();
        (folder, GitHub::new(path))
    }

    fn signed_in(name: &str) -> GitHubStatus {
        GitHubStatus::SignedIn { name: name.into() }
    }

    #[test]
    fn knows_who_is_signed_in() {
        let missing = GitHub::new("/no/such/gh");
        assert_eq!(missing.status().unwrap(), GitHubStatus::Missing);
        let (_folder, github) = program(
            r#"echo '{"hosts":{"github.com":[{"state":"success","active":false,"login":"b"},{"state":"success","active":true,"login":"a"}]}}'"#,
        );
        assert_eq!(github.status().unwrap(), signed_in("a"));
        let (_folder, github) = program(r#"echo '{"hosts":{}}'; exit 1"#);
        assert_eq!(github.status().unwrap(), GitHubStatus::SignedOut);
        // An older version.
        let (_folder, github) = program(
            "[ \"$5\" = --json ] && { echo 'unknown flag: --json' >&2; exit 1; }\necho '  Logged in to github.com account old-name (keyring)' >&2",
        );
        assert_eq!(github.status().unwrap(), signed_in("old-name"));
    }

    #[test]
    fn signing_out_names_the_account() {
        let text = r#"if [ "$2" = logout ]; then OLD; echo "$*" > out; exit; fi
[ -e out ] && { echo '{"hosts":{}}'; exit; }
echo '{"hosts":{"github.com":[{"state":"success","active":true,"login":"a"}]}}'"#;
        let old = "[ -n \"$5\" ] && { echo 'unknown flag: --user' >&2; exit 1; }";
        for (is_old, expected) in [(":", " --user a"), (old, "")] {
            let (folder, github) = program(&text.replace("OLD", is_old));
            assert_eq!(github.sign_out().unwrap(), GitHubStatus::SignedOut);
            let called = std::fs::read_to_string(folder.path().join("out")).unwrap();
            let wanted = format!("auth logout --hostname github.com{expected}");
            assert_eq!(called.trim(), wanted);
        }
        let (_folder, github) = program(&text.replace("OLD", "echo 'no network' >&2; exit 1"));
        let problem = github.sign_out().unwrap_err().to_string();
        assert_eq!(problem, "no network");
    }

    #[test]
    fn signing_in_shows_the_code_and_waits() {
        let (folder, github) = program(
            r#"if [ "$2" = status ]; then echo '{"hosts":{"github.com":[{"state":"success","active":true,"login":"a"}]}}'; exit; fi
echo '! First copy your one-time code: AB12-CD34' >&2
while [ ! -e done ]; do sleep 0.05; done"#,
        );
        assert_eq!(github.start().unwrap().code, "AB12-CD34");
        std::thread::scope(|scope| {
            let end = scope.spawn(|| github.finish());
            std::thread::sleep(Duration::from_millis(300));
            assert!(!end.is_finished());
            std::fs::write(folder.path().join("done"), "").unwrap();
            assert_eq!(end.join().unwrap().unwrap(), signed_in("a"));
        });
    }

    #[test]
    fn signing_in_can_fail_or_be_cancelled() {
        let (_folder, github) = program("echo 'no network' >&2; exit 1");
        assert_eq!(github.start().unwrap_err().to_string(), "no network");
        let (_folder, github) = program("echo AB12-CD34; exec sleep 30");
        github.start().unwrap();
        std::thread::scope(|scope| {
            let end = scope.spawn(|| github.finish());
            std::thread::sleep(Duration::from_millis(100));
            github.cancel();
            assert!(end.join().unwrap().is_err());
        });
    }
}
