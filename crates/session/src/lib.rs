//! arteffect's session daemon, as a library: where it lives and how to keep it
//! apart from a real tty7 install.
//!
//! The daemon itself is tty7-core's (`tty7_core::daemon::server::run_daemon`);
//! this crate decides the directory it runs in and makes sure nothing inherited
//! from the environment can point it, or a client, at tty7's own sockets. Both
//! the `arteffect-session` binary and the desktop app call [`isolate`] first.
//!
//! The rule (TTY7-ARCH §1, D15): every arteffect process that touches tty7-core
//! pins the config dir explicitly, after scrubbing `TTY7*` variables, so that
//! starting the app from inside a tty7 pane can never reach tty7's daemon.

use std::path::{Path, PathBuf};
use std::sync::OnceLock;

pub mod hook_gate;
pub mod hostpkg;
pub mod mirror;
pub mod remote;
pub mod servers;
pub mod ssh_config;
pub mod ssh_spec;
pub mod stdio;
pub mod term;
pub mod viewer;
pub mod web;

/// `--flag value` or `--flag=value` from a command line.
pub fn flag_value(args: &[String], flag: &str) -> Option<String> {
    let with_eq = format!("{flag}=");
    let mut it = args.iter();
    while let Some(arg) = it.next() {
        if let Some(v) = arg.strip_prefix(&with_eq) {
            return Some(v.to_string());
        }
        if arg == flag {
            return it.next().cloned();
        }
    }
    None
}

/// Overrides the session directory (tests, a second dev instance).
pub const DIR_ENV: &str = "ARTEFFECT_SESSION_DIR";

/// Overrides which `arteffect-session` binary a client starts.
pub const BIN_ENV: &str = "ARTEFFECT_SESSION_BIN";

/// The daemon puts its own executable here for every pane it runs (D98). Never read to pick a
/// daemon (that's [`BIN_ENV`]): arteffect's status hooks on a machine with no app run it.
pub const DAEMON_BIN_ENV: &str = "ARTEFFECT_DAEMON_BIN";

/// A file [`isolate`] leaves in our session dir, so a hook can tell one of our panes
/// (whose `TTY7_CONFIG_DIR` names this dir) from a tty7 pane (D45).
pub const MARKER: &str = ".arteffect-session";

static DIR: OnceLock<PathBuf> = OnceLock::new();

/// The directory the daemon keeps its socket, pidfile, logs and scrollback in.
///
/// `$ARTEFFECT_SESSION_DIR`, else the platform data dir:
/// Linux `$XDG_DATA_HOME/arteffect/session` (`~/.local/share/...`), macOS
/// `~/Library/Application Support/arteffect/session`, Windows
/// `%APPDATA%\arteffect\session`.
pub fn default_dir() -> Option<PathBuf> {
    if let Some(d) = std::env::var_os(DIR_ENV).filter(|d| !d.is_empty()) {
        return Some(PathBuf::from(d));
    }
    platform_dir().map(|d| d.join("arteffect").join("session"))
}

#[cfg(target_os = "macos")]
fn platform_dir() -> Option<PathBuf> {
    home().map(|h| h.join("Library/Application Support"))
}

#[cfg(windows)]
fn platform_dir() -> Option<PathBuf> {
    std::env::var_os("APPDATA").filter(|d| !d.is_empty()).map(PathBuf::from)
}

#[cfg(all(unix, not(target_os = "macos")))]
fn platform_dir() -> Option<PathBuf> {
    std::env::var_os("XDG_DATA_HOME")
        .filter(|d| !d.is_empty())
        .map(PathBuf::from)
        .filter(|d| d.is_absolute())
        .or_else(|| home().map(|h| h.join(".local/share")))
}

fn home() -> Option<PathBuf> {
    std::env::var_os("HOME").filter(|h| !h.is_empty()).map(PathBuf::from)
}

/// Whether `dir` is, or is inside, tty7's own default config dir. We refuse to
/// run there: that is where a real tty7's daemon socket lives.
pub fn is_tty7_dir(dir: &Path) -> bool {
    match tty7_core::core::config::default_config_dir() {
        Some(tty7) => dir.starts_with(&tty7),
        None => false,
    }
}

/// Environment variables tty7-core reads that could steer us at another
/// daemon (a tty7 pane exports several of them). Everything starting with
/// `TTY7` goes; nothing of ours uses that prefix.
fn is_tty7_var(name: &str) -> bool {
    name == "TTY7" || name.starts_with("TTY7_")
}

/// Variables a running coding agent sets for itself and its children (the same list as
/// `cleanAgentEnv` in src/reconnect.ts). An app started from inside an agent session would
/// otherwise hand them to every shell, and an agent started there would run as that
/// session's child: on its short-lived sign-in, without saving its transcript.
fn is_agent_var(name: &str) -> bool {
    name == "CLAUDECODE"
        || (name.starts_with("CLAUDE_") && name != "CLAUDE_CONFIG_DIR")
        || ["CODEX_SANDBOX", "CODEX_THREAD", "CODEX_SESSION", "OPENCODE_SESSION", "CURSOR_AGENT", "CURSOR_TRACE"].iter().any(|p| name.starts_with(p))
        || name == "OPENCODE"
}

/// Scrub inherited `TTY7*` variables and coding agents' session markers, and pin tty7-core
/// to our directory.
///
/// Call this at the very start of `main`, before any thread exists (removing
/// environment variables is only sound while the process is single-threaded)
/// and before any other tty7-core call. Calling it again returns the same dir.
pub fn isolate(dir: Option<PathBuf>) -> anyhow::Result<PathBuf> {
    if let Some(d) = DIR.get() {
        return Ok(d.clone());
    }
    let dir = match dir.or_else(default_dir) {
        Some(d) => d,
        None => anyhow::bail!("no session directory: set {DIR_ENV} or HOME"),
    };
    let dir = if dir.is_absolute() { dir } else { std::env::current_dir()?.join(dir) };
    if is_tty7_dir(&dir) {
        anyhow::bail!(
            "refusing to use {} as arteffect's session dir: it belongs to tty7",
            dir.display()
        );
    }
    let names: Vec<_> = std::env::vars_os()
        .filter_map(|(k, _)| k.into_string().ok())
        .filter(|k| is_tty7_var(k) || is_agent_var(k))
        .collect();
    for name in names {
        // SAFETY: documented precondition: called before other threads start.
        unsafe { std::env::remove_var(name) };
    }
    std::fs::create_dir_all(&dir)?;
    if !dir.join(MARKER).exists() {
        let _ = std::fs::write(dir.join(MARKER), "arteffect's terminal sessions (not tty7's)\n");
    }
    tty7_core::core::config::set_config_dir(dir.clone());
    let _ = DIR.set(dir.clone());
    // If tty7-core had already fixed a different dir, set_config_dir was a no-op.
    match tty7_core::core::config::config_dir_path() {
        Some(seen) if seen == dir => Ok(dir),
        other => anyhow::bail!("tty7-core config dir is {other:?}, expected {}", dir.display()),
    }
}

/// The session dir an agent hook runs under, from its `TTY7_CONFIG_DIR`, when that is
/// one of ours: it holds our [`MARKER`] or is our default dir, and is not tty7's. Any
/// other value (a tty7 pane, or no terminal at all) gives None and the hook does nothing.
pub fn hook_dir(config_dir: Option<std::ffi::OsString>) -> Option<PathBuf> {
    let d = PathBuf::from(config_dir.filter(|v| !v.is_empty())?);
    if !d.is_absolute() || is_tty7_dir(&d) {
        return None;
    }
    (d.join(MARKER).is_file() || default_dir().as_deref() == Some(d.as_path())).then_some(d)
}

/// Whether tty7's own hooks for `agent` (its slug, e.g. `claude`) are in that agent's
/// config. In our panes they already report to our daemon (D44), so ours stand down
/// rather than report every event twice.
pub fn tty7_hooks_cover(agent: &str) -> bool {
    use tty7_core::core::agent_hooks::{hooks_state, HookAgent, HookTarget, HooksState};
    let Some(a) = HookAgent::ALL.into_iter().find(|a| a.slug() == agent) else {
        return false;
    };
    let host = tty7_core::host::local::LocalHost::new();
    // Any exe will do: a tty7 entry is matched by its `agent-hook <slug>` marker,
    // and one pointing elsewhere reads as Outdated, which still counts.
    let Some(target) = HookTarget::local_for_exe(&*host, PathBuf::from("tty7")) else {
        return false;
    };
    hooks_state(&target, a) != HooksState::NotInstalled
}

/// The directory [`isolate`] pinned, if it has run.
pub fn dir() -> Option<&'static Path> {
    DIR.get().map(PathBuf::as_path)
}

/// Find the `arteffect-session` binary a client should start: `$ARTEFFECT_SESSION_BIN`,
/// else next to the current executable (the desktop app and cargo's target dir
/// both put it there).
pub fn session_bin() -> Option<PathBuf> {
    if let Some(p) = std::env::var_os(BIN_ENV).filter(|p| !p.is_empty()) {
        return Some(PathBuf::from(p));
    }
    let exe = std::env::current_exe().ok()?;
    let name = if cfg!(windows) { "arteffect-session.exe" } else { "arteffect-session" };
    let beside = exe.parent()?.join(name);
    beside.exists().then_some(beside)
}

/// Make sure a daemon answers in [`dir`], starting one with `bin` if not.
/// Returns once the pane socket answers the version handshake.
///
/// Runs `bin start`, so the spawn happens inside the session binary (tty7-core
/// re-executes its *own* executable with `--daemon`).
/// Attach as the pane's controller at `size`. The daemon ignores the size in Attach
/// and keeps the pane's last one (tty7-core `server.rs`), which is wrong whenever the
/// client comes back at another size; so resize right away. The `Size` echo follows.
pub fn attach(
    client: &tty7_core::client::PaneClient,
    pane: u64,
    size: tty7_core::client::WinSize,
) -> std::io::Result<tty7_core::client::PaneSession> {
    let mut s = client.attach(pane, size)?;
    s.resize(size)?;
    Ok(s)
}

pub fn ensure_daemon(bin: &Path) -> anyhow::Result<()> {
    let dir = dir().ok_or_else(|| anyhow::anyhow!("isolate() has not run"))?;
    if tty7_core::client::PaneClient::local().version().is_ok() {
        return Ok(());
    }
    let out = std::process::Command::new(bin)
        .arg("start")
        .arg("--config-dir")
        .arg(dir)
        .env(DIR_ENV, dir)
        .output()?;
    if !out.status.success() {
        anyhow::bail!(
            "{} start failed: {}",
            bin.display(),
            String::from_utf8_lossy(&out.stderr).trim()
        );
    }
    tty7_core::client::PaneClient::local().version()?;
    Ok(())
}

/// Each pane's coding agent and what it is doing (idle, working, waiting, done), as the
/// agents' tty7-style hooks report it to the daemon (M2, D44). Asks the daemon in [`dir`]
/// over its control socket, one question and hang up; [`isolate`] must have run, so the
/// socket can only be ours.
pub fn agent_states() -> anyhow::Result<Vec<tty7_core::daemon::control::PaneAgentState>> {
    use tty7_core::client::{ControlClient, ControlHello, ControlRequest, ReplyOk};
    dir().ok_or_else(|| anyhow::anyhow!("isolate() has not run"))?;
    // Not a GUI hello: that would be a claim on a workspace.
    let hello = ControlHello::host_rpc(tty7_core::daemon::protocol::process_instance(), "this computer");
    let client = ControlClient::connect(&hello)?;
    let reply = client.request(ControlRequest::AgentStates);
    client.close();
    match reply? {
        ReplyOk::AgentStates(states) => Ok(states),
        other => anyhow::bail!("unexpected reply to AgentStates: {other:?}"),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn tty7_vars_are_recognised() {
        assert!(is_tty7_var("TTY7"));
        assert!(is_tty7_var("TTY7_CONFIG_DIR"));
        assert!(is_tty7_var("TTY7_CONTROL_SOCK"));
        assert!(!is_tty7_var("TTY70"));
        assert!(!is_tty7_var("ARTEFFECT_SESSION_DIR"));
    }

    #[test]
    fn agent_session_markers_are_scrubbed_but_not_the_profile() {
        for v in ["CLAUDECODE", "CLAUDE_CODE_ENTRYPOINT", "CLAUDE_CODE_SSE_PORT", "CODEX_SANDBOX_NETWORK_DISABLED", "CODEX_THREAD_ID", "OPENCODE", "OPENCODE_SESSION_ID", "CURSOR_AGENT"] {
            assert!(is_agent_var(v), "{v}");
        }
        for v in ["CLAUDE_CONFIG_DIR", "CODEX_HOME", "ANTHROPIC_API_KEY", "OPENCODE_CONFIG", "PATH", "CLAUDECODE2"] {
            assert!(!is_agent_var(v), "{v}");
        }
    }

    #[test]
    fn hooks_run_only_in_our_panes() {
        let tmp = std::env::temp_dir().join(format!("arteffect-hookdir-{}", std::process::id()));
        std::fs::create_dir_all(&tmp).unwrap();
        // A dir without our marker (a tty7 pane's, or anything else) is not ours.
        assert_eq!(hook_dir(Some(tmp.clone().into_os_string())), None);
        std::fs::write(tmp.join(MARKER), "").unwrap();
        assert_eq!(hook_dir(Some(tmp.clone().into_os_string())), Some(tmp.clone()));
        assert_eq!(hook_dir(None), None);
        assert_eq!(hook_dir(Some("".into())), None);
        assert_eq!(hook_dir(Some("relative/dir".into())), None);
        if let Some(d) = tty7_core::core::config::default_config_dir() {
            assert_eq!(hook_dir(Some(d.into_os_string())), None);
        }
        std::fs::remove_dir_all(&tmp).unwrap();
    }

    #[test]
    fn tty7s_default_dir_is_refused() {
        let d = tty7_core::core::config::default_config_dir().expect("tty7 config directory");
        assert!(is_tty7_dir(&d));
        assert!(is_tty7_dir(&d.join("sub")));
        assert!(!is_tty7_dir(&d.parent().unwrap().join("arteffect")));
    }

    #[test]
    fn default_dir_is_ours() {
        let d = default_dir().expect("session directory");
        if let Some(custom) = std::env::var_os(DIR_ENV).filter(|s| !s.is_empty()) {
            assert_eq!(d, PathBuf::from(custom));
        } else {
            assert!(d.ends_with("arteffect/session"), "{d:?}");
            assert!(!is_tty7_dir(&d));
        }
    }
}
