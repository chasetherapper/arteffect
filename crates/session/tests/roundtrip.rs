//! One pane through its whole life against a real `arteffect-session` daemon in
//! a throwaway directory: Spawn, Output, Input, Resize (with its echo), Detach,
//! Attach again (same shell, screen replayed), Kill, Stop.
//!
//! One test function on purpose: `isolate` pins process-wide state.

use std::path::{Path, PathBuf};
use std::time::{Duration, Instant};

use tty7_core::client::{DaemonMsg, PaneClient, PaneSession, ShellSpec, WinSize};
use tty7_core::core::cli_agent::{AgentStatus, CLIAgent};

const BIN: &str = env!("CARGO_BIN_EXE_arteffect-session");

fn size(cols: u16, rows: u16) -> WinSize {
    WinSize { cols, rows, cell_w: 8, cell_h: 16 }
}

/// Read Snapshot/Output frames until `needle` shows up in what arrived.
fn read_until(s: &mut PaneSession, needle: &str, seen: &mut Vec<DaemonMsg>) -> String {
    let deadline = Instant::now() + Duration::from_secs(10);
    let mut text = Vec::new();
    s.set_recv_timeout(Some(Duration::from_millis(200))).unwrap();
    loop {
        if String::from_utf8_lossy(&text).contains(needle) {
            return String::from_utf8_lossy(&text).into_owned();
        }
        assert!(Instant::now() < deadline, "timed out waiting for {needle:?}; got {:?}", String::from_utf8_lossy(&text));
        match s.recv() {
            Ok(DaemonMsg::Output(b)) | Ok(DaemonMsg::Snapshot(b)) => text.extend_from_slice(&b),
            Ok(other) => seen.push(other),
            Err(e) if matches!(e.kind(), std::io::ErrorKind::WouldBlock | std::io::ErrorKind::TimedOut) => {}
            Err(e) => panic!("recv failed: {e}"),
        }
    }
}

// The hooks below stand in for a running agent. On terminal output the daemon
// probes the foreground process and can (correctly) clear its state on seeing
// /bin/sh. Silence both command echo and the prompt before the first report.
fn quiet_shell(s: &mut PaneSession) {
    s.input(b"stty -echo; PS1=; echo ready-$((6*7))\n").unwrap();
    read_until(s, "ready-42", &mut Vec::new());
}

// Signal completion outside the pty so reading the daemon's snapshot doesn't
// race an output-triggered probe. Hooks run sequentially in the scratch dir.
fn run_hook(s: &mut PaneSession, dir: &Path, command: &str) {
    let done = dir.join("hook-done");
    s.input(format!("{command} && : > hook-done\n").as_bytes()).unwrap();
    let deadline = Instant::now() + Duration::from_secs(10);
    while !done.exists() {
        assert!(Instant::now() < deadline, "hook did not finish: {command}");
        std::thread::sleep(Duration::from_millis(5));
    }
    std::fs::remove_file(done).unwrap();
}

struct Daemon(PathBuf);
impl Drop for Daemon {
    fn drop(&mut self) {
        let _ = std::process::Command::new(BIN).arg("stop").arg("--config-dir").arg(&self.0).status();
        let _ = std::fs::remove_dir_all(&self.0);
    }
}

fn scratch_dir() -> PathBuf {
    // Short, so the socket fits inline in the dir (and stays out of tty7's way).
    let d = std::env::temp_dir().join(format!("aes-test-{}", std::process::id()));
    let _ = std::fs::remove_dir_all(&d);
    d
}

#[test]
fn one_pane_round_trips() {
    let dir = arteffect_session::isolate(Some(scratch_dir())).unwrap();
    let _daemon = Daemon(dir.clone());
    assert!(!arteffect_session::is_tty7_dir(&dir));
    assert!(std::env::var_os("TTY7_CONFIG_DIR").is_none(), "isolate scrubs tty7's variables");

    arteffect_session::ensure_daemon(Path::new(BIN)).unwrap();
    // A second call finds it running.
    arteffect_session::ensure_daemon(Path::new(BIN)).unwrap();
    let client = PaneClient::local();
    let v = client.version().unwrap();
    assert_eq!(v.protocol, 6);

    // Spawn
    let shell = ShellSpec { program: "/bin/sh".into(), args: vec![], args_are_tty7_defaults: false };
    let mut s = client
        .spawn(Some(dir.clone()), size(80, 24), Some(shell), Some("arteffect-test".into()), None)
        .unwrap();
    let pane = s.pane_id();
    assert!(pane > 0);
    let mut seen = Vec::new();

    // Input → Output
    s.input(b"MARK=kept-$((6*7)); echo hello-$((6*7))\n").unwrap();
    read_until(&mut s, "hello-42", &mut seen);

    // Resize, then the pty reports the new size.
    s.resize(size(100, 30)).unwrap();
    s.input(b"stty size\n").unwrap();
    read_until(&mut s, "30 100", &mut seen);
    assert!(
        seen.iter().any(|m| matches!(m, DaemonMsg::Size(w) if w.cols == 100 && w.rows == 30)),
        "resize echo arrives in the stream: {seen:?}"
    );

    // Detach: the pane outlives the client.
    s.detach().unwrap();
    std::thread::sleep(Duration::from_millis(200));
    let panes = client.list().unwrap();
    let info = panes.iter().find(|p| p.pane_id == pane).expect("pane still listed after detach");
    assert!(info.alive);
    assert_eq!(info.owner.as_deref(), Some("arteffect-test"));

    // Attach again at another size: the ring replays what was on screen, it is the
    // same shell, and the pty has the new size (the daemon alone would keep 100x30).
    let mut s = arteffect_session::attach(&client, pane, size(90, 20)).unwrap();
    read_until(&mut s, "hello-42", &mut seen);
    s.input(b"echo again-$MARK\n").unwrap();
    read_until(&mut s, "again-kept-42", &mut seen);
    s.input(b"stty size\n").unwrap();
    read_until(&mut s, "20 90", &mut seen);

    // A second client attaches (another window, or another computer on this daemon): the
    // first hears it was taken over, then its stream ends (D97, tty7-core patch 5).
    // The timeout goes on first: macOS refuses setsockopt (EINVAL) once the daemon has
    // closed the displaced stream, which it may do as soon as the second client attaches.
    s.set_recv_timeout(Some(Duration::from_secs(5))).unwrap();
    let mut other = arteffect_session::attach(&client, pane, size(90, 20)).unwrap();
    let notice = loop {
        match s.recv() {
            Ok(DaemonMsg::Error(e)) => break Some(e),
            Ok(_) => {}
            Err(_) => break None,
        }
    };
    assert_eq!(notice.as_deref(), Some(tty7_core::daemon::protocol::TAKEN_OVER));
    assert!(s.recv().is_err(), "the displaced stream ends after the notice");
    other.input(b"echo other-$MARK\n").unwrap();
    read_until(&mut other, "other-kept-42", &mut seen);
    // Taking it back is just attaching again.
    let mut s = arteffect_session::attach(&client, pane, size(90, 20)).unwrap();
    drop(other);
    read_until(&mut s, "hello-42", &mut seen);
    // Every pane knows the binary serving it, for status hooks on a host with no app (D98).
    s.input(b"echo \"bin=$ARTEFFECT_DAEMON_BIN.\"\n").unwrap();
    read_until(&mut s, &format!("bin={BIN}."), &mut seen);

    // Agent status hooks run in the pane (D45).
    quiet_shell(&mut s);
    let home = dir.join("home");
    std::fs::create_dir_all(home.join(".codex")).unwrap();
    let codex = |s: &mut PaneSession, env: &str| {
        let line = format!("echo '{{\"session_id\":\"s1\"}}' | HOME={} {env} {BIN} hook codex prompt-submit", home.display());
        run_hook(s, &dir, &line);
    };
    let state = || arteffect_session::agent_states().unwrap().into_iter().find(|p| p.pane_id == pane);
    // A TTY7_CONFIG_DIR that isn't ours (a tty7 pane's): nothing reaches any daemon.
    let other = dir.join("not-ours");
    std::fs::create_dir_all(&other).unwrap();
    codex(&mut s, &format!("TTY7_CONFIG_DIR={}", other.display()));
    assert!(state().is_none(), "a hook outside our panes reported");
    // tty7's own hooks for the agent are installed: they already report to us from our
    // panes (D44), so ours stand down instead of reporting twice.
    std::fs::write(
        home.join(".codex/hooks.json"),
        r#"{"hooks":{"Stop":[{"hooks":[{"type":"command","command":"\"/usr/lib/tty7/tty7-app\" agent-hook codex stop"}]}]}}"#,
    )
    .unwrap();
    codex(&mut s, "");
    assert!(state().is_none(), "ours reported alongside tty7's hooks");
    // Otherwise the report reaches this daemon.
    std::fs::remove_file(home.join(".codex/hooks.json")).unwrap();
    codex(&mut s, "");
    let mine = state().expect("the hook's report reached the daemon");
    assert_eq!(mine.agent, Some(CLIAgent::Codex));
    assert_eq!(mine.state.status, AgentStatus::Working);

    // OpenCode's status comes from arteffect's plugin, which runs the same hook with
    // tty7's OpenCode events (D52), in a pane of its own. Its tty7 counterpart is a
    // plugin file (plugins/tty7.js under XDG_CONFIG_HOME), not a hook entry.
    let mut o = client
        .spawn(Some(dir.clone()), size(80, 24), Some(ShellSpec { program: "/bin/sh".into(), args: vec![], args_are_tty7_defaults: false }), Some("arteffect-test".into()), None)
        .unwrap();
    let opane = o.pane_id();
    quiet_shell(&mut o);
    let xdg = dir.join("xdg");
    std::fs::create_dir_all(xdg.join("opencode/plugins")).unwrap();
    let opencode = |s: &mut PaneSession, env: &str, event: &str, payload: &str| {
        let line = format!(
            "echo '{payload}' | HOME={} XDG_CONFIG_HOME={} {env} {BIN} hook opencode {event}",
            home.display(),
            xdg.display()
        );
        run_hook(s, &dir, &line);
    };
    let ostate = || arteffect_session::agent_states().unwrap().into_iter().find(|p| p.pane_id == opane);
    let busy = r#"{"session_id":"ses_1"}"#;
    // Not one of our panes: nothing.
    opencode(&mut o, &format!("TTY7_CONFIG_DIR={}", other.display()), "prompt-submit", busy);
    assert!(ostate().is_none(), "OpenCode reported outside our panes");
    // tty7's own OpenCode plugin is installed: it reports to us already, so ours stands down.
    std::fs::write(xdg.join("opencode/plugins/tty7.js"), "// tty7 agent-hook opencode bridge — generated by tty7, do not edit.\n").unwrap();
    opencode(&mut o, "", "prompt-submit", busy);
    assert!(ostate().is_none(), "OpenCode reported alongside tty7's plugin");
    std::fs::remove_file(xdg.join("opencode/plugins/tty7.js")).unwrap();
    // Otherwise: working, needs you (with the plugin's message), finished.
    opencode(&mut o, "", "session-start", busy);
    opencode(&mut o, "", "prompt-submit", busy);
    let st = ostate().expect("OpenCode's report reached the daemon");
    assert_eq!(st.agent, Some(CLIAgent::OpenCode));
    assert_eq!(st.state.status, AgentStatus::Working);
    opencode(&mut o, "", "permission-request", r#"{"session_id":"ses_1","message":"OpenCode needs your permission: Run tests"}"#);
    let st = ostate().expect("OpenCode's permission request reached the daemon");
    assert_eq!(st.state.status, AgentStatus::Waiting);
    assert_eq!(st.state.message.as_deref(), Some("OpenCode needs your permission: Run tests"));
    opencode(&mut o, "", "stop", busy);
    assert_eq!(ostate().expect("OpenCode's stop reached the daemon").state.status, AgentStatus::Done);
    o.kill().unwrap();

    // Kill: the pane goes away.
    s.kill().unwrap();
    let deadline = Instant::now() + Duration::from_secs(5);
    while client.list().unwrap().iter().any(|p| p.pane_id == pane && p.alive) {
        assert!(Instant::now() < deadline, "pane still alive after Kill");
        std::thread::sleep(Duration::from_millis(50));
    }
}
