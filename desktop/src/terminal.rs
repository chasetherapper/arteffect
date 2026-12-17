//! In-app terminal (M1): the `terminal` window holds tabs and splits of panes, each a
//! pane in the arteffect session daemon (`crates/session`).
//!
//! The page owns the layout (desktop/web/terminal/). Every pane on the page is a *view*,
//! numbered by the page; this side keeps one daemon connection per (window, view).
//! Data path (TTY7-ARCH §2): `term_open` with an `ipc::Channel` attaches to a pane (or
//! spawns one) as its controller and forwards its output over the channel as raw bytes.
//! Keystrokes and resizes come back through `term_input` / `term_resize`. Closing the
//! window detaches every view; the shells keep running, and the page reattaches them
//! next time. `term_close` with `kill` ends a pane's shell (closing a pane on purpose).
//!
//! Channel messages are one tag byte then a payload:
//! `0` output bytes, `1` size echo (`cols:u16 rows:u16` LE), `2` exited
//! (`code:i32` LE), `3` attached (`pane:u64` LE; the page resets before replay),
//! `4` a fresh drawing from the mirror (reset + history + screen; the page shows its end),
//! `5` the link ended without an exit (text: why), `6` another client took the shell over (D97).

use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::sync::mpsc;
use std::sync::Mutex;
use std::time::{Duration, Instant};

use crate::mirror::Mirror;

use tauri::ipc::{Channel, InvokeResponseBody};
use tauri::{AppHandle, Manager};
use tty7_core::client::{DaemonMsg, PaneClient, PaneInput, PaneOutput, ShellSpec, WinSize};
use tty7_core::core::cli_agent::CLIAgent;

/// The one window whose page may drive panes: the main window when it is the workbench
/// (D27, D28, D40), and only the app's own page, never the viewer's http origin.
pub fn check(window: &tauri::WebviewWindow) -> Result<(), String> {
    let own_page = window.url().is_ok_and(|u| u.scheme() == "tauri" || u.host_str() == Some("tauri.localhost"));
    if window.label() == "main" && own_page && window.app_handle().state::<crate::State>().workbench {
        Ok(())
    } else {
        Err("terminal commands are only for the app's terminal page".into())
    }
}

/// Panes this app spawns carry this owner, so a relaunch finds them again.
pub const OWNER: &str = "arteffect-desktop";

/// Coalesce output into one channel message up to this size. Each message is a
/// JS callback plus a fetch, so fewer, larger ones keep `cat` from drowning the IPC.
const MAX_BATCH: usize = 512 * 1024;

enum Cmd {
    Input(Vec<u8>),
    Resize(WinSize),
    Detach,
    Kill,
}

/// Live views: (window label, view number) → the writer thread of its pane.
#[derive(Default)]
pub struct Terms {
    live: Mutex<HashMap<(String, u32), mpsc::Sender<Cmd>>>,
}

/// The window closed: detach its panes, which keep running in the daemon.
pub fn window_gone(app: &AppHandle, label: &str) {
    let terms = app.state::<Terms>();
    let mut live = terms.live.lock().unwrap();
    let gone: Vec<_> = live.keys().filter(|(l, _)| l == label).cloned().collect();
    for key in gone {
        if let Some(tx) = live.remove(&key) {
            let _ = tx.send(Cmd::Detach);
        }
    }
}

fn size(cols: u16, rows: u16) -> WinSize {
    WinSize { cols: cols.max(2), rows: rows.max(1), cell_w: 0, cell_h: 0 }
}

/// Start the daemon if it isn't running.
fn ensure_daemon() -> Result<(), String> {
    let bin = arteffect_session::session_bin().ok_or_else(|| {
        "can't find the arteffect-session binary next to the app; build it with \
         `cargo build -p arteffect-session`, or set ARTEFFECT_SESSION_BIN"
            .to_string()
    })?;
    arteffect_session::ensure_daemon(&bin).map_err(|e| format!("session daemon: {e:#}"))
}

/// The shell picked in Settings > Terminal (settings.json `terminal.shell` and `shellArgs`):
/// the terminal page passes it in with `term_set_shell` when it loads and when it changes, so
/// a change applies to the next shell opened. None: automatic.
static SHELL_SETTING: Mutex<Option<(String, Vec<String>)>> = Mutex::new(None);

/// The shell to start (D21): the one picked in Settings when it names a file, else `$SHELL`
/// when it names one. `$SHELL` is only the shell of whatever launched the app, which isn't
/// always the one people use: a tty7 pane exports its own shell there, but the Dock, or a
/// terminal that starts fish through its own setting (Ghostty's `command`), pass the login
/// shell, often zsh (#237). Hence the setting. None: the daemon's default, the passwd login shell.
fn user_shell() -> Option<ShellSpec> {
    let (program, args) = preferred_shell()?;
    Some(ShellSpec { program, args, args_are_tty7_defaults: false })
}

fn preferred_shell() -> Option<(String, Vec<String>)> {
    let setting = SHELL_SETTING.lock().ok().and_then(|s| s.clone());
    let (shell, missing) = pick_shell(setting, std::env::var("SHELL").ok(), |p| p.is_file());
    if let Some(m) = missing {
        eprintln!("terminal: the shell in Settings, {m}, isn't a file here; starting the automatic one");
    }
    shell
}

/// The setting's program with its args when it names a file, else `env_shell` with none.
/// Also the setting's program when it names no file (to say so).
fn pick_shell(setting: Option<(String, Vec<String>)>, env_shell: Option<String>, exists: impl Fn(&Path) -> bool) -> (Option<(String, Vec<String>)>, Option<String>) {
    let mut missing = None;
    if let Some((program, args)) = setting.filter(|(p, _)| !p.is_empty()) {
        if exists(Path::new(&program)) {
            return (Some((program, args)), None);
        }
        missing = Some(program);
    }
    (env_shell.filter(|s| exists(Path::new(s))).map(|s| (s, vec![])), missing)
}

/// A shell path as typed in Settings: trimmed, with a leading `~/` for the home folder.
fn shell_path(typed: &str, home: Option<&Path>) -> String {
    let t = typed.trim();
    match (t.strip_prefix("~/"), home) {
        (Some(rest), Some(h)) => h.join(rest).to_string_lossy().into_owned(),
        _ => t.to_string(),
    }
}

/// Settings > Terminal's shell (`program` empty for automatic; `args` split on spaces), for the
/// shells opened from now on. Answers with the automatic shell (`$SHELL` when it names a file,
/// else the login shell) for the setting's placeholder, and whether the picked one is missing.
#[tauri::command]
pub fn term_set_shell(window: tauri::WebviewWindow, program: String, args: String) -> Result<serde_json::Value, String> {
    check(&window)?;
    let program = shell_path(&program, home().as_deref());
    let missing = !program.is_empty() && !Path::new(&program).is_file();
    if missing {
        eprintln!("terminal: the shell in Settings, {program}, isn't a file here; starting the automatic one");
    }
    let args: Vec<String> = args.split_whitespace().map(String::from).collect();
    *SHELL_SETTING.lock().map_err(|e| e.to_string())? = (!program.is_empty()).then_some((program, args));
    let auto = std::env::var("SHELL").ok().filter(|s| Path::new(s).is_file()).unwrap_or_else(tty7_core::core::shells::login_shell);
    Ok(serde_json::json!({ "auto": auto, "missing": missing }))
}

/// A shell that runs `line` and then stays open as a login shell: what an external terminal
/// runs for Reconnect and visible wakes (src/reconnect.ts terminalArgv), so PATH, quoting
/// and the shell left afterwards are the same in a pane (D38).
fn command_shell(line: &str) -> ShellSpec {
    let shell = preferred_shell().map(|(program, _)| program).unwrap_or_else(|| "/bin/sh".into());
    let quoted = format!("'{}'", shell.replace('\'', r"'\''"));
    ShellSpec { program: shell, args: vec!["-lc".into(), format!("{line}; exec {quoted} -l")], args_are_tty7_defaults: false }
}

/// Shells: a pane whose foreground program is one of these is at its prompt, or running
/// something the shell started, so there's no agent to look for.
const SHELLS: [&str; 10] = ["fish", "bash", "zsh", "sh", "dash", "ksh", "tcsh", "nu", "elvish", "pwsh"];

/// The coding agent running in a pane, if any: the shallowest process under its shell whose
/// command line names one (tty7's detection). The command line, not the executable's name,
/// because Claude Code's executable is named for its version and many agents run as `node`.
/// With it, every process in the pane, so the viewer can tell which of its agent sessions
/// runs here (D34, D41).
fn agent_in(client: &PaneClient, pane: u64, foreground: &str) -> (Option<CLIAgent>, Vec<u32>) {
    if foreground.is_empty() {
        return (None, Vec::new());
    }
    let Ok(procs) = client.procs(pane) else { return (None, Vec::new()) };
    let mut procs = procs.procs;
    procs.sort_by_key(|p| (!p.foreground, p.depth));
    // A shell in the foreground is at its prompt, unless it is the `-lc` shell a pane
    // started with a command (command_shell: the + menu's agents, Reconnect). That shell
    // has no job control, so the agent it runs stays in its process group and the group
    // leader, the shell, names the pane. Then the agent is a foreground process under it.
    let shell = SHELLS.contains(&foreground);
    if shell && !procs.iter().any(|p| p.foreground && p.depth > 0) {
        return (None, Vec::new());
    }
    let none = HashMap::new();
    let agent = procs.iter().filter(|p| !shell || (p.foreground && p.depth > 0)).find_map(|p| {
        let argv = cmdline(p.pid).unwrap_or_else(|| vec![p.name.clone()]);
        let argv: Vec<String> = argv.iter().map(|a| a.to_ascii_lowercase()).collect();
        CLIAgent::detect_from_argv_with(&argv, &none)
    });
    let mut pids: Vec<u32> = procs.iter().map(|p| p.pid).collect();
    pids.sort_unstable();
    (agent, pids)
}

/// A process's command line: /proc on Linux, sysctl on macOS (there the process name alone
/// is Claude Code's version number, so no agent was found without this).
#[cfg(not(target_os = "macos"))]
fn cmdline(pid: u32) -> Option<Vec<String>> {
    let bytes = std::fs::read(format!("/proc/{pid}/cmdline")).ok()?;
    let argv: Vec<String> = bytes.split(|b| *b == 0).filter(|a| !a.is_empty()).map(|a| String::from_utf8_lossy(a).into_owned()).collect();
    (!argv.is_empty()).then_some(argv)
}

#[cfg(target_os = "macos")]
fn cmdline(pid: u32) -> Option<Vec<String>> {
    let mut mib = [libc::CTL_KERN, libc::KERN_PROCARGS2, i32::try_from(pid).ok()?];
    let mut len = 0usize;
    // SAFETY: a size query (null buffer), then a read into a buffer of that size.
    if unsafe { libc::sysctl(mib.as_mut_ptr(), 3, std::ptr::null_mut(), &mut len, std::ptr::null_mut(), 0) } != 0 {
        return None;
    }
    let mut buf = vec![0u8; len];
    if unsafe { libc::sysctl(mib.as_mut_ptr(), 3, buf.as_mut_ptr().cast(), &mut len, std::ptr::null_mut(), 0) } != 0 {
        return None;
    }
    buf.truncate(len);
    procargs(&buf)
}

/// KERN_PROCARGS2's layout: argc, the executable's path, NUL padding, then argc arguments.
#[cfg(any(target_os = "macos", test))]
fn procargs(buf: &[u8]) -> Option<Vec<String>> {
    let argc = i32::from_ne_bytes(buf.get(..4)?.try_into().ok()?) as usize;
    let rest = &buf[4..];
    let path_end = rest.iter().position(|b| *b == 0)?;
    let args = &rest[path_end..];
    let start = args.iter().position(|b| *b != 0)?;
    let argv: Vec<String> = args[start..].split(|b| *b == 0).take(argc).map(|a| String::from_utf8_lossy(a).into_owned()).collect();
    (!argv.is_empty()).then_some(argv)
}

/// tty7's mark for each agent (third_party/tty7/agent-icons), by file name.
const AGENT_ICONS: [(&str, &str); 19] = [
    ("amp", include_str!("../../third_party/tty7/agent-icons/amp.svg")),
    ("claude", include_str!("../../third_party/tty7/agent-icons/claude.svg")),
    ("codebuddy", include_str!("../../third_party/tty7/agent-icons/codebuddy.svg")),
    ("codex", include_str!("../../third_party/tty7/agent-icons/codex.svg")),
    ("copilot", include_str!("../../third_party/tty7/agent-icons/copilot.svg")),
    ("crush", include_str!("../../third_party/tty7/agent-icons/crush.svg")),
    ("cursor", include_str!("../../third_party/tty7/agent-icons/cursor.svg")),
    ("droid", include_str!("../../third_party/tty7/agent-icons/droid.svg")),
    ("gemini", include_str!("../../third_party/tty7/agent-icons/gemini.svg")),
    ("goose", include_str!("../../third_party/tty7/agent-icons/goose.svg")),
    ("grok", include_str!("../../third_party/tty7/agent-icons/grok.svg")),
    ("kimi", include_str!("../../third_party/tty7/agent-icons/kimi.svg")),
    ("omp", include_str!("../../third_party/tty7/agent-icons/omp.svg")),
    ("opencode", include_str!("../../third_party/tty7/agent-icons/opencode.svg")),
    ("pi", include_str!("../../third_party/tty7/agent-icons/pi.svg")),
    ("qodercli", include_str!("../../third_party/tty7/agent-icons/qodercli.svg")),
    ("qoderclicn", include_str!("../../third_party/tty7/agent-icons/qoderclicn.svg")),
    ("qwen", include_str!("../../third_party/tty7/agent-icons/qwen.svg")),
    ("traecli", include_str!("../../third_party/tty7/agent-icons/traecli.svg")),
];

/// What the sidebar draws for an agent: its mark (None for one tty7 has no mark for) in
/// `fg` on a badge of its colour `bg`, as tty7 draws its tabs.
fn agent_json(a: CLIAgent) -> serde_json::Value {
    let file = a.icon_path().rsplit('/').next().unwrap_or("").trim_end_matches(".svg");
    let icon = a.icon_path().starts_with("icons/agents/").then(|| AGENT_ICONS.iter().find(|(n, _)| *n == file).map(|(_, s)| *s)).flatten();
    serde_json::json!({
        "slug": a.slug(),
        "name": a.display_name(),
        "bg": format!("#{:06x}", a.accent_rgb()),
        "fg": format!("#{:06x}", a.icon_rgb()),
        "icon": icon,
    })
}

/// An agent's state for the sidebar: idle, working, waiting (on the person: a permission or
/// a question) or done (a turn finished); since when; what it said, shortened; and how many
/// turns it has finished, so the page can tell a finish it hasn't shown yet.
fn status_json(s: &tty7_core::core::cli_agent::AgentSessionState) -> serde_json::Value {
    let message = s.message.as_deref().map(|m| m.chars().take(200).collect::<String>());
    serde_json::json!({
        "state": s.status,
        "since": s.since_ms,
        "message": message,
        "turns": s.turns,
    })
}

/// Each of the app's live panes by id: its title, and where it is for a notification (its
/// repo's name, else its folder's), D49. Empty when the daemon can't say.
pub fn pane_places() -> HashMap<u64, (String, String)> {
    let Ok(panes) = PaneClient::local().list() else { return HashMap::new() };
    panes
        .into_iter()
        .filter(|p| p.alive && p.owner.as_deref() == Some(OWNER))
        .map(|p| {
            let at = p.cwd.as_deref().map(|d| repo_of(d).unwrap_or_else(|| d.to_path_buf()));
            let name = at.and_then(|d| d.file_name().map(|n| n.to_string_lossy().into_owned())).unwrap_or_default();
            (p.pane_id, (p.osc_title.filter(|t| !t.is_empty()).unwrap_or(p.title), name))
        })
        .collect()
}

/// The git repo `dir` is in: the nearest folder up from it with a `.git` (a folder, or a
/// file in a worktree). The sidebar groups shells under it, beside its exhibits (D31).
pub fn repo_of(dir: &std::path::Path) -> Option<PathBuf> {
    let dir = std::fs::canonicalize(dir).ok()?;
    dir.ancestors().find(|d| d.join(".git").exists()).map(PathBuf::from)
}

/// Attach to `pane` if given, else spawn a shell in `cwd` (a new shell from a repo's + in
/// the sidebar), or in `cwd_of`'s directory (a split opens where the focused pane is), else
/// in HOME. With `command`, the new shell runs that line first (command_shell).
fn connect(pane: Option<u64>, cwd: Option<PathBuf>, cwd_of: Option<u64>, command: Option<String>, host: Option<String>, at: WinSize) -> Result<(PaneInput, PaneOutput, bool, Option<String>), String> {
    ensure_daemon()?;
    // A remote shell (M5): one on a host, or a new one beside a remote pane (a split or a
    // new tab from it opens on the same machine, in its folder, as in tty7).
    let remote_of = |id: u64| crate::remote::split(id).and_then(|(slot, p)| Some((crate::remote::alias_of(slot)?, p)));
    if let Some(id) = pane.filter(|id| crate::remote::split(*id).is_some()) {
        let (alias, p) = remote_of(id).ok_or_else(|| format!("pane {id}: its host is not in ~/.ssh/config any more"))?;
        let client = crate::remote::client(&alias)?;
        let s = arteffect_session::attach(&client, p, at).map_err(|e| format!("attach pane {p} on {alias}: {e}"))?;
        let (i, o) = s.split();
        return Ok((i, o, true, Some(alias)));
    }
    let beside = if host.is_none() && cwd.is_none() { cwd_of.and_then(remote_of) } else { None };
    if let Some(alias) = host.or_else(|| beside.as_ref().map(|(a, _)| a.clone())) {
        let client = crate::remote::client(&alias)?;
        let cwd = cwd.filter(|d| d.is_absolute()).or_else(|| beside.and_then(|(a, p)| crate::remote::cached_pane(&a, p)?.cwd));
        // The remote's own login shell (its $SHELL is unknown here); a command runs first in sh.
        let shell = command.as_deref().map(|line| ShellSpec { program: "/bin/sh".into(), args: vec!["-lc".into(), format!("{line}; exec \"${{SHELL:-/bin/sh}}\" -l")], args_are_tty7_defaults: false });
        let s = client.spawn(cwd, at, shell, Some(OWNER.into()), None).map_err(|e| format!("spawn on {alias}: {e}"))?;
        let (i, o) = s.split();
        return Ok((i, o, false, Some(alias)));
    }
    let cwd_of = cwd_of.filter(|id| crate::remote::split(*id).is_none());
    let client = PaneClient::local();
    if let Some(id) = pane {
        // Resizes too (the daemon keeps the old size otherwise, D23); the Size echo
        // makes the mirror redraw at the page's grid.
        let s = arteffect_session::attach(&client, id, at).map_err(|e| format!("attach pane {id}: {e}"))?;
        let (i, o) = s.split();
        return Ok((i, o, true, None));
    }
    let cwd = cwd
        .filter(|d| d.is_dir())
        .or_else(|| cwd_of.and_then(|id| client.list().ok()?.into_iter().find(|p| p.pane_id == id)?.cwd).filter(|d| d.is_dir()))
        .or_else(|| std::env::var_os("HOME").map(PathBuf::from));
    let shell = match command.as_deref() {
        Some(line) => Some(command_shell(line)),
        None => user_shell(),
    };
    let s = client.spawn(cwd, at, shell, Some(OWNER.into()), None).map_err(|e| format!("spawn: {e}"))?;
    let (i, o) = s.split();
    Ok((i, o, false, None))
}

/// The session dir, and the live panes this app owns in it, for the page to restore:
/// those in its saved layout, and any others (they become tabs, so no shell is left
/// unreachable). The page keys its saved layout by the dir: pane ids are per daemon.
#[tauri::command]
pub async fn term_panes(window: tauri::WebviewWindow) -> Result<serde_json::Value, String> {
    check(&window)?;
    tauri::async_runtime::spawn_blocking(|| {
        ensure_daemon()?;
        let client = PaneClient::local();
        let panes = client.list().map_err(|e| format!("list panes: {e}"))?;
        // What each pane's agent is doing, as its hooks report it (D44); none from a daemon
        // that can't say.
        let states: HashMap<u64, serde_json::Value> = arteffect_session::agent_states()
            .unwrap_or_default()
            .into_iter()
            .map(|s| (s.pane_id, status_json(&s.state)))
            .collect();
        let panes: Vec<_> = panes
            .into_iter()
            .filter(|p| p.alive && p.owner.as_deref() == Some(OWNER))
            .map(|p| {
                let repo = p.cwd.as_deref().and_then(repo_of);
                let (agent, pids) = agent_in(&client, p.pane_id, &p.title);
                let agent = agent.map(agent_json);
                serde_json::json!({
                    "pane": p.pane_id,
                    "title": p.osc_title.filter(|t| !t.is_empty()).unwrap_or(p.title),
                    "cwd": p.cwd,
                    "repo": repo,
                    "agent": agent,
                    "pids": pids,
                    "status": states.get(&p.pane_id),
                })
            })
            .collect();
        // Shells on the hosts the page watches (M5), from their pollers.
        let mut panes = panes;
        panes.extend(crate::remote::panes_json(agent_json, status_json));
        Ok(serde_json::json!({ "dir": arteffect_session::dir(), "panes": panes, "hosts": crate::remote::hosts_json() }))
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
#[allow(clippy::too_many_arguments)]
pub async fn term_open(
    app: AppHandle,
    window: tauri::WebviewWindow,
    view: u32,
    pane: Option<u64>,
    cwd: Option<String>,
    cwd_of: Option<u64>,
    command: Option<String>,
    host: Option<String>,
    cols: u16,
    rows: u16,
    on_event: Channel<InvokeResponseBody>,
) -> Result<serde_json::Value, String> {
    check(&window)?;
    let label = window.label().to_string();
    let at = size(cols, rows);
    let (input, output, reattached, host) =
        tauri::async_runtime::spawn_blocking(move || connect(pane, cwd.map(PathBuf::from), cwd_of, command.filter(|c| !c.trim().is_empty()), host.filter(|h| !h.is_empty()), at))
            .await
            .map_err(|e| e.to_string())??;
    // The page's id for it: a remote pane's carries its host (remote.rs page_id).
    let pane = match &host {
        Some(alias) => {
            let _ = crate::remote::connect(alias);
            crate::remote::page_id(alias, input.pane_id())
        }
        None => input.pane_id(),
    };

    let mut hello = vec![3u8];
    hello.extend_from_slice(&pane.to_le_bytes());
    let _ = on_event.send(InvokeResponseBody::Raw(hello));

    // Writer: keystrokes and resizes, in order, off the main thread.
    let (tx, rx) = mpsc::channel::<Cmd>();
    // Set when this side lets go on purpose, so the reader doesn't call it a takeover.
    let leaving = std::sync::Arc::new(std::sync::atomic::AtomicBool::new(false));
    let on_host = (host.clone(), input.pane_id());
    std::thread::Builder::new()
        .name(format!("term-in-{pane}"))
        .spawn({
            let leaving = leaving.clone();
            move || {
            let mut input = input;
            for cmd in rx {
                let r = match cmd {
                    Cmd::Input(b) => input.input(&b),
                    Cmd::Resize(s) => input.resize(s),
                    Cmd::Detach => {
                        leaving.store(true, std::sync::atomic::Ordering::SeqCst);
                        break;
                    }
                    Cmd::Kill => {
                        leaving.store(true, std::sync::atomic::Ordering::SeqCst);
                        let _ = input.kill();
                        return;
                    }
                };
                if r.is_err() {
                    break;
                }
            }
            leaving.store(true, std::sync::atomic::Ordering::SeqCst);
            let _ = input.detach();
        }})
        .map_err(|e| e.to_string())?;

    // Reader → batcher → channel. The batcher drains whatever the reader queued
    // since its last send, so a flood becomes few big messages and a keystroke
    // echo goes out alone, at once.
    let (otx, orx) = mpsc::channel::<DaemonMsg>();
    std::thread::Builder::new()
        .name(format!("term-out-{pane}"))
        .spawn(move || {
            let mut output = output;
            loop {
                match output.recv() {
                    // Another client attached to this shell (another window of this app, or
                    // another computer on the same daemon): it has it now (D97).
                    Ok(DaemonMsg::Error(e)) if e == tty7_core::daemon::protocol::TAKEN_OVER => {
                        if !leaving.load(std::sync::atomic::Ordering::SeqCst) {
                            let _ = otx.send(DaemonMsg::Error(TAKEN_OVER_MARK.into()));
                        }
                        break;
                    }
                    Ok(msg) => {
                        if otx.send(msg).is_err() {
                            break;
                        }
                    }
                    // The connection ended without the pane exiting: a remote link that
                    // dropped, or the daemon gone. The page reconnects a remote one (D60).
                    // A daemon from before D97 sends no notice when another client takes the
                    // shell over; then the shell still being there says so.
                    Err(e) => {
                        if leaving.load(std::sync::atomic::Ordering::SeqCst) {
                            break;
                        }
                        let msg = if still_there(&on_host) { TAKEN_OVER_MARK.to_string() } else { format!("{LINK_LOST}{e}") };
                        let _ = otx.send(DaemonMsg::Error(msg));
                        break;
                    }
                }
            }
        })
        .map_err(|e| e.to_string())?;
    std::thread::Builder::new()
        .name(format!("term-ch-{pane}"))
        .spawn({
            let replies = tx.clone();
            move || forward(orx, on_event, at, replies)
        })
        .map_err(|e| e.to_string())?;

    if let Some(old) = app.state::<Terms>().live.lock().unwrap().insert((label, view), tx) {
        let _ = old.send(Cmd::Detach); // The page reloaded: drop its old attachment.
    }
    Ok(serde_json::json!({ "pane": pane, "reattached": reattached, "host": host }))
}

/// Marks the reader's own "connection ended" note in the stream, apart from the daemon's errors.
const LINK_LOST: &str = "\u{1}link-lost:";
/// Marks "another client took this shell over" (D97).
const TAKEN_OVER_MARK: &str = "\u{1}taken-over";

/// After a pane's connection ended with no word why: does its daemon still answer, with the
/// pane alive? Then someone else attached (a daemon from before D97 doesn't say so). A remote
/// host gets 3 s to answer, so a dropped link still reads as one, promptly.
fn still_there((host, pane): &(Option<String>, u64)) -> bool {
    let (host, pane) = (host.clone(), *pane);
    let (tx, rx) = mpsc::channel();
    let _ = std::thread::Builder::new().name("term-still".into()).spawn(move || {
        let client = match &host {
            Some(alias) => match crate::remote::client(alias) {
                Ok(c) => c,
                Err(_) => return,
            },
            None => PaneClient::local(),
        };
        let alive = client.list().map(|l| l.iter().any(|p| p.pane_id == pane && p.alive)).unwrap_or(false);
        let _ = tx.send(alive);
    });
    rx.recv_timeout(Duration::from_secs(3)).unwrap_or(false)
}

/// Drop a view: detach (the shell lives on), or with `kill`, end the pane's shell.
#[tauri::command]
pub fn term_close(app: AppHandle, window: tauri::WebviewWindow, view: u32, kill: bool) -> Result<(), String> {
    check(&window)?;
    let tx = app.state::<Terms>().live.lock().unwrap().remove(&(window.label().to_string(), view));
    if let Some(tx) = tx {
        let _ = tx.send(if kill { Cmd::Kill } else { Cmd::Detach });
    }
    Ok(())
}

/// End the shell in `pane`, on screen or not (the sidebar's "End shell"). Only one of ours:
/// the daemon's other panes are left alone.
#[tauri::command]
pub async fn term_kill(window: tauri::WebviewWindow, pane: u64) -> Result<(), String> {
    check(&window)?;
    tauri::async_runtime::spawn_blocking(move || {
        if let Some((slot, p)) = crate::remote::split(pane) {
            let alias = crate::remote::alias_of(slot).ok_or("its host is not in ~/.ssh/config")?;
            if crate::remote::cached_pane(&alias, p).is_none() {
                return Err(format!("pane {p} on {alias} isn't one of this app's shells"));
            }
            return crate::remote::client(&alias)?.kill(p).map_err(|e| format!("end pane {p} on {alias}: {e}"));
        }
        let client = PaneClient::local();
        let ours = client.list().map_err(|e| format!("list panes: {e}"))?.into_iter().any(|p| p.pane_id == pane && p.owner.as_deref() == Some(OWNER));
        if !ours {
            return Err(format!("pane {pane} isn't one of this app's shells"));
        }
        client.kill(pane).map_err(|e| format!("end pane {pane}: {e}"))
    })
    .await
    .map_err(|e| e.to_string())?
}

/// Start a shell running `command` without showing it: a wake from a new comment while the
/// person works on something else (D42). It shows in the sidebar like any other shell, and
/// takes the window's size when it's first shown. The pane's id.
#[tauri::command]
pub async fn term_spawn(window: tauri::WebviewWindow, cwd: Option<String>, command: String, host: Option<String>, cols: u16, rows: u16) -> Result<u64, String> {
    check(&window)?;
    if command.trim().is_empty() {
        return Err("no command".into());
    }
    tauri::async_runtime::spawn_blocking(move || {
        // On an SSH host (its viewer's comment agent shell, D99): the page's id, with the host's slot.
        let host = host.filter(|h| !h.is_empty());
        let (input, _output, _, host) = connect(None, cwd.map(PathBuf::from), None, Some(command), host, size(cols, rows))?;
        let pane = input.pane_id();
        input.detach().map_err(|e| format!("detach pane {pane}: {e}"))?;
        if let Some(alias) = &host {
            let _ = crate::remote::connect(alias);
        }
        Ok(host.map_or(pane, |alias| crate::remote::page_id(&alias, pane)))
    })
    .await
    .map_err(|e| e.to_string())?
}

/// The folder of `pane`, if it's one of ours (links and paths in it resolve against it).
fn cwd_of_ours(client: &PaneClient, pane: u64) -> Result<Option<PathBuf>, String> {
    let p = client.list().map_err(|e| format!("list panes: {e}"))?.into_iter().find(|p| p.pane_id == pane && p.owner.as_deref() == Some(OWNER));
    p.map(|p| p.cwd).ok_or_else(|| format!("pane {pane} isn't one of this app's shells"))
}

/// A path as printed in a terminal (`src/x.rs:12:5`, `~/notes.md`, `file:///tmp/a%20b`),
/// resolved against `cwd`, if it names something that exists. A trailing `:line[:col]` and
/// closing punctuation are dropped.
fn resolve_path(raw: &str, cwd: Option<&std::path::Path>, home: Option<&std::path::Path>) -> Option<PathBuf> {
    if raw.starts_with("file:") {
        return tauri::Url::parse(raw).ok()?.to_file_path().ok().filter(|p| p.exists());
    }
    let mut s = raw.trim_end_matches(['.', ',', ';', ':', ')', ']', '\'', '"']);
    // :12 or :12:5 after the name.
    for _ in 0..2 {
        if let Some((head, tail)) = s.rsplit_once(':') {
            if !tail.is_empty() && tail.bytes().all(|b| b.is_ascii_digit()) {
                s = head;
            }
        }
    }
    if s.is_empty() {
        return None;
    }
    let path = if s == "~" {
        home?.to_path_buf()
    } else if let Some(rest) = s.strip_prefix("~/") {
        home?.join(rest)
    } else if s.starts_with('/') {
        PathBuf::from(s)
    } else {
        cwd?.join(s)
    };
    path.exists().then_some(path)
}

fn home() -> Option<PathBuf> {
    std::env::var_os("HOME").filter(|h| !h.is_empty()).map(PathBuf::from)
}

/// Which of `paths`, printed in `pane`, name something that exists: the page underlines
/// only those on hover. Each comes back resolved, or null.
#[tauri::command]
pub async fn term_links(window: tauri::WebviewWindow, pane: u64, paths: Vec<String>) -> Result<Vec<Option<PathBuf>>, String> {
    check(&window)?;
    tauri::async_runtime::spawn_blocking(move || {
        // A remote shell's paths are on its host: none of them opens here (yet).
        if crate::remote::split(pane).is_some() {
            return Ok(vec![None; paths.len().min(200)]);
        }
        let cwd = cwd_of_ours(&PaneClient::local(), pane)?;
        let home = home();
        Ok(paths.iter().take(200).map(|p| resolve_path(p, cwd.as_deref(), home.as_deref())).collect())
    })
    .await
    .map_err(|e| e.to_string())?
}

/// Open a link Ctrl+clicked in `pane` with the default app: a web or mail address, or a
/// path that exists (resolved as `term_links` does). Anything else is refused.
#[tauri::command]
pub async fn term_open_link(window: tauri::WebviewWindow, pane: u64, target: String) -> Result<(), String> {
    check(&window)?;
    tauri::async_runtime::spawn_blocking(move || {
        if let Ok(url) = tauri::Url::parse(&target) {
            if matches!(url.scheme(), "http" | "https" | "mailto") {
                return open::that_detached(url.as_str()).map_err(|e| format!("open {url}: {e}"));
            }
        }
        if crate::remote::split(pane).is_some() {
            return Err(format!("{target} is on another machine"));
        }
        let cwd = cwd_of_ours(&PaneClient::local(), pane)?;
        let path = resolve_path(&target, cwd.as_deref(), home().as_deref()).ok_or_else(|| format!("no such file: {target}"))?;
        open::that_detached(&path).map_err(|e| format!("open {}: {e}", path.display()))
    })
    .await
    .map_err(|e| e.to_string())?
}

/// Put a terminal selection on the primary selection (Linux: middle-click pastes it in any
/// app, D35). Elsewhere there's no such thing and this does nothing.
#[tauri::command]
pub fn term_primary_set(app: AppHandle, window: tauri::WebviewWindow, text: String) -> Result<(), String> {
    check(&window)?;
    #[cfg(target_os = "linux")]
    app.run_on_main_thread(move || gtk::Clipboard::get(&gtk::gdk::SELECTION_PRIMARY).set_text(&text)).map_err(|e| e.to_string())?;
    #[cfg(not(target_os = "linux"))]
    let _ = (app, text);
    Ok(())
}

/// The primary selection's text, for a middle-click paste (Linux; empty elsewhere).
#[tauri::command]
pub async fn term_primary_get(app: AppHandle, window: tauri::WebviewWindow) -> Result<String, String> {
    check(&window)?;
    #[cfg(target_os = "linux")]
    {
        let (tx, rx) = mpsc::channel();
        app.run_on_main_thread(move || {
            gtk::Clipboard::get(&gtk::gdk::SELECTION_PRIMARY).request_text(move |_, t| {
                let _ = tx.send(t.map(String::from).unwrap_or_default());
            })
        })
        .map_err(|e| e.to_string())?;
        tauri::async_runtime::spawn_blocking(move || rx.recv_timeout(Duration::from_secs(2)).unwrap_or_default()).await.map_err(|e| e.to_string())
    }
    #[cfg(not(target_os = "linux"))]
    {
        let _ = app;
        Ok(String::new())
    }
}

/// The last pane closed: close the window (the page has no window permissions).
#[tauri::command]
pub fn term_close_window(window: tauri::WebviewWindow) -> Result<(), String> {
    check(&window)?;
    window.close().map_err(|e| e.to_string())
}

/// How long the attach replay may stay quiet before it counts as finished.
const REPLAY_SETTLE: Duration = Duration::from_millis(60);
/// How long output must pause before an owed redraw goes out…
const DRAW_SETTLE: Duration = Duration::from_millis(30);
/// …and the longest a redraw waits for that pause.
const DRAW_LIMIT: Duration = Duration::from_millis(250);

/// Pane messages → channel, with the Term mirror in the middle (TTY7-ARCH §2).
///
/// xterm.js can't replay the daemon's ring faithfully (each segment was recorded at the
/// size the pane had then), and it reflows differently from alacritty on resize. So
/// every byte also goes through an alacritty `Term`, and the page gets a fresh drawing
/// of it instead of the raw bytes at three moments: when the attach replay is over,
/// after a size change, and when a full-screen program gives the main screen back.
/// Between those, output passes straight through, coalesced into big messages.
///
/// Output held back from the page can't be answered by xterm.js, so the mirror answers
/// its queries (device attributes, cursor position) through `replies` instead. Without
/// that, fish, which waits for `CSI c` at every prompt, stops reading keys after a resize.
/// Replayed history is not answered: those queries are old.
fn forward(orx: mpsc::Receiver<DaemonMsg>, ch: Channel<InvokeResponseBody>, at: WinSize, replies: mpsc::Sender<Cmd>) {
    let mut mirror = Mirror::new(at.cols, at.rows);
    let mut replaying = true;
    // A redraw is owed since this moment; live output is held back (the mirror has it).
    let mut stale: Option<Instant> = Some(Instant::now());
    let mut batch: Vec<u8> = Vec::with_capacity(64 * 1024);
    let send = |m: Vec<u8>| ch.send(InvokeResponseBody::Raw(m)).is_ok();
    let flush = |batch: &mut Vec<u8>| -> bool {
        if batch.len() <= 1 {
            return true;
        }
        send(std::mem::replace(batch, Vec::with_capacity(64 * 1024)))
    };
    let draw = |mirror: &Mirror| -> bool {
        let mut m = vec![4u8];
        m.extend_from_slice(&mirror.draw());
        send(m)
    };
    loop {
        let first = if replaying || stale.is_some() {
            match orx.recv_timeout(if replaying { REPLAY_SETTLE } else { DRAW_SETTLE }) {
                Ok(m) => Some(m),
                Err(mpsc::RecvTimeoutError::Timeout) => None,
                Err(mpsc::RecvTimeoutError::Disconnected) => return,
            }
        } else {
            match orx.recv() {
                Ok(m) => Some(m),
                Err(_) => return,
            }
        };
        let Some(first) = first else {
            // Quiet: the replay is over, and an owed drawing can go out.
            replaying = false;
            if stale.take().is_some() && !draw(&mirror) {
                return;
            }
            continue;
        };
        let mut next = Some(first);
        while let Some(msg) = next.take() {
            match msg {
                DaemonMsg::Size(s) => {
                    mirror.resize(s.cols, s.rows);
                    stale.get_or_insert_with(Instant::now);
                    if !flush(&mut batch) {
                        return;
                    }
                    let mut m = vec![1u8];
                    m.extend_from_slice(&s.cols.to_le_bytes());
                    m.extend_from_slice(&s.rows.to_le_bytes());
                    send(m);
                }
                DaemonMsg::Snapshot(b) => {
                    mirror.feed(&b);
                    mirror.take_replies();
                    stale.get_or_insert_with(Instant::now);
                }
                DaemonMsg::Output(b) => {
                    replaying = false;
                    if mirror.feed(&b) {
                        stale.get_or_insert_with(Instant::now);
                    }
                    let answers = mirror.take_replies();
                    if stale.is_some() && !answers.is_empty() && replies.send(Cmd::Input(answers)).is_err() {
                        return;
                    }
                    match stale {
                        Some(since) if since.elapsed() >= DRAW_LIMIT => {
                            stale = None;
                            batch.clear();
                            if !draw(&mirror) {
                                return;
                            }
                        }
                        Some(_) => {}
                        None => {
                            if batch.is_empty() {
                                batch.push(0);
                            }
                            batch.extend_from_slice(&b);
                        }
                    }
                }
                DaemonMsg::Error(e) if e == TAKEN_OVER_MARK => {
                    if !flush(&mut batch) {
                        return;
                    }
                    send(vec![6u8]);
                    return;
                }
                DaemonMsg::Error(e) if e.starts_with(LINK_LOST) => {
                    if !flush(&mut batch) {
                        return;
                    }
                    let mut m = vec![5u8];
                    m.extend_from_slice(e[LINK_LOST.len()..].as_bytes());
                    send(m);
                    return;
                }
                DaemonMsg::Exited { code } => {
                    if !flush(&mut batch) {
                        return;
                    }
                    if stale.take().is_some() && !draw(&mirror) {
                        return;
                    }
                    let mut m = vec![2u8];
                    m.extend_from_slice(&code.unwrap_or(-1).to_le_bytes());
                    send(m);
                }
                _ => {}
            }
            if batch.len() < MAX_BATCH {
                next = orx.try_recv().ok();
            }
        }
        if !flush(&mut batch) {
            return;
        }
    }
}

/// The hosts in ~/.ssh/config, for the + menu's "Shell on…" (M5), and the watched ones' state.
#[tauri::command]
pub async fn term_hosts(window: tauri::WebviewWindow) -> Result<serde_json::Value, String> {
    check(&window)?;
    tauri::async_runtime::spawn_blocking(|| serde_json::json!({ "config": crate::remote::config_hosts_json(), "hosts": crate::remote::hosts_json() }))
        .await
        .map_err(|e| e.to_string())
}

/// Watch a host: connect (installing our server there once the page says so) and list its
/// shells; or, already watched, try again now.
#[tauri::command]
pub async fn term_host_connect(window: tauri::WebviewWindow, alias: String) -> Result<(), String> {
    check(&window)?;
    tauri::async_runtime::spawn_blocking(move || {
        ensure_daemon()?;
        crate::remote::connect(&alias)
    })
    .await
    .map_err(|e| e.to_string())?
}

/// Stop watching a host; its shells keep running there.
#[tauri::command]
pub fn term_host_forget(window: tauri::WebviewWindow, alias: String) -> Result<(), String> {
    check(&window)?;
    crate::remote::forget(&alias);
    Ok(())
}

/// Replace the server on a host with the build this app would install now, and restart it
/// (D69): the page asked first, naming the shells that end.
#[tauri::command]
pub async fn term_host_update(window: tauri::WebviewWindow, alias: String) -> Result<(), String> {
    check(&window)?;
    tauri::async_runtime::spawn_blocking(move || crate::remote::update(&alias)).await.map_err(|e| e.to_string())?
}

/// arteffect itself on a host, for remote exhibits (D83-D86): what an install would put there,
/// for the dialog (packs this app's arteffect and probes the host's Node installs).
#[tauri::command]
pub async fn term_arteffect_plan(window: tauri::WebviewWindow, alias: String) -> Result<serde_json::Value, String> {
    check(&window)?;
    tauri::async_runtime::spawn_blocking(move || crate::remote::arteffect_plan(&alias)).await.map_err(|e| e.to_string())?
}

/// Install what the dialog showed, with the Node the person picked (and `arteffect setup` if they ticked it).
#[tauri::command]
pub async fn term_arteffect_install(window: tauri::WebviewWindow, alias: String, node: String, setup: bool) -> Result<serde_json::Value, String> {
    check(&window)?;
    tauri::async_runtime::spawn_blocking(move || crate::remote::install_arteffect(&alias, &node, setup)).await.map_err(|e| e.to_string())?
}

/// The person's answer to "install arteffect's server on this host?" (D59).
#[tauri::command]
pub fn term_install_answer(window: tauri::WebviewWindow, id: u64, approve: bool) -> Result<(), String> {
    check(&window)?;
    crate::remote::answer(id, approve);
    Ok(())
}

/// The person's answer to "trust this SSH host's key?": `accept` trusts it and adds it to
/// ~/.ssh/known_hosts; false (or a changed key's notice being closed) connects nothing.
#[tauri::command]
pub fn term_host_key_answer(window: tauri::WebviewWindow, id: u64, accept: bool) -> Result<(), String> {
    check(&window)?;
    crate::remote::host_key_answer(id, accept);
    Ok(())
}

fn send(app: &AppHandle, window: &tauri::WebviewWindow, view: u32, cmd: Cmd) -> Result<(), String> {
    check(window)?;
    let live = app.state::<Terms>();
    let live = live.live.lock().unwrap();
    let tx = live.get(&(window.label().to_string(), view)).ok_or("no pane attached")?;
    tx.send(cmd).map_err(|_| "pane connection closed".to_string())
}

// Sync commands run in the order the page sends them, which keeps typing in order.
#[tauri::command]
pub fn term_input(app: AppHandle, window: tauri::WebviewWindow, view: u32, data: String) -> Result<(), String> {
    send(&app, &window, view, Cmd::Input(data.into_bytes()))
}

/// xterm's `onBinary` (some mouse reports): one byte per char code.
#[tauri::command]
pub fn term_input_bytes(app: AppHandle, window: tauri::WebviewWindow, view: u32, bytes: Vec<u8>) -> Result<(), String> {
    send(&app, &window, view, Cmd::Input(bytes))
}

#[tauri::command]
pub fn term_resize(app: AppHandle, window: tauri::WebviewWindow, view: u32, cols: u16, rows: u16) -> Result<(), String> {
    send(&app, &window, view, Cmd::Resize(size(cols, rows)))
}

/// The paths of the files being dropped on the page, from the drag pasteboard: the page's
/// File objects carry none (macOS, where the page takes drops; see main.rs). Empty for a
/// drag of promised files, which have no path until written.
#[tauri::command]
pub fn term_drop_paths(window: tauri::WebviewWindow) -> Result<Vec<String>, String> {
    check(&window)?;
    Ok(drag_paths())
}

#[cfg(target_os = "macos")]
fn drag_paths() -> Vec<String> {
    use objc2::ClassType;
    use objc2_app_kit::{NSPasteboard, NSPasteboardNameDrag};
    use objc2_foundation::{NSArray, NSURL};
    // SAFETY: plain AppKit calls; the drag pasteboard holds the current (or last) drag.
    unsafe {
        let pb = NSPasteboard::pasteboardWithName(NSPasteboardNameDrag);
        let classes = NSArray::from_slice(&[NSURL::class()]);
        let Some(items) = pb.readObjectsForClasses_options(&classes, None) else { return Vec::new() };
        items
            .iter()
            .filter_map(|i| i.downcast_ref::<NSURL>().filter(|u| u.isFileURL()).and_then(|u| u.filePathURL()).and_then(|u| u.path()))
            .map(|p| p.to_string())
            .filter(|p| Path::new(p).exists())
            .collect()
    }
}

#[cfg(not(target_os = "macos"))]
fn drag_paths() -> Vec<String> {
    Vec::new()
}

/// A dropped file with no path (a screenshot's thumbnail promises its file; WebKit hands the
/// page its bytes): save it under the temp dir, by its name (percent-encoded in the `name`
/// header), and return the path, for an agent to read the image from.
#[tauri::command]
pub fn term_drop_save(window: tauri::WebviewWindow, request: tauri::ipc::Request<'_>) -> Result<String, String> {
    check(&window)?;
    let tauri::ipc::InvokeBody::Raw(bytes) = request.body() else { return Err("expected the file's bytes".into()) };
    let name = request.headers().get("name").and_then(|v| v.to_str().ok()).map(percent_decode).unwrap_or_default();
    let name = Path::new(&name).file_name().and_then(|n| n.to_str()).filter(|n| !n.is_empty()).unwrap_or("dropped").to_string();
    let stamp = std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map_or(0, |d| d.as_nanos());
    let dir = std::env::temp_dir().join("arteffect-drops").join(stamp.to_string());
    std::fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    let path = dir.join(name);
    std::fs::write(&path, bytes).map_err(|e| e.to_string())?;
    Ok(path.to_string_lossy().into_owned())
}

/// encodeURIComponent, undone.
fn percent_decode(s: &str) -> String {
    let b = s.as_bytes();
    let mut out = Vec::with_capacity(b.len());
    let mut i = 0;
    while i < b.len() {
        let hex = |c: u8| (c as char).to_digit(16);
        if b[i] == b'%' && i + 2 < b.len() {
            if let (Some(h), Some(l)) = (hex(b[i + 1]), hex(b[i + 2])) {
                out.push((h * 16 + l) as u8);
                i += 3;
                continue;
            }
        }
        out.push(b[i]);
        i += 1;
    }
    String::from_utf8_lossy(&out).into_owned()
}

/// Ctrl+Shift+F12 on the page: save its state (scroll positions, scrollbars, recent
/// events per pane) as `diagnostics-<unix time>.json` in the session dir; returns the path.
#[tauri::command]
pub fn term_diagnose(window: tauri::WebviewWindow, report: serde_json::Value) -> Result<String, String> {
    check(&window)?;
    let dir = arteffect_session::dir().ok_or("no session dir")?;
    let secs = std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map_or(0, |d| d.as_secs());
    let path = dir.join(format!("diagnostics-{secs}.json"));
    std::fs::write(&path, serde_json::to_string_pretty(&report).unwrap_or_default()).map_err(|e| e.to_string())?;
    Ok(path.display().to_string())
}

/// Bench mode for the spike's measurements (TTY7-ARCH §10): with
/// `ARTEFFECT_TERM_BENCH=<file>` the page times keystroke round trips and `cat <file>`
/// (`ARTEFFECT_TERM_BENCH_ROUNDS`, default 3), then reports here.
#[tauri::command]
pub fn term_bench_config(window: tauri::WebviewWindow) -> Result<Option<serde_json::Value>, String> {
    check(&window)?;
    let Some(file) = std::env::var_os("ARTEFFECT_TERM_BENCH") else { return Ok(None) };
    let rounds: u32 = std::env::var("ARTEFFECT_TERM_BENCH_ROUNDS").ok().and_then(|r| r.parse().ok()).unwrap_or(3);
    // ARTEFFECT_TERM_BENCH_SPLIT=1: split first, and report what's drawn along each pane's edge.
    let split = std::env::var_os("ARTEFFECT_TERM_BENCH_SPLIT").is_some_and(|v| v == "1");
    let hold: u64 = std::env::var("ARTEFFECT_TERM_BENCH_HOLD_MS").ok().and_then(|r| r.parse().ok()).unwrap_or(0);
    Ok(Some(serde_json::json!({ "file": file.to_string_lossy(), "rounds": rounds, "split": split, "hold": hold })))
}

/// Prints the report (and writes it to `ARTEFFECT_TERM_BENCH_OUT` if set), then quits.
#[tauri::command]
pub fn term_bench_report(app: AppHandle, window: tauri::WebviewWindow, report: serde_json::Value) -> Result<(), String> {
    check(&window)?;
    let text = serde_json::to_string_pretty(&report).unwrap_or_default();
    eprintln!("terminal bench: {text}");
    if let Some(out) = std::env::var_os("ARTEFFECT_TERM_BENCH_OUT") {
        std::fs::write(out, &text).map_err(|e| e.to_string())?;
    }
    app.exit(0);
    Ok(())
}

#[cfg(test)]
mod shell_tests {
    use super::{pick_shell, shell_path};
    use std::path::Path;

    fn exists(p: &Path) -> bool {
        matches!(p.to_str(), Some("/opt/local/bin/fish" | "/bin/zsh"))
    }
    fn set(p: &str, args: &[&str]) -> Option<(String, Vec<String>)> {
        Some((p.into(), args.iter().map(|a| a.to_string()).collect()))
    }

    #[test]
    fn the_setting_beats_shell_env() {
        assert_eq!(pick_shell(set("/opt/local/bin/fish", &["-l"]), Some("/bin/zsh".into()), exists), (set("/opt/local/bin/fish", &["-l"]), None));
    }

    #[test]
    fn falls_back_to_shell_env() {
        let zsh = set("/bin/zsh", &[]);
        assert_eq!(pick_shell(None, Some("/bin/zsh".into()), exists), (zsh.clone(), None));
        assert_eq!(pick_shell(set("", &["-l"]), Some("/bin/zsh".into()), exists), (zsh.clone(), None));
        // A picked shell that isn't there: the automatic one, and say which was missing.
        assert_eq!(pick_shell(set("/nope/fish", &["-l"]), Some("/bin/zsh".into()), exists), (zsh, Some("/nope/fish".into())));
        assert_eq!(pick_shell(None, Some("/nope/sh".into()), exists), (None, None));
        assert_eq!(pick_shell(None, None, exists), (None, None));
    }

    #[test]
    fn a_typed_path_expands_home() {
        let home = Path::new("/Users/me");
        assert_eq!(shell_path("  ~/bin/fish ", Some(home)), "/Users/me/bin/fish");
        assert_eq!(shell_path("/opt/local/bin/fish", Some(home)), "/opt/local/bin/fish");
        assert_eq!(shell_path("~/x", None), "~/x");
        assert_eq!(shell_path("", Some(home)), "");
    }
}

#[cfg(test)]
mod repo_tests {
    use super::repo_of;

    #[test]
    fn finds_the_nearest_git_folder_up() {
        let root = std::env::temp_dir().join(format!("arteffect-repo-of-{}", std::process::id()));
        let deep = root.join("r/a/b");
        std::fs::create_dir_all(&deep).unwrap();
        std::fs::create_dir_all(root.join("r/.git")).unwrap();
        let r = std::fs::canonicalize(root.join("r")).unwrap();
        assert_eq!(repo_of(&deep), Some(r.clone()));
        assert_eq!(repo_of(&r), Some(r));
        // A worktree's .git is a file.
        std::fs::create_dir_all(root.join("w/x")).unwrap();
        std::fs::write(root.join("w/.git"), "gitdir: elsewhere").unwrap();
        assert_eq!(repo_of(&root.join("w/x")), Some(std::fs::canonicalize(root.join("w")).unwrap()));
        assert_eq!(repo_of(&root.join("missing")), None);
        std::fs::remove_dir_all(&root).unwrap();
    }
}

#[cfg(test)]
mod agent_tests {
    use super::{agent_json, cmdline, percent_decode, procargs, CLIAgent};
    use std::collections::HashMap;

    #[test]
    fn every_agent_with_a_mark_gets_it() {
        for a in CLIAgent::ALL {
            let j = agent_json(a);
            assert_eq!(j["icon"].is_string(), a.icon_path().starts_with("icons/agents/"), "{a:?}");
            assert!(j["bg"].as_str().unwrap().len() == 7 && j["fg"].as_str().unwrap().len() == 7);
        }
    }

    #[test]
    fn claude_code_is_found_by_its_command_line() {
        // The native install's executable is named for its version; argv[0] is "claude".
        let argv = vec!["claude".to_string(), "--resume".to_string()];
        assert_eq!(CLIAgent::detect_from_argv_with(&argv, &HashMap::new()), Some(CLIAgent::Claude));
        let node = vec!["node".to_string(), "/usr/lib/node_modules/@google/gemini-cli/dist/index.js".to_string()];
        assert_eq!(CLIAgent::detect_from_argv_with(&node, &HashMap::new()), Some(CLIAgent::Gemini));
        assert!(cmdline(std::process::id()).is_some());
    }

    #[test]
    fn macos_procargs_give_the_command_line_not_the_executable() {
        let mut buf = 2i32.to_ne_bytes().to_vec();
        buf.extend_from_slice(b"/Users/me/.local/share/claude/versions/2.1.3\0\0\0claude\0--resume\0HOME=/Users/me\0");
        assert_eq!(procargs(&buf), Some(vec!["claude".to_string(), "--resume".to_string()]));
        assert_eq!(procargs(&[1, 0]), None);
    }

    #[test]
    fn dropped_file_names_decode() {
        // encodeURIComponent of a screenshot's name (its "AM" follows a narrow no-break space).
        assert_eq!(percent_decode("Screenshot%202026-12-01%20at%2010.00.00%E2%80%AFAM.png"), "Screenshot 2026-12-01 at 10.00.00\u{202f}AM.png");
        assert_eq!(percent_decode("100%"), "100%");
        assert_eq!(percent_decode("%4"), "%4");
    }
}

#[cfg(test)]
mod link_tests {
    use super::resolve_path;
    use std::fs;

    #[test]
    fn paths_resolve_against_the_folder_and_home() {
        let dir = std::env::temp_dir().join(format!("arteffect-links-{}", std::process::id()));
        fs::create_dir_all(dir.join("src")).unwrap();
        fs::write(dir.join("src/main.rs"), "").unwrap();
        fs::write(dir.join("a b.txt"), "").unwrap();
        let (cwd, home) = (Some(dir.as_path()), Some(dir.as_path()));
        let main = dir.join("src/main.rs");
        assert_eq!(resolve_path("src/main.rs", cwd, None), Some(main.clone()));
        assert_eq!(resolve_path("src/main.rs:12:5", cwd, None), Some(main.clone()));
        assert_eq!(resolve_path("src/main.rs:12:", cwd, None), Some(main.clone()));
        assert_eq!(resolve_path("./src/main.rs,", cwd, None).map(|p| p.canonicalize().unwrap()), Some(main.canonicalize().unwrap()));
        assert_eq!(resolve_path("~/src/main.rs", None, home), Some(main.clone()));
        assert_eq!(resolve_path(main.to_str().unwrap(), None, None), Some(main.clone()));
        let url = tauri::Url::from_file_path(dir.join("a b.txt")).unwrap();
        assert_eq!(resolve_path(url.as_str(), None, None), Some(dir.join("a b.txt")));
        assert_eq!(resolve_path("src/nope.rs", cwd, None), None);
        assert_eq!(resolve_path("src/main.rs", None, None), None, "relative with no folder");
        assert_eq!(resolve_path("~/x", cwd, None), None, "no home");
        fs::remove_dir_all(&dir).unwrap();
    }
}

#[cfg(test)]
mod status_tests {
    use super::status_json;
    use tty7_core::core::cli_agent::{AgentSessionState, AgentStatus};

    #[test]
    fn the_sidebar_gets_the_state_by_name_and_a_short_message() {
        let s = AgentSessionState { status: AgentStatus::Waiting, message: Some("x".repeat(500)), since_ms: Some(42), turns: 3, ..Default::default() };
        let j = status_json(&s);
        assert_eq!(j["state"], "waiting");
        assert_eq!(j["since"], 42);
        assert_eq!(j["turns"], 3);
        assert_eq!(j["message"].as_str().unwrap().len(), 200);
        assert_eq!(status_json(&AgentSessionState::default())["state"], "idle");
    }
}
