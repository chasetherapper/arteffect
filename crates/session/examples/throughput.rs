//! Headless baseline for the spike's throughput check (TTY7-ARCH §10): how fast the
//! session daemon delivers `cat <file>` to a client that only drains the socket, with
//! no emulator or webview. Starts its own daemon in a temp dir and stops it after.
//!
//!   cargo run --release -p arteffect-session --example throughput -- <file> [rounds]

use std::time::{Duration, Instant};
use tty7_core::client::{DaemonMsg, PaneClient, ShellSpec, WinSize};

fn main() -> anyhow::Result<()> {
    let args: Vec<String> = std::env::args().skip(1).collect();
    let file = args.first().expect("usage: throughput <file> [rounds]").clone();
    let rounds: usize = args.get(1).and_then(|r| r.parse().ok()).unwrap_or(3);
    let dir = std::env::temp_dir().join(format!("aes-tp-{}", std::process::id()));
    let dir = arteffect_session::isolate(Some(dir))?;
    let bin = std::env::current_exe()?.parent().unwrap().parent().unwrap().join("arteffect-session");
    arteffect_session::ensure_daemon(&bin)?;
    let size = WinSize { cols: 120, rows: 40, cell_w: 0, cell_h: 0 };
    let shell = ShellSpec { program: "/bin/sh".into(), args: vec![], args_are_tty7_defaults: false };
    let mut s = PaneClient::local().spawn(None, size, Some(shell), Some("bench".into()), None)?;
    let len = std::fs::metadata(&file)?.len();
    std::thread::sleep(Duration::from_millis(300));
    for r in 0..rounds {
        let marker = format!("__TP_{r}__");
        s.input(format!("cat '{file}'; echo '__TP_''{r}__'\n").as_bytes())?;
        let t0 = Instant::now();
        let mut tail: Vec<u8> = Vec::new();
        let mut bytes = 0usize;
        loop {
            if let DaemonMsg::Output(b) = s.recv()? {
                bytes += b.len();
                tail.extend_from_slice(&b);
                if tail.windows(marker.len()).any(|w| w == marker.as_bytes()) {
                    break;
                }
                let keep = tail.len().saturating_sub(marker.len());
                tail.drain(..keep);
            }
        }
        let ms = t0.elapsed().as_secs_f64() * 1000.0;
        println!("round {r}: {bytes} bytes in {ms:.0} ms ({:.0} MB/s; file {len} bytes)", bytes as f64 / ms / 1000.0);
    }
    let _ = s.kill();
    tty7_core::daemon::spawn::stop();
    let _ = std::fs::remove_dir_all(&dir);
    Ok(())
}
