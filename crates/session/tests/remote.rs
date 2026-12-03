//! Remote workspaces without a remote (M5): tty7-core's installer and router driven against
//! local stand-ins, so no test ever opens an SSH connection.
//!
//! - `install_goes_to_our_paths_only`: the installer's real `run()` with a `RemoteOps` that
//!   runs every command locally under a scratch `$HOME`. It installs this build's
//!   `arteffect-session`, launches it as the "remote" daemon, and proves it; every command
//!   and path it used is checked for tty7's names (the remote half of `isolate()`, D56).
//! - `a_pane_routes_through_the_stdio_server`: a pane spawned through the local daemon's
//!   router (`RouteTarget::LocalStdio` running `arteffect-session --stdio --pane`) lands in
//!   a second daemon, as it would on a remote host.

use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};
use std::sync::Mutex;
use std::time::{Duration, Instant};

use tty7_core::client::{DaemonMsg, PaneClient, ShellSpec, WinSize};
use tty7_core::daemon::install::{
    ExecOutput, InstallConfirm, InstallDecision, InstallRequest, Installer, RemoteOps, RemoteStat,
};

const BIN: &str = env!("CARGO_BIN_EXE_arteffect-session");

/// A "remote" that is this machine with HOME set to a scratch dir and nothing else of the
/// caller's environment.
struct LocalOps {
    home: PathBuf,
    journal: Mutex<Vec<String>>,
}

impl LocalOps {
    fn sh(&self, cmd: &str) -> Command {
        self.journal.lock().unwrap().push(cmd.to_string());
        let mut c = Command::new("sh");
        c.arg("-c").arg(cmd).env_clear().env("HOME", &self.home).env("PATH", "/usr/bin:/bin");
        c
    }
    fn note(&self, path: &str) {
        self.journal.lock().unwrap().push(path.to_string());
    }
}

impl RemoteOps for LocalOps {
    fn home_dir(&self) -> Result<String, String> {
        Ok(self.home.display().to_string())
    }
    fn run(&self, cmd: &str) -> Result<ExecOutput, String> {
        // The installer's restart signals every `*/arteffect-session-c*` daemon of this user. On
        // a real host that is the point; here it would reach a server installed on this machine
        // for real (this box as an SSH host, setup B). Only the scratch home's, then.
        let scoped;
        let cmd = if cmd.contains("kill -TERM") {
            const ANY: &str = r#"case "$e" in */arteffect-session-c[0-9]*)"#;
            assert!(cmd.contains(ANY), "the restart's process match changed; rescope it here: {cmd}");
            scoped = cmd.replace(ANY, r#"case "$e" in "$HOME"/*/arteffect-session-c[0-9]*)"#);
            scoped.as_str()
        } else {
            cmd
        };
        let out = self.sh(cmd).stdin(Stdio::null()).output().map_err(|e| e.to_string())?;
        Ok(ExecOutput {
            status: out.status.code().map(|c| c as u32),
            stdout: String::from_utf8_lossy(&out.stdout).into_owned(),
            stderr: String::from_utf8_lossy(&out.stderr).into_owned(),
        })
    }
    fn spawn_detached(&self, cmd: &str) -> Result<(), String> {
        self.sh(cmd).stdin(Stdio::null()).stdout(Stdio::null()).stderr(Stdio::null()).status().map(|_| ()).map_err(|e| e.to_string())
    }
    fn stat(&self, path: &str) -> Result<Option<RemoteStat>, String> {
        self.note(path);
        use std::os::unix::fs::PermissionsExt;
        Ok(std::fs::metadata(path).ok().map(|m| RemoteStat { size: m.len(), mode: m.permissions().mode(), is_dir: m.is_dir() }))
    }
    fn mkdir(&self, path: &str) -> Result<(), String> {
        self.note(path);
        match std::fs::create_dir(path) {
            Err(e) if e.kind() != std::io::ErrorKind::AlreadyExists => Err(e.to_string()),
            _ => Ok(()),
        }
    }
    fn chmod(&self, path: &str, mode: u32) -> Result<(), String> {
        self.note(path);
        use std::os::unix::fs::PermissionsExt;
        std::fs::set_permissions(path, std::fs::Permissions::from_mode(mode)).map_err(|e| e.to_string())
    }
    fn put(&self, path: &str, bytes: &[u8]) -> Result<(), String> {
        self.note(path);
        std::fs::write(path, bytes).map_err(|e| e.to_string())
    }
    fn rename(&self, from: &str, to: &str) -> Result<(), String> {
        self.note(from);
        self.note(to);
        std::fs::rename(from, to).map_err(|e| e.to_string())
    }
    fn remove_file(&self, path: &str) -> Result<(), String> {
        self.note(path);
        std::fs::remove_file(path).map_err(|e| e.to_string())
    }
    fn list_dir(&self, path: &str) -> Result<Option<Vec<String>>, String> {
        self.note(path);
        Ok(std::fs::read_dir(path).ok().map(|d| d.flatten().map(|e| e.file_name().to_string_lossy().into_owned()).collect()))
    }
}

#[derive(Default)]
struct Recorder(Mutex<Vec<InstallRequest>>);
impl InstallConfirm for Recorder {
    fn confirm(&self, r: &InstallRequest) -> InstallDecision {
        self.0.lock().unwrap().push(r.clone());
        InstallDecision::Approve
    }
}

/// Stops the scratch "remote" daemon and removes the scratch home.
struct Home(PathBuf);
impl Drop for Home {
    fn drop(&mut self) {
        let _ = Command::new(BIN).arg("stop").env_clear().env("HOME", &self.0).env("PATH", "/usr/bin:/bin").status();
        let _ = std::fs::remove_dir_all(&self.0);
    }
}

#[test]
fn install_goes_to_our_paths_only() {
    let home = std::env::temp_dir().join(format!("aer-{}", std::process::id()));
    let _ = std::fs::remove_dir_all(&home);
    std::fs::create_dir_all(&home).unwrap();
    let home = Home(home.canonicalize().unwrap());
    let ops = LocalOps { home: home.0.clone(), journal: Mutex::new(Vec::new()) };
    // What the daemon's own source would hand over (D68): the static build beside this binary
    // (`target/session-release`, when build-session-release.mjs has run), else this build.
    let source = arteffect_session::remote::ServerSource::beside(Path::new(BIN));
    let (from, own) = source.locate(arteffect_session::remote::this_build_asset().unwrap()).expect("something to install");
    let confirm = Recorder::default();
    let report = Installer::with_source(&ops, &source, &confirm, "stand-in").run().expect("install and launch");

    let expected = arteffect_session::remote::check_remote_paths(&home.0.display().to_string()).unwrap();
    assert!(report.installed && report.confirmed && report.launched, "{report:?}");
    assert_eq!(report.paths.binary, expected.binary);
    let asked = confirm.0.lock().unwrap().clone();
    assert_eq!(asked.len(), 1, "one consent prompt");
    assert_eq!(asked[0].remote_path, expected.binary);
    if own {
        assert_eq!(from, PathBuf::from(BIN));
        assert!(asked[0].source_url.starts_with(BIN) && asked[0].source_url.contains("own build"), "{}", asked[0].source_url);
    } else {
        assert!(from.ends_with(arteffect_session::remote::this_build_asset().unwrap()), "{from:?}");
        assert_eq!(asked[0].source_url, from.display().to_string(), "the static build, named as such");
    }
    let bytes = std::fs::read(&from).unwrap();
    assert_eq!(asked[0].size_bytes, bytes.len() as u64);
    assert_eq!(std::fs::read(&expected.binary).unwrap(), bytes, "the uploaded file is the one the dialog named");

    // The daemon it launched answers on its own socket, in our dir on the "remote".
    let probe = ops.run(&format!("'{}' --stdio --bridge </dev/null", expected.binary)).unwrap();
    assert!(probe.success(), "{probe:?}");
    assert!(session_dir(&home.0).join(".arteffect-session").is_file());

    // Nothing it ran or touched names tty7, and it wrote only under .local/share/arteffect.
    for entry in ops.journal.lock().unwrap().iter() {
        assert!(!entry.contains("tty7"), "the installer used {entry:?}");
    }
    let mut written = Vec::new();
    for e in walk(&home.0) {
        written.push(e.strip_prefix(&home.0).unwrap().display().to_string());
    }
    // Our install dir, and the session dir the launched daemon keeps (macOS: under Library).
    let ours = |p: &str| p.starts_with(".local/share/arteffect") || p == ".local" || p == ".local/share";
    let mac = |p: &str| cfg!(target_os = "macos") && (p.starts_with("Library/Application Support/arteffect") || p == "Library" || p == "Library/Application Support");
    assert!(written.iter().all(|p| ours(p) || mac(p)), "{written:?}");

    // A second connect finds it serving in one round trip.
    let again = Installer::with_source(&ops, &source, &confirm, "stand-in").quick_prove().expect("already serving");
    assert_eq!(again.binary, expected.binary);
    assert_eq!(confirm.0.lock().unwrap().len(), 1, "no second prompt");
}

/// D69: a host running an older build of our server is told so, and the update replaces it
/// and restarts it on the new build (tty7-core's `replace_forced`, what `UpdateServer` runs).
#[test]
fn an_update_replaces_and_restarts_the_installed_server() {
    use arteffect_session::servers::{probe_command, report_from};
    let home = std::env::temp_dir().join(format!("aeu-{}", std::process::id()));
    let _ = std::fs::remove_dir_all(&home);
    std::fs::create_dir_all(&home).unwrap();
    let home = Home(home.canonicalize().unwrap());
    let ops = LocalOps { home: home.0.clone(), journal: Mutex::new(Vec::new()) };
    let asset = arteffect_session::remote::this_build_asset().unwrap();
    // The build first installed there: this one.
    let first = arteffect_session::remote::ServerSource { dirs: vec![], own: vec![(asset, PathBuf::from(BIN))] };
    let confirm = Recorder::default();
    let report = Installer::with_source(&ops, &first, &confirm, "stand-in").run().expect("first install");
    let binary = report.paths.binary.clone();
    // The build the app would install now: another file (same program, a few bytes on the end).
    let newer = home.0.join("newer");
    std::fs::create_dir_all(&newer).unwrap();
    let mut bytes = std::fs::read(BIN).unwrap();
    bytes.extend_from_slice(b"\0a later build");
    std::fs::write(newer.join(asset), &bytes).unwrap();
    let now = arteffect_session::remote::ServerSource { dirs: vec![newer.clone()], own: vec![] };

    let probe = |src: &arteffect_session::remote::ServerSource| report_from("stand-in", &binary, &ops.run(&probe_command(&binary)).unwrap().stdout, src);
    let before = probe(&now);
    let old_pid = before.running.as_ref().expect("the launched daemon, by its pidfile").pid;
    let u = before.update().expect("an older build runs there");
    assert_eq!(u.old_sha256, before.installed_sha256.clone().unwrap());
    assert_eq!(u.new_sha256, now.candidate(asset).unwrap().sha256);
    assert_eq!(probe(&first).update(), None, "the build that is there: nothing to offer");

    Installer::with_source(&ops, &now, &confirm, "stand-in").with_timeouts(Duration::from_secs(15), Duration::from_millis(100)).replace_forced().expect("update");
    assert_eq!(confirm.0.lock().unwrap().len(), 1, "an update is not a first install: asked in the app, not again here");
    assert_eq!(std::fs::read(&binary).unwrap(), bytes, "the new build is in place");
    let after = probe(&now);
    let running = after.running.clone().expect("restarted");
    assert_ne!(running.pid, old_pid, "a new daemon");
    assert_eq!(running.sha256.as_deref(), Some(u.new_sha256.as_str()));
    assert_eq!(after.update(), None);
    assert!(!alive(&old_pid.to_string()), "the old daemon is gone");
}

/// D71: this machine as the host (setup B), with the arteffect app's own daemon already running
/// in our session dir. The install puts our server in its own folder, launches nothing, and the
/// server bridges to the app's daemon (its shells are shared, as tty7's are); the app's binary and
/// daemon stay as they were, and no update is ever offered for a daemon that isn't ours to restart.
#[test]
fn a_host_running_the_app_keeps_its_daemon_and_shares_it() {
    use arteffect_session::servers::{probe_command, report_from};
    let home = std::env::temp_dir().join(format!("aeb-{}", std::process::id()));
    let _ = std::fs::remove_dir_all(&home);
    std::fs::create_dir_all(&home).unwrap();
    let home = Home(home.canonicalize().unwrap());
    // The app's daemon: started from the app's own binary (here, this build where cargo put it).
    let start = Command::new(BIN).arg("start").env_clear().env("HOME", &home.0).env("PATH", "/usr/bin:/bin").status().unwrap();
    assert!(start.success());
    let pidfile = session_dir(&home.0).join("daemon.pid");
    let app_pid = std::fs::read_to_string(&pidfile).unwrap().trim().to_string();
    let app_bin = std::fs::read(BIN).unwrap();

    let ops = LocalOps { home: home.0.clone(), journal: Mutex::new(Vec::new()) };
    let asset = arteffect_session::remote::this_build_asset().unwrap();
    // What the Mac would send: another build (a copy with bytes on the end).
    let theirs = home.0.join("from-the-mac");
    std::fs::create_dir_all(&theirs).unwrap();
    let mut bytes = app_bin.clone();
    bytes.extend_from_slice(b"\0the mac's build");
    std::fs::write(theirs.join(asset), &bytes).unwrap();
    let source = arteffect_session::remote::ServerSource { dirs: vec![theirs], own: vec![] };
    let confirm = Recorder::default();
    let report = Installer::with_source(&ops, &source, &confirm, "this box").run().expect("install");
    assert!(report.installed && !report.launched, "installed, but the app's daemon already serves: {report:?}");
    assert_eq!(report.mismatch, None);
    assert!(report.paths.binary.contains("/.local/share/arteffect/bin/arteffect-session-c"), "{}", report.paths.binary);
    assert_eq!(std::fs::read_to_string(&pidfile).unwrap().trim(), app_pid, "the app's daemon is the one serving");
    assert!(alive(&app_pid), "and it still runs");
    assert_eq!(std::fs::read(BIN).unwrap(), app_bin, "the app's binary is untouched");
    // Our server bridges to it rather than serving on its own.
    let bridged = ops.run(&format!("'{}' --stdio --bridge </dev/null", report.paths.binary)).unwrap();
    assert!(bridged.success(), "{bridged:?}");
    // The probe sees the app's daemon, not ours: no update offered against it.
    let r = report_from("this box", &report.paths.binary, &ops.run(&probe_command(&report.paths.binary)).unwrap().stdout, &source);
    let running = r.running.clone().expect("the app's daemon, by its pidfile");
    assert_eq!(running.pid.to_string(), app_pid);
    assert!(!running.installed);
    assert_eq!(r.update(), None, "{r:?}");
}

/// The session dir a daemon started with `HOME=home` uses (`arteffect_session::default_dir`).
fn session_dir(home: &Path) -> PathBuf {
    if cfg!(target_os = "macos") {
        home.join("Library/Application Support/arteffect/session")
    } else {
        home.join(".local/share/arteffect/session")
    }
}

/// Whether `pid` runs (signal 0: checks, sends nothing), on hosts with or without /proc.
fn alive(pid: &str) -> bool {
    Command::new("kill").args(["-0", pid]).stderr(std::process::Stdio::null()).status().is_ok_and(|s| s.success())
}

fn walk(dir: &Path) -> Vec<PathBuf> {
    let mut out = Vec::new();
    for e in std::fs::read_dir(dir).unwrap().flatten() {
        let p = e.path();
        out.push(p.clone());
        if p.is_dir() && !p.is_symlink() {
            out.extend(walk(&p));
        }
    }
    out
}

struct Daemons(Vec<PathBuf>);
impl Drop for Daemons {
    fn drop(&mut self) {
        for d in &self.0 {
            let _ = Command::new(BIN).arg("stop").arg("--config-dir").arg(d).status();
            let _ = std::fs::remove_dir_all(d);
        }
    }
}

#[test]
fn a_pane_routes_through_the_stdio_server() {
    let base = std::env::temp_dir();
    let local = base.join(format!("aeL-{}", std::process::id()));
    let far = base.join(format!("aeF-{}", std::process::id()));
    let _ = std::fs::remove_dir_all(&local);
    let _ = std::fs::remove_dir_all(&far);
    let _daemons = Daemons(vec![local.clone(), far.clone()]);
    arteffect_session::isolate(Some(local.clone())).unwrap();
    arteffect_session::ensure_daemon(Path::new(BIN)).unwrap();
    // This build's daemon says it carries the isolated remote engine; a mark from another
    // process (an older daemon never writes one) is refused (D61).
    let mark = local.join(arteffect_session::remote::REMOTE_MARK);
    let deadline = Instant::now() + Duration::from_secs(5);
    while arteffect_session::remote::daemon_serves_remote().is_err() {
        assert!(Instant::now() < deadline, "{:?}", arteffect_session::remote::daemon_serves_remote());
        std::thread::sleep(Duration::from_millis(50));
    }
    let good = std::fs::read_to_string(&mark).unwrap();
    std::fs::write(&mark, "1 arteffect-remote-1\n").unwrap();
    assert!(arteffect_session::remote::daemon_serves_remote().is_err());
    std::fs::remove_file(&mark).unwrap();
    assert!(arteffect_session::remote::daemon_serves_remote().is_err());
    std::fs::write(&mark, good).unwrap();

    let target = tty7_core::daemon::router::RouteTarget::LocalStdio {
        program: BIN.into(),
        args: vec!["--stdio".into(), "--pane".into(), "--config-dir".into(), far.display().to_string()],
    };
    let routed = PaneClient::routed(target);
    let v = routed.version().expect("the far daemon answers through the route");
    assert_eq!(v.protocol, 6);

    let size = WinSize { cols: 80, rows: 24, cell_w: 8, cell_h: 16 };
    let shell = ShellSpec { program: "/bin/sh".into(), args: vec![], args_are_tty7_defaults: false };
    let mut s = routed.spawn(None, size, Some(shell), Some("arteffect-test".into()), None).unwrap();
    let pane = s.pane_id();
    s.input(b"echo far-$((6*7)) $TTY7_CONFIG_DIR\n").unwrap();
    s.set_recv_timeout(Some(Duration::from_millis(200))).unwrap();
    let deadline = Instant::now() + Duration::from_secs(10);
    let mut text = Vec::new();
    while !String::from_utf8_lossy(&text).contains("far-42 /") {
        assert!(Instant::now() < deadline, "no echo: {:?}", String::from_utf8_lossy(&text));
        match s.recv() {
            Ok(DaemonMsg::Output(b)) | Ok(DaemonMsg::Snapshot(b)) => text.extend_from_slice(&b),
            Ok(_) => {}
            Err(e) if matches!(e.kind(), std::io::ErrorKind::WouldBlock | std::io::ErrorKind::TimedOut) => {}
            Err(e) => panic!("recv: {e}"),
        }
    }
    // The pane's shell runs under the far daemon (its TTY7_CONFIG_DIR), not the local one.
    assert!(String::from_utf8_lossy(&text).contains(&format!("far-42 {}", far.display())), "{:?}", String::from_utf8_lossy(&text));
    assert!(routed.list().unwrap().iter().any(|p| p.pane_id == pane));
    assert!(!PaneClient::local().list().unwrap().iter().any(|p| p.title == "arteffect-test"), "not in the local daemon");

    // Where the shell is (D65): `sh` has no shell integration, so the far daemon's own cwd
    // for the pane lags (it learns of a `cd` only on later output); the workbench reads the
    // shell's folder fresh, and the repo it's in, through a control link on the same route.
    let work = base.join(format!("aeW-{}", std::process::id()));
    let _ = std::fs::remove_dir_all(&work);
    std::fs::create_dir_all(&work).unwrap();
    let work = std::fs::canonicalize(&work).unwrap();
    let control = tty7_core::daemon::router::RouteTarget::LocalStdio { program: BIN.into(), args: vec!["--stdio".into(), "--config-dir".into(), far.display().to_string()] };
    let hello = tty7_core::client::ControlHello::host_rpc(tty7_core::daemon::protocol::process_instance(), "arteffect-test");
    let places = |cwd: Option<PathBuf>| {
        let c = tty7_core::client::ControlClient::routed(control.clone(), &hello).unwrap();
        let p = arteffect_session::remote::pane_places(&mut |r| c.request(r), &[(pane, cwd)]);
        c.close();
        p[&pane].clone()
    };
    let sent = |s: &mut tty7_core::client::PaneSession, line: &str, mark: &str| {
        s.input(format!("{line}; echo {mark}-$((1+1))\n").as_bytes()).unwrap();
        let deadline = Instant::now() + Duration::from_secs(10);
        let mut text = Vec::new();
        while !String::from_utf8_lossy(&text).contains(&format!("{mark}-2")) {
            assert!(Instant::now() < deadline, "no {mark}: {:?}", String::from_utf8_lossy(&text));
            match s.recv() {
                Ok(DaemonMsg::Output(b)) => text.extend_from_slice(&b),
                Ok(_) => {}
                Err(e) if matches!(e.kind(), std::io::ErrorKind::WouldBlock | std::io::ErrorKind::TimedOut) => {}
                Err(e) => panic!("recv: {e}"),
            }
        }
    };
    sent(&mut s, &format!("cd {}", work.display()), "cd");
    // What the far daemon lists may still be the old folder; ours is the new one at once.
    let listed = routed.list().unwrap().into_iter().find(|p| p.pane_id == pane).and_then(|p| p.cwd);
    let at = places(listed.clone());
    assert_eq!(at.cwd.as_deref(), Some(work.as_path()), "listed: {listed:?}");
    assert_eq!(at.repo, Some(None), "not a repo yet");
    // It becomes one in place: the next look says so (no cached "no repo").
    let git = Command::new("git").arg("init").arg("-q").arg(&work).status();
    if git.is_ok_and(|s| s.success()) {
        let at = places(listed);
        assert_eq!(at.repo, Some(Some(work.display().to_string())));
    }
    let _ = std::fs::remove_dir_all(&work);
    s.kill().unwrap();
}
