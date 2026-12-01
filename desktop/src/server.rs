//! Finds or starts the `arteffect dev` viewer server that the window shows.
//!
//! The app does not read the store itself: the Node CLI owns the exhibit
//! format, comments and delivery bookkeeping, and the CLI, hooks and MCP
//! server all go through it. Reusing its viewer keeps every client in step.

use std::io::{BufRead, BufReader};
use std::net::TcpListener;
use std::path::Path;
use std::process::{Child, Command, Stdio};
use std::sync::mpsc;
use std::time::Duration;

pub const DEFAULT_PORT: u16 = 4400;

pub struct Server {
    /// The viewer app origin, e.g. `http://127.0.0.1:4400`.
    pub url: String,
    /// Set when this app started the server, so it can stop it on quit.
    child: Option<Child>,
}

impl Server {
    pub fn started_here(&self) -> bool {
        self.child.is_some()
    }

    pub fn stop(&mut self) {
        if let Some(mut child) = self.child.take() {
            let _ = child.kill();
            let _ = child.wait();
        }
    }
}

impl Drop for Server {
    fn drop(&mut self) {
        self.stop();
    }
}

/// True when `url` answers like an arteffect viewer.
pub fn is_viewer(url: &str) -> bool {
    let agent = ureq::Agent::config_builder()
        .timeout_global(Some(Duration::from_millis(800)))
        .build()
        .new_agent();
    match agent.get(&format!("{url}/api/presence")).call() {
        Ok(mut res) => res
            .body_mut()
            .read_json::<serde_json::Value>()
            .map(|v| v.get("agents").is_some_and(|a| a.is_array()))
            .unwrap_or(false),
        Err(_) => false,
    }
}

fn port_free(port: u16) -> bool {
    TcpListener::bind(("127.0.0.1", port)).is_ok()
}

/// Uses a viewer that is already running, or starts `arteffect dev`.
///
/// Order: `ARTEFFECT_URL`, then a viewer on :4400 (one you started with
/// `arteffect dev`, which also shows that repo's store), then a new one.
pub fn connect() -> Result<Server, String> {
    if let Ok(url) = std::env::var("ARTEFFECT_URL") {
        let url = url.trim_end_matches('/').to_string();
        return if is_viewer(&url) {
            Ok(Server { url, child: None })
        } else {
            Err(format!("ARTEFFECT_URL is set to {url}, but no arteffect viewer answers there."))
        };
    }
    let default = format!("http://127.0.0.1:{DEFAULT_PORT}");
    if is_viewer(&default) {
        return Ok(Server { url: default, child: None });
    }
    spawn()
}

/// The command that runs the CLI: `ARTEFFECT_BIN` (a `cli.js` runs under node),
/// else `arteffect` from the login shell's PATH.
fn cli_command(path: Option<&str>) -> Command {
    // The CLI starts in the home folder (see spawn), so a relative path like
    // `../dist/cli.js` is made absolute against where the app was launched.
    let bin = std::env::var("ARTEFFECT_BIN")
        .ok()
        .filter(|s| !s.is_empty())
        .map(|s| if s.contains('/') { std::path::absolute(&s).map(|p| p.to_string_lossy().into_owned()).unwrap_or(s) } else { s });
    let mut cmd = match bin {
        Some(b) if b.ends_with(".js") || b.ends_with(".mjs") => {
            let mut c = Command::new("node");
            c.arg(b);
            c
        }
        Some(b) => Command::new(b),
        None => Command::new("arteffect"),
    };
    if let Some(p) = path {
        cmd.env("PATH", p);
    }
    cmd
}

fn spawn() -> Result<Server, String> {
    // Keep :4400 when it is free, so browser tabs and the app see the same viewer.
    let port = if port_free(DEFAULT_PORT) && port_free(DEFAULT_PORT + 1) { DEFAULT_PORT } else { 0 };
    let path = login_path();
    let mut cmd = cli_command(path.as_deref());
    // Start in the home folder: the app shows the home store, not whatever
    // repo happens to be the process's working directory.
    if let Some(home) = std::env::var_os("HOME") {
        cmd.current_dir(home);
    }
    // Tell the viewer where the session binary is, so its agent setup can install status
    // hooks that run it (D45).
    if let Some(bin) = arteffect_session::session_bin().and_then(|b| std::path::absolute(b).ok()) {
        cmd.env(arteffect_session::BIN_ENV, bin);
    }
    cmd.args(["dev", "--port", &port.to_string()])
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped());
    let mut child = cmd.spawn().map_err(|e| {
        format!("Could not run the arteffect CLI ({e}). Is it installed and on your PATH?")
    })?;

    let (tx, rx) = mpsc::channel::<Result<String, String>>();
    let stdout = child.stdout.take().expect("piped stdout");
    let stderr = child.stderr.take().expect("piped stderr");
    let tx_out = tx.clone();
    std::thread::spawn(move || {
        // Keep draining after the URL so the server never blocks on a full pipe.
        for line in BufReader::new(stdout).lines().map_while(Result::ok) {
            eprintln!("[arteffect dev] {line}");
            if let Some(url) = line.split("running at ").nth(1) {
                let _ = tx_out.send(Ok(url.trim().trim_end_matches('/').to_string()));
            }
        }
    });
    std::thread::spawn(move || {
        let mut tail = Vec::new();
        for line in BufReader::new(stderr).lines().map_while(Result::ok) {
            eprintln!("[arteffect dev] {line}");
            tail.push(line);
            if tail.len() > 20 {
                tail.remove(0);
            }
        }
        // stderr closes when the process exits; if that happens before a URL
        // was printed, this error is what the window shows.
        let _ = tx.send(Err(if tail.is_empty() { "arteffect dev exited without starting".into() } else { tail.join("\n") }));
    });

    match rx.recv_timeout(Duration::from_secs(30)) {
        Ok(Ok(url)) => Ok(Server { url, child: Some(child) }),
        Ok(Err(msg)) => {
            let _ = child.kill();
            Err(msg)
        }
        Err(_) => {
            let _ = child.kill();
            Err("arteffect dev did not start within 30 seconds".into())
        }
    }
}

/// The PATH a terminal would have. Apps opened from Finder or the Dock get a
/// bare PATH without Homebrew, nvm or npm's global bin, so ask the login shell.
fn login_path() -> Option<String> {
    if cfg!(windows) {
        return None;
    }
    let shell = std::env::var("SHELL").ok().filter(|s| Path::new(s).exists()).unwrap_or_else(|| "/bin/sh".into());
    for flags in [["-ilc"], ["-lc"]] {
        let out = Command::new(&shell)
            .args(flags)
            .arg("printf '__ARTEFFECT_PATH__%s__END__' \"$PATH\"")
            .stdin(Stdio::null())
            .stderr(Stdio::null())
            .output();
        if let Ok(out) = out {
            let text = String::from_utf8_lossy(&out.stdout);
            if let Some(rest) = text.split("__ARTEFFECT_PATH__").nth(1) {
                if let Some(path) = rest.split("__END__").next() {
                    if !path.is_empty() {
                        return Some(path.to_string());
                    }
                }
            }
        }
    }
    None
}
