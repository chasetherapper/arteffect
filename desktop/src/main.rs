//! arteffect desktop: a native window around the arteffect viewer.
//!
//! The Rust side owns what a browser tab can't do: starting and stopping the
//! viewer server, a menu bar item showing which agents are connected, native
//! notifications and a dock badge when an agent replies to a comment, and
//! opening links outside the app in the default browser.
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod remote;
mod server;
mod status;
mod terminal;
mod update;
mod watch;

use std::sync::Mutex;
use tauri::menu::{Menu, MenuItem, PredefinedMenuItem};
use tauri::tray::{TrayIcon, TrayIconBuilder};
use tauri::{AppHandle, Manager, RunEvent, Url, WebviewUrl, WebviewWindowBuilder, WindowEvent, Wry};
use tauri_plugin_notification::NotificationExt;

#[derive(Default)]
struct State {
    server: Mutex<Option<server::Server>>,
    /// The viewer origin once it is up.
    url: Mutex<Option<String>>,
    /// Exhibit id the window should open: from the command line, or the last notification.
    pending: Mutex<Option<String>>,
    /// Agent replies that arrived while the window was in the background.
    unread: Mutex<i64>,
    agents: Mutex<Vec<watch::Agent>>,
    tray: Mutex<Option<TrayIcon>>,
    /// Agents in the workbench's shells, as the status poller last saw them (D49).
    status: Mutex<status::Tracker>,
    /// Shells whose agent waits on the person, for the tray: (pane, label), longest first.
    needs: Mutex<Vec<(u64, String)>>,
    /// The shell the last agent notification was about: coming back to the window shows it.
    pending_pane: Mutex<Option<status::Notice>>,
    /// The main window is the workbench (D27): the terminal page, with exhibits as panes
    /// beside the terminals (D28). Otherwise it shows the viewer alone, as before.
    workbench: bool,
}

fn main() {
    // Before any thread starts: pin tty7-core to arteffect's session dir and drop
    // inherited TTY7* variables, so the app never reaches a real tty7's daemon.
    if let Err(e) = arteffect_session::isolate(None) {
        eprintln!("terminal sessions unavailable: {e:#}");
    }
    // On this branch the main window is always the workbench (D27, D40): no --terminal flag.
    let workbench = true;
    // Installs of our server on SSH hosts ask the page first (remote.rs, D59).
    remote::install_hooks();
    let context = tauri::generate_context!();
    let updates = update::configured(context.config());
    let version = context.package_info().version.to_string();
    let mut builder = tauri::Builder::default()
        // A second launch (e.g. `arteffect-desktop <exhibit>`) focuses this one instead.
        .plugin(tauri_plugin_single_instance::init(|app, argv, _cwd| {
            show(app);
            if let Some(id) = exhibit_arg(&argv) {
                open_exhibit(app, &id);
            }
        }))
        .plugin(tauri_plugin_notification::init());
    // Only release builds carry the updater config (see update.rs); the plugin refuses to start without it.
    if updates {
        builder = builder.plugin(tauri_plugin_updater::Builder::new().build());
    }
    builder
        .manage(State { workbench, ..State::default() })
        .manage(terminal::Terms::default())
        .manage(update::Updates::new(updates, version))
        .invoke_handler(tauri::generate_handler![
            terminal::term_open,
            terminal::term_set_shell,
            terminal::term_panes,
            terminal::term_close,
            terminal::term_kill,
            terminal::term_spawn,
            terminal::term_links,
            terminal::term_open_link,
            terminal::term_primary_set,
            terminal::term_primary_get,
            terminal::term_close_window,
            terminal::term_hosts,
            terminal::term_host_connect,
            terminal::term_host_forget,
            terminal::term_install_answer,
            terminal::term_host_key_answer,
            terminal::term_host_update,
            terminal::term_arteffect_plan,
            terminal::term_arteffect_install,
            viewer_url,
            terminal::term_diagnose,
            terminal::term_input,
            terminal::term_input_bytes,
            terminal::term_resize,
            terminal::term_drop_paths,
            terminal::term_drop_save,
            terminal::term_send_files,
            terminal::term_clipboard_set,
            terminal::term_bench_config,
            terminal::term_bench_report,
            update::update_status,
            update::update_check,
            update::update_restart
        ])
        .setup(move |app| {
            let handle = app.handle().clone();
            stop_server_on_signals(&handle);
            update::start(&handle);
            *app.state::<State>().pending.lock().unwrap() = exhibit_arg(&std::env::args().collect::<Vec<_>>());
            let page = if workbench { "terminal.html" } else { "index.html" };
            let builder = WebviewWindowBuilder::new(app, "main", WebviewUrl::App(page.into()))
                .title("arteffect")
                .inner_size(1280.0, 820.0)
                .min_inner_size(640.0, 420.0);
            // On macOS the workbench takes file drops itself (terminal.ts acceptDrops): Tauri's
            // handler reads only paths, and a screenshot's thumbnail promises its file instead
            // of naming one, so it dropped nothing. WebKit receives promised files.
            #[cfg(target_os = "macos")]
            let builder = if workbench { builder.disable_drag_drop_handler() } else { builder };
            // On macOS the viewer draws its own top bar under the window buttons,
            // so tabs and actions share one row (see VIEWER_QUERY). The workbench's
            // window buttons sit in its sidebar's top row (44px), as tty7's do, or in
            // the 44px bar over the panes when the sidebar is hidden (terminal.html).
            // y is not the buttons' centre: measured on macOS 26, their centre lands
            // about 2px above it, so y=24 centres them on a 44px row (22px).
            #[cfg(target_os = "macos")]
            let builder = builder.title_bar_style(tauri::TitleBarStyle::Overlay).hidden_title(true).traffic_light_position(
                if workbench { tauri::LogicalPosition::new(16.0, 24.0) } else { tauri::LogicalPosition::new(16.0, 22.0) },
            );
            let win = builder
                .on_navigation(|url| {
                    if is_local(url) {
                        return true;
                    }
                    let _ = open::that_detached(url.as_str());
                    false
                })
                .on_new_window(|url, _features| {
                    // "Open in a new tab" and target=_blank links go to the default browser.
                    let _ = open::that_detached(url.as_str());
                    tauri::webview::NewWindowResponse::Deny
                })
                .build()?;
            // Linux needs libappindicator for a tray; without it the app still works, just with no tray.
            match std::panic::catch_unwind(std::panic::AssertUnwindSafe(|| build_tray(&handle))) {
                Ok(r) => r?,
                Err(_) => eprintln!("No system tray available; continuing without it."),
            }
            if workbench {
                watch_agents(handle.clone());
            }
            std::thread::spawn(move || match server::connect() {
                Ok(s) => {
                    let url = s.url.clone();
                    eprintln!("arteffect viewer at {url} ({})", if s.started_here() { "started by the app" } else { "already running" });
                    let state = handle.state::<State>();
                    *state.server.lock().unwrap() = Some(s);
                    *state.url.lock().unwrap() = Some(url.clone());
                    // This app's arteffect, for remote exhibits' install and update offers (D83-D86).
                    remote::set_viewer_url(&url);
                    // The workbench page asks for the viewer itself (viewer_url).
                    if !state.workbench {
                        let hash = state.pending.lock().unwrap().take().map(|id| format!("#/{id}")).unwrap_or_default();
                        if let Ok(u) = Url::parse(&format!("{url}/{VIEWER_QUERY}{hash}")) {
                            let _ = win.navigate(u);
                        }
                    }
                    let h = handle.clone();
                    watch::run(url, move |ev| on_event(&h, ev));
                }
                Err(msg) => {
                    eprintln!("arteffect viewer failed to start: {msg}");
                    let _ = win.eval(format!("window.showError({})", serde_json::to_string(&msg).unwrap()));
                }
            });
            Ok(())
        })
        .on_window_event(|window, event| match event {
            // On macOS closing the window keeps the app in the menu bar, so
            // agent replies still notify. Quit from the menu or with Cmd+Q.
            WindowEvent::CloseRequested { api, .. } if cfg!(target_os = "macos") && window.label() == "main" => {
                api.prevent_close();
                let _ = window.hide();
            }
            // A window with terminals closing detaches its panes; the shells live on.
            WindowEvent::Destroyed if window.label() == "main" && window.app_handle().state::<State>().workbench => {
                terminal::window_gone(window.app_handle(), window.label());
            }
            WindowEvent::Focused(true) if window.label() == "main" => {
                let app = window.app_handle();
                let state = app.state::<State>();
                *state.unread.lock().unwrap() = 0;
                if let Some(w) = app.get_webview_window("main") {
                    let _ = w.set_badge_count(None);
                }
                // Coming back after a notification lands on that exhibit, or on the shell whose
                // agent it was about while that agent is still where it said (D49).
                let pending = state.pending.lock().unwrap().take();
                if let Some(id) = pending {
                    open_exhibit(app, &id);
                }
                let notice = state.pending_pane.lock().unwrap().take();
                if let Some(n) = notice.filter(|n| state.status.lock().unwrap().still(n)) {
                    show_pane(app, n.pane());
                }
            }
            _ => {}
        })
        .build(context)
        .expect("error while building arteffect desktop")
        .run(|app, event| match event {
            #[cfg(target_os = "macos")]
            RunEvent::Reopen { .. } => show(app),
            RunEvent::Exit => {
                if let Some(mut s) = app.state::<State>().server.lock().unwrap().take() {
                    s.stop();
                }
            }
            _ => {}
        });
}

/// `kill`, a supervisor or Ctrl+C on the app alone skips the normal exit, so
/// the `arteffect dev` it started would outlive it. Turn those into a clean exit.
#[cfg(unix)]
fn stop_server_on_signals(app: &AppHandle) {
    use signal_hook::consts::{SIGHUP, SIGINT, SIGTERM};
    let Ok(mut signals) = signal_hook::iterator::Signals::new([SIGINT, SIGTERM, SIGHUP]) else { return };
    let app = app.clone();
    std::thread::spawn(move || {
        if signals.forever().next().is_some() {
            if let Some(mut s) = app.state::<State>().server.lock().unwrap().take() {
                s.stop();
            }
            app.exit(0);
        }
    });
}

#[cfg(not(unix))]
fn stop_server_on_signals(_app: &AppHandle) {}

/// Pages the window may load itself: its own bundled page and the local viewer.
/// Tells the viewer it runs inside the app: it then opens exhibits as tabs by
/// default, and on macOS leaves room for the window buttons in its top bar.
#[cfg(target_os = "macos")]
const VIEWER_QUERY: &str = "?app=desktop&chrome=overlay";
#[cfg(not(target_os = "macos"))]
const VIEWER_QUERY: &str = "?app=desktop";

/// Which notifications the person turned on in the viewer's settings. Missing or
/// unreadable settings mean everything stays on.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
struct Notify {
    replies: bool,
    exhibits: bool,
    badge: bool,
    /// Agents in the workbench's shells that need the person or finish a turn (D49).
    agents: bool,
}

impl Notify {
    fn from_json(v: &serde_json::Value) -> Notify {
        let on = |k: &str| v.pointer(&format!("/notify/{k}")).and_then(|b| b.as_bool()).unwrap_or(true);
        Notify { replies: on("replies"), exhibits: on("exhibits"), badge: on("badge"), agents: on("agents") }
    }

    fn fetch(base: Option<String>) -> Notify {
        let json = base.and_then(|b| {
            let agent = ureq::Agent::config_builder().timeout_global(Some(std::time::Duration::from_secs(2))).build().new_agent();
            agent.get(&format!("{b}/api/settings")).call().ok()?.body_mut().read_json::<serde_json::Value>().ok()
        });
        Notify::from_json(&json.unwrap_or(serde_json::Value::Null))
    }
}

fn is_local(url: &Url) -> bool {
    match url.scheme() {
        "tauri" | "about" | "data" | "blob" => true,
        "http" | "https" => matches!(url.host_str(), Some("127.0.0.1" | "localhost" | "tauri.localhost" | "[::1]")),
        _ => false,
    }
}

/// An exhibit id passed on the command line, e.g. `arteffect-desktop my-chart`.
fn exhibit_arg(argv: &[String]) -> Option<String> {
    argv.iter()
        .skip(1)
        .find(|a| !a.starts_with('-') && !a.is_empty() && a.chars().all(|c| c.is_ascii_lowercase() || c.is_ascii_digit() || c == '-'))
        .cloned()
}

/// For the terminal page's exhibit panes (D28): the viewer's single-exhibit URL once its
/// server is up (None while it starts); whether this is the workbench; and, for the main
/// window, an exhibit to open first (from the command line or a notification).
#[tauri::command]
fn viewer_url(app: AppHandle, window: tauri::WebviewWindow) -> Result<serde_json::Value, String> {
    terminal::check(&window)?;
    let state = app.state::<State>();
    let url = state.url.lock().unwrap().clone().map(|u| format!("{u}/?app=desktop&embed=1"));
    let main = window.label() == "main" && state.workbench;
    let open = if url.is_some() && main { state.pending.lock().unwrap().take() } else { None };
    Ok(serde_json::json!({ "workbench": main, "url": url, "open": open }))
}

fn show(app: &AppHandle) {
    if let Some(w) = app.get_webview_window("main") {
        let _ = w.show();
        let _ = w.unminimize();
        let _ = w.set_focus();
    }
}

fn open_exhibit(app: &AppHandle, id: &str) {
    let state = app.state::<State>();
    let Some(w) = app.get_webview_window("main") else { return };
    if state.url.lock().unwrap().is_some() {
        let id = serde_json::to_string(id).unwrap();
        let _ = if state.workbench {
            w.eval(format!("window.arteffectOpenExhibit?.({id})")) // in an exhibit pane (desktop/web/terminal.ts)
        } else {
            w.eval(format!("location.hash = '/' + {id}"))
        };
    } else {
        *state.pending.lock().unwrap() = Some(id.to_string());
    }
}

fn on_event(app: &AppHandle, ev: watch::Event) {
    let state = app.state::<State>();
    match ev {
        watch::Event::Presence(agents) => {
            let mut current = state.agents.lock().unwrap();
            if *current != agents {
                *current = agents;
                drop(current);
                let _ = refresh_tray(app);
            }
        }
        watch::Event::Alert(alert) => {
            eprintln!("{alert:?}");
            let focused = app.get_webview_window("main").and_then(|w| w.is_focused().ok()).unwrap_or(false);
            if focused {
                return; // The viewer already shows it live.
            }
            let notify = Notify::fetch(state.url.lock().unwrap().clone());
            let wanted = match &alert {
                watch::Alert::Reply { .. } => notify.replies,
                watch::Alert::NewExhibit { .. } => notify.exhibits,
            };
            if !wanted {
                return;
            }
            let (exhibit, title, body) = match alert {
                watch::Alert::Reply { exhibit, exhibit_name, agent, body } => (exhibit, format!("{agent} replied on {exhibit_name}"), body),
                watch::Alert::NewExhibit { exhibit, exhibit_name } => (exhibit, "New exhibit".to_string(), exhibit_name),
            };
            let body: String = if body.chars().count() > 180 { body.chars().take(179).chain(['…']).collect() } else { body };
            let _ = app.notification().builder().title(title).body(body).show();
            *state.pending.lock().unwrap() = Some(exhibit);
            let mut unread = state.unread.lock().unwrap();
            *unread += 1;
            if let Some(w) = app.get_webview_window("main") {
                let _ = w.set_badge_count(if notify.badge { Some(*unread) } else { None });
            }
        }
    }
}

/// Show a shell in the workbench (desktop/web/terminal.ts arteffectShowPane).
fn show_pane(app: &AppHandle, pane: u64) {
    if let Some(w) = app.get_webview_window("main") {
        let _ = w.eval(format!("window.arteffectShowPane?.({pane})"));
    }
}

/// Agents in the workbench's shells (D49): notify while the window is in the background,
/// and keep the tray's list of shells that need the person. Polls the session daemon's
/// agent states; never starts the daemon.
fn watch_agents(app: AppHandle) {
    std::thread::spawn(move || loop {
        std::thread::sleep(std::time::Duration::from_secs(1));
        // No daemon (or it couldn't answer): skip, rather than forget every pane and
        // announce them all again on the next answer.
        let Ok(mut states) = arteffect_session::agent_states() else { continue };
        // Agents in shells on watched SSH hosts (M5), by their page ids, from the hosts' pollers.
        let remote = remote::agent_rows();
        states.extend(remote.iter().map(|(pane, _, _, agent, st)| tty7_core::daemon::control::PaneAgentState { pane_id: *pane, agent: *agent, state: st.clone() }));
        let state = app.state::<State>();
        let (notices, waiting) = {
            let mut t = state.status.lock().unwrap();
            let n = t.update(&states, std::time::Instant::now());
            (n, t.waiting())
        };
        let said: Vec<u64> = state.needs.lock().unwrap().iter().map(|(p, _)| *p).collect();
        if notices.is_empty() && said == waiting {
            continue;
        }
        let mut places = terminal::pane_places();
        places.extend(remote.into_iter().map(|(pane, alias, title, _, _)| (pane, (title, alias))));
        let place = |pane: u64| places.get(&pane).cloned();
        if said != waiting {
            let labels = waiting
                .iter()
                .map(|&p| {
                    let agent = states.iter().find(|s| s.pane_id == p).and_then(|s| s.agent).map(|a| a.display_name()).unwrap_or("Agent");
                    let at = place(p).map(|(title, _)| format!(" · {title}")).unwrap_or_default();
                    (p, format!("● {agent} needs you{at}"))
                })
                .collect();
            *state.needs.lock().unwrap() = labels;
            let _ = refresh_tray(&app);
        }
        if notices.is_empty() {
            continue;
        }
        // The sidebar shows it while the window has focus (tty7 holds back only for the
        // pane being looked at; the app can't tell which pane the person is reading).
        let focused = app.get_webview_window("main").and_then(|w| w.is_focused().ok()).unwrap_or(false);
        if focused || !Notify::fetch(state.url.lock().unwrap().clone()).agents {
            continue;
        }
        for n in notices {
            let (title, body) = status::text(&n, place(n.pane()).map(|(_, repo)| repo).as_deref());
            let body: String = if body.chars().count() > 180 { body.chars().take(179).chain(['…']).collect() } else { body };
            let _ = app.notification().builder().title(title).body(body).show();
            *state.pending_pane.lock().unwrap() = Some(n);
        }
    });
}

/// The online documentation, also linked from Settings > General > About (src/viewer/app.ts DOCS_URL).
const DOCS_URL: &str = "https://arteffect.dev/docs";

fn tray_menu(app: &AppHandle) -> tauri::Result<Menu<Wry>> {
    let state = app.state::<State>();
    let agents = state.agents.lock().unwrap().clone();
    let needs = state.needs.lock().unwrap().clone();
    let menu = Menu::new(app)?;
    menu.append(&MenuItem::with_id(app, "open", "Open arteffect", true, None::<&str>)?)?;
    menu.append(&PredefinedMenuItem::separator(app)?)?;
    // Shells whose agent waits on the person (D49): pick one to answer it.
    if !needs.is_empty() {
        let n = needs.len();
        menu.append(&MenuItem::new(app, format!("{n} shell{} need{} you", if n == 1 { "" } else { "s" }, if n == 1 { "s" } else { "" }), false, None::<&str>)?)?;
        for (pane, label) in needs {
            menu.append(&MenuItem::with_id(app, format!("pane:{pane}"), label, true, None::<&str>)?)?;
        }
        menu.append(&PredefinedMenuItem::separator(app)?)?;
    }
    if agents.is_empty() {
        menu.append(&MenuItem::new(app, "No agents connected", false, None::<&str>)?)?;
    } else {
        let n = agents.len();
        menu.append(&MenuItem::new(app, format!("{n} agent{} connected", if n == 1 { "" } else { "s" }), false, None::<&str>)?)?;
        for a in agents {
            let repo = a.repo.as_deref().and_then(|r| r.rsplit(['/', '\\']).next()).map(|r| format!(" · {r}")).unwrap_or_default();
            let label = format!("● {}{repo}", a.agent);
            // One in a workbench shell opens that shell; others have nothing to open.
            match a.pane {
                Some(pane) => menu.append(&MenuItem::with_id(app, format!("pane:{pane}"), label, true, None::<&str>)?)?,
                None => menu.append(&MenuItem::new(app, label, false, None::<&str>)?)?,
            }
        }
    }
    menu.append(&PredefinedMenuItem::separator(app)?)?;
    menu.append(&MenuItem::with_id(app, "whatsnew", "What's new", true, None::<&str>)?)?;
    menu.append(&MenuItem::with_id(app, "docs", "Documentation", true, None::<&str>)?)?;
    menu.append(&MenuItem::with_id(app, "browser", "Open in browser", true, None::<&str>)?)?;
    let up = update::status(app);
    if up.enabled {
        let (label, enabled) = match (up.state, up.version.as_deref()) {
            ("ready", Some(v)) => (format!("Restart to update to {v}"), true),
            ("downloading", Some(v)) => (format!("Downloading {v}…"), false),
            ("checking", _) => ("Checking for updates…".to_string(), false),
            _ => ("Check for updates".to_string(), true),
        };
        menu.append(&MenuItem::with_id(app, "update", label, enabled, None::<&str>)?)?;
    }
    menu.append(&MenuItem::with_id(app, "quit", "Quit arteffect", true, Some("CmdOrCtrl+Q"))?)?;
    Ok(menu)
}

fn tooltip(app: &AppHandle) -> String {
    match app.state::<State>().needs.lock().unwrap().len() {
        0 => {}
        1 => return "arteffect · a shell needs you".into(),
        n => return format!("arteffect · {n} shells need you"),
    }
    match app.state::<State>().agents.lock().unwrap().len() {
        0 => "arteffect · no agents connected".into(),
        1 => "arteffect · 1 agent connected".into(),
        n => format!("arteffect · {n} agents connected"),
    }
}

fn build_tray(app: &AppHandle) -> tauri::Result<()> {
    let mut builder = TrayIconBuilder::with_id("main")
        .menu(&tray_menu(app)?)
        .tooltip(tooltip(app))
        .on_menu_event(|app, e| match e.id().as_ref() {
            "open" => show(app),
            "browser" => {
                if let Some(url) = app.state::<State>().url.lock().unwrap().clone() {
                    let _ = open::that_detached(url);
                }
            }
            // The online docs (website/), in the default browser.
            "docs" => {
                let _ = open::that_detached(DOCS_URL);
            }
            "update" => {
                let app = app.clone();
                tauri::async_runtime::spawn(async move {
                    if update::status(&app).state == "ready" {
                        update::restart(&app);
                    } else {
                        update::check(&app).await;
                    }
                });
            }
            // The release notes window (desktop/web/terminal.ts openWhatsNew), any time.
            "whatsnew" => {
                show(app);
                if let Some(w) = app.get_webview_window("main") {
                    let _ = w.eval("window.arteffectWhatsNew?.()");
                }
            }
            "quit" => app.exit(0),
            id => {
                if let Some(pane) = id.strip_prefix("pane:").and_then(|p| p.parse().ok()) {
                    show(app);
                    show_pane(app, pane);
                }
            }
        });
    if let Some(icon) = app.default_window_icon() {
        builder = builder.icon(icon.clone());
    }
    let tray = builder.build(app)?;
    *app.state::<State>().tray.lock().unwrap() = Some(tray);
    Ok(())
}

pub(crate) fn refresh_tray(app: &AppHandle) -> tauri::Result<()> {
    let menu = tray_menu(app)?;
    let tip = tooltip(app);
    if let Some(tray) = app.state::<State>().tray.lock().unwrap().as_ref() {
        tray.set_menu(Some(menu))?;
        tray.set_tooltip(Some(tip))?;
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn local_urls() {
        for ok in ["http://127.0.0.1:4400/#/x", "http://127.0.0.1:4401/a/x/latest/", "http://localhost:4400/", "tauri://localhost/index.html", "about:blank"] {
            assert!(is_local(&Url::parse(ok).unwrap()), "{ok}");
        }
        for no in ["https://github.com/chasetherapper/arteffect", "http://127.0.0.1.evil.com/", "file:///etc/passwd"] {
            assert!(!is_local(&Url::parse(no).unwrap()), "{no}");
        }
    }

    #[test]
    fn notify_settings() {
        let all = Notify { replies: true, exhibits: true, badge: true, agents: true };
        assert_eq!(Notify::from_json(&serde_json::Value::Null), all);
        assert_eq!(Notify::from_json(&serde_json::json!({ "notify": { "replies": false } })), Notify { replies: false, ..all });
        assert_eq!(Notify::from_json(&serde_json::json!({ "notify": { "agents": false } })), Notify { agents: false, ..all });
        assert_eq!(Notify::from_json(&serde_json::json!({ "notify": { "badge": "no" } })), all);
    }

    #[test]
    fn exhibit_from_args() {
        let a = |v: &[&str]| exhibit_arg(&v.iter().map(|s| s.to_string()).collect::<Vec<_>>());
        assert_eq!(a(&["app", "my-chart"]), Some("my-chart".into()));
        assert_eq!(a(&["app", "-psn_0_1234"]), None);
        assert_eq!(a(&["app"]), None);
        assert_eq!(a(&["app", "Not An Id"]), None);
    }
}
