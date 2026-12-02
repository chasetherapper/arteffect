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

use tty7_core::daemon::install::{asset, InstallError, LoadedBinary, ServerBinarySource};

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

/// Where an install gets the server's bytes (D57): a file named by the asset in one of
/// `dirs` (`$ARTEFFECT_SERVER_DIR`, then `servers/` beside the executable), else, when the
/// remote is the same kind of machine as this one, this build's own `arteffect-session`.
/// Never a download.
pub struct ServerSource {
    pub dirs: Vec<PathBuf>,
    /// This build's binary and the asset it stands for.
    pub own: Option<(&'static str, PathBuf)>,
}

impl ServerSource {
    pub fn discover() -> ServerSource {
        let exe = std::env::current_exe().ok();
        let mut dirs = Vec::new();
        if let Some(d) = std::env::var_os(SERVER_DIR_ENV).filter(|d| !d.is_empty()) {
            dirs.push(PathBuf::from(d));
        }
        if let Some(parent) = exe.as_deref().and_then(Path::parent) {
            dirs.push(parent.join("servers"));
        }
        ServerSource { dirs, own: this_build_asset().zip(exe) }
    }
}

impl ServerBinarySource for ServerSource {
    fn load(&self, _version: &str, wanted: &'static str) -> Result<LoadedBinary, InstallError> {
        let mut searched = Vec::new();
        let mut candidates: Vec<PathBuf> = self.dirs.iter().map(|d| d.join(wanted)).collect();
        if let Some((own_asset, exe)) = &self.own
            && *own_asset == wanted
        {
            candidates.push(exe.clone());
        }
        for path in candidates {
            match std::fs::read(&path) {
                Ok(bytes) if !bytes.is_empty() => {
                    return Ok(LoadedBinary { bytes, origin: path.display().to_string() });
                }
                Ok(_) => searched.push(format!("{} (empty)", path.display())),
                Err(_) => searched.push(path.display().to_string()),
            }
        }
        Err(InstallError::MissingBundled { asset: wanted, searched })
    }
}

/// Hand the daemon its server source. Called by `arteffect-session --daemon` before it
/// serves anything; installs on SSH routes read it. Also leaves [`REMOTE_MARK`] with this
/// process's pid, so clients can tell this daemon carries the isolated engine.
pub fn install_server_source() {
    tty7_core::daemon::install::set_server_source(Arc::new(ServerSource::discover()));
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
        let src = ServerSource { dirs: vec![tmp.join("nope")], own: Some((asset::ASSET_LINUX_X86_64, own.clone())) };
        assert_eq!(src.load("x", asset::ASSET_LINUX_X86_64).unwrap().bytes, b"own build");
        // Another platform's asset: no file, no download, an error that says where it looked.
        match src.load("x", asset::ASSET_LINUX_AARCH64) {
            Err(InstallError::MissingBundled { searched, .. }) => assert!(searched[0].contains("nope")),
            other => panic!("{other:?}"),
        }
        std::fs::write(tmp.join(asset::ASSET_LINUX_X86_64), b"prebuilt").unwrap();
        let src = ServerSource { dirs: vec![tmp.clone()], own: Some((asset::ASSET_LINUX_X86_64, own)) };
        assert_eq!(src.load("x", asset::ASSET_LINUX_X86_64).unwrap().bytes, b"prebuilt");
        std::fs::remove_dir_all(&tmp).unwrap();
    }
}
