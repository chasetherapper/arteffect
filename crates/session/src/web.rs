//! `arteffect-session --web`: shells for the workbench page in a browser.
//!
//! The viewer (src/term-bridge.ts) runs one of these per browser connection, after checking
//! who is asking, and relays a WebSocket to its stdin and stdout. It does for that page what
//! the desktop app's terminal commands (desktop/src/terminal.rs) do for the app's own page,
//! for shells on this computer: list them, open (attach or spawn) one per view, type, resize,
//! let go, end. Output goes through the same mirror ([`crate::term::forward`]), so a browser
//! draws a pane exactly as the app does.
//!
//! In: one JSON request per line.
//!   `{"op":"panes","id":N}`
//!   `{"op":"open","id":N,"view":V,"pane"?:P,"cwd"?:S,"cwdOf"?:P,"command"?:S,"cols":C,"rows":R}`
//!   `{"op":"input","view":V,"data"?:S,"bytes"?:[u8]}`, `{"op":"resize","view":V,"cols":C,"rows":R}`
//!   `{"op":"close","view":V,"kill":B}`, `{"op":"kill","id":N,"pane":P}`
//! Out: frames of `len:u32 LE`, then `view:u32 LE` and a [`crate::term`] message for a view's
//! output, or view [`REPLY`] and a JSON reply `{"id":N,"ok":B,"result"|"error":…}`.

use std::collections::HashMap;
use std::io::{self, BufRead, Write};
use std::path::PathBuf;
use std::sync::{mpsc, Arc, Mutex};

use serde_json::{json, Value};
use tty7_core::client::{DaemonMsg, PaneClient, PaneInput, ShellSpec, WinSize};

use crate::term::{forward, LINK_LOST, OWNER, TAKEN_OVER_MARK};

/// The view number of a reply frame.
pub const REPLY: u32 = u32::MAX;

enum Cmd {
    Input(Vec<u8>),
    Resize(WinSize),
    Detach,
    Kill,
}

type Out = Arc<Mutex<io::Stdout>>;

fn frame(out: &Out, view: u32, body: &[u8]) -> bool {
    let mut o = out.lock().unwrap();
    let len = (body.len() + 4) as u32;
    o.write_all(&len.to_le_bytes()).and_then(|()| o.write_all(&view.to_le_bytes())).and_then(|()| o.write_all(body)).and_then(|()| o.flush()).is_ok()
}

fn reply(out: &Out, id: &Value, r: Result<Value, String>) {
    let v = match r {
        Ok(result) => json!({ "id": id, "ok": true, "result": result }),
        Err(error) => json!({ "id": id, "ok": false, "error": error }),
    };
    frame(out, REPLY, v.to_string().as_bytes());
}

fn size(cols: u16, rows: u16) -> WinSize {
    WinSize { cols: cols.max(2), rows: rows.max(1), cell_w: 0, cell_h: 0 }
}

fn ensure_daemon() -> Result<(), String> {
    let bin = std::env::current_exe().map_err(|e| e.to_string())?;
    crate::ensure_daemon(&bin).map_err(|e| format!("session daemon: {e:#}"))
}

/// `$SHELL` when it names a file, else the daemon's default (the login shell); a command
/// runs first in it, and the shell stays (as the app's Reconnect does).
fn shell(command: Option<&str>) -> Option<ShellSpec> {
    let env = std::env::var("SHELL").ok().filter(|s| std::path::Path::new(s).is_file());
    match command {
        Some(line) => {
            let program = env.unwrap_or_else(|| "/bin/sh".into());
            let quoted = format!("'{}'", program.replace('\'', r"'\''"));
            Some(ShellSpec { program, args: vec!["-lc".into(), format!("{line}; exec {quoted} -l")], args_are_tty7_defaults: false })
        }
        None => env.map(|program| ShellSpec { program, args: vec![], args_are_tty7_defaults: false }),
    }
}

fn panes() -> Result<Value, String> {
    ensure_daemon()?;
    let list = PaneClient::local().list().map_err(|e| format!("list panes: {e}"))?;
    let panes: Vec<Value> = list
        .into_iter()
        .filter(|p| p.alive && p.owner.as_deref() == Some(OWNER))
        .map(|p| json!({ "pane": p.pane_id, "title": p.osc_title.filter(|t| !t.is_empty()).unwrap_or(p.title), "cwd": p.cwd }))
        .collect();
    Ok(json!({ "dir": crate::dir(), "panes": panes }))
}

fn kill(pane: u64) -> Result<Value, String> {
    let client = PaneClient::local();
    let ours = client.list().map_err(|e| format!("list panes: {e}"))?.into_iter().any(|p| p.pane_id == pane && p.owner.as_deref() == Some(OWNER));
    if !ours {
        return Err(format!("pane {pane} isn't one of this app's shells"));
    }
    client.kill(pane).map_err(|e| format!("end pane {pane}: {e}"))?;
    Ok(Value::Null)
}

struct Open {
    pane: Option<u64>,
    cwd: Option<PathBuf>,
    cwd_of: Option<u64>,
    command: Option<String>,
    at: WinSize,
}

fn connect(o: Open) -> Result<(PaneInput, tty7_core::client::PaneOutput, bool), String> {
    ensure_daemon()?;
    let client = PaneClient::local();
    if let Some(id) = o.pane {
        let s = crate::attach(&client, id, o.at).map_err(|e| format!("attach pane {id}: {e}"))?;
        let (i, out) = s.split();
        return Ok((i, out, true));
    }
    let cwd = o
        .cwd
        .filter(|d| d.is_dir())
        .or_else(|| o.cwd_of.and_then(|id| client.list().ok()?.into_iter().find(|p| p.pane_id == id)?.cwd).filter(|d| d.is_dir()))
        .or_else(|| std::env::var_os("HOME").map(PathBuf::from));
    let s = client.spawn(cwd, o.at, shell(o.command.as_deref().filter(|c| !c.trim().is_empty())), Some(OWNER.into()), None).map_err(|e| format!("spawn: {e}"))?;
    let (i, out) = s.split();
    Ok((i, out, false))
}

/// Attach or spawn, then pump: a writer thread for keys, a reader, and the mirror's forwarder.
fn open(out: &Out, view: u32, o: Open) -> Result<(mpsc::Sender<Cmd>, Value), String> {
    let at = o.at;
    let (input, output, reattached) = connect(o)?;
    let pane = input.pane_id();
    let mut hello = vec![3u8];
    hello.extend_from_slice(&pane.to_le_bytes());
    frame(out, view, &hello);

    let (tx, rx) = mpsc::channel::<Cmd>();
    let leaving = Arc::new(std::sync::atomic::AtomicBool::new(false));
    std::thread::spawn({
        let leaving = leaving.clone();
        move || {
            let mut input = input;
            for cmd in rx {
                let r = match cmd {
                    Cmd::Input(b) => input.input(&b),
                    Cmd::Resize(s) => input.resize(s),
                    Cmd::Detach => break,
                    Cmd::Kill => {
                        leaving.store(true, std::sync::atomic::Ordering::SeqCst);
                        let _ = input.kill();
                        return;
                    }
                };
                if r.is_err() {
                    break;
                }
            }
            leaving.store(true, std::sync::atomic::Ordering::SeqCst);
            let _ = input.detach();
        }
    });
    let (otx, orx) = mpsc::channel::<DaemonMsg>();
    std::thread::spawn(move || {
        let mut output = output;
        loop {
            match output.recv() {
                Ok(DaemonMsg::Error(e)) if e == tty7_core::daemon::protocol::TAKEN_OVER => {
                    if !leaving.load(std::sync::atomic::Ordering::SeqCst) {
                        let _ = otx.send(DaemonMsg::Error(TAKEN_OVER_MARK.into()));
                    }
                    break;
                }
                Ok(msg) => {
                    if otx.send(msg).is_err() {
                        break;
                    }
                }
                Err(e) => {
                    if !leaving.load(std::sync::atomic::Ordering::SeqCst) {
                        let _ = otx.send(DaemonMsg::Error(format!("{LINK_LOST}{e}")));
                    }
                    break;
                }
            }
        }
    });
    let sink = out.clone();
    let replies = tx.clone();
    std::thread::spawn(move || {
        forward(
            orx,
            |m| frame(&sink, view, &m),
            at,
            move |b| replies.send(Cmd::Input(b)).is_ok(),
        )
    });
    Ok((tx, json!({ "pane": pane, "reattached": reattached, "host": null })))
}

fn num(v: &Value, k: &str) -> Option<u64> {
    v.get(k).and_then(Value::as_u64)
}

/// Serve one browser connection until its stdin closes; every view still open is let go
/// (its shell keeps running, as when the app's window closes).
pub fn run() -> io::Result<()> {
    let out: Out = Arc::new(Mutex::new(io::stdout()));
    let views: Arc<Mutex<HashMap<u32, mpsc::Sender<Cmd>>>> = Arc::default();
    for line in io::stdin().lock().lines() {
        let line = line?;
        let Ok(req) = serde_json::from_str::<Value>(&line) else { continue };
        let id = req.get("id").cloned().unwrap_or(Value::Null);
        let view = num(&req, "view").and_then(|v| u32::try_from(v).ok());
        match req.get("op").and_then(Value::as_str).unwrap_or("") {
            "panes" => {
                let out = out.clone();
                std::thread::spawn(move || reply(&out, &id, panes()));
            }
            "kill" => {
                let out = out.clone();
                let pane = num(&req, "pane");
                std::thread::spawn(move || reply(&out, &id, pane.ok_or_else(|| "no pane".to_string()).and_then(kill)));
            }
            "open" => {
                let Some(view) = view.filter(|v| *v != REPLY) else {
                    reply(&out, &id, Err("no view".into()));
                    continue;
                };
                let o = Open {
                    pane: num(&req, "pane"),
                    cwd: req.get("cwd").and_then(Value::as_str).filter(|s| !s.is_empty()).map(PathBuf::from),
                    cwd_of: num(&req, "cwdOf"),
                    command: req.get("command").and_then(Value::as_str).map(String::from),
                    at: size(num(&req, "cols").unwrap_or(80) as u16, num(&req, "rows").unwrap_or(24) as u16),
                };
                let (out, views) = (out.clone(), views.clone());
                std::thread::spawn(move || {
                    let r = open(&out, view, o).map(|(tx, result)| {
                        if let Some(old) = views.lock().unwrap().insert(view, tx) {
                            let _ = old.send(Cmd::Detach);
                        }
                        result
                    });
                    reply(&out, &id, r);
                });
            }
            "input" => {
                let bytes = match (req.get("data").and_then(Value::as_str), req.get("bytes").and_then(Value::as_array)) {
                    (Some(s), _) => s.as_bytes().to_vec(),
                    (None, Some(a)) => a.iter().filter_map(|b| b.as_u64().and_then(|b| u8::try_from(b).ok())).collect(),
                    _ => continue,
                };
                if let Some(tx) = view.and_then(|v| views.lock().unwrap().get(&v).cloned()) {
                    let _ = tx.send(Cmd::Input(bytes));
                }
            }
            "resize" => {
                let at = size(num(&req, "cols").unwrap_or(80) as u16, num(&req, "rows").unwrap_or(24) as u16);
                if let Some(tx) = view.and_then(|v| views.lock().unwrap().get(&v).cloned()) {
                    let _ = tx.send(Cmd::Resize(at));
                }
            }
            "close" => {
                let kill = req.get("kill").and_then(Value::as_bool).unwrap_or(false);
                if let Some(tx) = view.and_then(|v| views.lock().unwrap().remove(&v)) {
                    let _ = tx.send(if kill { Cmd::Kill } else { Cmd::Detach });
                }
            }
            _ => reply(&out, &id, Err("unknown op".into())),
        }
    }
    for (_, tx) in views.lock().unwrap().drain() {
        let _ = tx.send(Cmd::Detach);
    }
    Ok(())
}
