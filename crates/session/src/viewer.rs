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

/// How the scripts here find Node installs and arteffect on the host, shared by the start
/// script and the install probe (crate::hostpkg): `$dirs` is every place a per-user Node install
/// puts its binaries (newest nvm/fnm version first within each manager), `newest` sorts by
/// version (both set by `init_dirs`, to call once `HOME` is final), and `$vdir/cli` / `$vdir/node`, when the app installed arteffect (D84), name what it
/// installed and the Node it used, which win over any search.
pub(crate) const FIND: &str = r#"nl='
'
if printf 'v1\n' | sort -V -r >/dev/null 2>&1; then newest() { sort -V -r; }; else newest() { sort -r; }; fi
# Called once HOME is final (a scratch home for checks).
init_dirs() {
  dirs="$HOME/.volta/bin$nl$HOME/.npm-global/bin$nl$HOME/.local/bin$nl$HOME/bin$nl/opt/homebrew/bin$nl/usr/local/bin"
  vers=$(ls -d "$HOME"/.local/share/nvm/v*/bin "$HOME"/.nvm/versions/node/v*/bin "$HOME"/.local/share/fnm/node-versions/*/installation/bin "$HOME"/Library/Application\ Support/fnm/node-versions/*/installation/bin 2>/dev/null | newest)
  [ -n "$vers" ] && dirs="$dirs$nl$vers"
}
nodever() { "$1" -e 'process.stdout.write(process.versions.node)' 2>/dev/null; }
find_arteffect() {
  bin=$cli
  if [ -z "$bin" ] && [ -f "$vdir/cli" ]; then bin=$(cat "$vdir/cli"); [ -x "$bin" ] || bin=; fi
  if [ -z "$bin" ]; then bin=$(command -v arteffect 2>/dev/null); fi
  oldifs=$IFS; IFS=$nl
  if [ -z "$bin" ]; then for d in $dirs; do if [ -x "$d/arteffect" ]; then bin=$d/arteffect; break; fi; done; fi
  IFS=$oldifs
  node=
  if [ -n "$bin" ] && [ -z "$cli" ] && [ "$bin" = "$(cat "$vdir/cli" 2>/dev/null)" ] && [ -f "$vdir/node" ]; then node=$(cat "$vdir/node"); [ -x "$node" ] || node=; fi
  if [ -n "$bin" ] && [ -z "$node" ] && [ -x "${bin%/*}/node" ]; then node=${bin%/*}/node; fi
  if [ -n "$bin" ] && [ -z "$node" ]; then node=$(command -v node 2>/dev/null); fi
  oldifs=$IFS; IFS=$nl
  if [ -n "$bin" ] && [ -z "$node" ]; then for d in $dirs; do if [ -x "$d/node" ]; then node=$d/node; break; fi; done; fi
  IFS=$oldifs
}
"#;

/// Exports `$ARTEFFECT_DAEMON_BIN`: the session server running the pane a script runs in, read
/// from the pid in `$TTY7_CONFIG_DIR/daemon.pid` (our daemon exports that dir into every pane).
/// arteffect's status hooks on a host run that binary (D98): there is no app there to name one.
/// A daemon from D98 on exports it itself; this covers the ones before.
pub(crate) const DAEMON_BIN: &str = r#"daemon_bin() {
  if [ -n "$ARTEFFECT_DAEMON_BIN" ] && [ -x "$ARTEFFECT_DAEMON_BIN" ]; then return; fi
  [ -n "$TTY7_CONFIG_DIR" ] && [ -f "$TTY7_CONFIG_DIR/daemon.pid" ] || return
  _dp=$(head -n 1 "$TTY7_CONFIG_DIR/daemon.pid" 2>/dev/null); _dp=${_dp%% *}
  case $_dp in ''|*[!0-9]*) return ;; esac
  _de=$(readlink "/proc/$_dp/exe" 2>/dev/null) || _de=$(ps -o comm= -p "$_dp" 2>/dev/null)
  _de=${_de% (deleted)}
  case $_de in /*) [ -x "$_de" ] && ARTEFFECT_DAEMON_BIN=$_de && export ARTEFFECT_DAEMON_BIN ;; esac
}
daemon_bin
"#;

/// The start script, run as `/bin/sh -c SCRIPT arteffect-viewer <state> <error> <cli> <home>`
/// with [`FIND`] before it. A failure goes in `<error>` as `[kind] detail` (see [`Failure`]),
/// which the app turns into words with what it knows of its own build.
const SCRIPT: &str = r#"state=$1; err=$2; cli=$3
if [ -n "$4" ]; then HOME=$4; export HOME; fi
dir=${state%/*}; vdir=$dir
mkdir -p "$dir" || exit 1
rm -f "$state" "$err"
init_dirs
fail() { k=$1; shift; printf '[%s] %s\n' "$k" "$*" > "$err"; echo "$*"; exit 1; }
find_arteffect
if [ -z "$bin" ]; then
  good=; old=
  oldifs=$IFS; IFS=$nl
  for n in $(command -v node 2>/dev/null) $(for d in $dirs; do [ -x "$d/node" ] && echo "$d/node"; done); do
    v=$(nodever "$n") || continue
    if [ "${v%%.*}" -ge 22 ] 2>/dev/null; then good="$good, $n $v"; else old="$old, $n $v"; fi
  done
  IFS=$oldifs
  [ -n "$good" ] && fail missing "${good#, }"
  fail nonode "${old#, }"
fi
[ -n "$node" ] || fail nonode "none found for $bin"
v=$(nodever "$node") || fail nonode "$node didn't run"
[ "${v%%.*}" -ge 22 ] 2>/dev/null || fail oldnode "$node $v"
PATH="${node%/*}:${bin%/*}:$PATH"; export PATH
cd "$HOME" || cd /
echo "arteffect viewer for the desktop app on another computer: $bin (Node $v)"
case $bin in
  *.js|*.mjs) "$node" "$bin" dev --forwarded --port 0 --state-file "$state" 2>>"$dir/viewer.log" ;;
  *) "$bin" dev --forwarded --port 0 --state-file "$state" 2>>"$dir/viewer.log" ;;
esac
code=$?
fail stopped "arteffect dev ($bin) stopped with code $code: $(tail -n 3 "$dir/viewer.log" 2>/dev/null | tr '\n' ' ')"
"#;

/// The pane's program: the script with where to leave its state, on a host whose home is `home`.
/// `home_override` and `cli` come from [`HOME_ENV`] and [`CLI_ENV`] here, for checks.
pub fn start_shell(home: &str, cli: Option<&str>, home_override: Option<&str>) -> ShellSpec {
    let h = home_override.unwrap_or(home);
    ShellSpec {
        program: "/bin/sh".into(),
        args: vec![
            "-c".into(),
            format!("{FIND}{DAEMON_BIN}{SCRIPT}"),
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
    /// The build it runs (from D85 on; older ones leave it out).
    #[serde(default)]
    pub commit: Option<String>,
    #[serde(default, rename = "committedAt")]
    pub committed_at: Option<String>,
}

/// Why the host's viewer couldn't start, as the start script (or the keeper) found it.
#[derive(Clone, Debug, PartialEq, Eq)]
pub enum Failure {
    /// No arteffect found; the detail lists the Node 22+ installs that are there.
    Missing(String),
    /// No Node 22 or newer at all (the detail lists older ones found).
    NoNode(String),
    /// arteffect is there, but the Node it would run under is older than 22 (`<path> <version>`).
    OldNode(String),
    /// An arteffect without `dev --forwarded` (or an older protocol); the detail is its version if known.
    TooOld(String),
    /// Anything else, already in words.
    Other(String),
}

impl Failure {
    /// The start script's `[kind] detail`; a file from an older script is taken as words.
    pub fn parse(text: &str) -> Failure {
        let t = text.trim();
        let Some((kind, detail)) = t.strip_prefix('[').and_then(|r| r.split_once("] ")).or_else(|| t.strip_prefix('[').and_then(|r| r.strip_suffix(']')).map(|k| (k, ""))) else {
            return Failure::Other(t.to_string());
        };
        let d = detail.trim().to_string();
        match kind {
            "missing" => Failure::Missing(d),
            "nonode" => Failure::NoNode(d),
            "oldnode" => Failure::OldNode(d),
            "tooold" => Failure::TooOld(d),
            _ => Failure::Other(d),
        }
    }

    /// What the app can do about it: install or update arteffect there (D84), or nothing (Node is the person's to install).
    pub fn fix(&self) -> Option<crate::hostpkg::Fix> {
        match self {
            Failure::Missing(_) => Some(crate::hostpkg::Fix::Install),
            Failure::TooOld(_) => Some(crate::hostpkg::Fix::Update),
            _ => None,
        }
    }
}

/// A host's viewer, as the last look found it.
#[derive(Clone, Debug, PartialEq, Eq)]
pub enum HostViewer {
    /// Its pane runs and hasn't said where it listens yet (started `since` this long ago, as far as we know).
    Starting,
    /// Listening on the host's loopback at `port`, running that build.
    Ready { port: u16, version: String, build: crate::hostpkg::Build },
    /// It couldn't start, or isn't one we can use.
    Failed(Failure),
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
            Some(e) if !e.trim().is_empty() => HostViewer::Failed(Failure::parse(&e)),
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
        return HostViewer::Failed(Failure::TooOld(state.version));
    }
    let build = crate::hostpkg::Build { version: state.version.clone(), commit: state.commit.clone(), committed_at: state.committed_at.clone(), forwarded: state.forwarded };
    HostViewer::Ready { port: state.port, version: state.version, build }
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
    /// Reachable here at `url` (`http://127.0.0.1:<local port>`). `older` says how the host's
    /// arteffect is older than this app's, when it is (an update is offered, D85).
    Ready { url: String, version: String, older: Option<crate::hostpkg::Older> },
    /// It can't run there: the reason in words (with what's needed and how to get it), and
    /// what the app could do about it.
    Failed { text: String, fix: Option<crate::hostpkg::Fix> },
}

impl Seen {
    pub fn failed(text: String) -> Seen {
        Seen::Failed { text, fix: None }
    }
}

/// How long after a failure the viewer isn't started again by itself (Retry does it at once).
const RETRY_AFTER: Duration = Duration::from_secs(300);

/// Keeps one host's viewer running and forwarded, a step per poll of that host (the
/// workbench's poller, or `arteffect-session remote <host> viewer`).
#[derive(Default)]
pub struct Keeper {
    /// When we first saw its pane without a state file.
    started: Option<std::time::Instant>,
    failed: Option<(std::time::Instant, Seen)>,
    /// Who reads the failure text: the app's sidebar, or the CLI (each names its own way to install).
    pub surface: crate::hostpkg::Surface,
    /// The forward last handed out, and whether the link dropped since (its forward is dead).
    port: Option<u16>,
    stale: bool,
    /// This keeper started the viewer since the last retry, so the error file speaks for that start.
    launched: bool,
}

impl Keeper {
    /// Try again now (Retry, Reconnect).
    pub fn retry(&mut self) {
        self.failed = None;
        self.launched = false;
    }

    /// The host's link dropped: the forward we have rides a dead connection.
    pub fn link_lost(&mut self) {
        self.stale = true;
    }

    /// One step, with the host's panes (as just listed) and a control link to it open.
    pub fn poll(&mut self, alias: &str, spec: &NativeSshSpec, client: &PaneClient, ctl: &ControlClient, panes: &[PaneInfo]) -> Seen {
        let cli = std::env::var(CLI_ENV).ok().filter(|s| !s.is_empty());
        let home = std::env::var(HOME_ENV).ok().filter(|s| !s.is_empty());
        let mut seen = look(ctl, panes, home.as_deref());
        // A failure left in the error file counts only for a start this keeper made: one from
        // before (an earlier session, or before arteffect was installed or Retry pressed) starts again.
        if matches!(seen, HostViewer::Failed(_)) && viewer_pane(panes).is_none() && !self.launched {
            seen = HostViewer::Starting;
        }
        match seen {
            HostViewer::Ready { port, version, build } => {
                let older = crate::hostpkg::local().and_then(|l| crate::hostpkg::older(&build, &l));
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
                        Seen::Ready { url, version, older }
                    }
                    Err(e) => Seen::failed(format!("Couldn't forward a port to the viewer on {alias}: {e}")),
                }
            }
            HostViewer::Failed(f) => {
                // Failed a while ago and still failed: try again (after RETRY_AFTER, or Retry).
                if let Some((at, seen)) = &self.failed {
                    if at.elapsed() >= RETRY_AFTER {
                        self.launched = false;
                    }
                    if viewer_pane(panes).is_none() {
                        return seen.clone();
                    }
                }
                // A viewer that runs but won't do (too old): end it, so it doesn't sit there.
                stop(client, panes);
                self.started = None;
                let seen = Seen::Failed { text: crate::hostpkg::explain(&f, alias, crate::hostpkg::local().as_ref(), self.surface), fix: f.fix() };
                self.failed = Some((std::time::Instant::now(), seen.clone()));
                seen
            }
            HostViewer::Starting => {
                if viewer_pane(panes).is_some() {
                    let since = *self.started.get_or_insert_with(std::time::Instant::now);
                    if since.elapsed() < START_GRACE {
                        return Seen::Starting;
                    }
                    stop(client, panes);
                    self.started = None;
                    // An arteffect too old to know --forwarded starts a plain viewer and never says where.
                    let f = Failure::TooOld(format!("it didn't start a viewer for the app within {} s", START_GRACE.as_secs()));
                    let seen = Seen::Failed { text: crate::hostpkg::explain(&f, alias, crate::hostpkg::local().as_ref(), self.surface), fix: f.fix() };
                    self.failed = Some((std::time::Instant::now(), seen.clone()));
                    return seen;
                }
                if let Some((at, seen)) = &self.failed {
                    if at.elapsed() < RETRY_AFTER {
                        return seen.clone();
                    }
                }
                self.failed = None;
                match start(client, ctl, cli.as_deref(), home.as_deref()) {
                    Ok(_) => {
                        self.started = Some(std::time::Instant::now());
                        self.launched = true;
                        Seen::Starting
                    }
                    Err(e) => {
                        let seen = Seen::failed(format!("Couldn't start arteffect's viewer on {alias}: {e}"));
                        self.failed = Some((std::time::Instant::now(), seen.clone()));
                        seen
                    }
                }
            }
        }
    }

    /// The host is let go (D63): end its viewer there and close the forward, so the SSH link can close.
    pub fn release(&mut self, alias: &str, spec: &NativeSshSpec, client: &PaneClient, panes: &[PaneInfo]) {
        stop(client, panes);
        let _ = unforward(spec, alias);
        let surface = self.surface;
        *self = Keeper::default();
        self.surface = surface;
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

    /// D98: the scripts learn the daemon's binary from the pid file in `$TTY7_CONFIG_DIR`, for a
    /// daemon too old to export it; one that exports it wins.
    #[test]
    fn the_scripts_find_the_session_server_running_their_pane() {
        let dir = std::env::temp_dir().join(format!("arteffect-daemon-bin-{}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        // This test process stands in for the daemon.
        std::fs::write(dir.join("daemon.pid"), format!("{}\n", std::process::id())).unwrap();
        let run = |env: &[(&str, &str)]| {
            let mut c = std::process::Command::new("/bin/sh");
            c.args(["-c", &format!("{DAEMON_BIN}printf %s \"$ARTEFFECT_DAEMON_BIN\"")]).env_clear().env("PATH", "/usr/bin:/bin");
            for (k, v) in env {
                c.env(k, v);
            }
            String::from_utf8(c.output().unwrap().stdout).unwrap()
        };
        let me = std::env::current_exe().unwrap().canonicalize().unwrap();
        let found = run(&[("TTY7_CONFIG_DIR", dir.to_str().unwrap())]);
        assert_eq!(std::path::Path::new(&found).canonicalize().unwrap(), me);
        assert_eq!(run(&[("TTY7_CONFIG_DIR", dir.to_str().unwrap()), ("ARTEFFECT_DAEMON_BIN", "/bin/sh")]), "/bin/sh");
        assert_eq!(run(&[]), "", "outside a pane of ours, nothing");
        std::fs::write(dir.join("daemon.pid"), "not a pid\n").unwrap();
        assert_eq!(run(&[("TTY7_CONFIG_DIR", dir.to_str().unwrap())]), "");
        let _ = std::fs::remove_dir_all(&dir);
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
            // The home as the scratch-home argument: what's searched is under it, not the starting HOME.
            .args(["-c", &format!("{FIND}{DAEMON_BIN}{SCRIPT}"), "arteffect-viewer", &state, &err, cli, &home.display().to_string()])
            .env_clear()
            .env("HOME", "/nonexistent")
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
        // No arteffect: "missing" with the Node 22+ installs there, or "nonode" (this box's own Node decides which).
        assert!(err.starts_with("[missing] ") || err.starts_with("[nonode]"), "{err}");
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
        assert!(err.starts_with("[oldnode] ") && err.contains("18.2.0"), "{err}");
        assert_eq!(Failure::parse(&err), Failure::OldNode(format!("{} 18.2.0", home.join(".local/bin/node").display())));
        // What the app installed (D84) wins over a search, with the Node it was installed with.
        let vdir = home.join(".local/share/arteffect/viewer");
        exe(&home.join("prefix/bin/arteffect"), "#!/bin/sh\necho \"ran installed $*\"\n");
        std::fs::write(vdir.join("cli"), format!("{}\n", home.join("prefix/bin/arteffect").display())).unwrap();
        std::fs::write(vdir.join("node"), format!("{}\n", home.join(".nvm/versions/node/v22.1.0/bin/node").display())).unwrap();
        let (out, _) = run_script(&home, "/usr/bin:/bin", "");
        assert!(out.contains("ran installed dev --forwarded"), "{out}");
        std::fs::remove_dir_all(&home).unwrap();
    }
}
