//! Which `arteffect-session` serves an SSH host, and whether it is the one an install would put
//! there now (D69).
//!
//! A host keeps the server first installed there for as long as it speaks our dialect (the
//! installer's quick-prove only asks "does it answer?"), so fixes made here never reach it on
//! their own. Each time a connection proves its server, the local daemon's [`Probe`] (tty7-core's
//! `ServerProbe`, UPSTREAM patch 3) asks the host one question over SSH: what the daemon serving
//! our session dir there is (pid, executable, sha256) and what the installed binary's sha256 is;
//! then works out what an install would upload now (the same [`ServerSource`] the installer
//! reads) and leaves a [`ServerReport`] in our session dir. The app and the CLI read it, offer
//! the update, and carry it out with tty7-core's `RouteAction::UpdateServer` (install over the
//! one there, even in the same dialect, then restart it: every shell that daemon runs ends).
//!
//! Only a daemon running *our installed* binary is offered an update: one run by the arteffect
//! app on that machine (whose sessions remote shells share there, D70) belongs to that app, and
//! the restart could never stop it anyway (it only signals `*/arteffect-session-c*` daemons).

use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex, OnceLock};
use std::time::SystemTime;

use serde::{Deserialize, Serialize};
use tty7_core::daemon::install::{asset, checksums, RemoteOps, ServerBinarySource, ServerProbe};
use tty7_core::daemon::protocol::NativeSshSpec;

use crate::remote::ServerSource;

/// Reports live here, in our session dir, one file per SSH connection key.
pub const REPORTS_DIR: &str = "remote-servers";

/// The daemon answering in our session dir on the host.
#[derive(Clone, Debug, Default, PartialEq, Eq, Serialize, Deserialize)]
pub struct Running {
    pub pid: u32,
    /// Its executable (on Linux from /proc, so a binary replaced since it started still names
    /// the old file, marked " (deleted)").
    pub exe: String,
    pub sha256: Option<String>,
    /// Whether it is our installed server (under the install dir, `arteffect-session-c*`): the
    /// only kind an update may replace and restart.
    pub installed: bool,
}

/// What an install would upload now.
#[derive(Clone, Debug, Default, PartialEq, Eq, Serialize, Deserialize)]
pub struct Candidate {
    pub sha256: String,
    /// The file it comes from, as the consent dialog names it (with a note when it is this
    /// computer's own build standing in for a static one, D68).
    pub origin: String,
    pub size: u64,
}

#[derive(Clone, Debug, Default, PartialEq, Eq, Serialize, Deserialize)]
pub struct ServerReport {
    /// The SSH connection key (`user@host:port`, plus any jump), as tty7-core names it.
    pub host: String,
    /// The installed server's path there.
    pub binary: String,
    pub installed_sha256: Option<String>,
    pub running: Option<Running>,
    /// The asset this host takes (from its `uname -sm`).
    pub asset: Option<String>,
    pub candidate: Option<Candidate>,
    pub candidate_error: Option<String>,
    /// Seconds since the epoch.
    pub checked: u64,
}

/// An update to offer: the running server is ours and differs from what an install would put there.
#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
pub struct ServerUpdate {
    pub old_sha256: String,
    pub old_exe: String,
    pub new_sha256: String,
    pub new_origin: String,
    pub new_size: u64,
}

impl ServerReport {
    pub fn update(&self) -> Option<ServerUpdate> {
        let r = self.running.as_ref().filter(|r| r.installed)?;
        let old = r.sha256.clone().filter(|s| !s.is_empty())?;
        let new = self.candidate.as_ref()?;
        (old != new.sha256).then(|| ServerUpdate {
            old_sha256: old,
            old_exe: r.exe.clone(),
            new_sha256: new.sha256.clone(),
            new_origin: new.origin.clone(),
            new_size: new.size,
        })
    }

    /// Who serves the host, in a line for the CLI.
    pub fn describe(&self) -> String {
        match &self.running {
            Some(r) if r.installed => format!("installed server {} (pid {}, sha256 {})", r.exe, r.pid, r.sha256.as_deref().unwrap_or("?")),
            Some(r) => format!("the arteffect app's own daemon there, {} (pid {}); its shells are shared with that app", r.exe, r.pid),
            None => "no daemon found in arteffect's session dir there".into(),
        }
    }
}

fn sh_quote(s: &str) -> String {
    format!("'{}'", s.replace('\'', r"'\''"))
}

/// One round trip: the host's `uname -sm`, the installed binary's sha256, and the daemon whose
/// pid is in our session dir there (Linux's or macOS's default), its executable and sha256.
/// Read-only: it signals nothing (`[ -d /proc/<pid> ]` / `ps -p` to see it is alive). Under
/// `sh -c` because the login shell may be zsh (a glob matching nothing aborts it) or fish.
pub fn probe_command(binary: &str) -> String {
    let script = format!(
        r#"sum() {{ (sha256sum "$1" 2>/dev/null || shasum -a 256 "$1" 2>/dev/null) | cut -d' ' -f1; }}
printf 'uname %s\n' "$(uname -sm)"
b={b}
[ -f "$b" ] && printf 'installed %s\n' "$(sum "$b")"
for d in "${{XDG_DATA_HOME:-$HOME/.local/share}}/arteffect/session" "$HOME/Library/Application Support/arteffect/session"; do
  [ -f "$d/daemon.pid" ] || continue
  pid=$(tr -dc 0-9 < "$d/daemon.pid")
  [ -n "$pid" ] || continue
  if [ -d /proc ]; then
    [ -d "/proc/$pid" ] || continue
    e=$(readlink "/proc/$pid/exe" 2>/dev/null); f="/proc/$pid/exe"
  else
    e=$(ps -p "$pid" -o comm= 2>/dev/null); f="$e"
  fi
  [ -n "$e" ] || continue
  printf 'running %s %s\n' "$pid" "$e"
  printf 'running-sha %s\n' "$(sum "$f")"
  break
done
true"#,
        b = sh_quote(binary)
    );
    format!("sh -c {}", sh_quote(&script))
}

/// The probe's answer: (uname, installed sha256, running daemon).
pub fn parse_probe(out: &str, binary: &str) -> (Option<String>, Option<String>, Option<Running>) {
    let (mut uname, mut installed, mut running) = (None, None, None::<Running>);
    let hex = |s: &str| Some(s.trim().to_string()).filter(|s| s.len() == 64 && s.bytes().all(|b| b.is_ascii_hexdigit()));
    let install_dir = binary.rsplit_once('/').map(|(d, _)| d).unwrap_or("");
    for line in out.lines() {
        if let Some(v) = line.strip_prefix("uname ") {
            uname = Some(v.trim().to_string());
        } else if let Some(v) = line.strip_prefix("installed ") {
            installed = hex(v);
        } else if let Some(v) = line.strip_prefix("running ") {
            let (pid, exe) = v.split_once(' ').unwrap_or((v, ""));
            let exe = exe.trim().to_string();
            let path = exe.trim_end_matches(" (deleted)");
            let installed = !install_dir.is_empty()
                && path.rsplit_once('/').is_some_and(|(d, name)| d == install_dir && name.starts_with(&format!("{}-c", asset::SERVER_NAME)));
            running = Some(Running { pid: pid.parse().unwrap_or(0), exe, sha256: None, installed });
        } else if let Some(v) = line.strip_prefix("running-sha ")
            && let Some(r) = running.as_mut()
        {
            r.sha256 = hex(v);
        }
    }
    (uname, installed, running)
}

impl ServerSource {
    /// What an install of `wanted` would upload now, its sha256 cached by file, size and mtime
    /// (the app asks every poll; a 200 MB debug build is not hashed every two seconds).
    pub fn candidate(&self, wanted: &str) -> Result<Candidate, String> {
        static CACHE: OnceLock<Mutex<HashMap<(PathBuf, u64, Option<SystemTime>), String>>> = OnceLock::new();
        let (path, own) = self.locate(wanted).map_err(|searched| format!("no {wanted} (looked in {})", searched.join(", ")))?;
        let meta = std::fs::metadata(&path).map_err(|e| format!("{}: {e}", path.display()))?;
        let key = (path.clone(), meta.len(), meta.modified().ok());
        let cache = CACHE.get_or_init(Default::default);
        let known = cache.lock().unwrap().get(&key).cloned();
        let sha = match known {
            Some(s) => s,
            None => {
                let bytes = std::fs::read(&path).map_err(|e| format!("{}: {e}", path.display()))?;
                let s = checksums::hex(&checksums::sha256(&bytes));
                cache.lock().unwrap().insert(key, s.clone());
                s
            }
        };
        let origin = if own { crate::remote::own_build_note(&path, wanted) } else { path.display().to_string() };
        Ok(Candidate { sha256: sha, origin, size: meta.len() })
    }
}

fn now() -> u64 {
    SystemTime::now().duration_since(SystemTime::UNIX_EPOCH).map(|d| d.as_secs()).unwrap_or(0)
}

/// The report file for a connection key, in `dir` (our session dir).
pub fn report_path(dir: &Path, key: &str) -> PathBuf {
    let name: String = key.chars().map(|c| if c.is_ascii_alphanumeric() || "@.-_".contains(c) { c } else { '_' }).collect();
    dir.join(REPORTS_DIR).join(format!("{name}.json"))
}

/// The local daemon's probe, given the same source the installer reads.
pub struct Probe(pub Arc<ServerSource>);

impl ServerProbe for Probe {
    fn proved(&self, host: &str, binary: &str, ops: &dyn RemoteOps, _source: &dyn ServerBinarySource) {
        let Some(dir) = crate::dir() else { return };
        let out = match ops.run(&probe_command(binary)) {
            Ok(o) => o.stdout,
            Err(e) => {
                log::warn!("remote {host}: could not ask which server runs there: {e}");
                return;
            }
        };
        let report = report_from(host, binary, &out, &self.0);
        if let Some(u) = report.update() {
            log::info!("remote {host}: runs {} ({}); an install would put {} there", u.old_exe, u.old_sha256, u.new_sha256);
        }
        write_report(dir, &report);
    }
}

pub fn report_from(host: &str, binary: &str, probe_out: &str, source: &ServerSource) -> ServerReport {
    let (uname, installed_sha256, running) = parse_probe(probe_out, binary);
    let asset = uname.as_deref().and_then(|u| asset::asset_for_uname(u).ok());
    let (candidate, candidate_error) = match asset.map(|a| source.candidate(a)) {
        Some(Ok(c)) => (Some(c), None),
        Some(Err(e)) => (None, Some(e)),
        None => (None, uname.map(|u| format!("no server for {u}"))),
    };
    ServerReport { host: host.to_string(), binary: binary.to_string(), installed_sha256, running, asset: asset.map(str::to_string), candidate, candidate_error, checked: now() }
}

fn write_report(dir: &Path, report: &ServerReport) {
    let path = report_path(dir, &report.host);
    let _ = std::fs::create_dir_all(path.parent().unwrap_or(dir));
    let tmp = path.with_extension(format!("tmp-{}", std::process::id()));
    if let Ok(json) = serde_json::to_vec_pretty(report)
        && std::fs::write(&tmp, json).is_ok()
    {
        let _ = std::fs::rename(&tmp, &path);
    }
}

/// The last report on `spec`'s host, with what an install would upload worked out again now
/// (from the files beside `session_bin`, the daemon's binary), so a rebuild here shows at once.
pub fn report_for(spec: &NativeSshSpec, session_bin: Option<&Path>) -> Option<ServerReport> {
    let dir = crate::dir()?;
    let key = tty7_core::daemon::ssh::ConnectionKey::from_spec(spec);
    let mut r: ServerReport = serde_json::from_slice(&std::fs::read(report_path(dir, key.as_str())).ok()?).ok()?;
    if r.host != key.as_str() {
        return None;
    }
    if let (Some(asset), Some(bin)) = (r.asset.clone(), session_bin) {
        match ServerSource::beside(bin).candidate(&asset) {
            Ok(c) => (r.candidate, r.candidate_error) = (Some(c), None),
            Err(e) => (r.candidate, r.candidate_error) = (None, Some(e)),
        }
    }
    Some(r)
}

/// Put what an install would upload now on `spec`'s host, over the server there, and restart
/// it (tty7-core `RouteAction::UpdateServer`). Every shell that host's daemon runs ends.
pub fn update_server(spec: &NativeSshSpec) -> Result<(), String> {
    use tty7_core::daemon::router::{negotiate, RouteAction, RouteChannel, RouteHeader, RouteTarget};
    crate::remote::daemon_serves_remote()?;
    let mut stream = tty7_core::daemon::transport::connect().map_err(|e| format!("the local session daemon: {e}"))?;
    let header = RouteHeader { target: RouteTarget::Ssh(Box::new(spec.clone())), server_command: None, channel: RouteChannel::Control, action: RouteAction::UpdateServer };
    let ack = negotiate(&mut stream, &header).map_err(|e| e.to_string())?;
    if !ack.ok {
        return Err(ack.error.unwrap_or_else(|| "the update failed".into()));
    }
    if !ack.performed(RouteAction::UpdateServer) {
        return Err("the local session daemon can't update a host's server; restart it (`arteffect-session stop`)".into());
    }
    // The next connection writes a fresh one; until then this one would offer the update again.
    if let Some(dir) = crate::dir() {
        let _ = std::fs::remove_file(report_path(dir, tty7_core::daemon::ssh::ConnectionKey::from_spec(spec).as_str()));
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    const BIN: &str = "/home/me/.local/share/arteffect/bin/arteffect-session-c12p6";
    const A: &str = "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa";
    const B: &str = "bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb";

    fn report(running: Option<Running>, new: &str) -> ServerReport {
        ServerReport { running, candidate: Some(Candidate { sha256: new.into(), origin: "x".into(), size: 1 }), ..Default::default() }
    }

    #[test]
    fn an_update_is_offered_only_for_our_installed_server_when_it_differs() {
        let (_, installed, running) = parse_probe(&format!("uname Linux x86_64\ninstalled {A}\nrunning 42 {BIN} (deleted)\nrunning-sha {A}\n"), BIN);
        assert_eq!(installed.as_deref(), Some(A));
        let running = running.unwrap();
        assert!(running.installed && running.pid == 42 && running.sha256.as_deref() == Some(A), "{running:?}");
        assert_eq!(report(Some(running.clone()), A).update(), None, "the same build: nothing to do");
        let u = report(Some(running), B).update().expect("differs");
        assert_eq!((u.old_sha256.as_str(), u.new_sha256.as_str()), (A, B));

        // The arteffect app's own daemon on that machine (setup B): shared, never ours to restart.
        let (_, _, app) = parse_probe(&format!("running 7 /usr/bin/arteffect-session\nrunning-sha {A}\n"), BIN);
        assert!(!app.as_ref().unwrap().installed);
        assert_eq!(report(app, B).update(), None);
        // Another dialect's installed server is ours too (an update replaces it as well).
        let (_, _, old) = parse_probe(&format!("running 9 /home/me/.local/share/arteffect/bin/arteffect-session-c11p5\nrunning-sha {A}\n"), BIN);
        assert!(old.unwrap().installed);
        // A daemon whose hash couldn't be read: no offer (nothing to compare).
        let (_, _, unread) = parse_probe(&format!("running 42 {BIN}\nrunning-sha \n"), BIN);
        assert_eq!(report(unread, B).update(), None);
        // Nothing serving: no offer.
        assert_eq!(report(None, B).update(), None);
    }

    /// The probe runs as written on this machine's sh against a scratch "home": it finds the
    /// daemon by our session dir's pidfile (here: this test process) and hashes both files.
    #[test]
    fn the_probe_reads_pid_exe_and_hashes() {
        let home = std::env::temp_dir().join(format!("aesrv-{}", std::process::id()));
        let session = home.join(".local/share/arteffect/session");
        let bin_dir = home.join(".local/share/arteffect/bin");
        std::fs::create_dir_all(&session).unwrap();
        std::fs::create_dir_all(&bin_dir).unwrap();
        let binary = bin_dir.join("arteffect-session-c12p6");
        std::fs::write(&binary, b"hello").unwrap();
        std::fs::write(session.join("daemon.pid"), std::process::id().to_string()).unwrap();
        let cmd = probe_command(&binary.display().to_string());
        let out = std::process::Command::new("sh").arg("-c").arg(&cmd).env_clear().env("HOME", &home).env("PATH", "/usr/bin:/bin").output().unwrap();
        let out = String::from_utf8_lossy(&out.stdout).into_owned();
        let (uname, installed, running) = parse_probe(&out, &binary.display().to_string());
        assert!(uname.is_some_and(|u| u.split_whitespace().count() == 2), "{out}");
        assert_eq!(installed.as_deref(), Some(checksums::hex(&checksums::sha256(b"hello")).as_str()), "{out}");
        let r = running.expect("this process, by the pidfile");
        assert_eq!(r.pid, std::process::id());
        let me = std::fs::read(std::env::current_exe().unwrap()).unwrap();
        assert_eq!(r.sha256.as_deref(), Some(checksums::hex(&checksums::sha256(&me)).as_str()));
        assert!(!r.installed, "a test binary is not the installed server");
        std::fs::remove_dir_all(&home).unwrap();
    }

    #[test]
    fn report_files_are_named_by_connection() {
        let p = report_path(Path::new("/s"), "joey@10.0.0.5:22|jump:joey@box:22");
        assert_eq!(p, PathBuf::from("/s/remote-servers/joey@10.0.0.5_22_jump_joey@box_22.json"));
    }
}
