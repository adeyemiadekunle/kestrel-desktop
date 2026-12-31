//! Folders that Windows and a Linux in WSL both know, by different names.
//!
//! The interface always uses the name that Windows has, such as
//! `\\wsl.localhost\Ubuntu\home\me\project`. It says which Linux a project is in, the system's
//! folder dialog gives it, and Windows can show it. In that Linux it is `/home/me/project`.

const HOSTS: [&str; 2] = ["wsl.localhost", "wsl$"];

/// The Linux that a folder is in, and what it is called there.
pub fn in_wsl(path: &str) -> Option<(&str, String)> {
    let is_slash = |c| c == '\\' || c == '/';
    // Windows itself writes long paths as `\\?\UNC\wsl.localhost\…`.
    let long = path.get(..8).filter(|start| {
        let start = start.replace('/', "\\");
        start.eq_ignore_ascii_case(r"\\?\UNC\")
    });
    let rest = match long {
        Some(start) => &path[start.len()..],
        None => path
            .strip_prefix(r"\\")
            .or_else(|| path.strip_prefix("//"))?,
    };
    let (host, rest) = rest.split_once(is_slash)?;
    if !HOSTS.iter().any(|name| host.eq_ignore_ascii_case(name)) {
        return None;
    }
    let (distro, inside) = rest.split_once(is_slash).unwrap_or((rest, ""));
    let inside = inside.replace('\\', "/");
    (!distro.is_empty()).then(|| (distro, format!("/{}", inside.trim_matches('/'))))
}

/// What Windows calls a folder of a Linux. Anything but a full path stays as it is.
pub fn seen_from_windows(distro: &str, path: &str) -> String {
    if !path.starts_with('/') || path.starts_with("//") {
        return path.into();
    }
    format!(r"\\wsl.localhost\{distro}{}", path.replace('/', r"\"))
}

/// Whether this is a folder on a drive of Windows, such as `C:\work`.
pub fn is_on_a_drive(path: &str) -> bool {
    let bytes = path.as_bytes();
    bytes.len() >= 3
        && bytes[0].is_ascii_alphabetic()
        && bytes[1] == b':'
        && matches!(bytes[2], b'\\' | b'/')
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_folder_has_a_name_on_each_side() {
        for name in [
            r"\\wsl.localhost\Ubuntu\home\me\my project",
            r"\\wsl$\Ubuntu\home\me\my project\",
            r"\\?\UNC\WSL.LOCALHOST\Ubuntu\home\me\my project",
            "//wsl.localhost/Ubuntu/home/me/my project",
        ] {
            let found = in_wsl(name).unwrap();
            assert_eq!(found, ("Ubuntu", "/home/me/my project".into()), "{name}");
        }
        assert_eq!(in_wsl(r"\\wsl.localhost\Ubuntu").unwrap().1, "/");
        let there = seen_from_windows("Ubuntu-24.04", "/home/mé/x");
        assert_eq!(there, r"\\wsl.localhost\Ubuntu-24.04\home\mé\x");
        assert_eq!(in_wsl(&there).unwrap().1, "/home/mé/x");
    }

    #[test]
    fn other_folders_are_in_no_linux() {
        for name in [
            r"C:\work",
            "/home/me",
            r"\\server\share\x",
            r"\\wsl.localhost\",
            r"\\?\C:\work",
            "é€😀é€😀",
            "",
        ] {
            assert!(in_wsl(name).is_none(), "{name}");
        }
        assert_eq!(seen_from_windows("Ubuntu", "src/a.rs"), "src/a.rs");
        assert!(is_on_a_drive(r"C:\work") && is_on_a_drive("d:/x"));
        assert!(!is_on_a_drive("C:") && !is_on_a_drive("/c/x"));
    }
}
