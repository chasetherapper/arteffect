//! Remote workspaces in the workbench (M5, D55, D58–D60): shells on an SSH host from
//! `~/.ssh/config`, run by `arteffect-session` over there and reached through our local
//! daemon's router (tty7-core `RouteTarget::Ssh`). The daemon installs the server on first
//! connect; the consent for that comes back here (`DesktopConfirm`) and the page asks.
//!
//! **Pane ids.** The page and the viewer's sidebar know a shell by one number. A remote
//! pane's id is only unique within its host's daemon, so the page sees
//! `slot(alias) << 40 | pane` (D58): local ids stay as they are (they are small), and a
//! saved layout finds a remote shell again after a restart, as long as the alias is the same.
//!
//! **Watching a host.** A connected host has a poller thread: it lists the host's panes and
//! its agents' states every couple of seconds through the route, and its state is what the
//! sidebar's machine header and the panes' reconnect strip show: connecting, connected,
//! reconnecting n, disconnected (D60).

use std::collections::HashMap;
use std::sync::mpsc;
use std::sync::{Arc, Mutex, OnceLock};
use std::time::{Duration, Instant};

use tty7_core::client::{ControlClient, ControlHello, ControlRequest, PaneClient, PaneInfo, ReplyOk, ShellSpec};
use tty7_core::core::shells::ShellInventory;
use arteffect_session::remote::shell_on_host;
use tty7_core::core::cli_agent::{AgentSessionState, CLIAgent};
use tty7_core::daemon::install::{InstallConfirm, InstallDecision, InstallPhase, InstallProgress, InstallRequest};
use tty7_core::daemon::protocol::{AuthPromptKind, AuthResponse, NativeSshSpec};
use tty7_core::daemon::router::{RouteAuthResponder, RouteTarget};

/// A remote pane's page id is `slot << SHIFT | pane`. 12 bits of slot keep it under 2^53,
/// where a JS number is still exact.
const SHIFT: u32 = 40;
const SLOTS: u64 = 4095;

/// The slot of a host alias: a hash of its name, 1..=4095 (0 is this computer).
pub fn slot(alias: &str) -> u64 {
    let mut h: u32 = 0x811c9dc5;
    for b in alias.bytes() {
        h ^= u32::from(b);
        h = h.wrapping_mul(0x01000193);
    }
    u64::from(h) % SLOTS + 1
}

pub fn page_id(alias: &str, pane: u64) -> u64 {
    (slot(alias) << SHIFT) | (pane & ((1 << SHIFT) - 1))
}

/// A page id's host slot and the pane's own id there; None for a local pane.
pub fn split(id: u64) -> Option<(u64, u64)> {
    let slot = id >> SHIFT;
    (slot != 0).then_some((slot, id & ((1 << SHIFT) - 1)))
}

/// The host alias a slot stands for: a watched host, else any `~/.ssh/config` host (a saved
/// layout's shell, before its host reconnects).
pub fn alias_of(slot_no: u64) -> Option<String> {
    if let Some(a) = remotes().hosts.lock().unwrap().keys().find(|a| slot(a) == slot_no) {
        return Some(a.clone());
    }
    arteffect_session::ssh_config::import_profiles().into_iter().map(|p| p.profile.name).find(|a| slot(a) == slot_no)
}

/// The route to `alias`, as `~/.ssh/config` says to reach it.
pub fn target(alias: &str) -> Result<RouteTarget, String> {
    let spec = arteffect_session::ssh_spec::spec_for_alias(alias).ok_or_else(|| format!("no Host {alias} in ~/.ssh/config"))?;
    Ok(RouteTarget::Ssh(Box::new(spec)))
}

/// A pane client routed to `alias`, only through a daemon that carries the isolated
/// remote engine (D61).
pub fn client(alias: &str) -> Result<PaneClient, String> {
    arteffect_session::remote::daemon_serves_remote()?;
    Ok(PaneClient::routed(target(alias)?))
}

/// A control link to `alias`'s daemon.
fn control(alias: &str) -> Result<ControlClient, String> {
    arteffect_session::remote::daemon_serves_remote()?;
    let hello = ControlHello::host_rpc(tty7_core::daemon::protocol::process_instance(), "arteffect workbench");
    ControlClient::routed(target(alias)?, &hello).map_err(|e| e.to_string())
}

/// How to start the shell picked in Settings on `alias` (`shell_on_host`); None for the host's
/// own default: nothing picked, the host has no such shell, or it couldn't say.
pub fn picked_shell(alias: &str, command: Option<&str>) -> Option<ShellSpec> {
    // What each host has, once asked. Asked again while the picked shell isn't among them.
    static SEEN: Mutex<Option<HashMap<String, ShellInventory>>> = Mutex::new(None);
    let (program, args) = crate::terminal::shell_setting()?;
    let has = |inv: &ShellInventory| shell_on_host(inv, &program, &args, Some("")).is_some();
    let seen = SEEN.lock().unwrap().as_ref().and_then(|m| m.get(alias).cloned()).filter(has);
    let there = match seen {
        Some(inv) => inv,
        None => {
            let asked = control(alias).and_then(|c| {
                let r = c.request(ControlRequest::Shells).map_err(|e| e.to_string());
                c.close();
                r
            });
            match asked {
                Ok(ReplyOk::Shells(inv)) => {
                    SEEN.lock().unwrap().get_or_insert_default().insert(alias.to_string(), inv.clone());
                    inv
                }
                other => {
                    eprintln!("terminal: {alias} didn't say which shells it has ({other:?}); starting its login shell");
                    return None;
                }
            }
        }
    };
    if !has(&there) {
        eprintln!("terminal: {alias} has no {program}; starting its login shell");
    }
    shell_on_host(&there, &program, &args, command)
}

/// The most one file sent to a host may weigh (a daemon message holds 64 MB).
const SEND_MAX: u64 = 50 << 20;
/// How long a sent file stays on the host: cleared by a later send.
const SENT_KEPT: Duration = Duration::from_secs(7 * 24 * 3600);

/// Whether the folder `name` (`<unix ms>-<n>`) of an earlier send is old enough to clear.
fn sent_long_ago(name: &str, now_ms: u128) -> bool {
    name.split_once('-').and_then(|(t, _)| t.parse::<u128>().ok()).is_some_and(|t| t + SENT_KEPT.as_millis() < now_ms)
}

/// Copy `paths` to `~/.local/share/arteffect/drops` on `alias`; their paths there.
pub fn send_files(alias: &str, paths: &[std::path::PathBuf]) -> Result<Vec<String>, String> {
    // Every file is checked before any is sent.
    let mut files = Vec::new();
    for p in paths {
        let name = p.file_name().map(|n| n.to_string_lossy().into_owned()).ok_or_else(|| format!("{} has no name", p.display()))?;
        let meta = std::fs::metadata(p).map_err(|e| format!("{name}: {e}"))?;
        if !meta.is_file() {
            return Err(format!("{name} is a folder; only files can be copied to {alias}"));
        }
        if meta.len() > SEND_MAX {
            return Err(format!("{name} is over {} MB; copy it to {alias} another way", SEND_MAX >> 20));
        }
        files.push((name, p));
    }
    let ctl = control(alias)?;
    let base = format!("{}/.local/share/arteffect/drops", ctl.hello().home.trim_end_matches('/'));
    let now = std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map_or(0, |d| d.as_millis());
    let send = || {
        let mut sent = Vec::new();
        for (i, (name, path)) in files.iter().enumerate() {
            let bytes = std::fs::read(path).map_err(|e| format!("{name}: {e}"))?;
            let dir = format!("{base}/{now}-{i}");
            ctl.request(ControlRequest::CreateDir { path: dir.clone(), recursive: true }).map_err(|e| format!("couldn't make {dir} on {alias}: {e}"))?;
            let to = format!("{dir}/{name}");
            ctl.request_with_deadline(ControlRequest::WriteFile { path: to.clone() }, &bytes, Duration::from_secs(180))
                .map_err(|e| format!("copying {name} to {alias}: {e}"))?;
            sent.push(to);
        }
        Ok(sent)
    };
    let sent = send();
    if let Ok(ReplyOk::Entries(old)) = ctl.request(ControlRequest::ReadDir { dir: base.clone(), root: None }) {
        for e in old.iter().filter(|e| sent_long_ago(&e.name, now)) {
            let _ = ctl.request(ControlRequest::Remove { path: format!("{base}/{}", e.name), recursive: true });
        }
    }
    ctl.close();
    sent
}

#[derive(Clone, Debug, PartialEq, Eq, serde::Serialize)]
#[serde(rename_all = "lowercase", tag = "state")]
pub enum Link {
    Connecting,
    Connected,
    /// Lost after being connected; `n` attempts so far.
    Reconnecting { n: u32 },
    /// Gave up for now (several failures, or the install was declined); retried slowly, or
    /// at once with Retry.
    Disconnected,
}

/// An install waiting on the person (D59): what goes where, from where, and its sha256.
#[derive(Clone, Debug, serde::Serialize)]
pub struct Ask {
    pub id: u64,
    pub host: String,
    pub path: String,
    pub source: String,
    pub size: u64,
    pub sha256: String,
}

struct Host {
    label: String,
    link: Link,
    error: Option<String>,
    /// Install or upload progress, 0..1, while one runs.
    progress: Option<f32>,
    panes: Vec<PaneInfo>,
    agents: HashMap<u64, (Option<CLIAgent>, AgentSessionState)>,
    /// Where each shell is over there now and the git repo it's in, asked of the host's daemon
    /// every poll (arteffect_session::remote::pane_places), so its shells group by repo (D64, D65).
    places: HashMap<u64, arteffect_session::remote::PanePlace>,
    /// The host's server is ours and older than what this app would install (D69), with every
    /// live shell its daemon runs (they end if it is updated): (pane, title).
    update: Option<(arteffect_session::servers::ServerUpdate, Vec<(u64, String)>)>,
    /// An update is running.
    updating: bool,
    /// Its arteffect viewer for remote exhibits (D74-D78), as the last poll left it; None
    /// until the host is connected.
    viewer: Option<arteffect_session::viewer::Seen>,
    /// arteffect itself on the host (D83-D86): the tarball and probe the dialog showed, and an
    /// install's progress while one runs.
    pkg: Option<Plan>,
    installing: Option<arteffect_session::hostpkg::Phase>,
    /// Bumped to make the poller try again now.
    kick: u64,
    stop: bool,
}

pub struct Remotes {
    hosts: Mutex<HashMap<String, Host>>,
    asks: Mutex<Vec<(Ask, mpsc::Sender<bool>)>>,
    next_ask: Mutex<u64>,
    /// Host key questions waiting on the person; a changed key's notice has no sender.
    key_asks: Mutex<Vec<(KeyAsk, Option<mpsc::Sender<bool>>)>>,
}

pub fn remotes() -> &'static Remotes {
    static R: OnceLock<Remotes> = OnceLock::new();
    R.get_or_init(|| Remotes { hosts: Mutex::new(HashMap::new()), asks: Mutex::new(Vec::new()), next_ask: Mutex::new(1), key_asks: Mutex::new(Vec::new()) })
}

fn label(spec: &NativeSshSpec) -> String {
    let at = if spec.user.is_empty() { spec.host.clone() } else { format!("{}@{}", spec.user, spec.host) };
    if spec.port == 22 { at } else { format!("{at}:{}", spec.port) }
}

/// The consent and progress hooks for installs on our routes. Set once, at start.
pub fn install_hooks() {
    tty7_core::daemon::install::set_install_confirm(Arc::new(DesktopConfirm));
    tty7_core::daemon::install::set_install_progress(Arc::new(DesktopProgress));
    tty7_core::daemon::router::set_route_auth_responder(Arc::new(DesktopAuth));
}

/// A host key the person is asked about. `changed` is a key that differs from the one
/// on file: never accepted from here (as OpenSSH refuses it), only explained.
#[derive(Clone, Debug, serde::Serialize)]
pub struct KeyAsk {
    pub id: u64,
    pub host: String,
    pub target: String,
    pub algorithm: String,
    pub fingerprint: String,
    pub changed: bool,
    /// The fingerprint on file, for a changed key.
    pub old_fingerprint: Option<String>,
    /// The algorithm the host is on file under, when only the algorithm is new.
    pub known_as: Option<String>,
}

/// The daemon's auth questions on our routes. Without this, tty7-core's default cancels
/// every one, so a host missing from ~/.ssh/known_hosts could never connect. Host keys
/// go to the page; passwords and passphrases stay unsupported (keys come from ssh-agent or
/// unencrypted files, see ssh_spec.rs), so those are cancelled as before.
struct DesktopAuth;
impl RouteAuthResponder for DesktopAuth {
    fn respond(&self, machine: &RouteTarget, prompt: &AuthPromptKind) -> AuthResponse {
        let (host, port, algorithm, fingerprint, old, known_as) = match prompt {
            AuthPromptKind::HostKeyUnknown { host, port, algorithm, fingerprint_sha256, previously_known_as } => {
                (host, *port, algorithm, fingerprint_sha256, None, previously_known_as.clone())
            }
            AuthPromptKind::HostKeyChanged { host, port, algorithm, fingerprint_sha256, old_fingerprint_sha256 } => {
                (host, *port, algorithm, fingerprint_sha256, Some(old_fingerprint_sha256.clone()), None)
            }
            _ => return AuthResponse::Cancelled,
        };
        let alias = match machine {
            RouteTarget::Ssh(spec) => host_for_request(&label(spec)),
            _ => host.clone(),
        };
        let id = {
            let mut n = remotes().next_ask.lock().unwrap();
            *n += 1;
            *n
        };
        let target = if port == 22 { host.clone() } else { format!("[{host}]:{port}") };
        let changed = old.is_some();
        let ask = KeyAsk { id, host: alias.clone(), target, algorithm: algorithm.clone(), fingerprint: fingerprint.clone(), changed, old_fingerprint: old, known_as };
        if changed {
            // Refused now; the notice stays (one per host) until the page closes it.
            let mut asks = remotes().key_asks.lock().unwrap();
            asks.retain(|(a, _)| a.host != alias);
            asks.push((ask, None));
            return AuthResponse::Cancelled;
        }
        let (tx, rx) = mpsc::channel();
        remotes().key_asks.lock().unwrap().push((ask, Some(tx)));
        // The daemon's prompt broker gives up at 120s; answer a little before that.
        let ok = rx.recv_timeout(Duration::from_secs(110)).unwrap_or(false);
        remotes().key_asks.lock().unwrap().retain(|(a, _)| a.id != id);
        if ok { AuthResponse::HostKeyDecision { accept: true, remember: true } } else { AuthResponse::Cancelled }
    }
}

/// The page's answer to a host key question (or the close of a changed key's notice). It
/// answers every question waiting on the same key, since several connections to one host
/// (its poller, a new shell) can ask at once.
pub fn host_key_answer(id: u64, accept: bool) {
    let mut asks = remotes().key_asks.lock().unwrap();
    let Some((host, fingerprint, changed)) = asks.iter().find(|(a, _)| a.id == id).map(|(a, _)| (a.host.clone(), a.fingerprint.clone(), a.changed)) else { return };
    if changed {
        asks.retain(|(a, _)| a.id != id);
        return;
    }
    for (a, tx) in asks.iter() {
        if let (true, Some(tx)) = (a.host == host && a.fingerprint == fingerprint, tx) {
            let _ = tx.send(accept);
        }
    }
}

/// Asks the page (D59): the request waits in `asks` until `answer` or a timeout. The
/// daemon's relay gives up at 240s, so this declines a little before that.
struct DesktopConfirm;
impl InstallConfirm for DesktopConfirm {
    fn confirm(&self, r: &InstallRequest) -> InstallDecision {
        let (tx, rx) = mpsc::channel();
        let id = {
            let mut n = remotes().next_ask.lock().unwrap();
            *n += 1;
            *n
        };
        let alias = host_for_request(&r.host);
        let ask = Ask { id, host: alias, path: r.remote_path.clone(), source: r.source_url.clone(), size: r.size_bytes, sha256: r.sha256.clone() };
        remotes().asks.lock().unwrap().push((ask, tx));
        let ok = rx.recv_timeout(Duration::from_secs(220)).unwrap_or(false);
        remotes().asks.lock().unwrap().retain(|(a, _)| a.id != id);
        if ok { InstallDecision::Approve } else { InstallDecision::Decline }
    }
}

/// The install request names the connection (`user@host:port`); the page knows aliases.
fn host_for_request(conn: &str) -> String {
    let hosts = remotes().hosts.lock().unwrap();
    for (alias, h) in hosts.iter() {
        if conn.contains(&h.label) || conn == alias {
            return alias.clone();
        }
    }
    conn.to_string()
}

struct DesktopProgress;
impl InstallProgress for DesktopProgress {
    fn report(&self, conn: &str, phase: InstallPhase) {
        let alias = host_for_request(conn);
        if let Some(h) = remotes().hosts.lock().unwrap().get_mut(&alias) {
            h.progress = match phase {
                InstallPhase::Restarting => None,
                p => p.fraction(),
            };
        }
    }
}

/// The page's answer to an install question.
pub fn answer(id: u64, approve: bool) {
    let asks = remotes().asks.lock().unwrap();
    if let Some((_, tx)) = asks.iter().find(|(a, _)| a.id == id) {
        let _ = tx.send(approve);
    }
}

/// Start watching `alias` (idempotent); with a host already watched, try it again now.
pub fn connect(alias: &str) -> Result<(), String> {
    let spec = arteffect_session::ssh_spec::spec_for_alias(alias).ok_or_else(|| format!("no Host {alias} in ~/.ssh/config"))?;
    let mut hosts = remotes().hosts.lock().unwrap();
    if let Some(h) = hosts.get_mut(alias) {
        h.kick += 1;
        h.stop = false;
        if h.link == Link::Disconnected {
            h.link = Link::Connecting;
        }
        return Ok(());
    }
    hosts.insert(
        alias.to_string(),
        Host { label: label(&spec), link: Link::Connecting, error: None, progress: None, panes: Vec::new(), agents: HashMap::new(), places: HashMap::new(), update: None, updating: false, viewer: None, pkg: None, installing: None, kick: 0, stop: false },
    );
    let alias = alias.to_string();
    std::thread::Builder::new().name(format!("remote-{alias}")).spawn(move || poll(alias)).map_err(|e| e.to_string())?;
    Ok(())
}

/// Put the build this app would install now on `alias` over its server, and restart it (D69):
/// tty7-core's `RouteAction::UpdateServer`. Every shell its daemon runs ends; the page said so.
pub fn update(alias: &str) -> Result<(), String> {
    let spec = arteffect_session::ssh_spec::spec_for_alias(alias).ok_or_else(|| format!("no Host {alias} in ~/.ssh/config"))?;
    let set = |on: bool| {
        if let Some(h) = remotes().hosts.lock().unwrap().get_mut(alias) {
            h.updating = on;
            if !on {
                h.update = None;
                h.progress = None;
                h.kick += 1;
            }
        }
    };
    set(true);
    let r = arteffect_session::servers::update_server(&spec);
    set(false);
    r
}

// ---- arteffect itself on the host (D83-D86) ---------------------------------------------

/// The local viewer, which is this app's arteffect: it describes and packs itself.
static VIEWER_URL: Mutex<Option<String>> = Mutex::new(None);

/// The app found its viewer: learn this app's arteffect from it now and every 10 minutes, so a
/// host's failure can say what's needed and an older host can be offered an update.
pub fn set_viewer_url(url: &str) {
    let first = VIEWER_URL.lock().unwrap().replace(url.to_string()).is_none();
    if first {
        let _ = std::thread::Builder::new().name("arteffect-self".into()).spawn(|| loop {
            if let Ok(l) = local_from_viewer() {
                arteffect_session::hostpkg::set_local(Some(l));
            }
            std::thread::sleep(Duration::from_secs(600));
        });
    }
}

fn viewer_agent(timeout: Duration) -> ureq::Agent {
    ureq::Agent::config_builder().timeout_global(Some(timeout)).http_status_as_error(false).build().new_agent()
}

fn local_from_viewer() -> Result<arteffect_session::hostpkg::Local, String> {
    let url = VIEWER_URL.lock().unwrap().clone().ok_or("the viewer isn't running")?;
    let mut res = viewer_agent(Duration::from_secs(15)).get(&format!("{url}/api/self")).call().map_err(|e| e.to_string())?;
    if res.status() != 200 {
        return Err(format!("the viewer at {url} doesn't describe itself (HTTP {}): an arteffect from before `self`", res.status()));
    }
    res.body_mut().read_json().map_err(|e| e.to_string())
}

fn pack_from_viewer() -> Result<arteffect_session::hostpkg::Packed, String> {
    let url = VIEWER_URL.lock().unwrap().clone().ok_or("the viewer isn't running")?;
    let mut res = viewer_agent(Duration::from_secs(600))
        .post(&format!("{url}/api/self/pack"))
        .header("x-arteffect", "1")
        .header("content-type", "application/json")
        .send("{}")
        .map_err(|e| e.to_string())?;
    let v: serde_json::Value = res.body_mut().read_json().map_err(|e| e.to_string())?;
    if res.status() != 200 {
        return Err(v["error"].as_str().map(str::to_string).unwrap_or_else(|| format!("HTTP {}", res.status())));
    }
    serde_json::from_value(v).map_err(|e| e.to_string())
}

/// What the Install dialog showed: install exactly that.
#[derive(Clone)]
struct Plan {
    packed: arteffect_session::hostpkg::Packed,
    probe: arteffect_session::hostpkg::Probe,
}

/// For the Install / Update dialog: this app's arteffect packed (file, size, sha256), the host's
/// Node installs ranked (the one its agents use first) with the npm command each would run, and
/// what's there now. Packs and probes at once; nothing is written on the host but the probe's file.
pub fn arteffect_plan(alias: &str) -> Result<serde_json::Value, String> {
    use arteffect_session::hostpkg;
    let pids: Vec<u32> = remotes().hosts.lock().unwrap().get(alias).map(|h| h.places.values().flat_map(|p| p.pids.iter().copied()).collect()).unwrap_or_default();
    let packing = std::thread::spawn(pack_from_viewer);
    let local = local_from_viewer();
    if let Ok(l) = &local {
        hostpkg::set_local(Some(l.clone()));
    }
    let c = client(alias)?;
    let hello = ControlHello::host_rpc(tty7_core::daemon::protocol::process_instance(), "arteffect workbench");
    let ctl = ControlClient::routed(target(alias)?, &hello).map_err(|e| e.to_string())?;
    let probe = hostpkg::probe(&c, &ctl, &pids);
    ctl.close();
    let probe = probe?;
    let packed = packing.join().map_err(|_| "packing panicked".to_string())??;
    let scratch = std::env::var(arteffect_session::viewer::HOME_ENV).ok().filter(|s| !s.is_empty());
    let home = scratch.clone().unwrap_or_else(|| probe.home.clone());
    let remote = hostpkg::remote_tgz(&home, &packed);
    let nodes: Vec<serde_json::Value> = probe
        .nodes
        .iter()
        .map(|n| {
            let mut v = serde_json::to_value(n).unwrap_or_default();
            v["command"] = serde_json::json!(hostpkg::command_line(n, &remote, scratch.is_some()));
            v
        })
        .collect();
    let out = serde_json::json!({
        "alias": alias,
        "local": local.as_ref().ok(),
        "localError": local.as_ref().err(),
        "packed": packed,
        "copyTo": remote,
        "nodes": nodes,
        "pick": probe.pick,
        "viewer": probe.viewer.as_ref().map(|(bin, node, build)| serde_json::json!({ "bin": bin, "node": node, "build": build })),
        "scratch": scratch,
    });
    if let Some(h) = remotes().hosts.lock().unwrap().get_mut(alias) {
        h.pkg = Some(Plan { packed, probe });
    }
    Ok(out)
}

/// Install what the dialog showed with the Node the person picked (by path), then end the
/// host's viewer so the next poll starts the new one. Progress is in `hosts_json` meanwhile.
pub fn install_arteffect(alias: &str, node: &str, setup: bool) -> Result<serde_json::Value, String> {
    use arteffect_session::hostpkg;
    let plan = remotes().hosts.lock().unwrap().get(alias).and_then(|h| h.pkg.clone()).ok_or("nothing to install: open the dialog again")?;
    let chosen = plan.probe.nodes.iter().find(|n| n.node == node).ok_or_else(|| format!("{node} isn't one of the host's Node installs"))?;
    let set = |p: Option<hostpkg::Phase>| {
        if let Some(h) = remotes().hosts.lock().unwrap().get_mut(alias) {
            h.installing = p;
        }
    };
    set(Some(hostpkg::Phase::Uploading { done: 0, total: plan.packed.size }));
    let c = client(alias)?;
    let hello = ControlHello::host_rpc(tty7_core::daemon::protocol::process_instance(), "arteffect workbench");
    let r = ControlClient::routed(target(alias)?, &hello).map_err(|e| e.to_string()).and_then(|ctl| {
        let r = hostpkg::install(&c, &ctl, &plan.packed, chosen, setup, &|p| set(Some(p)));
        ctl.close();
        r
    });
    set(None);
    let done = r?;
    // The viewer running there (if any) is the old arteffect: end it; the poller starts the new one.
    let panes = c.list().unwrap_or_default();
    arteffect_session::viewer::stop(&c, &panes);
    if let Some(h) = remotes().hosts.lock().unwrap().get_mut(alias) {
        h.pkg = None;
        h.viewer = Some(arteffect_session::viewer::Seen::Starting);
        h.kick += 1;
    }
    Ok(serde_json::to_value(done).unwrap_or_default())
}

/// Stop watching `alias`. Its shells keep running over there.
pub fn forget(alias: &str) {
    if let Some(h) = remotes().hosts.lock().unwrap().get_mut(alias) {
        h.stop = true;
    }
}

/// Connected state for the next poll, from how the last one went.
fn next_link(was: &Link, ok: bool, failures: u32) -> Link {
    match (ok, was) {
        (true, _) => Link::Connected,
        (false, Link::Connected) | (false, Link::Reconnecting { .. }) if failures <= RETRIES => Link::Reconnecting { n: failures },
        (false, Link::Connecting) if failures < 2 => Link::Connecting,
        _ => Link::Disconnected,
    }
}

/// Failures in a row before a lost host reads as disconnected (it is still retried, slower).
const RETRIES: u32 = 5;

fn poll(alias: String) {
    let mut failures = 0u32;
    let mut seen_kick = 0;
    // The host's viewer for remote exhibits, kept up a step per poll (D74-D78).
    let mut keeper = arteffect_session::viewer::Keeper::default();
    loop {
        let (stop, kick) = match remotes().hosts.lock().unwrap().get(&alias) {
            Some(h) => (h.stop, h.kick),
            None => return,
        };
        if stop {
            // Let go (D63): its viewer ends there and its forward closes, so nothing holds the link.
            if let (Ok(c), Some(spec)) = (client(&alias), arteffect_session::ssh_spec::spec_for_alias(&alias)) {
                let panes = c.list().unwrap_or_default();
                keeper.release(&alias, &spec, &c, &panes);
            }
            remotes().hosts.lock().unwrap().remove(&alias);
            return;
        }
        if kick != seen_kick {
            seen_kick = kick;
            failures = 0;
            keeper.retry();
        }
        let result = client(&alias).and_then(|c| c.list().map_err(|e| e.to_string()));
        let listed: Vec<(u64, Option<std::path::PathBuf>)> = match &result {
            Ok(panes) => panes.iter().filter(|p| p.alive && p.owner.as_deref() == Some(crate::terminal::OWNER)).map(|p| (p.pane_id, p.cwd.clone())).collect(),
            Err(_) => Vec::new(),
        };
        let (agents, places, viewer) = match &result {
            Ok(panes) => host_info(&alias, &listed, panes, &mut keeper).map(|(a, p, v)| (a, p, Some(v))).unwrap_or_default(),
            Err(_) => {
                keeper.link_lost();
                Default::default()
            }
        };
        // What runs there against what this app would install now (D69): the daemon's report on
        // the connection, with the local side worked out again so a rebuild here shows at once.
        let update = match &result {
            Ok(panes) => arteffect_session::ssh_spec::spec_for_alias(&alias)
                .and_then(|spec| arteffect_session::servers::report_for(&spec, arteffect_session::session_bin().as_deref()))
                .and_then(|r| r.update())
                .map(|u| (u, panes.iter().filter(|p| p.alive).map(|p| (p.pane_id, p.osc_title.clone().filter(|t| !t.is_empty()).unwrap_or_else(|| p.title.clone()))).collect())),
            Err(_) => None,
        };
        {
            let mut hosts = remotes().hosts.lock().unwrap();
            let Some(h) = hosts.get_mut(&alias) else { return };
            match result {
                Ok(panes) => {
                    failures = 0;
                    h.link = Link::Connected;
                    h.error = None;
                    h.panes = panes.into_iter().filter(|p| p.alive && p.owner.as_deref() == Some(crate::terminal::OWNER)).collect();
                    h.agents = agents;
                    h.places = merge_places(&h.places, places, &mut h.panes);
                    h.update = update;
                    if viewer.is_some() {
                        h.viewer = viewer;
                    }
                }
                Err(e) => {
                    failures += 1;
                    let declined = e.contains("was not confirmed");
                    h.link = if declined { Link::Disconnected } else { next_link(&h.link, false, failures) };
                    h.error = Some(e);
                }
            }
        }
        // Connected: every 2s. Failing: back off 1, 2, 4, 8, then every 15s.
        let wait = Duration::from_secs(match failures {
            0 => 2,
            n if n <= RETRIES => 1 << (n - 1).min(3),
            _ => 15,
        });
        let until = Instant::now() + wait;
        while Instant::now() < until {
            std::thread::sleep(Duration::from_millis(200));
            match remotes().hosts.lock().unwrap().get(&alias) {
                Some(h) if h.stop || h.kick != seen_kick => break,
                Some(_) => {}
                None => return,
            }
        }
    }
}

/// One control link to the host's daemon: its agents' states, and where each listed shell is
/// and the repo it's in there (D65: read fresh, not the daemon's lagging cwd).
type AgentMap = HashMap<u64, (Option<CLIAgent>, AgentSessionState)>;
type Places = HashMap<u64, arteffect_session::remote::PanePlace>;
fn host_info(alias: &str, listed: &[(u64, Option<std::path::PathBuf>)], all: &[PaneInfo], keeper: &mut arteffect_session::viewer::Keeper) -> Result<(AgentMap, Places, arteffect_session::viewer::Seen), String> {
    arteffect_session::remote::daemon_serves_remote()?;
    let hello = ControlHello::host_rpc(tty7_core::daemon::protocol::process_instance(), "arteffect workbench");
    let c = ControlClient::routed(target(alias)?, &hello).map_err(|e| e.to_string())?;
    let reply = c.request(ControlRequest::AgentStates);
    let places = arteffect_session::remote::pane_places(&mut |r| c.request(r), listed);
    // With this link open the SSH connection is up, which the forward needs.
    let viewer = match arteffect_session::ssh_spec::spec_for_alias(alias) {
        Some(spec) => keeper.poll(alias, &spec, &client(alias)?, &c, all),
        None => arteffect_session::viewer::Seen::failed(format!("no Host {alias} in ~/.ssh/config")),
    };
    c.close();
    let agents = match reply.map_err(|e| e.to_string())? {
        ReplyOk::AgentStates(states) => states.into_iter().map(|s| (s.pane_id, (s.agent, s.state))).collect(),
        other => return Err(format!("unexpected reply {other:?}")),
    };
    Ok((agents, places, viewer))
}

/// This poll's places over the last ones: a shell's fresh folder replaces the listed one (so
/// the page, splits beside it and the sidebar all see where it is now); a repo the host
/// couldn't answer for this time keeps the last answer instead of flickering out of its group.
fn merge_places(was: &Places, now: Places, panes: &mut [PaneInfo]) -> Places {
    let mut out = Places::new();
    for p in panes.iter_mut() {
        let Some(mut place) = now.get(&p.pane_id).cloned() else {
            if let Some(old) = was.get(&p.pane_id) {
                out.insert(p.pane_id, old.clone());
            }
            continue;
        };
        if place.repo.is_none() {
            place.repo = was.get(&p.pane_id).and_then(|o| o.repo.clone());
        }
        if place.cwd.is_some() {
            p.cwd = place.cwd.clone();
        }
        out.insert(p.pane_id, place);
    }
    out
}

/// The repo a host's shell is in over there, if the poller knows it.
fn repo_of(h: &Host, p: &PaneInfo) -> Option<String> {
    h.places.get(&p.pane_id).and_then(|pl| pl.repo.clone().flatten())
}

/// Every watched host's state, for the page: its machine header, strips and install asks.
pub fn hosts_json() -> serde_json::Value {
    let hosts = remotes().hosts.lock().unwrap();
    let asks = remotes().asks.lock().unwrap();
    let key_asks = remotes().key_asks.lock().unwrap();
    let mut list: Vec<_> = hosts
        .iter()
        .filter(|(_, h)| !h.stop)
        .map(|(alias, h)| {
            serde_json::json!({
                "alias": alias,
                "slot": slot(alias),
                "label": h.label,
                "link": h.link,
                "error": h.error,
                "progress": h.progress,
                "ask": asks.iter().find(|(a, _)| &a.host == alias).map(|(a, _)| a),
                "hostkey": key_asks.iter().find(|(a, _)| &a.host == alias).map(|(a, _)| a),
                "updating": h.updating,
                "installing": h.installing,
                "viewer": viewer_json(h),
                "update": h.update.as_ref().filter(|_| !h.updating).map(|(u, shells)| serde_json::json!({
                    "old_sha256": u.old_sha256,
                    "old_exe": u.old_exe,
                    "new_sha256": u.new_sha256,
                    "source": u.new_origin,
                    "size": u.new_size,
                    "shells": shells.iter().map(|(pane, title)| serde_json::json!({ "pane": page_id(alias, *pane), "title": title })).collect::<Vec<_>>(),
                })),
            })
        })
        .collect();
    list.sort_by(|a, b| a["alias"].as_str().cmp(&b["alias"].as_str()));
    serde_json::Value::Array(list)
}

/// The host's viewer for the page (remote exhibits): only while the host is connected.
fn viewer_json(h: &Host) -> serde_json::Value {
    use arteffect_session::viewer::Seen;
    if h.link != Link::Connected {
        return serde_json::Value::Null;
    }
    match &h.viewer {
        Some(Seen::Ready { url, version, older }) => serde_json::json!({ "state": "ready", "url": url, "version": version, "older": older }),
        Some(Seen::Failed { text, fix }) => serde_json::json!({ "state": "failed", "error": text, "fix": fix }),
        Some(Seen::Starting) | None => serde_json::json!({ "state": "starting" }),
    }
}

/// The `~/.ssh/config` hosts, for the + menu's "Shell on…".
pub fn config_hosts_json() -> serde_json::Value {
    let watched = remotes().hosts.lock().unwrap();
    serde_json::Value::Array(
        arteffect_session::ssh_spec::config_hosts()
            .into_iter()
            .map(|(alias, spec)| serde_json::json!({ "alias": alias, "label": label(&spec), "watched": watched.get(&alias).is_some_and(|h| !h.stop) }))
            .collect(),
    )
}

/// The watched hosts' shells as the page lists them (terminal.rs term_panes's shape).
pub fn panes_json(agent_json: impl Fn(CLIAgent) -> serde_json::Value, status_json: impl Fn(&AgentSessionState) -> serde_json::Value) -> Vec<serde_json::Value> {
    let hosts = remotes().hosts.lock().unwrap();
    let mut out = Vec::new();
    for (alias, h) in hosts.iter().filter(|(_, h)| !h.stop) {
        for p in &h.panes {
            let st = h.agents.get(&p.pane_id);
            out.push(serde_json::json!({
                "pane": page_id(alias, p.pane_id),
                "host": alias,
                "title": p.osc_title.clone().filter(|t| !t.is_empty()).unwrap_or_else(|| p.title.clone()),
                "cwd": p.cwd,
                "repo": repo_of(h, p),
                "agent": st.and_then(|(a, _)| a.map(&agent_json)),
                // The host's pids: the viewer sends them on to that host's viewer, never matches them here (D77).
                "pids": h.places.get(&p.pane_id).map(|pl| pl.pids.clone()).unwrap_or_default(),
                "status": st.map(|(_, s)| status_json(s)),
            }));
        }
    }
    out
}

/// A watched host's live pane, by its id there (for `cwd_of` and kill checks).
pub fn cached_pane(alias: &str, pane: u64) -> Option<PaneInfo> {
    remotes().hosts.lock().unwrap().get(alias)?.panes.iter().find(|p| p.pane_id == pane).cloned()
}

/// Where a host's shell is, for a notification: `repo@host` in a repo there, else the host.
fn place(alias: &str, h: &Host, p: &PaneInfo) -> String {
    match repo_of(h, p).as_deref().and_then(|r| r.rsplit('/').find(|s| !s.is_empty())) {
        Some(name) => format!("{name}@{alias}"),
        None => alias.to_string(),
    }
}

/// The agents on watched hosts that need the person or finished, as status.rs's notifier
/// reads local ones: (page id, where, title, agent, state).
pub fn agent_rows() -> Vec<(u64, String, String, Option<CLIAgent>, AgentSessionState)> {
    let hosts = remotes().hosts.lock().unwrap();
    let mut out = Vec::new();
    for (alias, h) in hosts.iter().filter(|(_, h)| !h.stop) {
        for p in &h.panes {
            if let Some((a, s)) = h.agents.get(&p.pane_id) {
                out.push((page_id(alias, p.pane_id), place(alias, h, p), p.osc_title.clone().filter(|t| !t.is_empty()).unwrap_or_else(|| p.title.clone()), *a, s.clone()));
            }
        }
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_old_sends_are_cleared() {
        let week = SENT_KEPT.as_millis();
        assert!(sent_long_ago("1000-0", week + 1001));
        assert!(!sent_long_ago("1000-0", week + 1000));
        assert!(!sent_long_ago("notes", u128::MAX) && !sent_long_ago("my-folder", u128::MAX));
    }

    #[test]
    fn page_ids_keep_local_panes_and_tell_hosts_apart() {
        assert_eq!(split(7), None, "a local pane keeps its id");
        let id = page_id("work", 7);
        assert!(id < (1u64 << 53), "exact as a JS number");
        assert_eq!(split(id), Some((slot("work"), 7)));
        assert_ne!(slot("work"), slot("liszt"));
        assert!((1..=SLOTS).contains(&slot("")));
    }

    #[test]
    fn a_shell_in_a_repo_over_there_is_placed_as_repo_at_host() {
        use arteffect_session::remote::PanePlace;
        let mut h = Host { label: String::new(), link: Link::Connected, error: None, progress: None, panes: Vec::new(), agents: HashMap::new(), places: HashMap::new(), update: None, updating: false, viewer: None, pkg: None, installing: None, kick: 0, stop: false };
        let pane = |id: u64, cwd: Option<&str>| PaneInfo { pane_id: id, cwd: cwd.map(Into::into), title: String::new(), osc_title: None, alive: true, owner: None };
        h.places.insert(1, PanePlace { cwd: Some("/home/joey/src/arteffect/web".into()), repo: Some(Some("/home/joey/src/arteffect".into())), pids: vec![] });
        h.places.insert(2, PanePlace { cwd: Some("/home/joey".into()), repo: Some(None), pids: vec![] });
        assert_eq!(repo_of(&h, &pane(1, None)).as_deref(), Some("/home/joey/src/arteffect"));
        assert_eq!(place("work", &h, &pane(1, None)), "arteffect@work");
        assert_eq!(place("work", &h, &pane(2, None)), "work");
        assert_eq!(place("work", &h, &pane(3, None)), "work", "not asked yet");
    }

    /// D65: the fresh folder replaces the daemon's lagging one; a repo the host couldn't
    /// answer for this poll keeps the last answer; a shell left out of this poll keeps its place.
    #[test]
    fn a_poll_places_shells_where_they_are_now() {
        use arteffect_session::remote::PanePlace;
        let pane = |id: u64, cwd: &str| PaneInfo { pane_id: id, cwd: Some(cwd.into()), title: String::new(), osc_title: None, alive: true, owner: None };
        let mut panes = vec![pane(1, "/home/joey"), pane(2, "/srv"), pane(3, "/tmp")];
        let was: Places = [(2, PanePlace { cwd: Some("/srv".into()), repo: Some(Some("/srv".into())), pids: vec![] }), (3, PanePlace { cwd: Some("/tmp".into()), repo: Some(None), pids: vec![] })].into();
        let now: Places = [(1, PanePlace { cwd: Some("/home/joey/projects/chat".into()), repo: Some(Some("/home/joey/projects/chat".into())), pids: vec![] }), (2, PanePlace { cwd: Some("/srv".into()), repo: None, pids: vec![] })].into();
        let got = merge_places(&was, now, &mut panes);
        assert_eq!(panes[0].cwd.as_deref(), Some(std::path::Path::new("/home/joey/projects/chat")));
        assert_eq!(got[&1].repo, Some(Some("/home/joey/projects/chat".into())));
        assert_eq!(got[&2].repo, Some(Some("/srv".into())), "kept, not flickered to none");
        assert_eq!(got[&3].repo, Some(None));
    }

    #[test]
    fn a_lost_host_reconnects_then_reads_disconnected() {
        assert_eq!(next_link(&Link::Connecting, false, 1), Link::Connecting);
        assert_eq!(next_link(&Link::Connecting, false, 2), Link::Disconnected);
        assert_eq!(next_link(&Link::Connected, false, 1), Link::Reconnecting { n: 1 });
        assert_eq!(next_link(&Link::Reconnecting { n: 1 }, false, 3), Link::Reconnecting { n: 3 });
        assert_eq!(next_link(&Link::Reconnecting { n: 5 }, false, RETRIES + 1), Link::Disconnected);
        assert_eq!(next_link(&Link::Disconnected, true, 0), Link::Connected);
    }
}
