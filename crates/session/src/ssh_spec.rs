// Copied from tty7 (https://github.com/l0ng-ai/tty7, Apache-2.0), src/ui/ssh_connect.rs at
// 5cc39fd4 (`build_native_ssh_spec`, `native_spec_from_transient_profile`, the jump chain and
// the field mappings). Licensed under the Apache License, Version 2.0; see
// third_party/tty7/LICENSE. Modified by arteffect contributors: no credential store (no saved
// passwords or key passphrases: keys come from ssh-agent or unencrypted files, and
// anything else is asked for through the route's auth prompt), no saved profiles, and host
// key checking always on.
//
//! A host alias from `~/.ssh/config` turned into the `NativeSshSpec` tty7-core's router
//! connects with.

use std::collections::HashSet;

use tty7_core::core::ssh_profile::{Algorithms, AuthMode, ForwardKind, ForwardRule, HostPort, SshProfile};
use tty7_core::daemon::protocol::{NativeSshSpec, SshAlgorithms, SshAuthMode, SshForwardKind, SshForwardRule, SshProxy};

/// The spec for `alias` as `~/.ssh/config` resolves it, or None when no `Host` block
/// names it (wildcards alone don't count).
pub fn spec_for_alias(alias: &str) -> Option<NativeSshSpec> {
    let resolved = crate::ssh_config::resolve_alias_to_profile(alias)?;
    Some(spec_from_transient_profile(&resolved.profile, resolved.proxy_jump, &config_alias_resolver))
}

/// [`spec_for_alias`] against a given config file and home (tests).
pub fn spec_for_alias_in(config: &std::path::Path, home: &std::path::Path, alias: &str) -> Option<NativeSshSpec> {
    let resolve = |a: &str| {
        crate::ssh_config::resolve_alias_to_profile_from(config.to_path_buf(), home, a).map(|r| (r.profile, r.proxy_jump))
    };
    let resolved = crate::ssh_config::resolve_alias_to_profile_from(config.to_path_buf(), home, alias)?;
    Some(spec_from_transient_profile(&resolved.profile, resolved.proxy_jump, &resolve))
}

/// The concrete host aliases in `~/.ssh/config`, sorted, each with its resolved spec.
pub fn config_hosts() -> Vec<(String, NativeSshSpec)> {
    crate::ssh_config::import_profiles()
        .into_iter()
        .map(|p| {
            let alias = p.profile.name.clone();
            (alias, spec_from_transient_profile(&p.profile, p.proxy_jump, &config_alias_resolver))
        })
        .collect()
}

type AliasResolver<'a> = dyn Fn(&str) -> Option<(SshProfile, Option<String>)> + 'a;

fn config_alias_resolver(alias: &str) -> Option<(SshProfile, Option<String>)> {
    crate::ssh_config::resolve_alias_to_profile(alias).map(|r| (r.profile, r.proxy_jump))
}

fn spec_from_transient_profile(profile: &SshProfile, proxy_jump: Option<String>, resolve_alias: &AliasResolver<'_>) -> NativeSshSpec {
    let mut spec = build_native_ssh_spec(profile);
    if let Some(raw) = proxy_jump {
        let mut visited = HashSet::new();
        visited.insert(profile.name.clone());
        spec.jump = resolve_jump_chain(&raw, resolve_alias, &mut visited);
    }
    spec
}

fn build_native_ssh_spec(profile: &SshProfile) -> NativeSshSpec {
    NativeSshSpec {
        host: profile.host.clone(),
        port: profile.port,
        user: tty7_core::core::ssh_profile::login_user(&profile.user),
        auth_mode: map_auth_mode(profile.auth),
        identity_files: profile.expanded_identity_files(),
        agent_forward: profile.agent_forward,
        password: None,
        key_passphrases: None,
        proxy: map_proxy(profile),
        jump: None,
        forwards: profile.forwards.iter().map(map_forward).collect(),
        keepalive_interval_s: profile.keepalive_interval_s,
        keepalive_count_max: profile.keepalive_count_max,
        connect_timeout_s: profile.connect_timeout_s,
        algorithms: map_algorithms(&profile.algorithms),
        x11: profile.x11,
        term: "xterm-256color".to_string(),
        verify_host_keys: profile.verify_host_keys.unwrap_or(true),
        skip_banner: profile.skip_banner,
        shell_integration: profile.shell_integration,
        remote_clipboard_write: profile.remote_clipboard_write,
        login_script: profile.login_scripts.clone(),
        display_name: Some(match profile.name.trim() {
            "" => tty7_core::core::ssh_profile::to_connect_string(profile),
            name => name.to_string(),
        }),
        profile_id: None,
    }
}

fn resolve_jump_chain(raw: &str, resolve_alias: &AliasResolver<'_>, visited: &mut HashSet<String>) -> Option<Box<NativeSshSpec>> {
    let hops: Vec<&str> = raw.split(',').map(str::trim).filter(|s| !s.is_empty()).collect();
    build_jump_from_hops(&hops, resolve_alias, visited)
}

fn build_jump_from_hops(hops: &[&str], resolve_alias: &AliasResolver<'_>, visited: &mut HashSet<String>) -> Option<Box<NativeSshSpec>> {
    let (last, earlier) = hops.split_last()?;
    if !visited.insert((*last).to_string()) {
        return None;
    }
    let (profile, own_jump) = match resolve_alias(last) {
        Some((profile, own_jump)) => (profile, if earlier.is_empty() { own_jump } else { None }),
        None => (transient_profile_from_target(last)?, None),
    };
    let mut spec = build_native_ssh_spec(&profile);
    spec.jump = if !earlier.is_empty() {
        build_jump_from_hops(earlier, resolve_alias, visited)
    } else if let Some(own_jump) = own_jump {
        resolve_jump_chain(&own_jump, resolve_alias, visited)
    } else {
        None
    };
    Some(Box::new(spec))
}

fn transient_profile_from_target(target: &str) -> Option<SshProfile> {
    let qc = tty7_core::core::ssh_profile::parse_quick_connect(target)?;
    let mut profile = SshProfile::new(qc.host.clone());
    profile.port = qc.port_or_default();
    profile.host = qc.host;
    profile.user = qc.user.unwrap_or_default();
    Some(profile)
}

fn map_auth_mode(auth: AuthMode) -> SshAuthMode {
    match auth {
        AuthMode::Auto => SshAuthMode::Auto,
        AuthMode::Gssapi => SshAuthMode::Gssapi,
        AuthMode::Password => SshAuthMode::Password,
        AuthMode::PublicKey => SshAuthMode::PublicKey,
        AuthMode::Agent => SshAuthMode::Agent,
        AuthMode::KeyboardInteractive => SshAuthMode::KeyboardInteractive,
    }
}

fn map_proxy(profile: &SshProfile) -> SshProxy {
    if let Some(cmd) = &profile.proxy_command
        && !cmd.trim().is_empty()
    {
        return SshProxy::Command(cmd.clone());
    }
    if let Some(HostPort { host, port }) = &profile.socks_proxy
        && !host.is_empty()
        && *port != 0
    {
        return SshProxy::Socks { host: host.clone(), port: *port };
    }
    if let Some(HostPort { host, port }) = &profile.http_proxy
        && !host.is_empty()
        && *port != 0
    {
        return SshProxy::Http { host: host.clone(), port: *port };
    }
    SshProxy::None
}

fn map_forward(rule: &ForwardRule) -> SshForwardRule {
    SshForwardRule {
        kind: match rule.kind {
            ForwardKind::Local => SshForwardKind::Local,
            ForwardKind::Remote => SshForwardKind::Remote,
            ForwardKind::Dynamic => SshForwardKind::Dynamic,
        },
        bind_host: rule.bind.host.clone(),
        bind_port: rule.bind.port,
        target_host: rule.target.host.clone(),
        target_port: rule.target.port,
        description: (!rule.description.is_empty()).then(|| rule.description.clone()),
        enabled: rule.enabled,
    }
}

fn map_algorithms(a: &Algorithms) -> SshAlgorithms {
    SshAlgorithms {
        kex: a.kex.clone(),
        cipher: a.cipher.clone(),
        mac: a.mac.clone(),
        host_key: a.hostkey.clone(),
        compression: a.compression.clone(),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn an_alias_resolves_with_defaults_and_a_jump() {
        let tmp = std::env::temp_dir().join(format!("arteffect-sshcfg-{}", std::process::id()));
        std::fs::create_dir_all(tmp.join(".ssh")).unwrap();
        let cfg = tmp.join(".ssh/config");
        std::fs::write(
            &cfg,
            "Host work\n  HostName 192.168.122.13\n  User joey\n  SetEnv TERM=xterm-256color\n  ForwardX11 yes\n\n\
             Host inner\n  HostName 10.0.0.5\n  Port 2222\n  ProxyJump work\n\nHost *\n  ServerAliveInterval 30\n",
        )
        .unwrap();
        let s = spec_for_alias_in(&cfg, &tmp, "work").unwrap();
        assert_eq!((s.host.as_str(), s.user.as_str(), s.port), ("192.168.122.13", "joey", 22));
        assert!(s.x11 && s.verify_host_keys && s.password.is_none());
        assert_eq!(s.keepalive_interval_s, Some(30));
        assert_eq!(s.display_name.as_deref(), Some("work"));
        let inner = spec_for_alias_in(&cfg, &tmp, "inner").unwrap();
        assert_eq!(inner.port, 2222);
        assert_eq!(inner.jump.as_ref().map(|j| j.host.as_str()), Some("192.168.122.13"));
        // `Host *` matches any name, as with ssh: an unknown alias dials itself.
        assert_eq!(spec_for_alias_in(&cfg, &tmp, "nowhere").unwrap().host, "nowhere");
        std::fs::remove_dir_all(&tmp).unwrap();
    }
}
