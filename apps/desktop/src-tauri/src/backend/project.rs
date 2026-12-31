//! Looks at a project: its branch, its files, and what has changed in it.
//!
//! A project's own Git settings can name programs that Git starts, even for `git diff`. A project
//! may come from a stranger, so none of them run here.

use super::types::{DirEntry, HydratedImage, ShownFile};
use anyhow::{ensure, Context, Result};
use base64::prelude::{Engine, BASE64_STANDARD};
use std::collections::HashMap;
use std::io::Write;
use std::path::{Path, PathBuf};
use std::process::{Command, Output, Stdio};
use std::sync::{Mutex, OnceLock};
use std::time::SystemTime;

const FILTERS: &str = r"^filter\..*\.(clean|smudge|process)$";
/// Files that are larger are named, not shown.
const FILE_LIMIT: u64 = 200_000;
const NEW_FILES_LIMIT: usize = 100;
const DIFF_LIMIT: usize = 1_500_000;
const WALK_LIMIT: usize = 20_000;

fn base(dir: &Path) -> Command {
    let mut git = Command::new("git");
    git.current_dir(dir)
        .args(["-c", "core.fsmonitor=", "-c", "core.hooksPath=/dev/null"])
        // File names as they are, not in escapes.
        .args(["-c", "core.quotePath=false"])
        .env("GIT_TERMINAL_PROMPT", "0")
        .env("GIT_OPTIONAL_LOCKS", "0")
        .env("GIT_NO_LAZY_FETCH", "1")
        // No protocol has this name, so nothing is fetched by older versions either.
        .env("GIT_ALLOW_PROTOCOL", "none");
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        const CREATE_NO_WINDOW: u32 = 0x0800_0000;
        git.creation_flags(CREATE_NO_WINDOW);
    }
    git
}

/// Cached filter-disable `-c` args per repository directory, keyed by `.git/config` `(mtime, len)`.
fn cached_filter_disables(dir: &Path) -> Result<Vec<String>> {
    type FilterCache = HashMap<PathBuf, (Option<SystemTime>, u64, Vec<String>)>;
    static CACHE: OnceLock<Mutex<FilterCache>> = OnceLock::new();
    let cfg_path = dir.join(".git").join("config");
    let cfg_meta = std::fs::metadata(&cfg_path)
        .ok()
        .filter(|m| m.is_file())
        .map(|m| (m.modified().ok(), m.len()));
    if let Some((mtime, len)) = cfg_meta {
        let cache = CACHE.get_or_init(Default::default);
        if let Some((cm, cl, args)) = cache.lock().unwrap_or_else(|e| e.into_inner()).get(dir) {
            if *cm == mtime && *cl == len {
                return Ok(args.clone());
            }
        }
    }

    let found = base(dir)
        .args(["config", "-z", "--name-only", "--get-regexp", FILTERS])
        .output()
        .context("Git could not be started")?;
    let names = String::from_utf8_lossy(&found.stdout).to_string();
    let mut disable_args = Vec::new();
    for name in names.split('\0').filter(|name| !name.is_empty()) {
        let rest = name.strip_prefix("filter.");
        let Some((driver, _)) = rest.and_then(|rest| rest.rsplit_once('.')) else {
            continue;
        };
        // `-c` ends the name at the first `=`, so this one could not be turned off.
        ensure!(
            !driver.contains('='),
            "this repository has a Git filter with an unusual name"
        );
        for off in ["clean=", "smudge=", "process=", "required=false"] {
            disable_args.push("-c".to_string());
            disable_args.push(format!("filter.{driver}.{off}"));
        }
    }
    if let Some((mtime, len)) = cfg_meta {
        let mut guard = CACHE
            .get_or_init(Default::default)
            .lock()
            .unwrap_or_else(|e| e.into_inner());
        if guard.len() >= 128 {
            guard.clear();
        }
        guard.insert(dir.to_path_buf(), (mtime, len, disable_args.clone()));
    }
    Ok(disable_args)
}

/// Only looks at the repository: starts none of the programs it names, and changes nothing.
fn git(dir: &Path, args: &[&str]) -> Result<Output> {
    let disable_args = cached_filter_disables(dir)?;
    let mut git = base(dir);
    for arg in &disable_args {
        git.arg(arg);
    }
    let out = git.args(args).output()?;
    Ok(out)
}

/// Brings what is not committed in one worktree of a repository into another, which is at the same
/// commit and has no changes. Files that Git ignores stay behind.
pub fn copy_uncommitted(from: &Path, to: &Path) -> Result<()> {
    let look = |args: &[&str]| -> Result<Vec<u8>> {
        let out = git(from, args)?;
        let why = String::from_utf8_lossy(&out.stderr).trim().to_string();
        ensure!(out.status.success(), "{why}");
        Ok(out.stdout)
    };
    let patch = look(&[
        "diff",
        "--binary",
        "--no-ext-diff",
        "--no-textconv",
        "--no-color",
        "--ignore-submodules=dirty",
        "--src-prefix=a/",
        "--dst-prefix=b/",
        "HEAD",
    ])?;
    if !patch.is_empty() {
        let mut apply = base(to)
            .args(cached_filter_disables(to)?)
            .args(["apply", "--whitespace=nowarn", "-"])
            .stdin(Stdio::piped())
            .stdout(Stdio::null())
            .stderr(Stdio::piped())
            .spawn()?;
        let mut input = apply.stdin.take().context("Git takes no input")?;
        // Git reads all of it before it says anything.
        let sent = input.write_all(&patch);
        drop(input);
        let out = apply.wait_with_output()?;
        let why = String::from_utf8_lossy(&out.stderr).trim().to_string();
        ensure!(out.status.success(), "{why}");
        sent?;
    }
    let new = look(&["ls-files", "-z", "--others", "--exclude-standard"])?;
    let new = String::from_utf8(new).context("a new file has an unusual name")?;
    for file in new.split('\0').filter(|file| !file.is_empty()) {
        let (from, to) = (from.join(file), to.join(file));
        let kind = std::fs::symlink_metadata(&from)?.file_type();
        ensure!(kind.is_file(), "{file} is not an ordinary file");
        if let Some(dir) = to.parent() {
            std::fs::create_dir_all(dir)?;
        }
        std::fs::copy(&from, &to).with_context(|| format!("{file} could not be copied"))?;
    }
    Ok(())
}

/// Copies a setting of one branch to another, if it is there.
pub fn copy_branch_setting(dir: &Path, from: &str, to: &str, name: &str) -> Result<()> {
    let key = |branch: &str| format!("branch.{branch}.{name}");
    if let Some(value) = git_text(dir, &["config", "--get", &key(from)]) {
        let out = base(dir)
            .args(["config", &key(to), value.trim()])
            .output()?;
        ensure!(out.status.success(), "Git could not save a setting");
    }
    Ok(())
}

fn git_text(dir: &Path, args: &[&str]) -> Option<String> {
    let out = git(dir, args).ok().filter(|out| out.status.success())?;
    Some(String::from_utf8_lossy(&out.stdout).into_owned())
}

pub fn branch(dir: &Path) -> Option<String> {
    let name = git_text(dir, &["symbolic-ref", "--short", "-q", "HEAD"])
        .or_else(|| git_text(dir, &["rev-parse", "--short", "HEAD"]))?;
    Some(name.trim().to_string()).filter(|name| !name.is_empty())
}

pub struct Changes {
    pub diff: String,
    pub note: Option<String>,
}

/// What to show of a project and the other folders that a session works in. Files in those have
/// their full path. `of_turn` is what the last turn did, for folders without Git.
pub fn all_changes(dir: &Path, folders: &[PathBuf], of_turn: &[String]) -> Changes {
    let roots = || std::iter::once(dir).chain(folders.iter().map(PathBuf::as_path));
    let root_of = |path: &Path| {
        roots()
            .filter(|root| path.starts_with(root))
            .max_by_key(|root| root.components().count())
    };
    let (mut diff, mut notes, mut without_git) = (String::new(), Vec::new(), Vec::new());
    for root in roots() {
        let inner: Vec<_> = roots()
            .filter(|other| *other != root)
            .filter_map(|other| other.strip_prefix(root).ok())
            .collect();
        let place = if root == dir {
            String::new()
        } else {
            format!("{}/", root.display()).replace('\\', "/")
        };
        match changes(root, &place, &inner) {
            Ok(Some(found)) => {
                diff.push_str(&found.diff);
                notes.extend(found.note);
            }
            Ok(None) => {
                without_git.push(root);
                notes.push(if root == dir {
                    "This folder is not under Git, so only this session's edits are shown.".into()
                } else {
                    format!("{place} is not under Git, so only this session's edits are shown.")
                });
            }
            Err(e) => notes.push(format!("{e:#}")),
        }
    }
    for change in of_turn {
        let root = root_of(path_of(change).1).unwrap_or(dir);
        if without_git.contains(&root) {
            diff.push_str(&as_diff(dir, change));
        }
    }
    Changes {
        diff,
        note: Some(notes.join("\n")).filter(|notes| !notes.is_empty()),
    }
}

/// All that has changed since the last commit, new files too. `None` without Git. Files are named
/// from `place` on, and those in the folders `without` are left out.
fn changes(dir: &Path, place: &str, without: &[&Path]) -> Result<Option<Changes>> {
    if git_text(dir, &["rev-parse", "--is-inside-work-tree"]).is_none() {
        return Ok(None);
    }
    let has_commit = git_text(dir, &["rev-parse", "--verify", "-q", "HEAD"]).is_some();
    let empty_tree = "4b825dc642cb6eb9a060e54bf8d69288fbee4904";
    let since = if has_commit { "HEAD" } else { empty_tree };
    let prefixes = ["src-prefix=a", "dst-prefix=b"].map(|side| format!("--{side}/{place}"));
    let without = without.iter().map(|inner| {
        let inner = inner.display().to_string().replace('\\', "/");
        format!(":(exclude,literal){inner}")
    });
    let without: Vec<String> = without.collect();
    let only = ["--", "."].into_iter();
    let only: Vec<&str> = only.chain(without.iter().map(String::as_str)).collect();
    let args = [
        "diff",
        "--no-ext-diff",
        "--no-textconv",
        "--no-color",
        "--ignore-submodules=dirty",
        &prefixes[0],
        &prefixes[1],
        "--relative",
        since,
    ];
    let out = git(dir, &[&args[..], &only].concat())?;
    ensure!(
        out.status.success(),
        "{}",
        String::from_utf8_lossy(&out.stderr).trim()
    );
    let mut diff = String::from_utf8_lossy(&out.stdout).into_owned();
    let list = ["ls-files", "-z", "--others", "--exclude-standard"];
    let new = git_text(dir, &[&list[..], &only].concat()).unwrap_or_default();
    let new: Vec<&str> = new.split('\0').filter(|f| !f.is_empty()).collect();
    for file in new.iter().take(NEW_FILES_LIMIT) {
        diff.push_str(&as_new_file(dir, place, file));
    }
    let mut note = None;
    if new.len() > NEW_FILES_LIMIT {
        let more = new.len() - NEW_FILES_LIMIT;
        note = Some(format!("{more} more new files are not shown."));
    }
    if diff.len() > DIFF_LIMIT {
        let end = (0..=DIFF_LIMIT).rev().find(|i| diff.is_char_boundary(*i));
        diff.truncate(end.unwrap_or(0));
        note = Some("The changes are too large to show all of them.".into());
    }
    Ok(Some(Changes { diff, note }))
}

fn as_new_file(dir: &Path, place: &str, file: &str) -> String {
    let path = dir.join(file);
    let file = format!("{place}{file}");
    let head = format!("diff --git a/{file} b/{file}\nnew file mode 100644\n");
    // A link could lead out of the project, or to something that never ends.
    let is_small = std::fs::symlink_metadata(&path)
        .is_ok_and(|about| about.is_file() && about.len() <= FILE_LIMIT);
    let text = is_small
        .then(|| std::fs::read(&path).ok())
        .flatten()
        .filter(|bytes| !bytes.contains(&0))
        .map(|bytes| String::from_utf8_lossy(&bytes).into_owned());
    match text {
        Some(text) if text.is_empty() => head,
        Some(text) => {
            let count = text.lines().count();
            let mut out = format!("{head}--- /dev/null\n+++ b/{file}\n@@ -0,0 +1,{count} @@\n");
            for line in text.lines() {
                out.push('+');
                out.push_str(line);
                out.push('\n');
            }
            out
        }
        None => format!("{head}Binary files /dev/null and b/{file} differ\n"),
    }
}

/// What Kestrel says that a turn did to a file: whether it is new or gone, and which one it is.
fn path_of(change: &str) -> (&str, &Path) {
    let summary = change.lines().next().unwrap_or_default();
    let (what, rest) = summary.split_at_checked(2).unwrap_or(("", summary));
    let path = rest.rsplit_once(" (").map_or(rest, |(path, _)| path);
    (what, Path::new(path))
}

/// Kestrel tells the changes of a turn in a form of its own.
fn as_diff(dir: &Path, change: &str) -> String {
    let (what, path) = path_of(change);
    let lines = change.lines().skip(1);
    let path = path.strip_prefix(dir).unwrap_or(path).display().to_string();
    let path = path.replace('\\', "/");
    let mut out = format!("diff --git a/{path} b/{path}\n");
    match what {
        "+ " => out.push_str("new file mode 100644\n"),
        "- " => out.push_str("deleted file mode 100644\n"),
        _ => {}
    }
    // The new file is this many lines longer up to here.
    let mut longer = 0i64;
    for line in lines {
        if let Some(at) = line
            .strip_prefix("@@ line ")
            .and_then(|rest| rest.strip_suffix(" @@"))
            .and_then(|at| at.parse::<i64>().ok())
        {
            out.push_str(&format!("@@ -{} +{at} @@\n", (at - longer).max(0)));
        } else if let Some(text) = line.strip_prefix("+ ") {
            longer += 1;
            out.push_str(&format!("+{text}\n"));
        } else if let Some(text) = line.strip_prefix("- ") {
            longer -= 1;
            out.push_str(&format!("-{text}\n"));
        } else if let Some(text) = line.strip_prefix("  ") {
            out.push_str(&format!(" {text}\n"));
        }
    }
    out
}

/// Files whose path has these letters, the closest ones first.
pub fn find_files(dir: &Path, query: &str, limit: usize) -> Vec<String> {
    let args = [
        "ls-files",
        "-z",
        "--cached",
        "--others",
        "--exclude-standard",
    ];
    let mut files: Vec<String> = match git_text(dir, &args) {
        Some(list) => list
            .split('\0')
            .filter(|f| !f.is_empty())
            .map(Into::into)
            .collect(),
        None => walk(dir),
    };
    files.sort();
    files.dedup();
    let query = query.trim().to_lowercase();
    let mut found: Vec<(usize, usize, String)> = files
        .into_iter()
        .filter_map(|file| {
            let path = file.to_lowercase();
            let name = path.rsplit('/').next().unwrap_or(&path);
            let rank = if name.starts_with(&query) {
                0
            } else if name.contains(&query) {
                1
            } else if path.contains(&query) {
                2
            } else {
                return None;
            };
            Some((rank, file.len(), file))
        })
        .collect();
    found.sort();
    found.truncate(limit);
    found.into_iter().map(|(_, _, file)| file).collect()
}

/// Lists direct children of `relative` (or the workspace root when empty) for the file explorer.
pub fn list_directory(dir: &Path, relative: &str) -> Result<Vec<DirEntry>> {
    let root = kestrel::paths::PathExt::canonical(dir)
        .with_context(|| format!("{} is not there any more", dir.display()))?;
    let trimmed = relative.trim().trim_start_matches(['/', '\\']);
    let raw_target = if trimmed.is_empty() {
        root.clone()
    } else {
        root.join(trimmed)
    };
    let target = kestrel::paths::PathExt::canonical(raw_target.as_path())
        .with_context(|| format!("{relative} is not there any more"))?;
    ensure!(
        target.starts_with(&root),
        "{relative} is not in the folder of this project"
    );
    ensure!(target.is_dir(), "{relative} is not a folder");

    let mut entries = Vec::new();
    for entry in std::fs::read_dir(&target)
        .with_context(|| format!("{} cannot be read", target.display()))?
    {
        let Ok(entry) = entry else {
            continue;
        };
        let name = entry.file_name().to_string_lossy().into_owned();
        if name == ".git" {
            continue;
        }
        let Ok(kind) = entry.file_type() else {
            continue;
        };
        let entry_path = entry.path();
        // Follow symlinks only if they stay inside the project root.
        let is_dir = if kind.is_symlink() {
            let Ok(linked) = kestrel::paths::PathExt::canonical(entry_path.as_path()) else {
                continue;
            };
            if !linked.starts_with(&root) {
                continue;
            }
            linked.is_dir()
        } else {
            kind.is_dir()
        };
        let Ok(rel) = entry_path.strip_prefix(&root) else {
            continue;
        };
        let path = rel.to_string_lossy().replace('\\', "/");
        entries.push(DirEntry { name, path, is_dir });
    }
    entries.sort_by(|a, b| {
        b.is_dir
            .cmp(&a.is_dir)
            .then_with(|| a.name.to_lowercase().cmp(&b.name.to_lowercase()))
            .then_with(|| a.name.cmp(&b.name))
    });
    Ok(entries)
}

/// The largest file that is shown.
const SHOWN_LIMIT: u64 = 2_000_000;

/// A file of the project, or of another folder that is worked in, to look at.
pub fn read_file(dir: &Path, folders: &[PathBuf], file: &str) -> Result<ShownFile> {
    let path = dir.join(file);
    let path = kestrel::paths::PathExt::canonical(&*path)
        .with_context(|| format!("{file} is not there any more"))?;
    // Also where a link leads to.
    ensure!(
        path.starts_with(dir) || folders.iter().any(|folder| path.starts_with(folder)),
        "{file} is not in the folder of this project"
    );
    let about = path.metadata()?;
    // Reading something else, such as a pipe, may never end.
    ensure!(about.is_file(), "{file} is not a file");
    if about.len() > SHOWN_LIMIT {
        return Ok(ShownFile::TooLarge);
    }
    let bytes = std::fs::read(&path).with_context(|| format!("{file} cannot be read"))?;
    let kind = path.extension().and_then(|end| end.to_str());
    let media_type = match kind.unwrap_or_default().to_lowercase().as_str() {
        "png" => "image/png",
        "jpg" | "jpeg" => "image/jpeg",
        "gif" => "image/gif",
        "webp" => "image/webp",
        "ico" => "image/x-icon",
        _ if bytes.contains(&0) => return Ok(ShownFile::Binary),
        _ => {
            let text = String::from_utf8_lossy(&bytes).into_owned();
            return Ok(ShownFile::Text { text });
        }
    };
    Ok(ShownFile::Image(HydratedImage {
        media_type: media_type.into(),
        data_base64: BASE64_STANDARD.encode(bytes),
    }))
}

fn walk(dir: &Path) -> Vec<String> {
    let mut found = Vec::new();
    let mut seen = 0;
    let mut folders = std::collections::VecDeque::from([PathBuf::from(dir)]);
    while let Some(folder) = folders.pop_front() {
        let Ok(entries) = std::fs::read_dir(&folder) else {
            continue;
        };
        for entry in entries.flatten() {
            seen += 1;
            if seen > WALK_LIMIT {
                return found;
            }
            let name = entry.file_name();
            let name = name.to_string_lossy();
            let is_left_out = matches!(&*name, "node_modules" | "target" | "dist" | "build");
            // This does not follow links, so it cannot go in circles.
            let Ok(kind) = entry.file_type() else {
                continue;
            };
            if name.starts_with('.') || (is_left_out && kind.is_dir()) {
                continue;
            }
            if kind.is_dir() {
                folders.push_back(entry.path());
            } else if let Ok(path) = entry.path().strip_prefix(dir) {
                found.push(path.to_string_lossy().replace('\\', "/"));
            }
        }
    }
    found
}

#[cfg(test)]
mod tests {
    use super::*;

    fn repository() -> tempfile::TempDir {
        let dir = tempfile::tempdir().unwrap();
        for args in [
            &["init", "-q", "-b", "main"][..],
            &["config", "user.name", "Test"],
            &["config", "user.email", "test@example.com"],
            &["config", "commit.gpgSign", "false"],
            &["config", "core.autocrlf", "false"],
        ] {
            run(dir.path(), args);
        }
        std::fs::write(dir.path().join("a.txt"), "one\ntwo\n").unwrap();
        run(dir.path(), &["add", "."]);
        run(dir.path(), &["commit", "-q", "-m", "first"]);
        dir
    }

    fn run(dir: &Path, args: &[&str]) {
        let out = Command::new("git").args(args).current_dir(dir).output();
        let out = out.unwrap();
        assert!(out.status.success(), "{args:?}: {out:?}");
    }

    #[test]
    fn shows_changed_and_new_files() {
        let dir = repository();
        let write = |name: &str, text: &str| std::fs::write(dir.path().join(name), text).unwrap();
        write("a.txt", "one\n2\n");
        write("é new.txt", "hello\n");
        write("big.bin", "\0");
        let shown = changes(dir.path(), "", &[]).unwrap().unwrap();
        assert!(shown.diff.contains("-two\n+2\n"), "{}", shown.diff);
        assert!(shown
            .diff
            .contains("+++ b/é new.txt\n@@ -0,0 +1,1 @@\n+hello\n"));
        assert!(shown
            .diff
            .contains("Binary files /dev/null and b/big.bin differ"));
        assert_eq!(branch(dir.path()).as_deref(), Some("main"));
    }

    #[test]
    fn shows_other_folders_with_their_full_path() {
        let (project, outer) = (repository(), repository());
        let inner = outer.path().join("inner");
        let plain = tempfile::tempdir().unwrap();
        std::fs::create_dir(&inner).unwrap();
        for dir in [project.path(), outer.path(), &inner, plain.path()] {
            std::fs::write(dir.join("a.txt"), "one\n").unwrap();
            std::fs::write(dir.join("new.txt"), "new\n").unwrap();
        }
        let name = |dir: &Path, file: &str| dir.join(file).display().to_string().replace('\\', "/");
        let of_turn = [project.path(), plain.path()].map(|dir| {
            format!(
                "+ {} (1 line)\n@@ line 1 @@\n+ new",
                dir.join("new.txt").display()
            )
        });

        let folders = [outer.path().into(), plain.path().into()];
        let shown = all_changes(project.path(), &folders, &of_turn);
        let files = |shown: &Changes| {
            let lines = shown.diff.lines();
            let files = lines.filter_map(|line| line.strip_prefix("diff --git a/"));
            let mut files: Vec<_> = files
                .map(|names| names.split_once(" b/").unwrap().1.to_string())
                .collect();
            files.sort();
            files
        };
        let mut expected = vec!["a.txt".to_string(), "new.txt".into()];
        expected.push(name(plain.path(), "new.txt"));
        for file in ["a.txt", "new.txt", "inner/a.txt", "inner/new.txt"] {
            expected.push(name(outer.path(), file));
        }
        expected.sort();
        assert_eq!(files(&shown), expected, "{}", shown.diff);
        let note = shown.note.unwrap();
        assert!(
            note.contains("not under Git") && note.lines().count() == 1,
            "{note}"
        );

        // Nothing is shown twice if the project is in the other folder.
        let shown = all_changes(&inner, &folders[..1], &[]);
        let mut expected = vec!["a.txt".to_string(), "new.txt".into()];
        expected.extend(["a.txt", "new.txt"].map(|file| name(outer.path(), file)));
        expected.sort();
        assert_eq!(files(&shown), expected, "{}", shown.diff);
        assert_eq!(shown.note, None);
    }

    #[test]
    fn works_before_the_first_commit_and_without_git() {
        let dir = tempfile::tempdir().unwrap();
        std::fs::create_dir(dir.path().join("src")).unwrap();
        std::fs::write(dir.path().join("src/main.rs"), "fn main() {}\n").unwrap();
        assert!(changes(dir.path(), "", &[]).unwrap().is_none());
        assert_eq!(find_files(dir.path(), "MAIN", 9), ["src/main.rs"]);
        run(dir.path(), &["init", "-q", "-b", "main"]);
        let shown = changes(dir.path(), "", &[]).unwrap().unwrap();
        assert!(shown.diff.contains("+fn main() {}"));
        assert_eq!(branch(dir.path()).as_deref(), Some("main"));
    }

    #[cfg(unix)]
    #[test]
    fn starts_no_program_of_the_project() {
        use std::os::unix::fs::PermissionsExt;
        let dir = repository();
        let ran = dir.path().join("ran");
        let program = dir.path().join("program.sh");
        std::fs::write(
            &program,
            format!("#!/bin/sh\ntouch '{}'\ncat\n", ran.display()),
        )
        .unwrap();
        std::fs::set_permissions(&program, std::fs::Permissions::from_mode(0o755)).unwrap();
        let program = program.to_str().unwrap();
        for name in [
            "core.fsmonitor",
            "diff.external",
            "diff.x.textconv",
            "diff.x.command",
            "filter.x.clean",
            "filter.x.process",
        ] {
            run(dir.path(), &["config", name, program]);
        }
        std::fs::write(dir.path().join(".gitattributes"), "*.txt diff=x filter=x\n").unwrap();
        std::fs::write(dir.path().join("a.txt"), "changed\n").unwrap();
        // The settings do work, so the test says something.
        let _ = Command::new("git")
            .args(["diff", "HEAD"])
            .current_dir(dir.path())
            .output();
        assert!(ran.exists());
        std::fs::remove_file(&ran).unwrap();
        let shown = changes(dir.path(), "", &[]).unwrap().unwrap();
        assert!(shown.diff.contains("+changed"), "{}", shown.diff);
        branch(dir.path());
        find_files(dir.path(), "a", 9);
        assert!(!ran.exists());
    }

    #[test]
    fn puts_kestrels_own_form_into_a_diff() {
        let changes = [
            "M /p/src/a (1).rs (10 -> 11 lines, 5 -> 6 bytes)\n@@ line 3 @@\n  same\n- old\n+ new\n+ more\n@@ line 9 @@\n  end".to_string(),
            "+ /p/new.rs (new file, 4 bytes)\n@@ line 1 @@\n+ hi".to_string(),
        ];
        let diff: String = changes
            .iter()
            .map(|c| as_diff(Path::new("/p"), c))
            .collect();
        assert_eq!(
            diff,
            "diff --git a/src/a (1).rs b/src/a (1).rs\n@@ -3 +3 @@\n same\n-old\n+new\n+more\n\
             @@ -8 +9 @@\n end\ndiff --git a/new.rs b/new.rs\nnew file mode 100644\n@@ -1 +1 @@\n+hi\n"
        );
    }

    #[test]
    fn reads_files_of_the_project_only() {
        let outer = tempfile::tempdir().unwrap();
        let outer = kestrel::paths::PathExt::canonical(outer.path()).unwrap();
        let dir = outer.join("project");
        std::fs::create_dir(&dir).unwrap();
        let write = |name: &str, bytes: &[u8]| std::fs::write(dir.join(name), bytes).unwrap();
        write("a.txt", "é\n".as_bytes());
        write("a.bin", b"\0\x01");
        write("a.PNG", b"\0png");
        write("big.txt", &vec![b'x'; SHOWN_LIMIT as usize + 1]);
        std::fs::write(outer.join("secret.txt"), "secret").unwrap();
        let read = |name: &str| read_file(&dir, &[], name);

        assert_eq!(
            read("a.txt").unwrap(),
            ShownFile::Text {
                text: "é\n".into()
            }
        );
        assert_eq!(read("a.bin").unwrap(), ShownFile::Binary);
        assert_eq!(read("big.txt").unwrap(), ShownFile::TooLarge);
        let ShownFile::Image(image) = read("a.PNG").unwrap() else {
            panic!("not an image");
        };
        assert_eq!(
            (&*image.media_type, &*image.data_base64),
            ("image/png", "AHBuZw==")
        );

        let refused = |name: &str| read(name).unwrap_err().to_string();
        assert!(refused("../secret.txt").contains("not in the folder"));
        let absolute = outer.join("secret.txt").display().to_string();
        assert!(refused(&absolute).contains("not in the folder"));
        assert!(refused(".").contains("not a file"));
        assert!(refused("gone.txt").contains("not there"));
        let folders = [outer.clone()];
        assert!(read_file(&dir, &folders, &absolute).is_ok());
        #[cfg(unix)]
        {
            std::os::unix::fs::symlink(outer.join("secret.txt"), dir.join("link.txt")).unwrap();
            assert!(refused("link.txt").contains("not in the folder"));
        }
    }

    #[test]
    fn the_name_counts_more_than_the_folder() {
        let dir = tempfile::tempdir().unwrap();
        for file in ["app/main.rs", "main/app.rs", "docs/my-app.md"] {
            let path = dir.path().join(file);
            std::fs::create_dir_all(path.parent().unwrap()).unwrap();
            std::fs::write(path, "").unwrap();
        }
        let found = find_files(dir.path(), "app", 9);
        assert_eq!(found, ["main/app.rs", "docs/my-app.md", "app/main.rs"]);
    }

    #[test]
    fn lists_directories_first_and_stays_inside_workspace() {
        let outer = tempfile::tempdir().unwrap();
        let dir = outer.path().join("project");
        std::fs::create_dir_all(dir.join("src")).unwrap();
        std::fs::create_dir_all(dir.join(".git")).unwrap();
        std::fs::create_dir_all(dir.join("docs")).unwrap();
        std::fs::write(dir.join("README.md"), "hi").unwrap();
        std::fs::write(dir.join("Cargo.toml"), "").unwrap();
        std::fs::write(dir.join("src/main.rs"), "").unwrap();

        let root = list_directory(&dir, "").unwrap();
        let names: Vec<_> = root.iter().map(|e| (e.name.as_str(), e.is_dir)).collect();
        assert_eq!(
            names,
            [
                ("docs", true),
                ("src", true),
                ("Cargo.toml", false),
                ("README.md", false),
            ]
        );
        let nested = list_directory(&dir, "src").unwrap();
        assert_eq!(nested.len(), 1);
        assert_eq!(nested[0].path, "src/main.rs");
        assert!(list_directory(&dir, "..").is_err());
    }
}
