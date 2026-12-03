//! arteffect itself on an SSH host, for remote exhibits (TTY7 M5, D83-D86).
//!
//! The host's viewer is its own arteffect (D74), which the person used to install by hand. This
//! module is what lets the app say plainly what's missing and install it with consent:
//!
//! - [`Local`]: this app's arteffect (the local viewer's `/api/self`, or `arteffect self --json`):
//!   its version and build, the forwarded protocol it speaks, and whether npm's published
//!   arteffect is that build. [`explain`] turns a host's [`Failure`] into words with it;
//!   [`older`] says when a host runs an older build than this app's (an update is offered).
//! - [`probe`]: which Node installs the host has (path, version, npm, global prefix and whether
//!   it's writable, any arteffect already in it) and why each is a candidate, ranked so the one
//!   the person's agents run under comes first (read from the processes in the app's shells
//!   there: a node they run, else the first node on their PATH).
//! - [`install`]: copies a tarball of this app's arteffect ([`Packed`], made by the local
//!   arteffect with `npm pack`) over the control link, in parts, checks its sha256 there, and
//!   runs `npm install -g <tgz>` with the chosen Node in a pane of our server (so a dropped link
//!   doesn't cut it short), optionally `arteffect setup --yes`; then records the installed CLI
//!   and its Node for the viewer's start script ([`crate::viewer::FIND`]).
//!
//! Nothing here runs without the caller having asked the person (the app's dialog, or the CLI's
//! prompt / `--yes`).

use std::path::PathBuf;
use std::sync::Mutex;
use std::time::{Duration, Instant};

use tty7_core::client::{ControlClient, ControlRequest, PaneClient, ReplyOk, ShellSpec, WinSize};

use crate::viewer::{Failure, FIND};

/// The owner of the probe's and the installer's panes on the host (never listed as shells).
pub const INSTALL_OWNER: &str = "arteffect-install";

/// For checks: a Node on the host to offer even when the scratch home ([`crate::viewer::HOME_ENV`])
/// hides the person's own installs. With a scratch home, installs always go to
/// `<scratch>/.npm-global`, never into a real Node's global folder.
pub const NODE_ENV: &str = "ARTEFFECT_REMOTE_NODE";

/// What the app could do about a host's missing or old arteffect.
#[derive(Clone, Copy, Debug, PartialEq, Eq, serde::Serialize)]
#[serde(rename_all = "lowercase")]
pub enum Fix {
    Install,
    Update,
}

/// Who reads the words: the app (which has an Install button) or the CLI (which has a command).
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub enum Surface {
    #[default]
    App,
    Cli,
}

/// An arteffect build: what a forwarded viewer reports, or what a probe read from its files.
#[derive(Clone, Debug, Default, PartialEq, Eq, serde::Serialize, serde::Deserialize)]
pub struct Build {
    pub version: String,
    #[serde(default)]
    pub commit: Option<String>,
    #[serde(default, rename = "committedAt")]
    pub committed_at: Option<String>,
    #[serde(default)]
    pub forwarded: u32,
}

/// npm's published arteffect against this app's.
#[derive(Clone, Debug, Default, PartialEq, Eq, serde::Serialize, serde::Deserialize)]
pub struct NpmCompare {
    #[serde(default)]
    pub latest: Option<String>,
    /// npm has this very build.
    #[serde(default)]
    pub same: bool,
    #[serde(default)]
    pub note: String,
}

/// This app's arteffect (src/self-package.ts `SelfInfo`).
#[derive(Clone, Debug, Default, PartialEq, Eq, serde::Serialize, serde::Deserialize)]
pub struct Local {
    pub version: String,
    #[serde(default)]
    pub commit: Option<String>,
    #[serde(default, rename = "committedAt")]
    pub committed_at: Option<String>,
    #[serde(default)]
    pub forwarded: u32,
    #[serde(default)]
    pub root: String,
    /// A source build (a git checkout).
    #[serde(default)]
    pub checkout: bool,
    #[serde(default)]
    pub npm: Option<NpmCompare>,
}

/// A tarball of this app's arteffect (src/self-package.ts `Packed`).
#[derive(Clone, Debug, PartialEq, Eq, serde::Serialize, serde::Deserialize)]
pub struct Packed {
    pub file: String,
    /// The name it gets on the host.
    pub name: String,
    pub size: u64,
    pub sha256: String,
}

static LOCAL: Mutex<Option<Local>> = Mutex::new(None);

/// What the keeper and the words use for "this app's arteffect" (the desktop refreshes it from its viewer).
pub fn set_local(l: Option<Local>) {
    *LOCAL.lock().unwrap() = l;
}

pub fn local() -> Option<Local> {
    LOCAL.lock().unwrap().clone()
}

fn short(c: &str) -> &str {
    &c[..c.len().min(7)]
}

/// x.y.z order, numerically; a pre-release sorts below its release.
pub fn compare_versions(a: &str, b: &str) -> std::cmp::Ordering {
    let parse = |v: &str| {
        let v = v.trim_start_matches('v');
        let (core, pre) = v.split_once('-').map(|(c, p)| (c, Some(p.to_string()))).unwrap_or((v, None));
        let n: Vec<u64> = core.split('.').map(|x| x.parse().unwrap_or(0)).collect();
        ([n.first().copied().unwrap_or(0), n.get(1).copied().unwrap_or(0), n.get(2).copied().unwrap_or(0)], pre)
    };
    let (x, xp) = parse(a);
    let (y, yp) = parse(b);
    x.cmp(&y).then_with(|| match (xp, yp) {
        (None, None) => std::cmp::Ordering::Equal,
        (None, Some(_)) => std::cmp::Ordering::Greater,
        (Some(_), None) => std::cmp::Ordering::Less,
        (Some(p), Some(q)) => p.cmp(&q),
    })
}

/// How a host's arteffect is older than this app's.
#[derive(Clone, Debug, PartialEq, Eq, serde::Serialize)]
pub struct Older {
    pub host: Build,
    /// In words: "0.1.0 there, 0.2.0 here".
    pub why: String,
    /// What a "Not now" is remembered against: this app's build.
    pub key: String,
}

/// The host's build is older than this app's: a lower version, an older forwarded protocol, or the
/// same version built from an older commit (or from before builds were reported at all).
pub fn older(host: &Build, local: &Local) -> Option<Older> {
    use std::cmp::Ordering::*;
    let key = format!("{} {}", local.version, local.commit.as_deref().map(short).unwrap_or(""));
    let mk = |why: String| Some(Older { host: host.clone(), why, key: key.clone() });
    if host.forwarded < local.forwarded {
        return mk(format!("it speaks remote-exhibit protocol {}, this app {}", host.forwarded, local.forwarded));
    }
    match compare_versions(&host.version, &local.version) {
        Less => return mk(format!("arteffect {} there, {} here", host.version, local.version)),
        Greater => return None,
        Equal => {}
    }
    match (&host.commit, &local.commit) {
        (Some(h), Some(l)) if h != l => match (&host.committed_at, &local.committed_at) {
            // RFC 3339 times from git with an offset: compare as instants.
            (Some(ht), Some(lt)) if parse_time(ht).zip(parse_time(lt)).is_some_and(|(a, b)| a < b) => mk(format!("build {} there, {} here", short(h), short(l))),
            _ => None,
        },
        (None, Some(l)) => mk(format!("a build from before {} (this app's)", short(l))),
        _ => None,
    }
}

/// Seconds since the epoch of `2026-12-02T13:41:59-07:00` (or `Z`), enough to order commits.
fn parse_time(t: &str) -> Option<i64> {
    let (date, rest) = t.split_once('T')?;
    let d: Vec<i64> = date.split('-').map(|x| x.parse().ok()).collect::<Option<_>>()?;
    let (clock, off) = if let Some(c) = rest.strip_suffix('Z') {
        (c, 0)
    } else {
        let i = rest.rfind(['+', '-'])?;
        let (c, o) = rest.split_at(i);
        let sign = if o.starts_with('-') { -1 } else { 1 };
        let hm: Vec<i64> = o[1..].split(':').map(|x| x.parse().ok()).collect::<Option<_>>()?;
        (c, sign * (hm.first()? * 3600 + hm.get(1).copied().unwrap_or(0) * 60))
    };
    let c: Vec<i64> = clock.split('.').next()?.split(':').map(|x| x.parse().ok()).collect::<Option<_>>()?;
    let (y, m, day) = (*d.first()?, *d.get(1)?, *d.get(2)?);
    // Days from civil (Howard Hinnant's algorithm).
    let y2 = if m <= 2 { y - 1 } else { y };
    let era = y2.div_euclid(400);
    let yoe = y2 - era * 400;
    let doy = (153 * (m + if m > 2 { -3 } else { 9 }) + 2) / 5 + day - 1;
    let doe = yoe * 365 + yoe / 4 - yoe / 100 + doy;
    let days = era * 146097 + doe - 719468;
    Some(days * 86400 + c.first()? * 3600 + c.get(1)? * 60 + c.get(2).copied().unwrap_or(0) - off)
}

/// What remote exhibits need on `alias`, in words.
fn need(alias: &str, local: Option<&Local>) -> String {
    match local {
        Some(l) => format!(
            "Remote exhibits need arteffect {} with `dev --forwarded` on {alias} ({}), under Node 22 or newer.",
            l.version,
            match &l.commit {
                Some(c) => format!("this app's build, {}", short(c)),
                None => "this app's version".into(),
            }
        ),
        None => format!("Remote exhibits need arteffect with `dev --forwarded` on {alias}, under Node 22 or newer."),
    }
}

/// How to get this app's arteffect onto `alias` by hand, and whether npm's would do.
fn by_hand(alias: &str, local: Option<&Local>) -> String {
    let Some(l) = local else {
        return format!(
            "Install it there with the Node your agents use: `npm install -g arteffect` if npm's version has `dev --forwarded`; otherwise run `npm pack` in this app's arteffect source, copy the .tgz to {alias}, and there run `npm install -g ./arteffect-<version>.tgz`."
        );
    };
    let npm = l.npm.clone().unwrap_or_default();
    if npm.same {
        return format!("{} On {alias}, with the Node your agents use: `npm install -g arteffect@{}`.", npm.note, l.version);
    }
    let pack = if l.checkout { format!("`npm pack` in {}", l.root) } else { "`arteffect self pack`".to_string() };
    let tgz = format!("arteffect-{}.tgz", l.version);
    format!(
        "{}By hand: {pack} here, copy the .tgz to {alias}, and there run `npm install -g ./{tgz}` with the Node your agents use.",
        if npm.note.is_empty() { String::new() } else { format!("{} ", npm.note) }
    )
}

/// A host's failure in words: what's wrong, what's needed (this app's version), whether npm's
/// arteffect would do, and how to get it there (the app's Install button, the CLI command, by hand).
pub fn explain(f: &Failure, alias: &str, local: Option<&Local>, surface: Surface) -> String {
    let offer = match surface {
        Surface::App => format!("Install arteffect on {alias}… does it for you, after showing what it installs. "),
        Surface::Cli => format!("`arteffect-session remote {alias} install-arteffect` does it for you, after asking. "),
    };
    let node = format!("Install Node 22 or newer on {alias} in the account your agents use (e.g. `nvm install 22`), then Retry.");
    match f {
        Failure::Other(t) => t.clone(),
        Failure::Missing(d) => format!(
            "arteffect isn't installed on {alias}. {}{} {offer}{}",
            need(alias, local),
            if d.is_empty() { String::new() } else { format!(" Node 22+ there: {d}.") },
            by_hand(alias, local)
        ),
        Failure::NoNode(d) => format!(
            "{alias} has no Node 22 or newer{}, and arteffect needs it. {} {node} Then install arteffect there.",
            if d.is_empty() { String::new() } else { format!(" (found: {d})") },
            need(alias, local)
        ),
        Failure::OldNode(d) => format!("arteffect on {alias} would run under a Node older than 22 ({d}). {} {node}", need(alias, local)),
        Failure::TooOld(d) => format!(
            "arteffect on {alias} is too old for remote exhibits{}. {} {}{}",
            if d.is_empty() || d.starts_with("it ") { if d.is_empty() { String::new() } else { format!(": {d}") } } else { format!(" (it's {d})") },
            need(alias, local),
            offer.replace("Install arteffect", "Update arteffect"),
            by_hand(alias, local)
        ),
    }
}

// ---- this app's arteffect, from its CLI (the desktop asks its viewer instead) ---------------

/// The arteffect CLI here: `$ARTEFFECT_BIN` (a `cli.js` runs under node), else `arteffect` on PATH.
pub fn cli_command() -> std::process::Command {
    match std::env::var("ARTEFFECT_BIN").ok().filter(|s| !s.is_empty()) {
        Some(b) if b.ends_with(".js") || b.ends_with(".mjs") => {
            let mut c = std::process::Command::new("node");
            c.arg(b);
            c
        }
        Some(b) => std::process::Command::new(b),
        None => std::process::Command::new("arteffect"),
    }
}

fn run_json<T: serde::de::DeserializeOwned>(mut cmd: std::process::Command, args: &[&str]) -> Result<T, String> {
    let out = cmd.args(args).stdin(std::process::Stdio::null()).output().map_err(|e| format!("couldn't run arteffect here ({e}); set ARTEFFECT_BIN or put arteffect on PATH"))?;
    if !out.status.success() {
        return Err(format!("arteffect {} failed: {}", args.join(" "), String::from_utf8_lossy(&out.stderr).trim()));
    }
    let text = String::from_utf8_lossy(&out.stdout);
    let line = text.lines().rev().find(|l| l.trim_start().starts_with('{')).unwrap_or("");
    serde_json::from_str(line).map_err(|e| format!("arteffect {}: {e} (an arteffect from before `self`?)", args.join(" ")))
}

impl Local {
    pub fn from_cli() -> Result<Local, String> {
        run_json(cli_command(), &["self", "--json"])
    }
}

pub fn pack_with_cli() -> Result<Packed, String> {
    run_json(cli_command(), &["self", "pack", "--json"])
}

/// A tarball given by path (the CLI's `--tarball`), with its sha256.
pub fn packed_file(path: &str) -> Result<Packed, String> {
    let bytes = std::fs::read(path).map_err(|e| format!("{path}: {e}"))?;
    let name = std::path::Path::new(path).file_name().map(|n| n.to_string_lossy().into_owned()).unwrap_or_else(|| "arteffect.tgz".into());
    Ok(Packed { file: path.to_string(), name, size: bytes.len() as u64, sha256: sha256_hex(&bytes) })
}

/// SHA-256 (FIPS 180-4), for a tarball given by path; the app's own come with theirs.
pub fn sha256_hex(data: &[u8]) -> String {
    const K: [u32; 64] = [
        0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5, 0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174, 0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da, 0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967, 0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85, 0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070, 0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3, 0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
    ];
    let mut h: [u32; 8] = [0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19];
    let mut msg = data.to_vec();
    let bits = (data.len() as u64).wrapping_mul(8);
    msg.push(0x80);
    while msg.len() % 64 != 56 {
        msg.push(0);
    }
    msg.extend_from_slice(&bits.to_be_bytes());
    for chunk in msg.chunks(64) {
        let mut w = [0u32; 64];
        for i in 0..16 {
            w[i] = u32::from_be_bytes([chunk[4 * i], chunk[4 * i + 1], chunk[4 * i + 2], chunk[4 * i + 3]]);
        }
        for i in 16..64 {
            let s0 = w[i - 15].rotate_right(7) ^ w[i - 15].rotate_right(18) ^ (w[i - 15] >> 3);
            let s1 = w[i - 2].rotate_right(17) ^ w[i - 2].rotate_right(19) ^ (w[i - 2] >> 10);
            w[i] = w[i - 16].wrapping_add(s0).wrapping_add(w[i - 7]).wrapping_add(s1);
        }
        let mut v = h;
        for i in 0..64 {
            let s1 = v[4].rotate_right(6) ^ v[4].rotate_right(11) ^ v[4].rotate_right(25);
            let ch = (v[4] & v[5]) ^ (!v[4] & v[6]);
            let t1 = v[7].wrapping_add(s1).wrapping_add(ch).wrapping_add(K[i]).wrapping_add(w[i]);
            let s0 = v[0].rotate_right(2) ^ v[0].rotate_right(13) ^ v[0].rotate_right(22);
            let maj = (v[0] & v[1]) ^ (v[0] & v[2]) ^ (v[1] & v[2]);
            let t2 = s0.wrapping_add(maj);
            v = [t1.wrapping_add(t2), v[0], v[1], v[2], v[3].wrapping_add(t1), v[4], v[5], v[6]];
        }
        for i in 0..8 {
            h[i] = h[i].wrapping_add(v[i]);
        }
    }
    h.iter().map(|x| format!("{x:08x}")).collect()
}

// ---- the host's Node installs ---------------------------------------------------------------

/// Reads an arteffect's build from its files: `node -e JS <bin>` prints
/// `version\tcommit\tcommittedAt\tforwarded` (a version of `?` for something not arteffect).
const BUILD_JS: &str = r#"const fs=require("fs"),p=require("path");const r=p.dirname(p.dirname(fs.realpathSync(process.argv[1])));const k=JSON.parse(fs.readFileSync(p.join(r,"package.json"),"utf8"));let b={};try{b=JSON.parse(fs.readFileSync(p.join(r,"dist","build-info.json"),"utf8"))}catch(e){}let f=0;try{const m=/FORWARDED_PROTOCOL\s*=\s*(\d+)/.exec(fs.readFileSync(p.join(r,"dist","remote-viewer.js"),"utf8"));if(m)f=+m[1]}catch(e){}process.stdout.write([k.name==="arteffect"?k.version:"?",b.commit||"",b.committedAt||"",f].join("\t"))"#;

/// The probe, run as `/bin/sh -c FIND+PROBE arteffect-probe <out> <home> <node> <prefix> <pid>...`
/// with `$js` set to [`BUILD_JS`]. Writes `<out>` (TSV lines, `done` last) through a temp name.
const PROBE: &str = r#"out=$1; if [ -n "$2" ]; then HOME=$2; export HOME; fi; extra=$3; pfx=$4; shift 4
vdir=${out%/*}; cli=
mkdir -p "$vdir" || exit 1
rm -f "$out"; tmp=$out.tmp; : > "$tmp"
init_dirs
tab=$(printf '\t')
cands=
add() { cands="$cands$1$tab$2$nl"; }
[ -n "$extra" ] && add "$extra" "named by \$ARTEFFECT_REMOTE_NODE"
shells=
for pid in "$@"; do
  if [ -d /proc ]; then
    [ -r "/proc/$pid/environ" ] || continue
    comm=$(cat "/proc/$pid/comm" 2>/dev/null)
    exe=$(readlink "/proc/$pid/exe" 2>/dev/null)
    p=$(tr '\0' '\n' < "/proc/$pid/environ" 2>/dev/null | sed -n 's/^PATH=//p')
  else
    # No /proc (a Mac): ps names the program, by path when it was started by one (comm, else
    # argv[0]), or by name (a login shell's -zsh), which is then looked up. For this user's own
    # processes it also shows the environment they started with (-E).
    c=$(ps -p "$pid" -o comm= 2>/dev/null); a=$(ps -p "$pid" -o args= 2>/dev/null | cut -d' ' -f1)
    exe=
    for e in "$c" "$a" "$(command -v "${c#-}" 2>/dev/null)"; do
      case $e in /*) if [ -x "$e" ]; then exe=$e; break; fi ;; esac
    done
    [ -n "$exe" ] || continue
    comm=${exe##*/}
    p=$(ps -E -p "$pid" -o command= 2>/dev/null | tr ' ' '\n' | sed -n 's/^PATH=//p' | tail -n 1)
  fi
  case ${exe##*/} in node|nodejs) add "$exe" "runs $comm" ;; esac
  case ${exe##*/} in sh|bash|zsh|fish|ksh|mksh|tcsh|csh) case "$nl$shells" in *"$nl$exe$nl"*) ;; *) shells="$shells$exe$nl" ;; esac ;; esac
  oldifs=$IFS; IFS=:
  for d in $p; do if [ -x "$d/node" ]; then add "$d/node" "on PATH in $comm"; break; fi; done
  IFS=$oldifs
done
# A shell's own PATH is the one it started with; its config (nvm use, nvm.fish) may change it
# after. Ask each shell the app's panes run which node it would run (5 s at most, no input).
oldifs=$IFS; IFS=$nl
for sh in $shells; do
  f=$vdir/.shellnode.$$; rm -f "$f"
  "$sh" -i -c 'command -v node' </dev/null >"$f" 2>/dev/null &
  sp=$!; i=0
  while kill -0 "$sp" 2>/dev/null && [ $i -lt 50 ]; do sleep 0.1; i=$((i+1)); done
  kill "$sp" 2>/dev/null
  n=$(tr -d '\r' < "$f" 2>/dev/null | grep '^/.*/node$' | tail -n 1); rm -f "$f"
  [ -n "$n" ] && [ -x "$n" ] && add "$n" "what your ${sh##*/} runs"
done
IFS=$oldifs
n=$(command -v node 2>/dev/null); [ -n "$n" ] && add "$n" "on the session server's PATH"
oldifs=$IFS; IFS=$nl
for d in $dirs; do [ -x "$d/node" ] && add "$d/node" "installed in ${d%/bin}"; done
IFS=$oldifs
printf '%s' "$cands" | while IFS=$tab read -r n why; do [ -n "$n" ] && printf 'cand\t%s\t%s\n' "$n" "$why"; done >> "$tmp"
printf '%s' "$cands" | cut -f1 | awk 'NF && !s[$0]++' | while IFS= read -r n; do
  [ -x "$n" ] || continue
  d=${n%/*}; v=$(nodever "$n") || v=
  npm=; [ -x "$d/npm" ] && npm=$d/npm
  prefix=; w=0
  if [ -n "$npm" ] && [ "${v%%.*}" -ge 22 ] 2>/dev/null; then
    if [ -n "$pfx" ]; then prefix=$pfx; else prefix=$(PATH="$d:$PATH" npm_config_update_notifier=false "$npm" prefix -g 2>/dev/null); fi
    if [ -n "$prefix" ]; then
      if [ -d "$prefix/lib/node_modules" ]; then [ -w "$prefix/lib/node_modules" ] && { [ ! -d "$prefix/bin" ] || [ -w "$prefix/bin" ]; } && w=1
      elif [ -d "$prefix" ]; then [ -w "$prefix" ] && w=1
      else [ -w "${prefix%/*}" ] && w=1; fi
    fi
  fi
  a=; [ -n "$prefix" ] && [ -x "$prefix/bin/arteffect" ] && a=$prefix/bin/arteffect
  ai=; [ -n "$a" ] && [ -n "$v" ] && ai=$("$n" -e "$js" "$a" 2>/dev/null)
  printf 'node\t%s\t%s\t%s\t%s\t%s\t%s\t%s\n' "$n" "$v" "$npm" "$prefix" "$w" "$a" "$ai" >> "$tmp"
done
find_arteffect
bi=; [ -n "$bin" ] && [ -n "$node" ] && bi=$("$node" -e "$js" "$bin" 2>/dev/null)
printf 'viewer\t%s\t%s\t%s\n' "$bin" "$node" "$bi" >> "$tmp"
printf 'home\t%s\n' "$HOME" >> "$tmp"
echo done >> "$tmp"
mv -f "$tmp" "$out"
"#;

/// An arteffect found on the host.
#[derive(Clone, Debug, PartialEq, Eq, serde::Serialize)]
pub struct HostArteffect {
    pub bin: String,
    pub build: Build,
}

/// One Node install on the host.
#[derive(Clone, Debug, PartialEq, Eq, serde::Serialize)]
pub struct NodeInstall {
    pub node: String,
    pub version: String,
    pub npm: Option<String>,
    /// npm's global prefix for it (`npm prefix -g`), where `npm install -g` puts packages.
    pub prefix: Option<String>,
    pub writable: bool,
    /// Why it's a candidate: "runs codex", "on PATH in claude", "installed in ~/.nvm/…".
    pub reasons: Vec<String>,
    /// Higher is likelier the Node the person's agents run under.
    pub score: u8,
    /// Why it can't be used, if it can't.
    pub problem: Option<String>,
    /// The arteffect already in its global folder.
    pub arteffect: Option<HostArteffect>,
}

/// What a probe of the host found.
#[derive(Clone, Debug, Default, PartialEq, Eq, serde::Serialize)]
pub struct Probe {
    pub home: String,
    pub nodes: Vec<NodeInstall>,
    /// The arteffect the viewer's start script would run now, with its Node.
    pub viewer: Option<(String, String, Option<Build>)>,
    /// The index in `nodes` the app suggests (usable, highest score, then newest).
    pub pick: Option<usize>,
}

fn parse_build(fields: &[&str]) -> Option<Build> {
    let v = fields.first().filter(|v| !v.is_empty() && **v != "?")?;
    let opt = |i: usize| fields.get(i).filter(|s| !s.is_empty()).map(|s| s.to_string());
    Some(Build { version: v.to_string(), commit: opt(1), committed_at: opt(2), forwarded: fields.get(3).and_then(|f| f.parse().ok()).unwrap_or(0) })
}

const SHELLS: &[&str] = &["sh", "bash", "zsh", "fish", "dash", "ksh", "tcsh", "csh", "nu", "elvish", "xonsh"];

/// How strongly a reason says "the person's agents run under this Node": a node an agent in the
/// app's shells runs, then an agent's PATH, then what the person's shell runs once its config ran,
/// then a shell's startup PATH (before nvm & co. changed it), the server's PATH, mere installs.
fn score(reason: &str) -> u8 {
    if reason.starts_with("named by") {
        9
    } else if reason.starts_with("runs ") {
        8
    } else if let Some(comm) = reason.strip_prefix("on PATH in ") {
        if SHELLS.contains(&comm.trim_start_matches('-')) { 2 } else { 6 }
    } else if reason.starts_with("what your ") {
        5
    } else if reason.starts_with("on the session server") {
        1
    } else {
        0
    }
}

/// Reads the probe's output.
pub fn parse_probe(text: &str) -> Probe {
    let mut p = Probe::default();
    let mut reasons: Vec<(String, String)> = Vec::new();
    for line in text.lines() {
        let f: Vec<&str> = line.split('\t').collect();
        match f[0] {
            "cand" if f.len() >= 3 => reasons.push((f[1].to_string(), f[2].to_string())),
            "home" if f.len() >= 2 => p.home = f[1].to_string(),
            "viewer" if f.len() >= 3 && !f[1].is_empty() => p.viewer = Some((f[1].to_string(), f[2].to_string(), parse_build(&f[3..]))),
            "node" if f.len() >= 7 => {
                let opt = |s: &str| (!s.is_empty()).then(|| s.to_string());
                let mut rs: Vec<String> = Vec::new();
                for (n, r) in &reasons {
                    if n == f[1] && !rs.contains(r) {
                        rs.push(r.clone());
                    }
                }
                let version = f[2].to_string();
                let major: u32 = version.split('.').next().and_then(|m| m.parse().ok()).unwrap_or(0);
                let (npm, prefix, writable) = (opt(f[3]), opt(f[4]), f[5] == "1");
                let problem = if version.is_empty() {
                    Some("it didn't run".to_string())
                } else if major < 22 {
                    Some(format!("Node {version} is older than 22"))
                } else if npm.is_none() {
                    Some("no npm beside it".to_string())
                } else if prefix.is_none() {
                    Some("npm didn't say where its global folder is".to_string())
                } else if !writable {
                    Some(format!("npm's global folder {} isn't writable without root", prefix.as_deref().unwrap_or("")))
                } else {
                    None
                };
                let arteffect = opt(f[6]).map(|bin| HostArteffect { bin, build: parse_build(&f[7..]).unwrap_or_default() });
                let score = rs.iter().map(|r| score(r)).max().unwrap_or(0);
                p.nodes.push(NodeInstall { node: f[1].to_string(), version, npm, prefix, writable, reasons: rs, score, problem, arteffect });
            }
            _ => {}
        }
    }
    p.pick = p
        .nodes
        .iter()
        .enumerate()
        .filter(|(_, n)| n.problem.is_none())
        .max_by(|(_, a), (_, b)| a.score.cmp(&b.score).then_with(|| compare_versions(&a.version, &b.version)))
        .map(|(i, _)| i);
    p
}

fn read_file(ctl: &ControlClient, path: &str, max: u64) -> Option<String> {
    match ctl.request_full(ControlRequest::ReadFile { path: path.to_string(), max_bytes: max }, &[]) {
        Ok(r) if matches!(r.reply, ReplyOk::FileMeta { .. }) => Some(String::from_utf8_lossy(&r.blob).into_owned()),
        _ => None,
    }
}

fn vdir(home: &str) -> String {
    format!("{}/.local/share/arteffect/viewer", home.trim_end_matches('/'))
}

fn overrides() -> (Option<String>, Option<String>) {
    let get = |k: &str| std::env::var(k).ok().filter(|s| !s.is_empty());
    (get(crate::viewer::HOME_ENV), get(NODE_ENV))
}

/// Where installs go with a scratch home: inside it, never a real Node's global folder.
fn scratch_prefix(home: &str) -> String {
    format!("{}/.npm-global", home.trim_end_matches('/'))
}

fn spawn_script(client: &PaneClient, home: &str, script: String, args: Vec<String>) -> Result<u64, String> {
    let shell = ShellSpec { program: "/bin/sh".into(), args: [vec!["-c".to_string(), script, INSTALL_OWNER.to_string()], args].concat(), args_are_tty7_defaults: false };
    let size = WinSize { cols: 160, rows: 40, cell_w: 8, cell_h: 16 };
    let s = client.spawn(Some(PathBuf::from(home)), size, Some(shell), Some(INSTALL_OWNER.into()), None).map_err(|e| e.to_string())?;
    let id = s.pane_id();
    let _ = s.detach();
    Ok(id)
}

fn pane_alive(client: &PaneClient, id: u64) -> bool {
    client.list().map(|ps| ps.iter().any(|p| p.pane_id == id && p.alive)).unwrap_or(true)
}

/// Asks the host which Node installs it has, ranked by the processes `pids` (the app's shells
/// there, every process in them: the agents' PATHs and the nodes they run).
pub fn probe(client: &PaneClient, ctl: &ControlClient, pids: &[u32]) -> Result<Probe, String> {
    let (home_o, node_o) = overrides();
    let home = home_o.clone().unwrap_or_else(|| ctl.hello().home.clone());
    let out = format!("{}/probe.tsv", vdir(&home));
    let mut args = vec![out.clone(), home_o.clone().unwrap_or_default(), node_o.unwrap_or_default(), home_o.as_deref().map(scratch_prefix).unwrap_or_default()];
    args.extend(pids.iter().map(|p| p.to_string()));
    let script = format!("js='{}'\n{FIND}{PROBE}", BUILD_JS);
    let id = spawn_script(client, &home, script, args)?;
    let deadline = Instant::now() + Duration::from_secs(45);
    loop {
        if let Some(t) = read_file(ctl, &out, 256 * 1024).filter(|t| t.lines().any(|l| l == "done")) {
            let _ = client.kill(id);
            return Ok(parse_probe(&t));
        }
        if Instant::now() > deadline {
            let _ = client.kill(id);
            return Err("the host didn't answer which Node installs it has within 45 s".into());
        }
        std::thread::sleep(Duration::from_millis(300));
    }
}

/// The npm command the install runs there, as the dialog and the CLI show it.
pub fn command_line(node: &NodeInstall, remote_tgz: &str, home_override: bool) -> String {
    let dir = node.node.rsplit_once('/').map(|(d, _)| d).unwrap_or("");
    let prefix = if home_override { node.prefix.as_deref().map(|p| format!(" --prefix {p}")).unwrap_or_default() } else { String::new() };
    format!("PATH={dir}:$PATH {} install -g --no-audit --no-fund{prefix} {remote_tgz}", node.npm.as_deref().unwrap_or("npm"))
}

/// Where the tarball goes on the host.
pub fn remote_tgz(home: &str, packed: &Packed) -> String {
    format!("{}/pkg/{}", vdir(home), packed.name)
}

/// The installer, run as `/bin/sh -c INSTALL arteffect-install <pkgdir> <tgz> <sha256> <node>
/// <npm> <prefix> <setup> <home> <vdir>`. Leaves `ok\t<bin>\t<version>\t<setup note>` or
/// `fail\t<why>` in `<pkgdir>/install.status`, and npm's output in `install.log`.
const INSTALL: &str = r#"pkg=$1; tgz=$2; want=$3; node=$4; npm=$5; prefix=$6; setup=$7; vdir=$9
if [ -n "$8" ]; then HOME=$8; export HOME; fi
st=$pkg/install.status; log=$pkg/install.log
cd "$pkg" || exit 1
rm -f "$st"; : > "$log"
finish() { printf '%s\n' "$*" > "$st.tmp"; mv -f "$st.tmp" "$st"; echo "$*"; exit 0; }
say() { printf '%s\n' "$*" >> "$log"; echo "$*"; }
cat part-* > "$tgz" 2>>"$log" || finish "fail	Couldn't put the copied parts together in $pkg."
rm -f part-*
sum=$( (sha256sum "$tgz" || shasum -a 256 "$tgz") 2>/dev/null ); sum=${sum%% *}
[ "$sum" = "$want" ] || finish "fail	The copy on this machine doesn't match: sha256 $sum, expected $want."
d=${node%/*}; PATH="$d:$PATH"; export PATH
npm_config_update_notifier=false; export npm_config_update_notifier
if [ -n "$prefix" ]; then set -- --prefix "$prefix"; else set --; fi
say "> npm install -g --no-audit --no-fund $* $pkg/$tgz (Node $("$node" -v 2>/dev/null))"
"$npm" install -g --no-audit --no-fund "$@" "$pkg/$tgz" >>"$log" 2>&1
code=$?
[ $code -eq 0 ] || finish "fail	npm install exited with $code: $(grep -v '^npm notice' "$log" | tail -n 12 | tr '\n' ' ')"
[ -n "$prefix" ] || prefix=$("$npm" prefix -g 2>/dev/null)
bin=$prefix/bin/arteffect
[ -x "$bin" ] || finish "fail	npm finished, but $bin isn't there."
v=$("$bin" version 2>>"$log") || finish "fail	$bin doesn't run: $(tail -n 4 "$log" | tr '\n' ' ')"
rm -f "$pkg/$tgz"
mkdir -p "$vdir" && printf '%s\n' "$bin" > "$vdir/cli" && printf '%s\n' "$node" > "$vdir/node"
note=
if [ "$setup" = 1 ]; then
  say "> arteffect setup --yes"
  if (cd "$HOME" && "$bin" setup --yes) >>"$log" 2>&1; then note="arteffect setup ran"; else note="arteffect setup failed (code $?): see $log"; fi
fi
finish "ok	$bin	$v	$note"
"#;

/// Where an install stands, for progress.
#[derive(Clone, Debug, PartialEq, Eq, serde::Serialize)]
#[serde(rename_all = "lowercase", tag = "phase")]
pub enum Phase {
    Packing,
    Uploading { done: u64, total: u64 },
    /// npm runs over there; its last line so far.
    Installing { line: String },
}

/// What an install did.
#[derive(Clone, Debug, PartialEq, Eq, serde::Serialize)]
pub struct Installed {
    pub bin: String,
    pub version: String,
    /// What `arteffect setup` did, when it was asked for.
    pub setup: Option<String>,
}

const PART: usize = 1 << 20;

/// Copies `packed` to the host and installs it with `node` (one of a [`probe`]'s), then
/// `arteffect setup --yes` if `setup`. The person has said yes to exactly this.
pub fn install(client: &PaneClient, ctl: &ControlClient, packed: &Packed, node: &NodeInstall, setup: bool, progress: &dyn Fn(Phase)) -> Result<Installed, String> {
    if let Some(p) = &node.problem {
        return Err(format!("{} can't be used: {p}", node.node));
    }
    let (home_o, _) = overrides();
    let home = home_o.clone().unwrap_or_else(|| ctl.hello().home.clone());
    let vd = vdir(&home);
    let pkg = format!("{vd}/pkg");
    let bytes = std::fs::read(&packed.file).map_err(|e| format!("{}: {e}", packed.file))?;
    if sha256_hex(&bytes) != packed.sha256 {
        return Err(format!("{} changed since it was packed (sha256 differs); try again", packed.file));
    }
    let _ = ctl.request(ControlRequest::Remove { path: pkg.clone(), recursive: true });
    ctl.request(ControlRequest::CreateDir { path: pkg.clone(), recursive: true }).map_err(|e| format!("couldn't make {pkg} there: {e}"))?;
    let total = bytes.len() as u64;
    progress(Phase::Uploading { done: 0, total });
    for (i, part) in bytes.chunks(PART).enumerate() {
        let path = format!("{pkg}/part-{i:05}");
        ctl.request_full(ControlRequest::WriteFile { path: path.clone() }, part).map_err(|e| format!("copying to {path}: {e}"))?;
        progress(Phase::Uploading { done: ((i * PART + part.len()) as u64).min(total), total });
    }
    // With a scratch home, into it; otherwise npm's own global folder for that Node.
    let prefix = home_o.as_deref().map(scratch_prefix).unwrap_or_default();
    let args = vec![pkg.clone(), packed.name.clone(), packed.sha256.clone(), node.node.clone(), node.npm.clone().unwrap_or_default(), prefix, if setup { "1" } else { "0" }.into(), home_o.clone().unwrap_or_default(), vd];
    progress(Phase::Installing { line: format!("npm install -g {}", packed.name) });
    let id = spawn_script(client, &home, INSTALL.to_string(), args)?;
    let status = format!("{pkg}/install.status");
    let log = format!("{pkg}/install.log");
    let deadline = Instant::now() + Duration::from_secs(20 * 60);
    let mut gone: Option<Instant> = None;
    loop {
        std::thread::sleep(Duration::from_millis(700));
        if let Some(s) = read_file(ctl, &status, 64 * 1024).filter(|s| !s.trim().is_empty()) {
            let _ = client.kill(id);
            let f: Vec<&str> = s.trim_end_matches('\n').split('\t').collect();
            return match f[0] {
                "ok" => Ok(Installed { bin: f.get(1).unwrap_or(&"").to_string(), version: f.get(2).unwrap_or(&"").to_string(), setup: f.get(3).filter(|n| !n.is_empty()).map(|n| n.to_string()) }),
                _ => Err(f.get(1..).map(|r| r.join(" ")).unwrap_or_default()),
            };
        }
        if let Some(l) = read_file(ctl, &log, 256 * 1024).and_then(|l| l.lines().rev().find(|x| !x.trim().is_empty()).map(str::to_string)) {
            progress(Phase::Installing { line: l });
        }
        if !pane_alive(client, id) {
            // Give the status file a moment, then say what the log says.
            let at = *gone.get_or_insert_with(Instant::now);
            if at.elapsed() > Duration::from_secs(3) {
                let tail = read_file(ctl, &log, 256 * 1024).unwrap_or_default();
                return Err(format!("the installer on the host ended without a result: {}", tail.lines().rev().take(8).collect::<Vec<_>>().into_iter().rev().collect::<Vec<_>>().join(" ")));
            }
        }
        if Instant::now() > deadline {
            let _ = client.kill(id);
            return Err("npm install didn't finish within 20 minutes".into());
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn local(v: &str, c: Option<&str>, at: Option<&str>) -> Local {
        Local { version: v.into(), commit: c.map(Into::into), committed_at: at.map(Into::into), forwarded: 1, root: "/src/arteffect".into(), checkout: true, npm: None }
    }

    #[test]
    fn sha256_matches_known_values() {
        assert_eq!(sha256_hex(b""), "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855");
        assert_eq!(sha256_hex(b"abc"), "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad");
        assert_eq!(sha256_hex(&[b'a'; 1000]), "41edece42d63e8d9bf515a9ba6932e1c20cbc9f5a5d134645adb5db1b9737ea3");
    }

    #[test]
    fn versions_and_builds_order() {
        use std::cmp::Ordering::*;
        assert_eq!(compare_versions("0.10.0", "0.9.1"), Greater);
        assert_eq!(compare_versions("1.0.0-rc.1", "1.0.0"), Less);
        assert_eq!(compare_versions("v0.1.0", "0.1.0"), Equal);
        let l = local("0.2.0", Some("bbbbbbbbbb"), Some("2026-12-02T13:00:00-07:00"));
        let b = |v: &str, c: Option<&str>, at: Option<&str>, f: u32| Build { version: v.into(), commit: c.map(Into::into), committed_at: at.map(Into::into), forwarded: f };
        assert!(older(&b("0.1.0", None, None, 1), &l).unwrap().why.contains("0.1.0 there, 0.2.0 here"));
        assert!(older(&b("0.2.0", None, None, 0), &l).unwrap().why.contains("protocol 0"));
        assert!(older(&b("0.3.0", None, None, 1), &l).is_none());
        // Same version: by commit time (a different offset still compares as instants).
        assert!(older(&b("0.2.0", Some("aaaaaaaa"), Some("2026-12-02T19:59:00Z"), 1), &l).is_some());
        assert!(older(&b("0.2.0", Some("aaaaaaaa"), Some("2026-12-02T20:01:00Z"), 1), &l).is_none());
        assert!(older(&b("0.2.0", Some("bbbbbbbbbb"), None, 1), &l).is_none());
        // A build that doesn't report its commit is from before this app's.
        assert!(older(&b("0.2.0", None, None, 1), &l).unwrap().why.contains("before bbbbbbb"));
        assert_eq!(parse_time("1970-01-01T00:00:00Z"), Some(0));
        assert_eq!(parse_time("1970-01-02T01:00:00+01:00"), Some(86400));
    }

    #[test]
    fn failures_say_what_is_needed_and_whether_npm_would_do() {
        let mut l = local("0.1.0", Some("4f63d547019e"), None);
        l.npm = Some(NpmCompare { latest: Some("0.1.0".into()), same: false, note: "npm's arteffect@0.1.0 won't do: this app runs a development build (4f63d54) that npm doesn't have.".into() });
        let t = explain(&Failure::Missing("/home/me/.nvm/versions/node/v22.1.0/bin/node 22.1.0".into()), "work", Some(&l), Surface::App);
        assert!(t.starts_with("arteffect isn't installed on work. Remote exhibits need") && t.contains("Node 22+ there: /home/me/"), "{t}");
        assert!(t.contains("need arteffect 0.1.0 with `dev --forwarded` on work (this app's build, 4f63d54)"), "{t}");
        assert!(t.contains("won't do") && t.contains("`npm pack` in /src/arteffect") && t.contains("npm install -g ./arteffect-0.1.0.tgz"), "{t}");
        assert!(t.contains("Install arteffect on work…"), "{t}");
        let c = explain(&Failure::Missing(String::new()), "work", Some(&l), Surface::Cli);
        assert!(c.contains("arteffect-session remote work install-arteffect"), "{c}");
        // No Node at all is its own thing: the app doesn't install Node.
        let n = explain(&Failure::NoNode("/usr/bin/node 18.19.1".into()), "work", Some(&l), Surface::App);
        assert!(n.starts_with("work has no Node 22 or newer (found: /usr/bin/node 18.19.1)") && !n.contains("Install arteffect on"), "{n}");
        // A release whose version npm has: npm will do.
        let mut r = local("0.2.0", Some("cccc"), None);
        r.checkout = false;
        r.npm = Some(NpmCompare { latest: Some("0.2.0".into()), same: true, note: "npm has this build: arteffect@0.2.0.".into() });
        let t = explain(&Failure::TooOld("0.1.0".into()), "work", Some(&r), Surface::App);
        assert!(t.contains("too old for remote exhibits (it's 0.1.0)") && t.contains("`npm install -g arteffect@0.2.0`") && t.contains("Update arteffect on work…"), "{t}");
        assert_eq!(Failure::parse("[missing] a, b").fix(), Some(Fix::Install));
        assert_eq!(Failure::parse("[tooold]"), Failure::TooOld(String::new()));
        assert_eq!(Failure::parse("arteffect isn't installed (old script)"), Failure::Other("arteffect isn't installed (old script)".into()));
    }

    #[test]
    fn the_probe_ranks_the_node_the_agents_run_under_first() {
        let t = "cand\t/h/.nvm/versions/node/v22.23.4/bin/node\ton PATH in fish\n\
                 cand\t/h/.local/share/nvm/v26.12.1/bin/node\ton PATH in claude\n\
                 cand\t/h/.nvm/versions/node/v22.23.4/bin/node\tinstalled in /h/.nvm/versions/node/v22.23.4\n\
                 cand\t/usr/bin/node\ton the session server's PATH\n\
                 node\t/h/.nvm/versions/node/v22.23.4/bin/node\t22.23.4\t/h/.nvm/versions/node/v22.23.4/bin/npm\t/h/.nvm/versions/node/v22.23.4\t1\t\t\n\
                 node\t/h/.local/share/nvm/v26.12.1/bin/node\t26.12.1\t/h/.local/share/nvm/v26.12.1/bin/npm\t/h/.local/share/nvm/v26.12.1\t1\t/h/.local/share/nvm/v26.12.1/bin/arteffect\t0.1.0\t\t\t0\n\
                 node\t/usr/bin/node\t18.19.1\t/usr/bin/npm\t\t0\t\t\n\
                 viewer\t\t\t\n\
                 home\t/h\ndone\n";
        let p = parse_probe(t);
        assert_eq!(p.home, "/h");
        assert_eq!(p.nodes.len(), 3);
        assert_eq!(p.nodes[0].reasons, ["on PATH in fish", "installed in /h/.nvm/versions/node/v22.23.4"]);
        assert_eq!(p.nodes[0].score, 2);
        assert_eq!(p.nodes[1].score, 6);
        assert_eq!(p.pick, Some(1), "the Node on claude's PATH, not the shell's");
        // What the person's shell runs once its config ran beats the PATH it started with.
        assert!(score("what your fish runs") > score("on PATH in fish") && score("on PATH in claude") > score("what your fish runs"));
        assert_eq!(p.nodes[1].arteffect.as_ref().unwrap().build.version, "0.1.0");
        assert!(p.nodes[2].problem.as_deref().unwrap().contains("older than 22"));
        assert!(p.viewer.is_none());
        assert_eq!(command_line(&p.nodes[1], "/h/x.tgz", false), "PATH=/h/.local/share/nvm/v26.12.1/bin:$PATH /h/.local/share/nvm/v26.12.1/bin/npm install -g --no-audit --no-fund /h/x.tgz");
    }

    fn exe(p: &std::path::Path, body: &str) {
        use std::os::unix::fs::PermissionsExt;
        std::fs::create_dir_all(p.parent().unwrap()).unwrap();
        std::fs::write(p, body).unwrap();
        std::fs::set_permissions(p, std::fs::Permissions::from_mode(0o755)).unwrap();
    }

    /// The probe and the installer on this box's sh, against a fake home with fake Node installs
    /// (a fake npm that "installs" by unpacking nothing: it writes a bin that reports a version).
    #[test]
    fn probe_and_install_scripts_run_on_sh() {
        let home = std::env::temp_dir().join(format!("arteffect-hostpkg-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&home);
        let nvm = home.join(".nvm/versions/node/v22.1.0/bin");
        exe(&nvm.join("node"), "#!/bin/sh\nif [ \"$1\" = -v ]; then echo v22.1.0; exit; fi\nif [ \"$1\" = -e ]; then case $2 in *versions.node*) printf 22.1.0;; *) printf '0.1.0\\tabc\\t\\t1';; esac; fi\n");
        exe(&nvm.join("npm"), &format!("#!/bin/sh\nif [ \"$1\" = prefix ]; then echo {}; exit; fi\np=; while [ $# -gt 0 ]; do [ \"$1\" = --prefix ] && p=$2; shift; done\nmkdir -p \"$p/bin\" && printf '#!/bin/sh\\necho 0.1.0\\n' > \"$p/bin/arteffect\" && chmod +x \"$p/bin/arteffect\" && echo added 1 package\n", home.join(".nvm/versions/node/v22.1.0").display()));
        std::fs::create_dir_all(home.join(".nvm/versions/node/v22.1.0/lib/node_modules")).unwrap();
        let h = home.display().to_string();
        // A Node no search finds, but the person's shell has on PATH once its rc file ran: a copy
        // of this box's shell named fish (bash, reading ~/.bashrc when interactive), running as a pane's shell.
        let custom = home.join(".custom");
        exe(&custom.join("bin/node"), "#!/bin/sh\nif [ \"$1\" = -e ]; then printf 22.9.0; fi\n");
        exe(&custom.join("bin/npm"), &format!("#!/bin/sh\n[ \"$1\" = prefix ] && echo {}\n", custom.display()));
        std::fs::create_dir_all(custom.join("lib/node_modules")).unwrap();
        let shell_bin = home.join("shellbin/fish");
        std::fs::create_dir_all(shell_bin.parent().unwrap()).unwrap();
        let real_sh = ["/bin/bash", "/usr/bin/bash"].into_iter().find(|p| std::path::Path::new(p).exists());
        let shell = real_sh.map(|b| {
            std::fs::copy(b, &shell_bin).unwrap();
            std::fs::write(home.join(".bashrc"), format!("PATH={}:$PATH\n", custom.join("bin").display())).unwrap();
            // A file just written can be "busy" for a moment while another test thread forks
            // (it inherits the write handle until its exec): try again briefly.
            let mut tries = 0;
            loop {
                match std::process::Command::new(&shell_bin).args(["-c", "sleep 30; :"]).env_clear().env("HOME", &home).spawn() {
                    Err(e) if e.kind() == std::io::ErrorKind::ExecutableFileBusy && tries < 50 => {
                        tries += 1;
                        std::thread::sleep(std::time::Duration::from_millis(20));
                    }
                    r => break r.unwrap(),
                }
            }
        });
        let pid = shell.as_ref().map(|c| c.id().to_string()).unwrap_or_default();
        let out = format!("{}/probe.tsv", vdir(&h));
        let script = format!("js='{}'\n{FIND}{PROBE}", BUILD_JS);
        // A scratch home given as an argument is searched, not the HOME the script starts with.
        let st = std::process::Command::new("/bin/sh").args(["-c", &script, "arteffect-probe", &out, &h, "", "", &pid]).env_clear().env("HOME", "/nonexistent").env("PATH", "/usr/bin:/bin").status().unwrap();
        assert!(st.success());
        let mut p = parse_probe(&std::fs::read_to_string(&out).unwrap());
        // This box's own Node may show up too (on PATH); the fake one is the pick unless that's usable and newer.
        let i = p.nodes.iter().position(|n| n.node.starts_with(&format!("{h}/.nvm/"))).expect("the fake nvm Node");
        assert!(p.nodes[i].writable && p.nodes[i].problem.is_none(), "{p:?}");
        assert!(p.nodes[i].reasons[0].starts_with("installed in "), "{p:?}");
        if let Some(mut c) = shell {
            let _ = c.kill();
            let _ = c.wait();
            let j = p.nodes.iter().position(|n| n.node.starts_with(&custom.display().to_string())).expect("the shell's Node");
            assert_eq!(p.nodes[j].reasons, ["what your fish runs"], "{p:?}");
            assert_eq!(p.pick, Some(j), "{p:?}");
        }
        p.nodes.swap(0, i);
        // Install a "tarball" in two parts into a scratch prefix.
        let pkg = format!("{}/pkg", vdir(&h));
        std::fs::create_dir_all(&pkg).unwrap();
        let data = b"not really a tarball".repeat(10);
        std::fs::write(format!("{pkg}/part-00000"), &data[..100]).unwrap();
        std::fs::write(format!("{pkg}/part-00001"), &data[100..]).unwrap();
        let prefix = format!("{h}/.npm-global");
        let run = |sha: &str| {
            std::process::Command::new("/bin/sh")
                .args(["-c", INSTALL, "arteffect-install", &pkg, "a.tgz", sha, &p.nodes[0].node, p.nodes[0].npm.as_deref().unwrap(), &prefix, "0", "", &vdir(&h)])
                .env_clear()
                .env("HOME", &home)
                .env("PATH", "/usr/bin:/bin")
                .output()
                .unwrap();
            std::fs::read_to_string(format!("{pkg}/install.status")).unwrap()
        };
        let s = run(&sha256_hex(&data));
        assert!(s.starts_with(&format!("ok\t{prefix}/bin/arteffect\t0.1.0")), "{s}");
        assert_eq!(std::fs::read_to_string(format!("{}/cli", vdir(&h))).unwrap().trim(), format!("{prefix}/bin/arteffect"));
        // The viewer's start script now runs what was installed, with that Node.
        std::fs::write(format!("{pkg}/part-00000"), &data).unwrap();
        let s = run(&"0".repeat(64));
        assert!(s.starts_with("fail\tThe copy on this machine doesn't match"), "{s}");
        std::fs::remove_dir_all(&home).unwrap();
    }
}
