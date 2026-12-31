//! Web pages in the side panel.
//!
//! Each is a view of its own above the window, so it can be any website. A page is a stranger: it
//! has no part in what the app may do (see `capabilities/default.json`), and Tauri keeps the
//! commands of the app from addresses that are not the app's own. In case that ever fails, a page
//! never gets to such an address, and [`only_for_the_app`] asks who is calling.

use serde::{Deserialize, Serialize};
use tauri::ipc::Invoke;
use tauri::webview::{
    DownloadEvent, NewWindowResponse, PageLoadEvent, PermissionResponse, WebviewBuilder,
};
use tauri::{
    AppHandle, Emitter, LogicalPosition, LogicalSize, Manager, Runtime, Url, Webview, WebviewUrl,
};

const EVENT_PAGE: &str = "kestrel://page";
const PREFIX: &str = "page-";

/// All other commands are for the engine.
pub const COMMANDS: [&str; 6] = [
    "open_page",
    "place_page",
    "steer_page",
    "page_address",
    "close_page",
    "close_pages",
];

type Reply<T> = Result<T, String>;

/// Where a page is in the window, in the pixels of the interface.
#[derive(Debug, Clone, Copy, Deserialize)]
pub struct Place {
    x: f64,
    y: f64,
    width: f64,
    height: f64,
}

/// What has happened to a page.
#[derive(Debug, Clone, Serialize)]
#[serde(
    tag = "kind",
    rename_all = "camelCase",
    rename_all_fields = "camelCase"
)]
enum News {
    /// It has begun to show, or is whole.
    Loaded {
        url: Url,
        is_whole: bool,
    },
    Named {
        url: Url,
        title: String,
    },
    /// A link that opens something new
    WantsTab {
        url: Url,
    },
    /// It wanted to save a file, which it cannot do here.
    WantsDownload {
        url: Url,
    },
}

#[derive(Debug, Clone, Serialize)]
struct PageEvent {
    id: u32,
    #[serde(flatten)]
    news: News,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(tag = "to", content = "url", rename_all = "camelCase")]
pub enum Steer {
    Back,
    Forward,
    Reload,
    Address(String),
}

/// Whether a page may be at this address: on the web, and not where the app itself is, which is
/// `tauri.localhost` on Windows.
fn is_web(url: &Url) -> bool {
    let is_apps = |host: &str| {
        let host = host.trim_end_matches('.').to_lowercase();
        ["tauri.localhost", "ipc.localhost", "asset.localhost"].contains(&host.as_str())
    };
    matches!(url.scheme(), "http" | "https") && url.host_str().is_some_and(|host| !is_apps(host))
}

fn parse(address: &str) -> Reply<Url> {
    let url = Url::parse(address).map_err(|_| format!("{address} is not an address"))?;
    if is_web(&url) {
        Ok(url)
    } else {
        Err("Only web pages can be opened here.".into())
    }
}

fn find(app: &AppHandle, id: u32) -> Reply<Webview> {
    app.get_webview(&format!("{PREFIX}{id}"))
        .ok_or_else(|| "This page is closed.".into())
}

fn say(e: tauri::Error) -> String {
    format!("The page cannot be shown: {e}")
}

/// Refuses the commands of the app to every view but the one that shows the app.
pub fn only_for_the_app<R: Runtime>(
    handler: impl Fn(Invoke<R>) -> bool + Send + Sync + 'static,
) -> impl Fn(Invoke<R>) -> bool + Send + Sync + 'static {
    move |invoke| {
        if invoke.message.webview_ref().label() == "main" {
            return handler(invoke);
        }
        invoke.resolver.reject("Pages cannot use the app.");
        true
    }
}

// These are asynchronous, as making a view would stop everything on Windows otherwise.

#[tauri::command]
pub async fn open_page(app: AppHandle, id: u32, url: String) -> Reply<()> {
    let url = parse(&url)?;
    let window = app.get_window("main").ok_or("The window is closed.")?;
    let tell = move |app: &AppHandle, news: News| {
        let _ = app.emit(EVENT_PAGE, PageEvent { id, news });
    };
    let opener = app.clone();
    let page = WebviewBuilder::new(format!("{PREFIX}{id}"), WebviewUrl::External(url))
        .focused(false)
        // Or pages could not be dragged in themselves on Windows.
        .disable_drag_drop_handler()
        // Pages inside a page are asked about too, and some of them are empty.
        .on_navigation(|url| is_web(url) || matches!(url.scheme(), "about" | "blob" | "data"))
        .on_new_window(move |url, _| {
            if is_web(&url) {
                tell(&opener, News::WantsTab { url });
            }
            NewWindowResponse::Deny
        })
        .on_page_load(move |page, load| {
            let is_whole = matches!(load.event(), PageLoadEvent::Finished);
            let url = load.url().clone();
            tell(page.app_handle(), News::Loaded { url, is_whole });
        })
        .on_document_title_changed(move |page, title| {
            if let Ok(url) = page.url() {
                tell(page.app_handle(), News::Named { url, title });
            }
        })
        .on_download(move |page, download| {
            if let DownloadEvent::Requested { url, .. } = download {
                tell(page.app_handle(), News::WantsDownload { url });
            }
            false
        })
        .on_permission_request(|_, _| PermissionResponse::Deny);
    // It gets its place once it has something to show.
    let (place, size) = (LogicalPosition::new(0, 0), LogicalSize::new(1, 1));
    let page = window.add_child(page, place, size).map_err(say)?;
    page.hide().map_err(say)
}

/// Shows a page at a place, or hides it.
#[tauri::command]
pub async fn place_page(app: AppHandle, id: u32, place: Option<Place>) -> Reply<()> {
    let page = find(&app, id)?;
    let Some(place) = place else {
        return page.hide().map_err(say);
    };
    let at = LogicalPosition::new(place.x, place.y);
    let size = LogicalSize::new(place.width.max(1.0), place.height.max(1.0));
    let bounds = tauri::Rect {
        position: at.into(),
        size: size.into(),
    };
    page.set_bounds(bounds).map_err(say)?;
    page.show().map_err(say)
}

/// Where a page is by now. Many sites change their address without loading anything.
#[tauri::command]
pub async fn page_address(app: AppHandle, id: u32) -> Reply<Url> {
    find(&app, id)?.url().map_err(say)
}

#[tauri::command]
pub async fn steer_page(app: AppHandle, id: u32, steer: Steer) -> Reply<()> {
    let page = find(&app, id)?;
    match steer {
        Steer::Back => page.eval("history.back()"),
        Steer::Forward => page.eval("history.forward()"),
        Steer::Reload => page.reload(),
        Steer::Address(url) => page.navigate(parse(&url)?),
    }
    .map_err(say)
}

#[tauri::command]
pub async fn close_page(app: AppHandle, id: u32) -> Reply<()> {
    match find(&app, id) {
        Ok(page) => page.close().map_err(say),
        Err(_) => Ok(()),
    }
}

/// Closes all pages, as after the interface was loaded again and knows none of them.
#[tauri::command]
pub async fn close_pages(app: AppHandle) -> Reply<()> {
    for (label, page) in app.webviews() {
        if label.starts_with(PREFIX) {
            page.close().map_err(say)?;
        }
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_the_web_can_be_opened() {
        for good in [
            "http://localhost:3000/a?b#c",
            "https://example.com",
            "http://127.0.0.1",
        ] {
            assert!(parse(good).is_ok(), "{good}");
        }
        for bad in [
            "file:///etc/passwd",
            "tauri://localhost",
            "http://tauri.localhost/",
            "https://TAURI.localhost./x",
            "http://ipc.localhost/auth_status",
            "javascript:alert(1)",
            "about:blank",
            "example.com",
            "",
        ] {
            assert!(parse(bad).is_err(), "{bad}");
        }
    }

    #[test]
    fn steering_is_read_as_the_interface_writes_it() {
        let read = |text: &str| serde_json::from_str::<Steer>(text).unwrap();
        assert!(matches!(read(r#"{"to":"back"}"#), Steer::Back));
        let address = read(r#"{"to":"address","url":"http://a"}"#);
        assert!(matches!(address, Steer::Address(url) if url == "http://a"));
    }
}
