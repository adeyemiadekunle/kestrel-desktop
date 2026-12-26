//! Gives the app the environment that the user has in a terminal.
//!
//! An app that is opened from the Finder, the Dock or a menu gets a short `PATH`. Tools such as
//! `node` and `cargo` are not in it, so the commands of the agent and MCP servers would fail. The
//! user's shell knows the real one.

/// Call this before other threads start.
#[cfg(not(unix))]
pub fn take_from_shell() {}

/// Call this before other threads start.
#[cfg(unix)]
pub fn take_from_shell() {
    // Then it was started from a terminal, and has all of it.
    if std::env::var_os("TERM").is_some() {
        return;
    }
    let shell = std::env::var_os("SHELL").unwrap_or_else(|| "/bin/sh".into());
    let Some(found) = unix::ask(&shell) else {
        return;
    };
    for (name, value) in found {
        // What the app was given on purpose stays, but a longer path is the point of this.
        if name == "PATH" || std::env::var_os(&name).is_none() {
            std::env::set_var(name, value);
        }
    }
}

#[cfg(unix)]
mod unix {
    use std::ffi::{OsStr, OsString};
    use std::io::Read;
    use std::os::unix::ffi::OsStringExt;
    use std::process::{Command, Stdio};
    use std::sync::mpsc;
    use std::time::Duration;

    const MARK: &str = "_KESTREL_ENVIRONMENT_";
    /// These belong to the shell itself.
    const OWN: [&str; 5] = ["PWD", "OLDPWD", "SHLVL", "_", "TERM"];

    pub fn ask(shell: &OsStr) -> Option<Vec<(OsString, OsString)>> {
        // As a login shell that is also interactive, as people set `PATH` in the files of either.
        let script = format!("printf %s {MARK}; /usr/bin/env -0; printf %s {MARK}");
        let mut child = Command::new(shell)
            .args(["-l", "-i", "-c", &script])
            .stdin(Stdio::null())
            .stdout(Stdio::piped())
            .stderr(Stdio::null())
            .spawn()
            .ok()?;
        let mut pipe = child.stdout.take()?;
        let (sender, output) = mpsc::channel();
        std::thread::spawn(move || {
            let (mut all, mut part) = (Vec::new(), [0; 8192]);
            // A program that the shell started may keep the pipe open, so the end is the mark.
            while let Ok(count @ 1..) = pipe.read(&mut part) {
                all.extend_from_slice(&part[..count]);
                if let Some(found) = parse(&all) {
                    let _ = sender.send(found);
                    return;
                }
            }
        });
        let found = output.recv_timeout(Duration::from_secs(5)).ok();
        if found.is_none() {
            let _ = child.kill();
        }
        // It is over, or was just ended. Its state is not needed.
        std::thread::spawn(move || child.wait());
        found
    }

    fn parse(output: &[u8]) -> Option<Vec<(OsString, OsString)>> {
        let find = |text: &[u8]| {
            let mark = MARK.as_bytes();
            text.windows(mark.len()).position(|part| part == mark)
        };
        let rest = &output[find(output)? + MARK.len()..];
        let entries = rest[..find(rest)?].split(|byte| *byte == 0);
        let entries = entries.filter_map(|entry| {
            let at = entry.iter().position(|byte| *byte == b'=')?;
            let (name, value) = (entry[..at].to_vec(), entry[at + 1..].to_vec());
            Some((OsString::from_vec(name), OsString::from_vec(value)))
        });
        Some(
            entries
                .filter(|(name, _)| !name.is_empty() && !OWN.iter().any(|own| name == own))
                .collect(),
        )
    }

    #[cfg(test)]
    mod tests {
        use super::*;
        use std::os::unix::fs::PermissionsExt;

        fn shell(text: &str) -> (tempfile::TempDir, std::path::PathBuf) {
            let dir = tempfile::tempdir().unwrap();
            let path = dir.path().join("shell");
            std::fs::write(&path, format!("#!/bin/sh\n{text}\n")).unwrap();
            std::fs::set_permissions(&path, std::fs::Permissions::from_mode(0o755)).unwrap();
            (dir, path)
        }

        #[test]
        fn takes_what_the_users_files_set_and_not_what_they_print() {
            let (_dir, path) = shell(
                "echo 'Welcome back! PATH=/wrong'\nexport PATH=/my/tools:/usr/bin:/bin\n\
                 export NOTE='two\nlines'\neval \"$4\"\necho bye",
            );
            let found = ask(path.as_os_str()).unwrap();
            let get = |name: &str| {
                found
                    .iter()
                    .find(|(n, _)| n == name)
                    .map(|(_, v)| v.clone())
            };
            assert_eq!(get("PATH").unwrap(), "/my/tools:/usr/bin:/bin");
            assert_eq!(get("NOTE").unwrap(), "two\nlines");
            assert!(get("PWD").is_none());
        }

        #[test]
        fn goes_on_without_a_shell_that_works() {
            assert!(ask(OsStr::new("/no/such/shell")).is_none());
            let (_dir, path) = shell("exit 1");
            assert!(ask(path.as_os_str()).is_none());
        }
    }
}
