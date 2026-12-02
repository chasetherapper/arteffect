// Copied from tty7 (https://github.com/l0ng-ai/tty7, Apache-2.0), crates/tty7-server/src/main.rs
// at 5cc39fd4 (`run_stdio`, `bridge_panes`, `bridge`). Licensed under the Apache License,
// Version 2.0; see third_party/tty7/LICENSE. Modified by arteffect contributors: unix only
// (a Windows remote is not supported yet), and `--config-dir` is applied by the caller's
// `isolate()` before this runs, so the sockets it reaches are always arteffect's.
//
//! `arteffect-session --stdio`: the remote end of a routed link. The local daemon runs it
//! over SSH (`<binary> --stdio` for control, `--stdio --pane` for a pane) and pipes the
//! connection through stdin and stdout, the way tty7-server does.

use std::io;

pub fn run(args: &[String]) -> io::Result<()> {
    #[cfg(not(unix))]
    {
        let _ = args;
        Err(io::Error::new(io::ErrorKind::Unsupported, "--stdio is not available on this platform"))
    }

    #[cfg(unix)]
    {
        use std::os::unix::net::UnixStream;
        use tty7_core::daemon::duplex::StdioDuplex;
        use tty7_core::daemon::spawn;
        use tty7_core::host::local::LocalHost;
        use tty7_core::host::server;

        let force_serve = args.iter().any(|a| a == "--serve");
        let force_bridge = args.iter().any(|a| a == "--bridge");
        if force_serve && force_bridge {
            return Err(io::Error::new(io::ErrorKind::InvalidInput, "--serve and --bridge ask for opposite things"));
        }

        if args.iter().any(|a| a == "--pane") {
            if force_serve {
                return Err(io::Error::new(
                    io::ErrorKind::InvalidInput,
                    "--pane is a bridge; there is nothing for --serve to answer in this process",
                ));
            }
            return bridge_panes();
        }

        let sock = match crate::flag_value(args, "--control-sock") {
            Some(p) => std::path::PathBuf::from(p),
            None => server::control_socket_path()?,
        };

        let upstream = if force_serve {
            None
        } else {
            match UnixStream::connect(&sock) {
                Ok(s) => Some(s),
                Err(e) if force_bridge => return Err(e),
                Err(e) => {
                    log_stderr(format_args!("no control server at {} ({e})", sock.display()));
                    if crate::flag_value(args, "--control-sock").is_none() {
                        match spawn::ensure_running().map_err(io::Error::other).and_then(|()| UnixStream::connect(&sock)) {
                            Ok(s) => {
                                log_stderr(format_args!("started one; bridging to it"));
                                Some(s)
                            }
                            Err(e) => {
                                log_stderr(format_args!("could not start one ({e}); serving in this process"));
                                None
                            }
                        }
                    } else {
                        log_stderr(format_args!("serving in this process"));
                        None
                    }
                }
            }
        };

        match upstream {
            Some(s) => bridge(s),
            None => {
                let link = StdioDuplex::take()?;
                server::serve_with(link, LocalHost::shared(), tty7_core::daemon::server::control_services())
            }
        }
    }
}

#[cfg(unix)]
fn bridge_panes() -> io::Result<()> {
    use tty7_core::daemon::{spawn, transport};

    let upstream = match transport::connect() {
        Ok(s) => s,
        Err(e) => {
            log_stderr(format_args!("no pane daemon at {} ({e}); starting one", transport::endpoint_display()));
            spawn::ensure_running().map_err(io::Error::other)?;
            transport::connect()?
        }
    };
    bridge(upstream)
}

#[cfg(unix)]
fn bridge(upstream: std::os::unix::net::UnixStream) -> io::Result<()> {
    use std::io::{Read as _, Write as _};

    let mut up_read = upstream.try_clone()?;
    let mut up_write = upstream.try_clone()?;
    let feeder_socket = upstream.try_clone()?;
    let feeder = std::thread::Builder::new().name("arteffect-stdio-bridge-in".into()).spawn(move || {
        let mut stdin = io::stdin().lock();
        let _ = io::copy(&mut stdin, &mut up_write);
        let _ = feeder_socket.shutdown(std::net::Shutdown::Both);
    })?;

    let mut stdout = io::stdout().lock();
    let mut buf = vec![0u8; 64 * 1024];
    loop {
        match up_read.read(&mut buf) {
            Ok(0) => break,
            Ok(n) => {
                stdout.write_all(&buf[..n])?;
                stdout.flush()?;
            }
            Err(e) if e.kind() == io::ErrorKind::Interrupted => continue,
            Err(e) => {
                let _ = upstream.shutdown(std::net::Shutdown::Both);
                drop(feeder);
                return Err(e);
            }
        }
    }
    let _ = upstream.shutdown(std::net::Shutdown::Both);
    drop(feeder);
    Ok(())
}

fn log_stderr(args: std::fmt::Arguments<'_>) {
    eprintln!("arteffect-session: {args}");
}
