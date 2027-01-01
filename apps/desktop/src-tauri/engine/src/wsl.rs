//! The Linux systems that a Windows computer has in WSL, and how to start a helper in one.

use crate::helper::linux_program_name;
use crate::link::{words_of, Ended, Link};
use crate::places::seen_from_windows;
use anyhow::{bail, ensure, Context, Result};
use serde_json::Value;
use std::ffi::OsString;
use std::path::PathBuf;
use std::process::{Command, Output, Stdio};
use std::sync::mpsc;
use std::time::Duration;

/// These belong to other programs, and have no place for projects.
const OF_PROGRAMS: [&str; 3] = ["docker-desktop", "rancher-desktop", "podman-machine"];

// These go through the command line of Windows, so they have neither `"` nor `\` in them. With an
// empty `IFS` and without patterns, a variable stays one word without quotes.
const START: &str = "set -ef; IFS=; d=$HOME/.local/share/kestrel-desktop; cd; \
    [ -x $d/$1 ] || exit 94; exec $d/$1";
/// Older helpers go. One that still runs keeps its file until it ends.
const INSTALL: &str = "set -ef; IFS=; d=$HOME/.local/share/kestrel-desktop; \
    case $(uname -m) in x86_64|amd64) ;; *) exit 95;; esac; \
    mkdir -p $d; cat > $d/new.$$; chmod 700 $d/new.$$; mv -f $d/new.$$ $d/$1; \
    find $d -name helper-* ! -name $1 -exec rm -f {} +";
const HOME: &str = "set -e; cd; pwd";
const NOT_INSTALLED: i32 = 94;
const OTHER_PROCESSOR: i32 = 95;

/// Starting a Linux takes a while, and so does copying the helper to it.
const LIMIT: Duration = Duration::from_secs(120);

pub struct Wsl {
    program: OsString,
    /// The helper, as the app brings it along.
    helper: PathBuf,
}

impl Wsl {
    pub fn new(program: impl Into<OsString>, helper: PathBuf) -> Self {
        Self {
            program: program.into(),
            helper,
        }
    }

    /// The Linux systems for projects, the default one first. Empty also if there is no WSL.
    pub fn distros(&self) -> Vec<String> {
        let mut command = self.command();
        command.args(["--list", "--quiet"]);
        let Ok(output) = finish(command, None, Duration::from_secs(20)) else {
            return Vec::new();
        };
        if !output.status.success() {
            return Vec::new();
        }
        let list = words_of(&output.stdout);
        let names = list.lines().map(str::trim).filter(|name| !name.is_empty());
        let is_own = |name: &&str| !OF_PROGRAMS.iter().any(|other| name.starts_with(other));
        names.filter(is_own).map(String::from).collect()
    }

    /// The folder of the user in a Linux, as Windows calls it.
    pub fn home(&self, distro: &str) -> Result<String> {
        let output = finish(self.script(distro, HOME, None), None, LIMIT)?;
        let place = words_of(&output.stdout);
        let place = place.trim_end_matches('\n');
        ensure!(
            output.status.success() && place.starts_with('/'),
            "{distro} does not start: {}",
            said(&output)
        );
        Ok(seen_from_windows(distro, place))
    }

    /// Starts the helper in a Linux, and puts it there first if it is missing.
    pub(crate) fn start(
        &self,
        distro: &str,
        on_event: impl Fn(&str, Value) + Send + Clone + 'static,
        on_end: impl FnOnce(&Ended) + Send + Clone + 'static,
    ) -> Result<Link> {
        let program = std::fs::read(&self.helper)
            .context("this version of Kestrel Desktop was built without its part for Linux")?;
        let name = linux_program_name(&program);
        let start = || {
            let command = self.script(distro, START, Some(&name));
            Link::start(command, on_event.clone(), on_end.clone())
        };
        let mut started = start();
        if matches!(&started, Err(ended) if ended.code == Some(NOT_INSTALLED)) {
            self.install(distro, &name, program)?;
            started = start();
        }
        started.map_err(|ended| {
            let words = match ended.words.is_empty() {
                true => format!("it ended with {:?}", ended.code),
                false => ended.words,
            };
            anyhow::anyhow!("Kestrel does not start in {distro}: {words}")
        })
    }

    fn install(&self, distro: &str, name: &str, program: Vec<u8>) -> Result<()> {
        let command = self.script(distro, INSTALL, Some(name));
        let output = finish(command, Some(program), LIMIT)?;
        if output.status.code() == Some(OTHER_PROCESSOR) {
            bail!("Kestrel Desktop has no part for the processor that {distro} runs on");
        }
        ensure!(
            output.status.success(),
            "Kestrel could not be put into {distro}: {}",
            said(&output)
        );
        Ok(())
    }

    fn script(&self, distro: &str, script: &str, argument: Option<&str>) -> Command {
        let mut command = self.command();
        command.args(["-d", distro, "--exec", "/bin/sh", "-c", script, "sh"]);
        command.args(argument);
        command
    }

    fn command(&self) -> Command {
        let mut command = Command::new(&self.program);
        command.env("WSL_UTF8", "1");
        #[cfg(windows)]
        {
            use std::os::windows::process::CommandExt;
            const CREATE_NO_WINDOW: u32 = 0x0800_0000;
            command.creation_flags(CREATE_NO_WINDOW);
        }
        command
    }
}

fn said(output: &Output) -> String {
    let words = [&output.stderr, &output.stdout].map(|part| words_of(part).trim().to_string());
    let words = words.join("\n");
    match words.trim() {
        "" => format!("it ended with {}", output.status),
        words => words.into(),
    }
}

/// Runs a program to its end, but not for longer than the limit.
fn finish(mut command: Command, input: Option<Vec<u8>>, limit: Duration) -> Result<Output> {
    use std::io::Write;
    command.stdin(match input {
        Some(_) => Stdio::piped(),
        None => Stdio::null(),
    });
    command.stdout(Stdio::piped()).stderr(Stdio::piped());
    let mut child = command.spawn().context("WSL does not start")?;
    if let (Some(mut pipe), Some(input)) = (child.stdin.take(), input) {
        // It may end without reading all of it, and says why in its output.
        std::thread::spawn(move || pipe.write_all(&input));
    }
    let id = child.id();
    let (done, is_done) = mpsc::channel();
    std::thread::spawn(move || done.send(child.wait_with_output()));
    match is_done.recv_timeout(limit) {
        Ok(output) => Ok(output?),
        Err(_) => {
            crate::terminal::kill_process(id);
            bail!("WSL does not answer")
        }
    }
}
