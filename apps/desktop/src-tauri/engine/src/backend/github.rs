//! The user's sign-in to GitHub. Kestrel works with issues and pull requests through GitHub's own
//! program, `gh`, so this is the sign-in of that program, which terminals use too.

use super::device_login::{self, reason, DeviceLogin, PageCode};
use anyhow::{ensure, Context, Result};
use kestrel::process::run_captured;
use serde::Serialize;
use serde_json::Value;
use std::ffi::OsString;
use std::process::Command;
use std::time::Duration;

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

pub struct GitHub {
    program: OsString,
    login: DeviceLogin,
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
            login: DeviceLogin::default(),
        }
    }

    fn command(&self, arguments: &[&str]) -> Command {
        let mut command = device_login::command(&self.program, arguments);
        command.env("GH_PROMPT_DISABLED", "1");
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
    pub fn start(&self) -> Result<PageCode> {
        let command = self.command(&["auth", "login", "--hostname", HOST, "--web"]);
        self.login.start(command, |text| {
            find_code(text).map(|code| PageCode {
                code,
                page: PAGE.into(),
            })
        })
    }

    /// Waits until the user is done on GitHub's page. A code is good for 15 minutes.
    pub fn finish(&self) -> Result<GitHubStatus> {
        self.login.finish()?;
        self.status()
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
        self.login.cancel();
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

#[cfg(all(test, unix))]
mod tests {
    use super::*;

    fn program(text: &str) -> (tempfile::TempDir, GitHub) {
        let (folder, path) = device_login::tests::program("gh", text);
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
