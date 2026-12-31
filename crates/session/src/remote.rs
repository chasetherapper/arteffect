//! Remote workspaces (M5, D55): `arteffect-session` is also the server that runs on an SSH
//! host. The local daemon installs it there and routes panes to it with tty7-core's engine
//! (`daemon::router`, `daemon::ssh`, `daemon::install`).
//!
//! The isolation rule from [`crate::isolate`] extends to the far side (D56):
//! - the binary goes to `~/.local/share/arteffect/bin/arteffect-session-c{control}p{protocol}`
//!   (tty7-core patched: `install::asset::SERVER_NAME`, `INSTALL_DIR_COMPONENTS`);
//! - the process scans that find or stop a running server match only `arteffect-session-c*`;
//! - a control link never dials a socket computed from tty7's rules (`remote_control_socket`
//!   patched to `None`), so it always runs our binary, which isolates itself on the remote
//!   into `~/.local/share/arteffect/session` the same way it does here;
//! - the bytes come from [`ServerSource`], never from a release download.
//!
//! [`check_remote_paths`] states the rule as a test can check it.

use std::path::{Path, PathBuf};
use std::sync::Arc;

use tty7_core::client::ShellSpec;
use tty7_core::core::shells::ShellInventory;
use tty7_core::daemon::install::{asset, InstallError, LoadedBinary, ServerBinarySource};
use tty7_core::daemon::remote_shell::{bootstrap_command, RemoteShell};
use tty7_core::daemon::FISH_INTEGRATION;

/// A directory of prebuilt servers named by asset (`arteffect-session-linux-x86_64`, ...),
/// e.g. static release builds; checked before this build's own binary.
pub const SERVER_DIR_ENV: &str = "ARTEFFECT_SERVER_DIR";

/// The asset name for the machine this binary was built for, if we have one.
pub fn this_build_asset() -> Option<&'static str> {
    match (std::env::consts::OS, std::env::consts::ARCH) {
        ("linux", "x86_64") => Some(asset::ASSET_LINUX_X86_64),
        ("linux", "aarch64") => Some(asset::ASSET_LINUX_AARCH64),
        ("macos", "x86_64") => Some(asset::ASSET_MACOS_X86_64),
        ("macos", "aarch64") => Some(asset::ASSET_MACOS_AARCH64),
        _ => None,
    }
}

/// Where an install gets the server's bytes (D57, D68): a static build named by its asset in
/// one of `dirs`, else, only when the remote is the same kind of machine as this one, this
/// build's own `arteffect-session`. Never a download.
///
/// `dirs`, in order ([`ServerSource::discover`]): `$ARTEFFECT_SERVER_DIR`, then where each
/// way of running the app keeps them beside the `arteffect-session` binary:
/// - `servers/`: next to it (a hand-made layout, and Tauri's resources in a cargo target dir);
/// - `../Resources/servers`: the macOS `.app` (binary in `Contents/MacOS`);
/// - `../lib/arteffect/servers` (and `arteffect-dev`): Linux `.deb`/`.rpm`/AppImage, where
///   Tauri puts resources (`/usr/lib/<productName>`);
/// - `../session-release`: a cargo target dir (`target/debug/` → `target/session-release`),
///   where `scripts/build-session-release.mjs` writes them and `npm run dev` builds them.
pub struct ServerSource {
    pub dirs: Vec<PathBuf>,
    /// This build's binary and the assets it can stand in for: its own OS and arch, or both
    /// macOS arches for a universal (fat) binary, as the macOS app ships it.
    pub own: Vec<(&'static str, PathBuf)>,
}

/// Whether `bytes` start a fat (universal) Mach-O: `lipo`'s output, which runs on both Mac arches.
fn is_fat_macho(bytes: &[u8]) -> bool {
    bytes.len() >= 8 && bytes[..4] == [0xca, 0xfe, 0xba, 0xbe] && u32::from_be_bytes([bytes[4], bytes[5], bytes[6], bytes[7]]) < 20
}

impl ServerSource {
    pub fn discover() -> ServerSource {
        match std::env::current_exe() {
            Ok(exe) => ServerSource::beside(&exe),
            Err(_) => ServerSource { dirs: env_dir().into_iter().collect(), own: Vec::new() },
        }
    }

    /// The source for the `arteffect-session` at `exe` (the daemon's own, or the one the app
    /// starts: the desktop asks about the same files the daemon will install).
    pub fn beside(exe: &Path) -> ServerSource {
        let mut dirs: Vec<PathBuf> = env_dir().into_iter().collect();
        if let Some(parent) = exe.parent() {
            dirs.push(parent.join("servers"));
            dirs.push(parent.join("../Resources/servers"));
            dirs.push(parent.join("../lib/arteffect/servers"));
            dirs.push(parent.join("../lib/arteffect-dev/servers"));
            dirs.push(parent.join("../session-release"));
        }
        let mut own = Vec::new();
        if let Some(asset) = this_build_asset() {
            own.push((asset, exe.to_path_buf()));
            let fat = std::fs::File::open(exe).ok().and_then(|mut f| {
                let mut head = [0u8; 8];
                std::io::Read::read_exact(&mut f, &mut head).ok().map(|_| is_fat_macho(&head))
            });
            if cfg!(target_os = "macos") && fat == Some(true) {
                for other in [asset::ASSET_MACOS_AARCH64, asset::ASSET_MACOS_X86_64] {
                    if other != asset {
                        own.push((other, exe.to_path_buf()));
                    }
                }
            }
        }
        ServerSource { dirs, own }
    }

    /// The file an install of `wanted` would read, and whether it is this build's own binary
    /// standing in for a missing static one; or where it looked.
    pub fn locate(&self, wanted: &str) -> Result<(PathBuf, bool), Vec<String>> {
        let mut searched = Vec::new();
        for d in &self.dirs {
            let path = d.join(wanted);
            match std::fs::metadata(&path) {
                Ok(m) if m.is_file() && m.len() > 0 => return Ok((path.canonicalize().unwrap_or(path), false)),
                Ok(_) => searched.push(format!("{} (empty)", path.display())),
                Err(_) => searched.push(path.display().to_string()),
            }
        }
        if let Some((_, exe)) = self.own.iter().find(|(a, _)| *a == wanted) {
            return Ok((exe.clone(), true));
        }
        Err(searched)
    }
}

fn env_dir() -> Option<PathBuf> {
    std::env::var_os(SERVER_DIR_ENV).filter(|d| !d.is_empty()).map(PathBuf::from)
}

/// What the consent dialog says about the bytes' origin when it is this computer's own build:
/// it runs over there only because it's the same OS and arch, and (on Linux) only if that
/// machine's C library is as new as this one's. A static build fixes that.
pub fn own_build_note(path: &Path, wanted: &str) -> String {
    format!(
        "{} (this computer's own build: no static {wanted} was found, so it runs there only if that machine's system libraries are as new as this one's; `node scripts/build-session-release.mjs` builds the static one)",
        path.display()
    )
}

impl ServerBinarySource for ServerSource {
    fn load(&self, _version: &str, wanted: &'static str) -> Result<LoadedBinary, InstallError> {
        let (path, own) = self.locate(wanted).map_err(|searched| InstallError::MissingBundled { asset: wanted, searched })?;
        let bytes = std::fs::read(&path).map_err(|e| InstallError::MissingBundled { asset: wanted, searched: vec![format!("{} ({e})", path.display())] })?;
        let origin = if own {
            log::warn!("no static {wanted} found in {:?}; installing this computer's own build {}", self.dirs, path.display());
            own_build_note(&path, wanted)
        } else {
            path.display().to_string()
        };
        Ok(LoadedBinary { bytes, origin })
    }
}

/// Hand the daemon its server source. Called by `arteffect-session --daemon` before it
/// serves anything; installs on SSH routes read it. Also leaves [`REMOTE_MARK`] with this
/// process's pid, so clients can tell this daemon carries the isolated engine.
pub fn install_server_source() {
    let source = Arc::new(ServerSource::discover());
    tty7_core::daemon::install::set_server_source(source.clone());
    // What serves each host we prove a server on, and whether an install would change it (D69).
    tty7_core::daemon::install::set_server_probe(Arc::new(crate::servers::Probe(source)));
    if let Some(dir) = crate::dir() {
        let _ = std::fs::write(dir.join(REMOTE_MARK), format!("{} {}\n", std::process::id(), REMOTE_ENGINE));
    }
}

/// A file in the session dir: `<pid> <engine>` from the daemon that can route to SSH hosts.
pub const REMOTE_MARK: &str = "remote-engine";
/// Bumped whenever the remote isolation changes in a way an older daemon must not be trusted with.
pub const REMOTE_ENGINE: &str = "arteffect-remote-1";

/// Whether the daemon answering in our session dir is one that may route to SSH hosts (D61):
/// its pid (daemon.pid) wrote [`REMOTE_MARK`] with our engine. A daemon started by a build
/// from before remote workspaces would run tty7-core's unpatched installer, which reuses
/// and bridges to tty7's own server on a host that has one; never route through that.
pub fn daemon_serves_remote() -> Result<(), String> {
    let dir = crate::dir().ok_or("isolate() has not run")?;
    let pid = std::fs::read_to_string(dir.join("daemon.pid")).ok().map(|s| s.trim().to_string()).unwrap_or_default();
    let mark = std::fs::read_to_string(dir.join(REMOTE_MARK)).unwrap_or_default();
    if !pid.is_empty() && mark.trim() == format!("{pid} {REMOTE_ENGINE}") {
        return Ok(());
    }
    Err("the running session daemon predates remote workspaces (or is another build); \
         restart it to use SSH hosts: quit the app and run `arteffect-session stop` \
         (this ends the shells it runs)"
        .into())
}

/// Where a shell on a host is now, and the git repo that folder is in there (D64, D65).
#[derive(Clone, Debug, Default, PartialEq, Eq)]
pub struct PanePlace {
    pub cwd: Option<PathBuf>,
    /// `Some(None)`: the host says it is in no repo; `None`: it couldn't say this time.
    pub repo: Option<Option<String>>,
    /// Every process in the pane, the host's pids (for that host's comment routing, D77).
    pub pids: Vec<u32>,
}

/// Where each of a host's shells is, asked of its daemon over one control link (`ask`).
///
/// The daemon's own cwd for a pane (`PaneInfo::cwd`, passed in as `listed`) can lag a
/// command behind: it comes from the shell integration's OSC 7, and without one (a login
/// bash whose .bashrc ends in `exec fish` drops the injected integration; `sh` has none) it
/// comes from a /proc probe the daemon runs only on output at a prompt mark, a change of
/// foreground program or a poll interval, none of which a `cd` produces: the folder updated
/// only when the next command was typed. So read it fresh: the pane's foreground process
/// (`PaneProcs`) and that process's folder, which the daemon reads with the list (tty7-core
/// patch 4: `proc_pidinfo` on macOS, `/proc/<pid>/cwd` on Linux), or `/proc/<pid>/cwd`
/// (`Canonicalize`) from an older daemon, falling back to the listed cwd. Then `RepoRoot` for each folder, every
/// time: a folder can become a repo (`git init`, a clone) at any moment, and the answer is
/// one cheap request.
pub fn pane_places(
    ask: &mut dyn FnMut(tty7_core::client::ControlRequest) -> std::io::Result<tty7_core::client::ReplyOk>,
    listed: &[(u64, Option<PathBuf>)],
) -> std::collections::HashMap<u64, PanePlace> {
    use tty7_core::client::{ControlRequest, ReplyOk};
    let mut out = std::collections::HashMap::new();
    let mut repos: std::collections::HashMap<PathBuf, Option<Option<String>>> = std::collections::HashMap::new();
    for (pane, cwd) in listed {
        let mut pids = Vec::new();
        let fresh = match ask(ControlRequest::PaneProcs { pane_id: *pane }) {
            Ok(ReplyOk::PaneProcs(pp)) => {
                pids = pp.procs.iter().map(|e| e.pid).collect();
                let pick = pp.procs.iter().filter(|e| e.foreground).min_by_key(|e| e.depth).or_else(|| pp.procs.iter().min_by_key(|e| e.depth));
                // The folder the host's daemon read with the list (any host: macOS has no
                // /proc), else /proc/<pid>/cwd from a daemon that predates that.
                match pick {
                    Some(e) if e.cwd.as_deref().is_some_and(|c| c.starts_with('/')) => e.cwd.as_deref().map(PathBuf::from),
                    _ => match pick.map(|e| ask(ControlRequest::Canonicalize { path: format!("/proc/{}/cwd", e.pid) })) {
                        Some(Ok(ReplyOk::Path(p))) if p.starts_with('/') => Some(PathBuf::from(p)),
                        _ => None,
                    },
                }
            }
            _ => None,
        };
        let cwd = fresh.or_else(|| cwd.clone());
        let repo = match &cwd {
            Some(d) => repos
                .entry(d.clone())
                .or_insert_with(|| match ask(ControlRequest::RepoRoot { path: d.to_string_lossy().into_owned() }) {
                    Ok(ReplyOk::OptPath(root)) => Some(root),
                    _ => None,
                })
                .clone(),
            None => Some(None),
        };
        out.insert(*pane, PanePlace { cwd, repo, pids });
    }
    out
}

/// How to start, on a host with the shells `there`, the shell picked in Settings on this
/// computer. It is found by name: `/opt/local/bin/fish` here is `/usr/bin/fish` there. None
/// when the host has no such shell, or when it is what the host's daemon starts anyway.
///
/// When it isn't the host's login shell, that one starts first and execs it, as someone
/// typing `fish` after `ssh` gets: PATH is often set only in the login shell's files (nvm in
/// `.bashrc`), and sshd's own is bare. With a `command`, the shell runs that line first and
/// stays, as on this computer.
pub fn shell_on_host(there: &ShellInventory, program: &str, args: &[String], command: Option<&str>) -> Option<ShellSpec> {
    let name = |p: &str| p.rsplit('/').next().unwrap_or(p).to_string();
    let quote = |s: &str| format!("'{}'", s.replace('\'', r"'\''"));
    let shells = || there.shells.iter().filter(|s| !s.user_authored);
    let pick = shells().find(|s| s.program == program).or_else(|| shells().find(|s| name(&s.program) == name(program)))?.program.clone();
    if let Some(line) = command {
        return Some(ShellSpec { args: vec!["-lc".into(), format!("{line}; exec {} -l", quote(&pick))], program: pick, args_are_tty7_defaults: false });
    }
    // Both ways below give a login shell's environment already.
    let own: Vec<&String> = args.iter().filter(|a| *a != "-l").collect();
    let login = shells().find(|s| s.label == there.default_name).map(|s| s.program.clone()).unwrap_or_default();
    if pick == login {
        return (!own.is_empty()).then(|| ShellSpec { program: pick, args: args.to_vec(), args_are_tty7_defaults: false });
    }
    if !["sh", "bash", "zsh", "dash", "ksh"].contains(&name(&login).as_str()) {
        let args = if args.is_empty() { vec!["-l".to_string()] } else { args.to_vec() };
        return Some(ShellSpec { program: pick, args, args_are_tty7_defaults: own.is_empty() });
    }
    let start = match name(&pick).as_str() {
        // Not `bootstrap_command`: its fish line is quoted for fish to read, and this is for sh.
        "fish" if own.is_empty() => format!("exec {} -C {}", quote(&pick), quote(FISH_INTEGRATION)),
        "zsh" if own.is_empty() => bootstrap_command(RemoteShell::Zsh, &pick, None),
        "bash" if own.is_empty() => bootstrap_command(RemoteShell::Bash, &pick, None),
        _ => own.iter().fold(format!("exec {}", quote(&pick)), |line, a| format!("{line} {}", quote(a))),
    };
    let script = format!("SHELL={}; export SHELL\n{start}", quote(&pick));
    Some(ShellSpec { program: login, args: vec!["-l".into(), "-i".into(), "-c".into(), script], args_are_tty7_defaults: false })
}

/// Where our server lives on a remote with home `home`, and the check the isolation
/// rule makes of it: under an `arteffect` directory, named `arteffect-session-*`, and
/// nowhere near tty7's `.local/share/tty7`, `.config/tty7` or `tty7-server-*`.
pub fn check_remote_paths(home: &str) -> Result<asset::RemotePaths, String> {
    use tty7_core::daemon::{control::CONTROL_VERSION, protocol::PROTOCOL_VERSION};
    let p = asset::remote_paths(home, CONTROL_VERSION, PROTOCOL_VERSION);
    let all = std::iter::once(&p.binary).chain([&p.temp, &p.bin_dir]).chain(p.dir_chain.iter());
    for path in all {
        let rel = path.strip_prefix(home.trim_end_matches('/')).unwrap_or(path);
        if rel.contains("tty7") {
            return Err(format!("{path} names tty7"));
        }
    }
    if !p.bin_dir.ends_with("/.local/share/arteffect/bin") {
        return Err(format!("unexpected install dir {}", p.bin_dir));
    }
    let name = p.binary.rsplit('/').next().unwrap_or_default();
    if !name.starts_with("arteffect-session-c") {
        return Err(format!("unexpected binary name {name}"));
    }
    Ok(p)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn host(login: &str, programs: &[&str]) -> ShellInventory {
        let shells = programs.iter().map(|p| serde_json::from_value(serde_json::json!({ "label": p.rsplit('/').next(), "program": p, "args": [] })).unwrap()).collect();
        ShellInventory { shells, default_name: login.into() }
    }

    #[test]
    fn the_shell_picked_here_is_found_by_name_on_a_host() {
        let h = host("bash", &["/bin/bash", "/usr/bin/fish", "/usr/bin/nu"]);
        let fish = shell_on_host(&h, "/opt/local/bin/fish", &[], None).unwrap();
        assert_eq!((fish.program.as_str(), &fish.args[..3]), ("/bin/bash", &["-l".to_string(), "-i".into(), "-c".into()][..]));
        assert!(fish.args[3].starts_with("SHELL='/usr/bin/fish'; export SHELL\nexec '/usr/bin/fish' -C '"), "{}", fish.args[3]);
        // The login shell hands the integration over whole.
        let argv = std::process::Command::new("/bin/sh").args(["-c", &fish.args[3].replace("exec '/usr/bin/fish'", "printf %s")]).output().unwrap();
        assert_eq!(String::from_utf8(argv.stdout).unwrap(), format!("-C{FISH_INTEGRATION}"));
        // Its own arguments, and a shell with no integration.
        let own = shell_on_host(&h, "fish", &["-l".into(), "--private".into()], None).unwrap();
        assert!(own.args[3].ends_with("\nexec '/usr/bin/fish' '--private'"), "{}", own.args[3]);
        assert!(shell_on_host(&h, "/x/nu", &[], None).unwrap().args[3].ends_with("\nexec '/usr/bin/nu'"));
        let cmd = shell_on_host(&h, "/opt/local/bin/fish", &[], Some("claude")).unwrap();
        assert_eq!((cmd.program.as_str(), cmd.args.as_slice()), ("/usr/bin/fish", &["-lc".to_string(), "claude; exec '/usr/bin/fish' -l".into()][..]));
        // Not there, or already the login shell: the host's own default.
        assert_eq!(shell_on_host(&h, "/bin/zsh", &[], None), None);
        assert_eq!(shell_on_host(&h, "/opt/homebrew/bin/bash", &["-l".into()], None), None);
        // A login shell that can't read the script: started directly, as a login shell.
        let direct = shell_on_host(&host("nu", &["/usr/bin/nu", "/usr/bin/fish"]), "fish", &[], None).unwrap();
        assert_eq!((direct.program.as_str(), direct.args.as_slice(), direct.args_are_tty7_defaults), ("/usr/bin/fish", &["-l".to_string()][..], true));
    }

    /// A host whose daemon still lists a pane in its old folder (no shell integration), while
    /// /proc already has the new one: the fresh folder wins, and its repo is asked every time,
    /// so one that becomes a repo (`git init`) is seen on the next poll, not a minute later.
    #[test]
    fn a_pane_is_placed_where_its_shell_is_now() {
        use std::cell::RefCell;
        use tty7_core::client::{ControlRequest, ReplyOk};
        use tty7_core::daemon::protocol::{PaneProcs, ProcEntry};
        let proc_cwd = RefCell::new("/home/me/projects/chat".to_string());
        let repo_dirs: RefCell<Vec<String>> = RefCell::new(vec![]);
        let asked = RefCell::new(Vec::new());
        let mut ask = |r: ControlRequest| -> std::io::Result<ReplyOk> {
            asked.borrow_mut().push(format!("{r:?}"));
            Ok(match r {
                ControlRequest::PaneProcs { pane_id: 1 } => ReplyOk::PaneProcs(PaneProcs {
                    procs: vec![
                        ProcEntry { pid: 10, name: "fish".into(), depth: 0, foreground: false, rss: None, cpu_ns: None, started: None, cwd: None },
                        ProcEntry { pid: 11, name: "vim".into(), depth: 1, foreground: true, rss: None, cpu_ns: None, started: None, cwd: None },
                    ],
                    ..Default::default()
                }),
                // A daemon that reads each process's folder with the list (a macOS host: no /proc).
                ControlRequest::PaneProcs { pane_id: 5 } => ReplyOk::PaneProcs(PaneProcs {
                    procs: vec![ProcEntry { pid: 20, name: "zsh".into(), depth: 0, foreground: true, cwd: Some("/Users/me/app".into()), ..Default::default() }],
                    ..Default::default()
                }),
                ControlRequest::PaneProcs { .. } => ReplyOk::PaneProcs(PaneProcs::default()),
                ControlRequest::Canonicalize { path } if path == "/proc/11/cwd" => ReplyOk::Path(proc_cwd.borrow().clone()),
                ControlRequest::Canonicalize { .. } => return Err(std::io::Error::other("no /proc")),
                ControlRequest::RepoRoot { path } => ReplyOk::OptPath(repo_dirs.borrow().iter().find(|d| path.starts_with(d.as_str())).cloned()),
                other => panic!("unexpected {other:?}"),
            })
        };
        let listed = vec![(1, Some(PathBuf::from("/home/me"))), (2, Some(PathBuf::from("/srv/x"))), (3, None)];
        let p = pane_places(&mut ask, &listed);
        assert_eq!(p[&1], PanePlace { cwd: Some("/home/me/projects/chat".into()), repo: Some(None), pids: vec![10, 11] }, "the fresh folder, not the listed one");
        assert_eq!(p[&2], PanePlace { cwd: Some("/srv/x".into()), repo: Some(None), pids: vec![] }, "no /proc: the listed folder");
        assert_eq!(p[&3], PanePlace { cwd: None, repo: Some(None), pids: vec![] });
        let mac = pane_places(&mut ask, &[(5, Some(PathBuf::from("/Users/me")))]);
        assert_eq!(mac[&5].cwd.as_deref(), Some(Path::new("/Users/me/app")), "the folder the daemon read, not the listed one");
        assert!(!asked.borrow().iter().any(|a| a.contains("/proc/20/")), "no /proc asked for it: {:?}", asked.borrow());
        // `git init` there: the next poll sees it.
        repo_dirs.borrow_mut().push("/home/me/projects/chat".into());
        let p = pane_places(&mut ask, &listed);
        assert_eq!(p[&1].repo, Some(Some("/home/me/projects/chat".into())));
        // A folder shared by two panes is asked about once per poll.
        asked.borrow_mut().clear();
        let both = vec![(1, None), (4, Some(PathBuf::from("/home/me/projects/chat")))];
        let p = pane_places(&mut ask, &both);
        assert_eq!(p[&4].repo, Some(Some("/home/me/projects/chat".into())));
        assert_eq!(asked.borrow().iter().filter(|a| a.starts_with("RepoRoot")).count(), 1, "{:?}", asked.borrow());
    }

    #[test]
    fn remote_paths_are_ours_and_never_tty7s() {
        let p = check_remote_paths("/home/me").unwrap();
        assert!(p.binary.starts_with("/home/me/.local/share/arteffect/bin/arteffect-session-c"), "{}", p.binary);
        // A tty7 server's path is not one of ours, so the installer never takes it as
        // "already there", and the version check never calls it our dialect.
        assert_eq!(asset::dialect_from_path("/home/me/.local/share/tty7/bin/tty7-server-c12p6"), None);
        assert!(asset::dialect_from_path(&p.binary).is_some());
        let cmd = tty7_core::daemon::install::server_stdio_command(&p.binary);
        assert!(cmd.contains("/arteffect/bin/arteffect-session-c") && !cmd.contains("tty7"), "{cmd}");
    }

    #[test]
    fn a_control_link_never_targets_tty7s_socket() {
        use tty7_core::daemon::remote_link::{remote_control_socket, RemoteEnv};
        let env = RemoteEnv {
            control_sock: Some("/run/user/1000/tty7/control.sock".into()),
            config_dir: Some("/home/me/.config/tty7".into()),
            xdg_runtime_dir: Some("/run/user/1000".into()),
            home: Some("/home/me".into()),
            tmpdir: None,
        };
        assert_eq!(remote_control_socket(&env), None);
        assert_eq!(remote_control_socket(&RemoteEnv { home: Some("/home/me".into()), ..Default::default() }), None);
    }

    #[test]
    fn the_source_reads_a_dir_then_this_build_and_never_downloads() {
        let tmp = std::env::temp_dir().join(format!("arteffect-source-{}", std::process::id()));
        std::fs::create_dir_all(&tmp).unwrap();
        let own = tmp.join("own");
        std::fs::write(&own, b"own build").unwrap();
        let src = ServerSource { dirs: vec![tmp.join("nope")], own: vec![(asset::ASSET_LINUX_X86_64, own.clone())] };
        let got = src.load("x", asset::ASSET_LINUX_X86_64).unwrap();
        assert_eq!(got.bytes, b"own build");
        assert!(got.origin.contains("this computer's own build"), "the dialog says it's the fallback: {}", got.origin);
        // Another platform's asset: no file, no download, an error that says where it looked.
        match src.load("x", asset::ASSET_LINUX_AARCH64) {
            Err(InstallError::MissingBundled { searched, .. }) => assert!(searched[0].contains("nope")),
            other => panic!("{other:?}"),
        }
        std::fs::write(tmp.join(asset::ASSET_LINUX_X86_64), b"prebuilt").unwrap();
        let src = ServerSource { dirs: vec![tmp.clone()], own: vec![(asset::ASSET_LINUX_X86_64, own)] };
        let got = src.load("x", asset::ASSET_LINUX_X86_64).unwrap();
        assert_eq!(got.bytes, b"prebuilt", "a static build wins over this build");
        // Canonical, as the source reports it (macOS keeps temp_dir under /var, a link to /private/var).
        assert_eq!(got.origin, tmp.join(asset::ASSET_LINUX_X86_64).canonicalize().unwrap().display().to_string());
        std::fs::remove_dir_all(&tmp).unwrap();
    }

    /// Where each way of running the app keeps the static servers, relative to the binary.
    #[test]
    fn static_servers_are_found_where_each_layout_keeps_them() {
        let src = ServerSource::beside(Path::new("/opt/app/target/debug/arteffect-session"));
        let dirs: Vec<String> = src.dirs.iter().map(|d| d.display().to_string()).collect();
        for want in [
            "/opt/app/target/debug/servers",
            "/opt/app/target/debug/../Resources/servers",
            "/opt/app/target/debug/../lib/arteffect/servers",
            "/opt/app/target/debug/../session-release",
        ] {
            assert!(dirs.iter().any(|d| d == want), "{want} not in {dirs:?}");
        }
        assert!(is_fat_macho(&[0xca, 0xfe, 0xba, 0xbe, 0, 0, 0, 2]));
        assert!(!is_fat_macho(&[0x7f, b'E', b'L', b'F', 2, 1, 1, 0]));
        // Java class files share the magic; their next word is a version, far above 20.
        assert!(!is_fat_macho(&[0xca, 0xfe, 0xba, 0xbe, 0, 0, 0, 52]));
    }
}
