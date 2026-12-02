//! `arteffect-session`: arteffect's terminal session daemon, a thin wrapper over
//! tty7-core's daemon (the same shape as upstream's `tty7-server`), always run
//! in arteffect's own directory. See the library docs for the isolation rule.

use std::path::PathBuf;
use std::process::ExitCode;

const USAGE: &str = "\
arteffect-session: persistent terminal panes for arteffect (built on tty7-core)

USAGE:
    arteffect-session start   [--config-dir <dir>]   start the daemon if none answers
    arteffect-session stop    [--config-dir <dir>]   stop it (its shells end too)
    arteffect-session status  [--config-dir <dir>]   version and panes, or exit 1
    arteffect-session agents  [--config-dir <dir>]   each pane's agent and its status
    arteffect-session dir                            print the session directory
    arteffect-session run <command>                  run a command in a new pane (starting the
                                                     daemon if needed), print what it shows, end it
    arteffect-session --daemon [--config-dir <dir>]  run the daemon in the foreground
    arteffect-session hook <agent> <event>           agent status hook: reports to this
                                                     daemon from its own panes only

  Remote workspaces (the same binary is the server on an SSH host):
    arteffect-session hosts                          the hosts in ~/.ssh/config (or the file
                                                     $ARTEFFECT_SSH_CONFIG names), with any jump
    arteffect-session remote <host> [--yes] status   connect (installing this build there
                                                     after asking, or with --yes) and list
                                                     the remote panes
    arteffect-session remote <host> [--yes] agents   each remote pane's agent status
    arteffect-session remote <host> spawn | kill <pane>  leave a shell running there / end one
    arteffect-session remote <host> server           which server runs there, and whether an
                                                     install would put another build there now
    arteffect-session remote <host> [--yes] update   replace it with that build and restart it
                                                     (after asking: its shells end)
    arteffect-session remote <host> [--yes] run <command>
                                                     run a command in a new remote pane and
                                                     print what it shows (then close it)
    arteffect-session remote <host> viewer [stop]    start arteffect's viewer there for remote
                                                     exhibits (arteffect dev --forwarded, in a
                                                     pane) and forward a port here to it; or
                                                     end it ($ARTEFFECT_REMOTE_HOME and
                                                     $ARTEFFECT_REMOTE_CLI override its home
                                                     and CLI there, for checks)
    arteffect-session --stdio [--pane|--bridge|--serve]
                                                     a routed link's remote end (over ssh)
    arteffect-session --protocol                     the dialect this build speaks, as JSON

The directory defaults to $ARTEFFECT_SESSION_DIR, else the platform data dir
(~/.local/share/arteffect/session on Linux). It is never tty7's.
";

/// An agent's status hook (D45). Reports the event to our daemon, and only when the
/// agent runs in one of our panes: `TTY7_CONFIG_DIR` names our session dir. In a tty7
/// pane, or outside any, it does nothing, so it never reaches tty7 (not even through
/// tty7-core's tty fallback). Where tty7's own hooks for the agent are installed they
/// already report to us from our panes (D44), so this stands down.
fn status_hook(agent: &str, event: &str) {
    let Some(dir) = arteffect_session::hook_dir(std::env::var_os("TTY7_CONFIG_DIR")) else {
        return;
    };
    let (Some(marker), Some(pane)) = (std::env::var_os("TTY7"), std::env::var_os("TTY7_PANE")) else {
        return;
    };
    if arteffect_session::tty7_hooks_cover(agent) {
        return;
    }
    if arteffect_session::isolate(Some(dir)).is_err() {
        return;
    }
    // SAFETY: still single-threaded. isolate() took these out; run_agent_hook needs them.
    unsafe {
        std::env::set_var("TTY7", marker);
        std::env::set_var("TTY7_PANE", pane);
    }
    tty7_core::core::agent_hooks::run_agent_hook(agent, event);
}

fn main() -> ExitCode {
    let args: Vec<String> = std::env::args().skip(1).collect();
    if args.iter().any(|a| a == "-h" || a == "--help") || args.is_empty() {
        print!("{USAGE}");
        return if args.is_empty() { ExitCode::FAILURE } else { ExitCode::SUCCESS };
    }
    if args.iter().any(|a| a == "-V" || a == "--version") {
        println!("arteffect-session {} (tty7-core {})", env!("CARGO_PKG_VERSION"), tty7_version());
        return ExitCode::SUCCESS;
    }

    if args.iter().any(|a| a == tty7_core::daemon::install::PROTOCOL_FLAG) {
        println!("{}", tty7_core::daemon::install::RemoteProtocol::of_this_build().to_line());
        return ExitCode::SUCCESS;
    }

    // Before isolate(), which scrubs the TTY7* variables the hook reads.
    if args[0] == "hook" {
        if let (Some(agent), Some(event)) = (args.get(1), args.get(2)) {
            status_hook(agent, event);
        }
        return ExitCode::SUCCESS;
    }

    let dir = match arteffect_session::isolate(arteffect_session::flag_value(&args, "--config-dir").map(PathBuf::from)) {
        Ok(d) => d,
        Err(e) => {
            eprintln!("arteffect-session: {e:#}");
            return ExitCode::FAILURE;
        }
    };

    if args.iter().any(|a| a == "--stdio") {
        tty7_core::core::logfile::install("server");
        return match arteffect_session::stdio::run(&args) {
            Ok(()) => ExitCode::SUCCESS,
            Err(e) => {
                eprintln!("arteffect-session: stdio session ended with error: {e}");
                ExitCode::FAILURE
            }
        };
    }

    if args.iter().any(|a| a == "--daemon") {
        tty7_core::core::crash::install("server");
        tty7_core::core::logfile::install("server");
        // Remote installs run inside this daemon (the router's SSH routes).
        arteffect_session::remote::install_server_source();
        return match tty7_core::daemon::server::run_daemon() {
            Ok(()) => ExitCode::SUCCESS,
            Err(e) => {
                eprintln!("arteffect-session: daemon exited with error: {e:#}");
                ExitCode::FAILURE
            }
        };
    }

    tty7_core::core::logfile::install("session-cli");
    match args[0].as_str() {
        "dir" => {
            println!("{}", dir.display());
            ExitCode::SUCCESS
        }
        "start" => match tty7_core::daemon::spawn::ensure_running() {
            Ok(()) => ExitCode::SUCCESS,
            Err(e) => {
                eprintln!("arteffect-session: could not start the daemon in {}: {e:#}", dir.display());
                ExitCode::FAILURE
            }
        },
        "hosts" => {
            for (alias, spec) in arteffect_session::ssh_spec::config_hosts() {
                let jump = spec.jump.as_ref().map(|j| format!("  via {}@{}:{}", j.user, j.host, j.port)).unwrap_or_default();
                println!("  {alias}  {}@{}:{}{jump}{}", spec.user, spec.host, spec.port, if spec.x11 { "  (X11)" } else { "" });
            }
            // What ~/.ssh/config sets that remote workspaces don't use (as tty7 reads it).
            for o in arteffect_session::ssh_config::import_report().ignored {
                println!("  not used: {} (on {})", o.option, o.hosts.join(", "));
            }
            ExitCode::SUCCESS
        }
        "remote" => remote_cmd(&args[1..]),
        "run" => {
            let mut words = Vec::new();
            let mut it = args[1..].iter();
            while let Some(a) = it.next() {
                if a == "--config-dir" {
                    it.next();
                } else {
                    words.push(a.as_str());
                }
            }
            let Some(bin) = arteffect_session::session_bin().or_else(|| std::env::current_exe().ok()) else {
                return ExitCode::FAILURE;
            };
            if let Err(e) = arteffect_session::ensure_daemon(&bin) {
                eprintln!("arteffect-session: no daemon: {e:#}");
                return ExitCode::FAILURE;
            }
            run_in(&tty7_core::client::PaneClient::local(), &words.join(" "), "arteffect-session run").unwrap_or_else(|(what, e)| {
                eprintln!("arteffect-session: {what}: {e}");
                ExitCode::FAILURE
            })
        }
        "stop" | "--stop" => {
            tty7_core::daemon::spawn::stop();
            ExitCode::SUCCESS
        }
        "status" => {
            let client = tty7_core::client::PaneClient::local();
            match client.version().and_then(|v| Ok((v, client.list()?))) {
                Ok((v, panes)) => {
                    println!("daemon {} in {} (protocol {}), {} pane(s)", v.build, dir.display(), v.protocol, panes.len());
                    for p in panes {
                        println!("  pane {}  {}", p.pane_id, p.title);
                    }
                    ExitCode::SUCCESS
                }
                Err(e) => {
                    println!("no daemon answering in {} ({e})", dir.display());
                    ExitCode::FAILURE
                }
            }
        }
        "agents" => match arteffect_session::agent_states() {
            Ok(states) => {
                for s in states {
                    let agent = s.agent.map(|a| a.slug().to_string()).unwrap_or_else(|| "?".into());
                    let status = format!("{:?}", s.state.status).to_lowercase();
                    println!("  pane {}  {agent}  {status}{}", s.pane_id, s.state.message.map(|m| format!("  {m}")).unwrap_or_default());
                }
                ExitCode::SUCCESS
            }
            Err(e) => {
                println!("no daemon answering in {} ({e:#})", dir.display());
                ExitCode::FAILURE
            }
        },
        other => {
            eprint!("arteffect-session: unknown command {other:?}\n\n{USAGE}");
            ExitCode::FAILURE
        }
    }
}

/// Install consent on the terminal (D58): shows what goes where, with its sha256.
struct TtyConfirm {
    yes: bool,
}

impl tty7_core::daemon::install::InstallConfirm for TtyConfirm {
    fn confirm(&self, r: &tty7_core::daemon::install::InstallRequest) -> tty7_core::daemon::install::InstallDecision {
        use tty7_core::daemon::install::InstallDecision;
        eprintln!(
            "Install arteffect's session server on {}?\n  to      {}\n  from    {}\n  size    {} bytes\n  sha256  {}",
            r.host, r.remote_path, r.source_url, r.size_bytes, r.sha256
        );
        if self.yes {
            eprintln!("  (--yes: approved)");
            return InstallDecision::Approve;
        }
        eprint!("Install? [y/N] ");
        let mut line = String::new();
        let _ = std::io::stdin().read_line(&mut line);
        if line.trim().eq_ignore_ascii_case("y") { InstallDecision::Approve } else { InstallDecision::Decline }
    }
}

struct StderrProgress;
impl tty7_core::daemon::install::InstallProgress for StderrProgress {
    fn report(&self, host: &str, phase: tty7_core::daemon::install::InstallPhase) {
        use tty7_core::daemon::install::InstallPhase;
        match phase {
            InstallPhase::Uploading { done, total } if done == total => eprintln!("  {host}: uploaded {total} bytes"),
            InstallPhase::Restarting => eprintln!("  {host}: starting the server"),
            _ => {}
        }
    }
}

fn remote_cmd(args: &[String]) -> ExitCode {
    use tty7_core::client::{ControlClient, ControlHello, ControlRequest, PaneClient, ReplyOk, WinSize};
    use tty7_core::daemon::router::RouteTarget;
    let Some(alias) = args.first() else {
        eprint!("arteffect-session: remote needs a host\n\n{USAGE}");
        return ExitCode::FAILURE;
    };
    let Some(spec) = arteffect_session::ssh_spec::spec_for_alias(alias) else {
        eprintln!("arteffect-session: no Host {alias} in ~/.ssh/config");
        return ExitCode::FAILURE;
    };
    let mut words: Vec<&String> = Vec::new();
    let mut it = args[1..].iter();
    while let Some(a) = it.next() {
        match a.as_str() {
            "--config-dir" => {
                it.next();
            }
            a if a.starts_with("--") => {}
            _ => words.push(a),
        }
    }
    let yes = args.iter().any(|a| a == "--yes");
    let Some(bin) = arteffect_session::session_bin().or_else(|| std::env::current_exe().ok()) else {
        return ExitCode::FAILURE;
    };
    if let Err(e) = arteffect_session::ensure_daemon(&bin) {
        eprintln!("arteffect-session: no local daemon: {e:#}");
        return ExitCode::FAILURE;
    }
    if let Err(e) = arteffect_session::remote::daemon_serves_remote() {
        eprintln!("arteffect-session: {e}");
        return ExitCode::FAILURE;
    }
    tty7_core::daemon::install::set_install_confirm(std::sync::Arc::new(TtyConfirm { yes }));
    tty7_core::daemon::install::set_install_progress(std::sync::Arc::new(StderrProgress));
    let target = RouteTarget::Ssh(Box::new(spec.clone()));
    let client = PaneClient::routed(target.clone());
    let fail = |what: &str, e: &dyn std::fmt::Display| {
        eprintln!("arteffect-session: {alias}: {what}: {e}");
        ExitCode::FAILURE
    };
    match words.first().map(|w| w.as_str()).unwrap_or("status") {
        "status" => match client.version().and_then(|v| Ok((v, client.list()?))) {
            Ok((v, panes)) => {
                println!("{alias}: daemon {} (protocol {}), {} pane(s)", v.build, v.protocol, panes.len());
                // Where each live shell is now and the repo it's in, as the workbench reads it (D65).
                let listed: Vec<_> = panes.iter().filter(|p| p.alive).map(|p| (p.pane_id, p.cwd.clone())).collect();
                let hello = ControlHello::host_rpc(tty7_core::daemon::protocol::process_instance(), "arteffect-session remote");
                let places = ControlClient::routed(target.clone(), &hello)
                    .map(|c| {
                        let p = arteffect_session::remote::pane_places(&mut |r| c.request(r), &listed);
                        c.close();
                        p
                    })
                    .unwrap_or_default();
                for p in panes {
                    let at = places.get(&p.pane_id);
                    let cwd = at.and_then(|a| a.cwd.clone()).or(p.cwd.clone()).map(|d| d.display().to_string()).unwrap_or_default();
                    let repo = match at.and_then(|a| a.repo.clone()) {
                        Some(Some(r)) => format!("  repo {r}"),
                        Some(None) => String::new(),
                        None => "  repo ?".into(),
                    };
                    println!("  pane {}  {}{}  {cwd}{repo}", p.pane_id, p.title, if p.alive { "" } else { " (exited)" });
                }
                ExitCode::SUCCESS
            }
            Err(e) => fail("connect", &e),
        },
        "agents" => {
            let hello = ControlHello::host_rpc(tty7_core::daemon::protocol::process_instance(), "arteffect-session remote");
            let reply = ControlClient::routed(target, &hello).and_then(|c| {
                let r = c.request(ControlRequest::AgentStates);
                c.close();
                r
            });
            match reply {
                Ok(ReplyOk::AgentStates(states)) => {
                    for s in states {
                        let agent = s.agent.map(|a| a.slug().to_string()).unwrap_or_else(|| "?".into());
                        println!("  pane {}  {agent}  {:?}", s.pane_id, s.state.status);
                    }
                    ExitCode::SUCCESS
                }
                Ok(other) => fail("agents", &format!("{other:?}")),
                Err(e) => fail("agents", &e),
            }
        }
        "run" => {
            let command = words[1..].iter().map(|w| w.as_str()).collect::<Vec<_>>().join(" ");
            run_in(&client, &command, "arteffect-session remote").unwrap_or_else(|(what, e)| fail(what, &e))
        }
        // A shell left running over there (detached), and ending one by id.
        "spawn" => {
            let size = WinSize { cols: 120, rows: 40, cell_w: 8, cell_h: 16 };
            match client.spawn(None, size, None, Some("arteffect-session remote".into()), None) {
                Ok(s) => {
                    println!("{alias}: pane {}", s.pane_id());
                    let _ = s.detach();
                    ExitCode::SUCCESS
                }
                Err(e) => fail("spawn", &e),
            }
        }
        "kill" => match words.get(1).and_then(|w| w.parse::<u64>().ok()) {
            Some(id) => match client.kill(id) {
                Ok(()) => ExitCode::SUCCESS,
                Err(e) => fail("kill", &e),
            },
            None => fail("kill", &"which pane?"),
        },
        // Remote exhibits (D74-D78): the host's arteffect viewer, started there if needed and
        // forwarded to a port here, as the workbench does; `viewer stop` ends it and the forward.
        "viewer" => {
            use arteffect_session::viewer::{Keeper, Seen};
            let hello = ControlHello::host_rpc(tty7_core::daemon::protocol::process_instance(), "arteffect-session remote");
            let ctl = match ControlClient::routed(target.clone(), &hello) {
                Ok(c) => c,
                Err(e) => return fail("connect", &e),
            };
            let mut keeper = Keeper::default();
            let list = |c: &PaneClient| c.list().map_err(|e| e.to_string());
            if words.get(1).map(|w| w.as_str()) == Some("stop") {
                let panes = match list(&client) {
                    Ok(p) => p,
                    Err(e) => return fail("list", &e),
                };
                keeper.release(alias, &spec, &client, &panes);
                ctl.close();
                println!("{alias}: viewer stopped, forward closed");
                return ExitCode::SUCCESS;
            }
            let deadline = std::time::Instant::now() + std::time::Duration::from_secs(60);
            let code = loop {
                let panes = match list(&client) {
                    Ok(p) => p,
                    Err(e) => break fail("list", &e),
                };
                match keeper.poll(alias, &spec, &client, &ctl, &panes) {
                    Seen::Ready { url, version } => {
                        println!("{alias}: arteffect {version} viewer at {url} (forwarded from {alias})");
                        break ExitCode::SUCCESS;
                    }
                    Seen::Failed(e) => break fail("viewer", &e),
                    Seen::Starting if std::time::Instant::now() > deadline => break fail("viewer", &"still starting after 60 s"),
                    Seen::Starting => std::thread::sleep(std::time::Duration::from_millis(700)),
                }
            };
            ctl.close();
            code
        }
        "server" | "update" => {
            // Connecting proves the server, and the daemon then asks the host what runs there (D69).
            let since = std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map(|d| d.as_secs()).unwrap_or(0);
            let panes = match client.version().and_then(|_| client.list()) {
                Ok(p) => p.into_iter().filter(|p| p.alive).collect::<Vec<_>>(),
                Err(e) => return fail("connect", &e),
            };
            let bin = arteffect_session::session_bin();
            let deadline = std::time::Instant::now() + std::time::Duration::from_secs(10);
            let report = loop {
                match arteffect_session::servers::report_for(&spec, bin.as_deref()) {
                    // A report from this connection, or one already there (a connection the
                    // daemon held before this command proves nothing again).
                    Some(r) if r.checked + 1 >= since || std::time::Instant::now() >= deadline => break Some(r),
                    None if std::time::Instant::now() >= deadline => break None,
                    _ => std::thread::sleep(std::time::Duration::from_millis(200)),
                }
            };
            let Some(report) = report else {
                return fail("server", &"the local daemon left no report on it (a daemon from before D69? restart it with `arteffect-session stop`)");
            };
            println!("{alias}: {}", report.describe());
            if let Some(sha) = &report.installed_sha256 {
                println!("  installed  {}  sha256 {sha}", report.binary);
            }
            match (&report.candidate, &report.candidate_error) {
                (Some(c), _) => println!("  would install  {}  sha256 {}  ({} bytes)", c.origin, c.sha256, c.size),
                (None, Some(e)) => println!("  would install  nothing: {e}"),
                _ => {}
            }
            let Some(u) = report.update() else {
                println!("  up to date{}", if report.running.as_ref().is_some_and(|r| !r.installed) { " (not ours to update)" } else { "" });
                return ExitCode::SUCCESS;
            };
            println!("  update available: {} -> {}", &u.old_sha256[..12], &u.new_sha256[..12]);
            if words[0].as_str() == "server" {
                return ExitCode::SUCCESS;
            }
            eprintln!("Updating restarts the server on {alias}: {}", match panes.len() {
                0 => "no shells run there now.".to_string(),
                n => format!("the {n} shell(s) it runs end:\n{}", panes.iter().map(|p| format!("    pane {}  {}", p.pane_id, p.osc_title.clone().filter(|t| !t.is_empty()).unwrap_or_else(|| p.title.clone()))).collect::<Vec<_>>().join("\n")),
            });
            if !yes {
                eprint!("Update? [y/N] ");
                let mut line = String::new();
                let _ = std::io::stdin().read_line(&mut line);
                if !line.trim().eq_ignore_ascii_case("y") {
                    return ExitCode::FAILURE;
                }
            }
            match arteffect_session::servers::update_server(&spec) {
                Ok(()) => {
                    println!("{alias}: updated to {}", u.new_sha256);
                    ExitCode::SUCCESS
                }
                Err(e) => fail("update", &e),
            }
        }
        other => {
            eprintln!("arteffect-session: unknown remote command {other:?}");
            ExitCode::FAILURE
        }
    }
}

/// Run `command` under /bin/sh in a new pane of `client`'s daemon, print what it shows, end it.
fn run_in(client: &tty7_core::client::PaneClient, command: &str, owner: &str) -> Result<ExitCode, (&'static str, String)> {
    use tty7_core::client::{DaemonMsg, ShellSpec, WinSize};
    let shell = ShellSpec { program: "/bin/sh".into(), args: vec!["-c".into(), format!("{command}; echo; echo __arteffect_done__ $?")], args_are_tty7_defaults: false };
    let size = WinSize { cols: 120, rows: 40, cell_w: 8, cell_h: 16 };
    let mut s = client.spawn(None, size, Some(shell), Some(owner.into()), None).map_err(|e| ("spawn", e.to_string()))?;
    let _ = s.set_recv_timeout(Some(std::time::Duration::from_millis(300)));
    let deadline = std::time::Instant::now() + std::time::Duration::from_secs(30);
    let mut out = Vec::new();
    while std::time::Instant::now() < deadline && !String::from_utf8_lossy(&out).contains("__arteffect_done__") {
        match s.recv() {
            Ok(DaemonMsg::Output(b)) | Ok(DaemonMsg::Snapshot(b)) => out.extend_from_slice(&b),
            Ok(DaemonMsg::Exited { .. }) => break,
            Ok(_) => {}
            Err(e) if matches!(e.kind(), std::io::ErrorKind::WouldBlock | std::io::ErrorKind::TimedOut) => {}
            Err(e) => return Err(("recv", e.to_string())),
        }
    }
    print!("{}", String::from_utf8_lossy(&out));
    let _ = s.kill();
    Ok(ExitCode::SUCCESS)
}

fn tty7_version() -> &'static str {
    // tty7-core's CARGO_PKG_VERSION, as its own daemon reports it.
    "26.10.0"
}
