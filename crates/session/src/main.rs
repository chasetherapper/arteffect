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
    arteffect-session --daemon [--config-dir <dir>]  run the daemon in the foreground
    arteffect-session hook <agent> <event>           agent status hook: reports to this
                                                     daemon from its own panes only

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

    // Before isolate(), which scrubs the TTY7* variables the hook reads.
    if args[0] == "hook" {
        if let (Some(agent), Some(event)) = (args.get(1), args.get(2)) {
            status_hook(agent, event);
        }
        return ExitCode::SUCCESS;
    }

    let dir = match arteffect_session::isolate(flag_value(&args, "--config-dir").map(PathBuf::from)) {
        Ok(d) => d,
        Err(e) => {
            eprintln!("arteffect-session: {e:#}");
            return ExitCode::FAILURE;
        }
    };

    if args.iter().any(|a| a == "--daemon") {
        tty7_core::core::crash::install("server");
        tty7_core::core::logfile::install("server");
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
        "stop" => {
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

fn tty7_version() -> &'static str {
    // tty7-core's CARGO_PKG_VERSION, as its own daemon reports it.
    "26.10.0"
}

fn flag_value(args: &[String], flag: &str) -> Option<String> {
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
