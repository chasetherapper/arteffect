//! Automatic updates, for release builds only.
//!
//! A release build is given the updater's public key and the `latest.json` endpoint on
//! GitHub Releases at build time (`scripts/updater.mjs config`). Builds without them, such
//! as `cargo run` and the arteffect-dev app, never update themselves.
//!
//! The app checks shortly after launch and then every few hours. A newer release is
//! downloaded, its signature checked against the public key, and installed over this app in
//! the background. The viewer then offers a restart; an installed update also takes effect
//! the next time the app opens, so ignoring the offer is fine.

use serde::Serialize;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Mutex;
use std::time::{Duration, SystemTime, UNIX_EPOCH};
use tauri::{AppHandle, Manager};
use tauri_plugin_updater::UpdaterExt;

/// Wait this long after launch before the first check, so startup stays quick.
const FIRST_CHECK: Duration = Duration::from_secs(20);
/// Check again after this long.
const EVERY: Duration = Duration::from_secs(6 * 60 * 60);
/// How often the background loop wakes to see whether a check is due. Wall-clock time is
/// compared, so a Mac that slept through a check catches up soon after it wakes.
const TICK: Duration = Duration::from_secs(10 * 60);

/// What the viewer and the menu bar item show.
#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Status {
    /// False in builds without the updater: the viewer then shows no update controls.
    pub enabled: bool,
    /// The running app's version.
    pub current: String,
    /// `idle`, `checking`, `downloading`, `ready` (installed, restart to use it) or `error`.
    pub state: &'static str,
    /// The newer version being downloaded, or installed and waiting for a restart.
    pub version: Option<String>,
    /// Download progress from 0 to 1, when the size is known.
    pub progress: Option<f64>,
    pub error: Option<String>,
    /// When the last check finished, in milliseconds since 1970.
    pub checked_at: Option<u64>,
}

pub struct Updates {
    status: Mutex<Status>,
    busy: AtomicBool,
}

impl Updates {
    pub fn new(enabled: bool, current: String) -> Updates {
        Updates {
            status: Mutex::new(Status { enabled, current, state: "idle", version: None, progress: None, error: None, checked_at: None }),
            busy: AtomicBool::new(false),
        }
    }
}

/// Whether this build was given an updater config (see the module docs).
pub fn configured(config: &tauri::Config) -> bool {
    config.plugins.0.get("updater").and_then(|u| u.get("pubkey")).and_then(|k| k.as_str()).is_some_and(|k| !k.trim().is_empty())
}

pub fn status(app: &AppHandle) -> Status {
    app.state::<Updates>().status.lock().unwrap().clone()
}

fn set(app: &AppHandle, f: impl FnOnce(&mut Status)) {
    let next = {
        let state = app.state::<Updates>();
        let mut s = state.status.lock().unwrap();
        let before = s.clone();
        f(&mut s);
        if *s == before {
            return;
        }
        s.clone()
    };
    // Tell the viewer, if it is listening. Older viewers simply ignore the event.
    if let Some(w) = app.get_webview_window("main") {
        let detail = serde_json::to_string(&next).unwrap_or_else(|_| "null".into());
        let _ = w.eval(format!("window.dispatchEvent(new CustomEvent('arteffect:update', {{ detail: {detail} }}))"));
    }
    let _ = crate::refresh_tray(app);
}

fn now_ms() -> u64 {
    SystemTime::now().duration_since(UNIX_EPOCH).map(|d| d.as_millis() as u64).unwrap_or(0)
}

/// Checks for a newer release and, if there is one, downloads and installs it.
/// Returns at once with the current status when a check is already running or an update
/// is already installed.
pub async fn check(app: &AppHandle) -> Status {
    let current = status(app);
    if !current.enabled || current.state == "ready" {
        return current;
    }
    let updates = app.state::<Updates>();
    if updates.busy.swap(true, Ordering::SeqCst) {
        return current;
    }
    set(app, |s| {
        s.state = "checking";
        s.error = None;
        s.progress = None;
    });
    let result = fetch_and_install(app).await;
    set(app, |s| {
        s.checked_at = Some(now_ms());
        s.progress = None;
        match result {
            Ok(Some(version)) => {
                s.state = "ready";
                s.version = Some(version);
            }
            Ok(None) => {
                s.state = "idle";
                s.version = None;
            }
            Err(e) => {
                eprintln!("Update check failed: {e}");
                s.state = "error";
                s.error = Some(e.to_string());
            }
        }
    });
    updates.busy.store(false, Ordering::SeqCst);
    status(app)
}

async fn fetch_and_install(app: &AppHandle) -> tauri_plugin_updater::Result<Option<String>> {
    let Some(update) = app.updater()?.check().await? else { return Ok(None) };
    let version = update.version.clone();
    eprintln!("Downloading arteffect {version}");
    set(app, |s| {
        s.state = "downloading";
        s.version = Some(version.clone());
        s.progress = Some(0.0);
    });
    let (mut got, mut shown) = (0usize, 0.0f64);
    update
        .download_and_install(
            |chunk, total| {
                got += chunk;
                if let Some(total) = total.filter(|t| *t > 0) {
                    let p = (got as f64 / total as f64).min(1.0);
                    if p - shown >= 0.02 {
                        shown = p;
                        set(app, |s| s.progress = Some(p));
                    }
                }
            },
            || {},
        )
        .await?;
    eprintln!("Installed arteffect {version}; it starts on the next launch");
    Ok(Some(version))
}

/// Starts the background checks. Does nothing in builds without the updater.
pub fn start(app: &AppHandle) {
    if !status(app).enabled {
        return;
    }
    let app = app.clone();
    std::thread::spawn(move || {
        std::thread::sleep(FIRST_CHECK);
        loop {
            let s = status(&app);
            if s.state == "ready" {
                return; // Nothing more to do until the app restarts.
            }
            let due = s.checked_at.map_or(true, |t| now_ms().saturating_sub(t) >= EVERY.as_millis() as u64);
            if due {
                tauri::async_runtime::block_on(check(&app));
            }
            std::thread::sleep(TICK);
        }
    });
}

/// Restarts into the installed update. Quitting does the same, more quietly.
pub fn restart(app: &AppHandle) {
    if status(app).state == "ready" {
        // From a background thread this asks the event loop to exit (RunEvent::Exit stops a
        // viewer the app started), then relaunches the app from its new bundle.
        app.restart();
    }
}

#[tauri::command]
pub fn update_status(app: AppHandle) -> Status {
    status(&app)
}

#[tauri::command]
pub async fn update_check(app: AppHandle) -> Status {
    check(&app).await
}

#[tauri::command]
pub async fn update_restart(app: AppHandle) {
    restart(&app);
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn configured_needs_a_pubkey() {
        let mut c: tauri::Config = serde_json::from_value(serde_json::json!({ "identifier": "x.y.z" })).unwrap();
        assert!(!configured(&c));
        c.plugins.0.insert("updater".into(), serde_json::json!({ "pubkey": "  " }));
        assert!(!configured(&c));
        c.plugins.0.insert("updater".into(), serde_json::json!({ "pubkey": "dW50cnVzdGVkIGNvbW1lbnQ6", "endpoints": [] }));
        assert!(configured(&c));
    }

    /// The shape scripts/updater.mjs merges into release builds must satisfy the plugin.
    #[test]
    fn release_config_suits_the_plugin() {
        let c: tauri_plugin_updater::Config = serde_json::from_value(serde_json::json!({
            "pubkey": "dW50cnVzdGVkIGNvbW1lbnQ6",
            "endpoints": ["https://github.com/chasetherapper/arteffect/releases/latest/download/latest.json"]
        }))
        .unwrap();
        assert_eq!(c.endpoints.len(), 1);
    }

    #[test]
    fn status_serializes_for_the_viewer() {
        let u = Updates::new(true, "0.2.0".into());
        let v = serde_json::to_value(u.status.lock().unwrap().clone()).unwrap();
        assert_eq!(v, serde_json::json!({ "enabled": true, "current": "0.2.0", "state": "idle", "version": null, "progress": null, "error": null, "checkedAt": null }));
    }
}
