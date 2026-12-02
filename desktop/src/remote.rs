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

use tty7_core::client::{ControlClient, ControlHello, ControlRequest, PaneClient, PaneInfo, ReplyOk};
use tty7_core::core::cli_agent::{AgentSessionState, CLIAgent};
use tty7_core::daemon::install::{InstallConfirm, InstallDecision, InstallPhase, InstallProgress, InstallRequest};
use tty7_core::daemon::protocol::NativeSshSpec;
use tty7_core::daemon::router::RouteTarget;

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
    /// The git repo each shell folder is in over there (None: in none), asked of the host's
    /// daemon (RepoRoot, as tty7's remote workspaces do), so its shells group by repo (D31, D64).
    repos: HashMap<std::path::PathBuf, Option<String>>,
    /// Bumped to make the poller try again now.
    kick: u64,
    stop: bool,
}

pub struct Remotes {
    hosts: Mutex<HashMap<String, Host>>,
    asks: Mutex<Vec<(Ask, mpsc::Sender<bool>)>>,
    next_ask: Mutex<u64>,
}

pub fn remotes() -> &'static Remotes {
    static R: OnceLock<Remotes> = OnceLock::new();
    R.get_or_init(|| Remotes { hosts: Mutex::new(HashMap::new()), asks: Mutex::new(Vec::new()), next_ask: Mutex::new(1) })
}

fn label(spec: &NativeSshSpec) -> String {
    let at = if spec.user.is_empty() { spec.host.clone() } else { format!("{}@{}", spec.user, spec.host) };
    if spec.port == 22 { at } else { format!("{at}:{}", spec.port) }
}

/// The consent and progress hooks for installs on our routes. Set once, at start.
pub fn install_hooks() {
    tty7_core::daemon::install::set_install_confirm(Arc::new(DesktopConfirm));
    tty7_core::daemon::install::set_install_progress(Arc::new(DesktopProgress));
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
        Host { label: label(&spec), link: Link::Connecting, error: None, progress: None, panes: Vec::new(), agents: HashMap::new(), repos: HashMap::new(), kick: 0, stop: false },
    );
    let alias = alias.to_string();
    std::thread::Builder::new().name(format!("remote-{alias}")).spawn(move || poll(alias)).map_err(|e| e.to_string())?;
    Ok(())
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
    let mut polls = 0u64;
    loop {
        let (stop, kick) = match remotes().hosts.lock().unwrap().get(&alias) {
            Some(h) => (h.stop, h.kick),
            None => return,
        };
        if stop {
            remotes().hosts.lock().unwrap().remove(&alias);
            return;
        }
        if kick != seen_kick {
            seen_kick = kick;
            failures = 0;
        }
        let result = client(&alias).and_then(|c| c.list().map_err(|e| e.to_string()));
        // Folders not asked about yet (or not for a while: a folder can become a repo).
        polls += 1;
        let known = match remotes().hosts.lock().unwrap().get_mut(&alias) {
            Some(h) if polls % REPO_REFRESH == 0 => {
                h.repos.clear();
                HashMap::new()
            }
            Some(h) => h.repos.clone(),
            None => return,
        };
        let ask: Vec<std::path::PathBuf> = match &result {
            Ok(panes) => {
                let mut v: Vec<_> = panes.iter().filter(|p| p.alive && p.owner.as_deref() == Some(crate::terminal::OWNER)).filter_map(|p| p.cwd.clone()).filter(|d| !known.contains_key(d)).collect();
                v.sort();
                v.dedup();
                v
            }
            Err(_) => Vec::new(),
        };
        let (agents, repos) = if result.is_ok() { host_info(&alias, &ask).unwrap_or_default() } else { Default::default() };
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
                    h.repos.extend(repos);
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

/// Polls between fresh looks at which repo each shell folder is in (about a minute).
const REPO_REFRESH: u64 = 30;

/// One control link to the host's daemon: its agents' states, and the repo each of `cwds` is
/// in (None: in none). A folder the host can't answer for is left out, to be asked again.
type AgentMap = HashMap<u64, (Option<CLIAgent>, AgentSessionState)>;
fn host_info(alias: &str, cwds: &[std::path::PathBuf]) -> Result<(AgentMap, HashMap<std::path::PathBuf, Option<String>>), String> {
    arteffect_session::remote::daemon_serves_remote()?;
    let hello = ControlHello::host_rpc(tty7_core::daemon::protocol::process_instance(), "arteffect workbench");
    let c = ControlClient::routed(target(alias)?, &hello).map_err(|e| e.to_string())?;
    let reply = c.request(ControlRequest::AgentStates);
    let mut repos = HashMap::new();
    for d in cwds {
        if let Ok(ReplyOk::OptPath(root)) = c.request(ControlRequest::RepoRoot { path: d.to_string_lossy().into_owned() }) {
            repos.insert(d.clone(), root);
        }
    }
    c.close();
    let agents = match reply.map_err(|e| e.to_string())? {
        ReplyOk::AgentStates(states) => states.into_iter().map(|s| (s.pane_id, (s.agent, s.state))).collect(),
        other => return Err(format!("unexpected reply {other:?}")),
    };
    Ok((agents, repos))
}

/// The repo a host's shell is in over there, if the poller knows it.
fn repo_of(h: &Host, p: &PaneInfo) -> Option<String> {
    p.cwd.as_ref().and_then(|d| h.repos.get(d).cloned().flatten())
}

/// Every watched host's state, for the page: its machine header, strips and install asks.
pub fn hosts_json() -> serde_json::Value {
    let hosts = remotes().hosts.lock().unwrap();
    let asks = remotes().asks.lock().unwrap();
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
            })
        })
        .collect();
    list.sort_by(|a, b| a["alias"].as_str().cmp(&b["alias"].as_str()));
    serde_json::Value::Array(list)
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
                "pids": [],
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
        let mut h = Host { label: String::new(), link: Link::Connected, error: None, progress: None, panes: Vec::new(), agents: HashMap::new(), repos: HashMap::new(), kick: 0, stop: false };
        h.repos.insert("/home/joey/src/arteffect/web".into(), Some("/home/joey/src/arteffect".into()));
        h.repos.insert("/home/joey".into(), None);
        let pane = |cwd: Option<&str>| PaneInfo { pane_id: 1, cwd: cwd.map(Into::into), title: String::new(), osc_title: None, alive: true, owner: None };
        assert_eq!(repo_of(&h, &pane(Some("/home/joey/src/arteffect/web"))).as_deref(), Some("/home/joey/src/arteffect"));
        assert_eq!(place("work", &h, &pane(Some("/home/joey/src/arteffect/web"))), "arteffect@work");
        assert_eq!(place("work", &h, &pane(Some("/home/joey"))), "work");
        assert_eq!(place("work", &h, &pane(Some("/tmp"))), "work", "not asked yet");
        assert_eq!(place("work", &h, &pane(None)), "work");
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
