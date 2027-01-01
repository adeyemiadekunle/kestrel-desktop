//! The user's sign-ins to GitLab, on gitlab.com and on servers of their own. They are those of
//! GitLab's own program, `glab`, which terminals use too.

use super::device_login::{self, reason, DeviceLogin, PageCode};
use anyhow::{bail, ensure, Context, Result};
use kestrel::process::run_captured;
use serde::Serialize;
use std::ffi::OsString;
use std::process::Command;
use std::time::Duration;

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct GitLabAccount {
    pub host: String,
    /// Empty if the server could not be asked.
    pub name: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(tag = "state", rename_all = "camelCase")]
pub enum GitLabStatus {
    /// `glab` is not installed.
    Missing,
    /// One account for each server, and none if the user is signed in nowhere.
    Installed { accounts: Vec<GitLabAccount> },
}

pub struct GitLab {
    program: OsString,
    login: DeviceLogin,
}

impl Default for GitLab {
    fn default() -> Self {
        Self::new("glab")
    }
}

impl GitLab {
    pub fn new(program: impl Into<OsString>) -> Self {
        Self {
            program: program.into(),
            login: DeviceLogin::default(),
        }
    }

    fn command(&self, arguments: &[&str]) -> Command {
        let mut command = device_login::command(&self.program, arguments);
        command.env("NO_COLOR", "1").env("NO_PROMPT", "1");
        // Or it would only look at this one.
        for name in ["GITLAB_HOST", "GITLAB_URI", "GL_HOST"] {
            command.env_remove(name);
        }
        command
    }

    pub fn status(&self) -> Result<GitLabStatus> {
        // It asks each server. It may renew a sign-in too, and must not end halfway.
        let command = self.command(&["auth", "status"]);
        let answer = match run_captured(command, None, Duration::from_secs(120)) {
            Ok(answer) => answer,
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => return Ok(GitLabStatus::Missing),
            Err(e) => return Err(e).context("GitLab's program `glab` does not start"),
        };
        // It fails if only one of several servers does not answer.
        Ok(GitLabStatus::Installed {
            accounts: accounts(&(answer.stdout + &answer.stderr)),
        })
    }

    /// Starts to sign in on this server, and returns the code for its page.
    pub fn start(&self, host: &str) -> Result<PageCode> {
        let host = address(host)?;
        let command = self.command(&["auth", "login", "--hostname", &host, "--device"]);
        let started = self.login.start(command, |text| find_code(text, &host));
        started.map_err(|e| {
            if e.to_string().contains("unknown flag") || e.to_string().contains("--help") {
                return e.context(
                    "Update GitLab's program `glab`. This version cannot sign in from here",
                );
            }
            e
        })
    }

    /// Waits until the user is done on the page.
    pub fn finish(&self) -> Result<GitLabStatus> {
        self.login.finish()?;
        self.status()
    }

    /// Signs out of this server. That is so in terminals too, as they use the same sign-in.
    pub fn sign_out(&self, host: &str) -> Result<GitLabStatus> {
        self.cancel();
        let host = address(host)?;
        let command = self.command(&["auth", "logout", "--hostname", &host]);
        let answer = run_captured(command, None, Duration::from_secs(120))?;
        ensure!(
            answer.success(),
            "{}",
            reason(&(answer.stdout + &answer.stderr))
        );
        let status = self.status()?;
        if let GitLabStatus::Installed { accounts } = &status {
            ensure!(
                accounts.iter().all(|account| account.host != host),
                "You are still signed in to {host}. A variable such as GITLAB_TOKEN may do that."
            );
        }
        Ok(status)
    }

    pub fn cancel(&self) {
        self.login.cancel();
    }
}

/// The address of a server as `glab` takes it, such as `git.example.com/gitlab`.
fn address(typed: &str) -> Result<String> {
    let typed = typed.trim();
    if typed.starts_with("http://") {
        bail!("The address has to start with https://");
    }
    let host = typed.strip_prefix("https://").unwrap_or(typed);
    let host = host.trim_end_matches('/');
    let is_fine = |c: char| c.is_ascii_alphanumeric() || "-._:/".contains(c);
    ensure!(
        host.starts_with(|c: char| c.is_ascii_alphanumeric()) && host.chars().all(is_fine),
        "This is not the address of a server, such as gitlab.example.com"
    );
    Ok(host.to_string())
}

/// Reads what is for people, as only new versions have something else. Every server has a line with
/// its name, and what is known about it below, further to the right.
fn accounts(text: &str) -> Vec<GitLabAccount> {
    let mut found = Vec::new();
    let mut host = "";
    // Whether the server has refused what is saved for it.
    let mut is_refused = false;
    for line in text.lines().filter(|line| !line.trim().is_empty()) {
        if !line.starts_with(char::is_whitespace) {
            (host, is_refused) = (line.trim(), false);
            continue;
        }
        let is_new = |all: &[GitLabAccount]| all.iter().all(|account| account.host != host);
        if let Some((_, rest)) = line.split_once("Logged in to ") {
            let mut words = rest.split_whitespace().skip_while(|word| *word != "as");
            let name = words.nth(1).unwrap_or_default().to_string();
            let host = host.to_string();
            found.push(GitLabAccount { host, name });
        } else if line.contains("API call failed") {
            let refused = ["401", "invalid_grant", "invalid_token"];
            is_refused = refused.iter().any(|word| line.contains(word));
        } else if line.contains("Token found") && !is_refused && is_new(&found) {
            let (host, name) = (host.to_string(), String::new());
            found.push(GitLabAccount { host, name });
        }
    }
    found
}

/// Finds the code and the page, which has to be one of this server.
fn find_code(text: &str, host: &str) -> Option<PageCode> {
    let after = |words: &str| {
        let (_, rest) = text.split_once(words)?;
        // All of it has to be there already.
        let (line, _) = rest.split_once('\n')?;
        Some(line.trim().to_string())
    };
    let code = after("one-time code:")?;
    let page = after("to authorize:")?;
    let name = host.split('/').next()?;
    let is_own = page
        .strip_prefix("https://")?
        .strip_prefix(name)?
        .starts_with('/');
    (is_own && !code.is_empty()).then_some(PageCode { code, page })
}

#[cfg(all(test, unix))]
mod tests {
    use super::*;

    fn program(text: &str) -> (tempfile::TempDir, GitLab) {
        let (folder, path) = device_login::tests::program("glab", text);
        (folder, GitLab::new(path))
    }

    fn signed_in(all: &[(&str, &str)]) -> GitLabStatus {
        let accounts = all.iter().map(|(host, name)| GitLabAccount {
            host: host.to_string(),
            name: name.to_string(),
        });
        GitLabStatus::Installed {
            accounts: accounts.collect(),
        }
    }

    const STATUS: &str = "cat >&2 <<'EOF'
gitlab.com
  x gitlab.com: API call failed: GET https://gitlab.com/api/v4/user: 401 {message: 401 Unauthorized}
  ! No token found (checked config file, keyring, and environment variables).
git.example.com
  ✓ Logged in to git.example.com as ada (keyring)
  ✓ Git operations for git.example.com configured to use ssh protocol.
  ✓ Token found in keyring: **************************
old.example.com
  x old.example.com: API call failed: GET https://old.example.com/api/v4/user: 401 {message: 401 Unauthorized}
  ✓ Token found in keyring: **************************
away.example.com
  x away.example.com: API call failed: dial tcp: lookup away.example.com: no such host
  ✓ Token found in keyring: **************************

x could not authenticate to one or more of the configured GitLab instances
EOF
exit 1";

    #[test]
    fn knows_where_the_user_is_signed_in() {
        let missing = GitLab::new("/no/such/glab");
        assert_eq!(missing.status().unwrap(), GitLabStatus::Missing);
        let (_folder, gitlab) = program(STATUS);
        let expected = signed_in(&[("git.example.com", "ada"), ("away.example.com", "")]);
        assert_eq!(gitlab.status().unwrap(), expected);
        let (_folder, gitlab) =
            program("echo 'no GitLab instances have been authenticated with glab' >&2; exit 1");
        assert_eq!(gitlab.status().unwrap(), signed_in(&[]));
    }

    #[test]
    fn signing_in_shows_the_code_and_page_of_the_server() {
        let (folder, gitlab) = program(
            r#"echo "$*" >> called
if [ "$2" = status ]; then echo git.example.com >&2; echo '  ✓ Logged in to git.example.com as ada (keyring)' >&2; exit; fi
echo '- Signing into git.example.com' >&2
echo 'First copy your one-time code: 0A44L90H' >&2
echo 'Then open this URL on any device to authorize: https://git.example.com/oauth/device' >&2
while [ ! -e done ]; do sleep 0.05; done"#,
        );
        let started = gitlab.start(" https://git.example.com/ ").unwrap();
        assert_eq!(started.code, "0A44L90H");
        assert_eq!(started.page, "https://git.example.com/oauth/device");
        std::fs::write(folder.path().join("done"), "").unwrap();
        let expected = signed_in(&[("git.example.com", "ada")]);
        assert_eq!(gitlab.finish().unwrap(), expected);
        let called = std::fs::read_to_string(folder.path().join("called")).unwrap();
        let login = "auth login --hostname git.example.com --device";
        assert_eq!(called, format!("{login}\nauth status\n"));
    }

    #[test]
    fn signing_in_can_fail() {
        let (_folder, gitlab) = program("echo 'unknown flag: --device' >&2; exit 1");
        let problem = gitlab.start("gitlab.com").unwrap_err().to_string();
        assert!(problem.starts_with("Update"), "{problem}");
        let (folder, gitlab) = program("touch called; echo 'no network' >&2; exit 1");
        for wrong in ["", "-x", "--help", "a b", "http://git.example.com", "a;b"] {
            assert!(gitlab.start(wrong).is_err(), "{wrong}");
        }
        assert!(!folder.path().join("called").exists());
        let problem = gitlab.start("gitlab.com").unwrap_err().to_string();
        assert_eq!(problem, "no network");
    }

    #[test]
    fn the_page_has_to_be_one_of_the_server() {
        let text = |page: &str| {
            format!("your one-time code: AB12\nopen this URL on any device to authorize: {page}\n")
        };
        for (page, host, is_fine) in [
            ("https://gitlab.com/oauth/device", "gitlab.com", true),
            ("https://a.b/git/oauth/device", "a.b/git", true),
            ("https://gitlab.com.evil.org/oauth", "gitlab.com", false),
            ("http://gitlab.com/oauth/device", "gitlab.com", false),
        ] {
            assert_eq!(find_code(&text(page), host).is_some(), is_fine, "{page}");
        }
        assert!(find_code("your one-time code: AB", "gitlab.com").is_none());
    }

    #[test]
    fn signing_out_says_if_it_did_not_help() {
        let text = r#"if [ "$2" = logout ]; then echo "$*" > out; exit; fi
STILL; [ -e out ] && exit 1
echo gitlab.com; echo '  ✓ Logged in to gitlab.com as ada (GITLAB_TOKEN)'"#;
        let (folder, gitlab) = program(&text.replace("STILL", ":"));
        assert_eq!(gitlab.sign_out("gitlab.com").unwrap(), signed_in(&[]));
        let called = std::fs::read_to_string(folder.path().join("out")).unwrap();
        assert_eq!(called.trim(), "auth logout --hostname gitlab.com");
        let (_folder, gitlab) = program(&text.replace("STILL", "rm -f out"));
        let problem = gitlab.sign_out("gitlab.com").unwrap_err().to_string();
        assert!(problem.contains("GITLAB_TOKEN"), "{problem}");
    }
}
