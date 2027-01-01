//! Remembers which sessions work in a Git worktree of their project, also after a restart.
//!
//! The session itself is kept in the project, so that it outlives the worktree. A small file beside
//! the worktrees says which one is its own. Several sessions can share one, such as a session with the
//! copy that it leaves when it goes back to an earlier message.

use super::project;
use anyhow::{Context, Result};
use kestrel::paths::PathExt;
use kestrel::worktree::{WorktreeInfo, WorktreeManager};
use std::io::ErrorKind;
use std::path::{Path, PathBuf};

pub const IS_GONE: &str =
    "The worktree of this session is gone, so it goes on in the folder of the project.";

pub const IS_SHARED: &str =
    "This fork works in the same worktree as the other session, as it could not get its own";

/// Git ignores this folder, as Kestrel keeps the worktrees in it.
fn file(project: &Path, session: &str) -> PathBuf {
    let dir = WorktreeManager::worktrees_dir(project).join("sessions");
    dir.join(session)
}

/// Notes where a session works, if that is a worktree.
pub fn remember(project: &Path, session: &str, folder: &Path) -> Result<()> {
    let worktrees = WorktreeManager::worktrees_dir(project).canonical();
    if folder.parent() != worktrees.ok().as_deref() {
        return Ok(());
    }
    let id = folder.file_name().context("a worktree has a name")?;
    let id = id.to_string_lossy();
    let file = file(project, session);
    if std::fs::read_to_string(&file).is_ok_and(|known| known == id) {
        return Ok(());
    }
    let note = || {
        std::fs::create_dir_all(file.parent().expect("it is in a folder"))?;
        std::fs::write(&file, id.as_bytes())
    };
    note().context("could not note which worktree this session works in")
}

pub fn forget(project: &Path, session: &str) {
    let _ = std::fs::remove_file(file(project, session));
}

/// The folder that a session works in, and what to tell the user about it.
///
/// Only a worktree that Git lists for this project counts, as the file can come with the project.
pub fn folder_of(project: &Path, session: &str) -> Result<(PathBuf, Option<&'static str>)> {
    // Rather not open it than let it change the project, if this cannot be told.
    let why = "could not look for the worktree of this session";
    let id = match std::fs::read_to_string(file(project, session)) {
        Ok(id) => id,
        Err(e) if e.kind() == ErrorKind::NotFound => return Ok((project.to_path_buf(), None)),
        Err(e) => return Err(e).context(why),
    };
    let known = WorktreeManager::list(project).context(why)?;
    match known.into_iter().find(|tree| tree.id == id) {
        Some(tree) if tree.path.is_dir() => Ok((tree.path, None)),
        _ => Ok((project.to_path_buf(), Some(IS_GONE))),
    }
}

/// Makes a worktree like the one that a session works in, with what is not committed there.
/// `None` if the session works in the project itself.
pub fn copy_of(project: &Path, folder: &Path) -> Result<Option<WorktreeInfo>> {
    let known = WorktreeManager::list(project)?;
    let Some(from) = known.into_iter().find(|tree| tree.path == folder) else {
        return Ok(None);
    };
    let to = WorktreeManager::create(project, Some("fork"), Some(&from.branch))?;
    // Kestrel notes there with which work of the user the worktree began, and leaves it out of a merge.
    project::copy_branch_setting(project, &from.branch, &to.branch, "kestrelBase")
        .and_then(|()| project::copy_uncommitted(&from.path, &to.path))
        .inspect_err(|_| {
            let _ = WorktreeManager::remove(project, &to.id, true);
        })?;
    Ok(Some(to))
}
