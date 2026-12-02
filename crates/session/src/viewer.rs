//! Remote exhibits (M5, TTY7 D74–D78): another machine's exhibits in the workbench.
//!
//! The host's own arteffect (Node) serves them: `arteffect dev --forwarded` runs over there in
//! a pane of our session server, owned by [`VIEWER_OWNER`] so no sidebar lists it as a shell.
//! Being a pane, it outlives a dropped SSH link like the host's shells do (D60), and every
//! client of that daemon (this box and the Mac, setups A and C) finds and shares the one
//! viewer. It leaves its port in [`state_path`]; the local daemon forwards a loopback port here
//! to it (tty7-core's `EnsureLoopback`, held per host as a workspace forward), and the app shows
//! `http://127.0.0.1:<local port>` (D75: app and content on one port, told apart by host name).
//!
//! What runs over there is found by a small `sh` script ([`start_shell`]): arteffect on PATH,
//! else in the usual per-user Node installs (nvm, nvm.fish, volta, fnm, npm's global prefix),
//! with a Node of 22 or newer. If none is there it says so in [`error_path`] and the pane ends;
//! nothing is installed (D76).

use std::path::PathBuf;
use std::time::Duration;

use tty7_core::client::{ControlClient, ControlRequest, PaneClient, PaneInfo, ReplyOk, ShellSpec, WinSize};
use tty7_core::daemon::protocol::{ClientMsg, DaemonMsg, NativeSshSpec, WorkspaceOp, WorkspaceRequest};

/// The owner of the viewer's pane on the host. The workbench lists only its own owner's panes.
pub const VIEWER_OWNER: &str = "arteffect-viewer";

/// What a forwarded viewer must speak (src/remote-viewer.ts `FORWARDED_PROTOCOL`).
pub const PROTOCOL: u32 = 1;

/// Overrides for checks against a real host without touching its person's setup: the
/// home the viewer runs with there, and the arteffect CLI it runs (a `cli.js` or a bin).
pub const HOME_ENV: &str = "ARTEFFECT_REMOTE_HOME";
pub const CLI_ENV: &str = "ARTEFFECT_REMOTE_CLI";

/// How long a viewer pane may run without leaving a state file before it counts as failed
/// (an arteffect too old to know `--forwarded` starts an ordinary viewer and never writes one).
pub const START_GRACE: Duration = Duration::from_secs(40);

fn dir(home: &str) -> String {
    format!("{}/.local/share/arteffect/viewer", home.trim_end_matches('/'))
}

/// Where the viewer leaves `{pid, port, version, forwarded}` on the host.
pub fn state_path(home: &str) -> String {
    format!("{}/state.json", dir(home))
}

/// Where the start script says why it couldn't start one.
pub fn error_path(home: &str) -> String {
    format!("{}/error", dir(home))
}

/// The script, run as `/bin/sh -c SCRIPT arteffect-viewer <state> <error> <cli> <home>`.
const SCRIPT: &str = r#"state=$1; err=$2; cli=$3
if [ -n "$4" ]; then HOME=$4; export HOME; fi
dir=${state%/*}
mkdir -p "$dir" || exit 1
rm -f "$state" "$err"
fail() { printf '%s\n' "$*" > "$err"; echo "$*"; exit 1; }
nl='
'
if printf 'v1\n' | sort -V -r >/dev/null 2>&1; then newest() { sort -V -r; }; else newest() { sort -r; }; fi
dirs="$HOME/.volta/bin$nl$HOME/.npm-global/bin$nl$HOME/.local/bin$nl$HOME/bin$nl/opt/homebrew/bin$nl/usr/local/bin"
vers=$(ls -d "$HOME"/.local/share/nvm/v*/bin "$HOME"/.nvm/versions/node/v*/bin "$HOME"/.local/share/fnm/node-versions/*/installation/bin "$HOME"/Library/Application\ Support/fnm/node-versions/*/installation/bin 2>/dev/null | newest)
[ -n "$vers" ] && dirs="$dirs$nl$vers"
bin=$cli
if [ -z "$bin" ]; then bin=$(command -v arteffect 2>/dev/null); fi
oldifs=$IFS; IFS=$nl
if [ -z "$bin" ]; then for d in $dirs; do if [ -x "$d/arteffect" ]; then bin=$d/arteffect; break; fi; done; fi
IFS=$oldifs
[ -n "$bin" ] || fail "arteffect isn't installed on this machine (looked on PATH and in nvm, volta, fnm, npm's global bin, ~/.local/bin, /usr/local/bin, /opt/homebrew/bin). Install it there, e.g. npm install -g arteffect, then Retry."
node=
if [ -x "${bin%/*}/node" ]; then node=${bin%/*}/node; fi
if [ -z "$node" ]; then node=$(command -v node 2>/dev/null); fi
oldifs=$IFS; IFS=$nl
if [ -z "$node" ]; then for d in $dirs; do if [ -x "$d/node" ]; then node=$d/node; break; fi; done; fi
IFS=$oldifs
[ -n "$node" ] || fail "Node.js wasn't found on this machine for $bin."
v=$("$node" -e 'process.stdout.write(process.versions.node)' 2>/dev/null) || fail "$node didn't run."
[ "${v%%.*}" -ge 22 ] 2>/dev/null || fail "arteffect needs Node 22 or newer; $node is $v."
PATH="${node%/*}:${bin%/*}:$PATH"; export PATH
cd "$HOME" || cd /
echo "arteffect viewer for the desktop app on another computer: $bin (Node $v)"
case $bin in
  *.js|*.mjs) "$node" "$bin" dev --forwarded --port 0 --state-file "$state" 2>>"$dir/viewer.log" ;;
  *) "$bin" dev --forwarded --port 0 --state-file "$state" 2>>"$dir/viewer.log" ;;
esac
code=$?
fail "arteffect dev ($bin) stopped with code $code: $(tail -n 3 "$dir/viewer.log" 2>/dev/null | tr '\n' ' ')"
"#;

/// The pane's program: the script with where to leave its state, on a host whose home is `home`.
/// `home_override` and `cli` come from [`HOME_ENV`] and [`CLI_ENV`] here, for checks.
pub fn start_shell(home: &str, cli: Option<&str>, home_override: Option<&str>) -> ShellSpec {
    let h = home_override.unwrap_or(home);
    ShellSpec {
        program: "/bin/sh".into(),
        args: vec![
            "-c".into(),
            SCRIPT.into(),
            "arteffect-viewer".into(),
            state_path(h),
            error_path(h),
            cli.unwrap_or("").into(),
            home_override.unwrap_or("").into(),
        ],
        args_are_tty7_defaults: false,
    }
}

/// What the viewer left in its state file.
#[derive(Clone, Debug, PartialEq, Eq, serde::Deserialize)]
pub struct ViewerState {
    pub pid: u32,
    pub port: u16,
    #[serde(default)]
    pub version: String,
    #[serde(default)]
    pub forwarded: u32,
}

/// A host's viewer, as the last look found it.
#[derive(Clone, Debug, PartialEq, Eq)]
pub enum HostViewer {
    /// Its pane runs and hasn't said where it listens yet (started `since` this long ago, as far as we know).
    Starting,
    /// Listening on the host's loopback at `port`.
    Ready { port: u16, version: String },
    /// It couldn't start, or isn't one we can use; the reason, in words for the person.
    Failed(String),
}

/// The live viewer pane among a host's panes.
pub fn viewer_pane(panes: &[PaneInfo]) -> Option<&PaneInfo> {
    panes.iter().find(|p| p.alive && p.owner.as_deref() == Some(VIEWER_OWNER))
}

fn read_file(ctl: &ControlClient, path: &str) -> Option<String> {
    match ctl.request_full(ControlRequest::ReadFile { path: path.to_string(), max_bytes: 64 * 1024 }, &[]) {
        Ok(r) if matches!(r.reply, ReplyOk::FileMeta { .. }) => Some(String::from_utf8_lossy(&r.blob).into_owned()),
        _ => None,
    }
}

/// Where the viewer stands on the host, from its panes (listed by the caller) and its files,
/// read over `ctl`. Starts none.
pub fn look(ctl: &ControlClient, panes: &[PaneInfo], home_override: Option<&str>) -> HostViewer {
    let home = home_override.map(str::to_string).unwrap_or_else(|| ctl.hello().home.clone());
    let Some(pane) = viewer_pane(panes) else {
        return match read_file(ctl, &error_path(&home)) {
            Some(e) if !e.trim().is_empty() => HostViewer::Failed(e.trim().to_string()),
            _ => HostViewer::Starting,
        };
    };
    let Some(state) = read_file(ctl, &state_path(&home)).and_then(|s| serde_json::from_str::<ViewerState>(&s).ok()) else {
        return HostViewer::Starting;
    };
    // The state must be this pane's: a viewer from before, killed without cleaning up, leaves one.
    let ours = match ctl.request(ControlRequest::PaneProcs { pane_id: pane.pane_id }) {
        Ok(ReplyOk::PaneProcs(pp)) => pp.procs.iter().any(|p| p.pid == state.pid),
        _ => true,
    };
    if !ours {
        return HostViewer::Starting;
    }
    if state.forwarded < PROTOCOL {
        return HostViewer::Failed(format!("arteffect {} on this machine is too old for remote exhibits; update it there (npm install -g arteffect)", state.version));
    }
    HostViewer::Ready { port: state.port, version: state.version }
}

/// Start the viewer in a new pane of the host's daemon (detached: it keeps running).
pub fn start(client: &PaneClient, ctl: &ControlClient, cli: Option<&str>, home_override: Option<&str>) -> Result<u64, String> {
    let home = ctl.hello().home.clone();
    let shell = start_shell(&home, cli, home_override);
    let size = WinSize { cols: 120, rows: 30, cell_w: 8, cell_h: 16 };
    let cwd = Some(PathBuf::from(home_override.unwrap_or(&home)));
    let s = client.spawn(cwd, size, Some(shell), Some(VIEWER_OWNER.into()), None).map_err(|e| e.to_string())?;
    let id = s.pane_id();
    let _ = s.detach();
    Ok(id)
}

/// End the host's viewer (D63: the host was let go). Other clients of that daemon start it again if they still want it.
pub fn stop(client: &PaneClient, panes: &[PaneInfo]) {
    for p in panes.iter().filter(|p| p.alive && p.owner.as_deref() == Some(VIEWER_OWNER)) {
        let _ = client.kill(p.pane_id);
    }
}

/// The local daemon's forward group for a host: one stable id per alias, so asking again
/// finds the forward already listening instead of opening another.
pub fn workspace_id(alias: &str) -> tty7_core::core::session::WorkspaceId {
    let mut h: u128 = 0x6c62272e07bb014262b821756295c58d;
    for b in alias.bytes() {
        h ^= u128::from(b);
        h = h.wrapping_mul(0x0000000001000000000000000000013B);
    }
    let hex = format!("{h:032x}");
    format!("{}-{}-4{}-8{}-{}", &hex[0..8], &hex[8..12], &hex[13..16], &hex[17..20], &hex[20..32]).parse().expect("a uuid")
}

fn on_workspace(spec: &NativeSshSpec, alias: &str, op: WorkspaceOp) -> Result<DaemonMsg, String> {
    crate::remote::daemon_serves_remote()?;
    let mut s = tty7_core::daemon::transport::connect().map_err(|e| e.to_string())?;
    let req = WorkspaceRequest { workspace: workspace_id(alias), spec: Box::new(spec.clone()), view_pane: 0, op };
    ClientMsg::OnWorkspace(Box::new(req)).encode(&mut s).map_err(|e| e.to_string())?;
    DaemonMsg::read(&mut s).map_err(|e| e.to_string())
}

/// A loopback port here that reaches `remote_port` on the host's loopback, through the SSH
/// connection the local daemon holds to it. The same port again while that forward listens.
/// Needs the connection up: call it while a route to the host is open.
pub fn forward(spec: &NativeSshSpec, alias: &str, remote_port: u16) -> Result<u16, String> {
    match on_workspace(spec, alias, WorkspaceOp::EnsureLoopback { remote_host: "127.0.0.1".into(), remote_port })? {
        DaemonMsg::LoopbackForward(f) => Ok(f.local_port),
        DaemonMsg::Error(e) => Err(e),
        other => Err(format!("unexpected reply {other:?}")),
    }
}

/// Close the host's forwards here. A forward holds its SSH connection open, so letting a host
/// go (D63) needs this for the link to close; after a dropped link it clears the dead one.
pub fn unforward(spec: &NativeSshSpec, alias: &str) -> Result<(), String> {
    match on_workspace(spec, alias, WorkspaceOp::TeardownForwards)? {
        DaemonMsg::ForwardList(_) => Ok(()),
        DaemonMsg::Error(e) => Err(e),
        other => Err(format!("unexpected reply {other:?}")),
    }
}

/// Whether something answers like a forwarded arteffect viewer at `url` (one HTTP GET).
pub fn answers(url: &str) -> bool {
    let Some(rest) = url.strip_prefix("http://") else { return false };
    let Ok(mut s) = std::net::TcpStream::connect_timeout(&match rest.parse() {
        Ok(a) => a,
        Err(_) => return false,
    }, Duration::from_secs(2)) else {
        return false;
    };
    use std::io::{Read, Write};
    let _ = s.set_read_timeout(Some(Duration::from_secs(4)));
    if write!(s, "GET /api/presence HTTP/1.1\r\nHost: {rest}\r\nConnection: close\r\n\r\n").is_err() {
        return false;
    }
    let mut buf = Vec::new();
    let _ = s.take(64 * 1024).read_to_end(&mut buf);
    let text = String::from_utf8_lossy(&buf);
    text.starts_with("HTTP/1.1 200") && text.contains("\"agents\"")
}

/// A host's viewer as the workbench shows it.
#[derive(Clone, Debug, PartialEq, Eq)]
pub enum Seen {
    Starting,
    /// Reachable here at `url` (`http://127.0.0.1:<local port>`).
    Ready { url: String, version: String },
    Failed(String),
}

/// How long after a failure the viewer isn't started again by itself (Retry does it at once).
const RETRY_AFTER: Duration = Duration::from_secs(300);

/// Keeps one host's viewer running and forwarded, a step per poll of that host (the
/// workbench's poller, or `arteffect-session remote <host> viewer`).
#[derive(Default)]
pub struct Keeper {
    /// When we first saw its pane without a state file.
    started: Option<std::time::Instant>,
    failed: Option<(std::time::Instant, String)>,
    /// The forward last handed out, and whether the link dropped since (its forward is dead).
    port: Option<u16>,
    stale: bool,
}

impl Keeper {
    /// Try again now (Retry, Reconnect).
    pub fn retry(&mut self) {
        self.failed = None;
    }

    /// The host's link dropped: the forward we have rides a dead connection.
    pub fn link_lost(&mut self) {
        self.stale = true;
    }

    /// One step, with the host's panes (as just listed) and a control link to it open.
    pub fn poll(&mut self, alias: &str, spec: &NativeSshSpec, client: &PaneClient, ctl: &ControlClient, panes: &[PaneInfo]) -> Seen {
        let cli = std::env::var(CLI_ENV).ok().filter(|s| !s.is_empty());
        let home = std::env::var(HOME_ENV).ok().filter(|s| !s.is_empty());
        match look(ctl, panes, home.as_deref()) {
            HostViewer::Ready { port, version } => {
                self.started = None;
                self.failed = None;
                if self.stale {
                    let _ = unforward(spec, alias);
                }
                match forward(spec, alias, port) {
                    Ok(local) => {
                        let url = format!("http://127.0.0.1:{local}");
                        // A new forward, or one from before a drop: see that it reaches the viewer.
                        if (self.port != Some(local) || self.stale) && !answers(&url) {
                            let _ = unforward(spec, alias);
                            self.port = None;
                            return Seen::Starting;
                        }
                        self.port = Some(local);
                        self.stale = false;
                        Seen::Ready { url, version }
                    }
                    Err(e) => Seen::Failed(format!("Couldn't forward a port to the viewer on {alias}: {e}")),
                }
            }
            HostViewer::Failed(e) => {
                // A viewer that runs but won't do (too old): end it, so it doesn't sit there.
                stop(client, panes);
                self.started = None;
                self.failed = Some((std::time::Instant::now(), e.clone()));
                Seen::Failed(e)
            }
            HostViewer::Starting => {
                if viewer_pane(panes).is_some() {
                    let since = *self.started.get_or_insert_with(std::time::Instant::now);
                    if since.elapsed() < START_GRACE {
                        return Seen::Starting;
                    }
                    stop(client, panes);
                    self.started = None;
                    let e = format!("arteffect on {alias} didn't start a viewer for the app within {} s. It may be too old for remote exhibits (it needs `arteffect dev --forwarded`): update it there, then Retry.", START_GRACE.as_secs());
                    self.failed = Some((std::time::Instant::now(), e.clone()));
                    return Seen::Failed(e);
                }
                if let Some((at, e)) = &self.failed {
                    if at.elapsed() < RETRY_AFTER {
                        return Seen::Failed(e.clone());
                    }
                }
                self.failed = None;
                match start(client, ctl, cli.as_deref(), home.as_deref()) {
                    Ok(_) => {
                        self.started = Some(std::time::Instant::now());
                        Seen::Starting
                    }
                    Err(e) => {
                        let e = format!("Couldn't start arteffect's viewer on {alias}: {e}");
                        self.failed = Some((std::time::Instant::now(), e.clone()));
                        Seen::Failed(e)
                    }
                }
            }
        }
    }

    /// The host is let go (D63): end its viewer there and close the forward, so the SSH link can close.
    pub fn release(&mut self, alias: &str, spec: &NativeSshSpec, client: &PaneClient, panes: &[PaneInfo]) {
        stop(client, panes);
        let _ = unforward(spec, alias);
        *self = Keeper::default();
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn paths_are_under_our_folder_on_the_host() {
        assert_eq!(state_path("/home/me/"), "/home/me/.local/share/arteffect/viewer/state.json");
        assert_eq!(error_path("/home/me"), "/home/me/.local/share/arteffect/viewer/error");
        let sh = start_shell("/home/me", None, None);
        assert_eq!(sh.program, "/bin/sh");
        assert_eq!(&sh.args[3..], &["/home/me/.local/share/arteffect/viewer/state.json", "/home/me/.local/share/arteffect/viewer/error", "", ""]);
        assert!(!SCRIPT.contains("tty7"), "nothing of tty7's");
        let sh = start_shell("/home/me", Some("/opt/a/cli.js"), Some("/tmp/scratch"));
        assert_eq!(&sh.args[3..], &["/tmp/scratch/.local/share/arteffect/viewer/state.json", "/tmp/scratch/.local/share/arteffect/viewer/error", "/opt/a/cli.js", "/tmp/scratch"]);
    }

    #[test]
    fn a_host_keeps_one_forward_group() {
        assert_eq!(workspace_id("work"), workspace_id("work"));
        assert_ne!(workspace_id("work"), workspace_id("work-jump"));
    }

    fn run_script(home: &std::path::Path, path: &str, cli: &str) -> (String, String) {
        let state = state_path(&home.display().to_string());
        let err = error_path(&home.display().to_string());
        let out = std::process::Command::new("/bin/sh")
            .args(["-c", SCRIPT, "arteffect-viewer", &state, &err, cli, ""])
            .env_clear()
            .env("HOME", home)
            .env("PATH", path)
            .output()
            .unwrap();
        (String::from_utf8_lossy(&out.stdout).into_owned(), std::fs::read_to_string(&err).unwrap_or_default())
    }

    /// The script finds arteffect where per-user Node installs put it, newest nvm first, with
    /// the Node beside it; says so when there's none; and runs `dev --forwarded` with the state path.
    #[test]
    fn the_start_script_finds_arteffect_or_says_why_not() {
        use std::os::unix::fs::PermissionsExt;
        let home = std::env::temp_dir().join(format!("arteffect-viewer-script-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&home);
        std::fs::create_dir_all(&home).unwrap();
        let (_, err) = run_script(&home, "/usr/bin:/bin", "");
        assert!(err.contains("arteffect isn't installed on this machine"), "{err}");
        let exe = |p: &std::path::Path, body: &str| {
            std::fs::create_dir_all(p.parent().unwrap()).unwrap();
            std::fs::write(p, body).unwrap();
            std::fs::set_permissions(p, std::fs::Permissions::from_mode(0o755)).unwrap();
        };
        // Two nvm Nodes: the newest one's arteffect, with its Node (v9 sorts before v22 by version).
        for v in ["v9.0.0", "v22.1.0"] {
            let bin = home.join(".nvm/versions/node").join(v).join("bin");
            let major = &v[1..v.find('.').unwrap()];
            exe(&bin.join("node"), &format!("#!/bin/sh\nprintf '{}.1.0'\n", major));
            exe(&bin.join("arteffect"), &format!("#!/bin/sh\necho \"ran {v} $*\"\n"));
        }
        let (out, err) = run_script(&home, "/usr/bin:/bin", "");
        assert!(out.contains("ran v22.1.0 dev --forwarded --port 0 --state-file"), "{out}");
        assert!(out.contains(&state_path(&home.display().to_string())), "{out}");
        assert!(err.contains("stopped with code 0"), "the fake exits at once: {err}");
        // Too old a Node.
        exe(&home.join(".local/bin/arteffect"), "#!/bin/sh\necho old\n");
        exe(&home.join(".local/bin/node"), "#!/bin/sh\nprintf '18.2.0'\n");
        let (_, err) = run_script(&home, "/usr/bin:/bin", &home.join(".local/bin/arteffect").display().to_string());
        assert!(err.contains("needs Node 22 or newer") && err.contains("18.2.0"), "{err}");
        std::fs::remove_dir_all(&home).unwrap();
    }
}
