import { createInterface } from 'node:readline/promises';
import { configPath, expandHome, readConfig, tildify, updateConfig } from './config.js';
import { connectAgent, detectAgents, doctor, isConnected, scanRoot, SKILL_INSTALL, suggestRoots, type AgentInstall } from './setup.js';
import { defaultHomeStorePath, homeStorePath } from './workspace.js';
import { fixIssue, healthCheck } from './health.js';
import { cliCommand } from './hooks.js';
import { readWatchConfig, setWatch } from './watch.js';

export interface SetupFlags {
  yes?: boolean;
  /** Only these agent ids (comma separated). */
  agent?: string;
  remove?: boolean;
  json?: boolean;
  home?: string;
  /** Turn on the watcher that resumes stopped agents when someone comments. */
  watch?: boolean;
}

const label = (a: AgentInstall) => (a.profile ? `${a.name} (${a.profile})` : a.name);
const green = (s: string) => (process.stdout.isTTY ? `\x1b[32m${s}\x1b[0m` : s);
const yellow = (s: string) => (process.stdout.isTTY ? `\x1b[33m${s}\x1b[0m` : s);
const dim = (s: string) => (process.stdout.isTTY ? `\x1b[2m${s}\x1b[0m` : s);
const bold = (s: string) => (process.stdout.isTTY ? `\x1b[1m${s}\x1b[0m` : s);

/** `arteffect setup`: pick a home folder and code folders, connect agents, then check them. */
export async function runSetup(f: SetupFlags): Promise<void> {
  const all = detectAgents();
  if (f.json) {
    console.log(JSON.stringify({ config: readConfig(), configPath: configPath(), home: homeStorePath(), agents: all, roots: suggestRoots().map((r) => scanRoot(r)), skill: SKILL_INSTALL }, null, 2));
    return;
  }
  const only = f.agent ? f.agent.split(',').map((s) => (s.trim() === 'claude' ? 'claude-code' : s.trim())) : undefined;
  if (only) {
    const unknown = only.filter((id) => !all.some((a) => a.id === id));
    if (unknown.length) throw new Error(`Unknown agent ${unknown.join(', ')}. Found: ${all.map((a) => a.id).join(', ')}`);
  }

  if (f.remove) {
    for (const a of all.filter((x) => (only ? only.includes(x.id) : x.mcp || x.hooks))) {
      const r = await connectAgent(a, { remove: true });
      console.log(`${label(a).padEnd(32)} ${r.files.length ? 'removed from ' + r.files.map(tildify).join(', ') : 'nothing to remove'}`);
    }
    return;
  }

  const rl = f.yes || !process.stdin.isTTY ? undefined : createInterface({ input: process.stdin, output: process.stdout });
  const ask = async (q: string, def: string) => {
    if (!rl) return def;
    const a = (await rl.question(`${q} ${dim(`(${def})`)} `)).trim();
    return a || def;
  };
  const yesNo = async (q: string, def: boolean) => /^y/i.test(await ask(q, def ? 'Y/n' : 'y/N').then((a) => (a === 'Y/n' ? 'y' : a === 'y/N' ? 'n' : a)));

  try {
    console.log(`\n${bold('arteffect setup')}  ${dim('(safe to run again)')}\n`);

    if (!only) {
      // Home folder
      const current = tildify(f.home ? expandHome(f.home) : homeStorePath());
      const chosen = f.home ?? (await ask('Where should exhibits that aren\'t in a repo live?', current));
      const abs = expandHome(chosen);
      updateConfig({ home: abs === defaultHomeStorePath() ? undefined : tildify(abs) });
      console.log(`  ${green('✓')} Home folder ${tildify(abs)}\n`);

      // Code folders
      const known = readConfig().scanRoots?.map(expandHome) ?? [];
      const candidates = [...new Set([...known, ...suggestRoots()])];
      const roots: string[] = [];
      if (candidates.length) console.log('Which folders hold your code? The library groups exhibits by repo.');
      for (const c of candidates) {
        const s = scanRoot(c);
        const desc = `${tildify(c)} ${dim(`${s.repos} repos${s.withExhibits ? `, ${s.withExhibits} with exhibits` : ''}`)}`;
        const on = await yesNo(`  ${desc}?`, s.repos > 0);
        if (on) roots.push(tildify(c));
        if (!rl) console.log(`  ${on ? green('✓') : dim('–')} ${desc}`);
      }
      updateConfig({ scanRoots: roots });
      if (candidates.length) console.log('');
    }

    // Agents
    const targets = all.filter((a) => (only ? only.includes(a.id) : true));
    const picked: AgentInstall[] = [];
    if (!only) console.log('Connect these agents? Each gets arteffect\'s tools and the hooks that deliver your comments.');
    for (const a of targets) {
      if (!a.installed && !only) {
        console.log(`  ${dim('–')} ${label(a).padEnd(32)} ${dim('not installed')}`);
        continue;
      }
      if (only || (await yesNo(`  ${label(a).padEnd(32)} ${dim(tildify(a.configDir))}${isConnected(a) ? dim(' connected') : ''}`, true))) picked.push(a);
    }
    console.log('');
    for (const a of picked) {
      const r = await connectAgent(a);
      console.log(`${green('✓')} ${label(a).padEnd(32)} ${r.files.length ? r.files.map(tildify).join(', ') : dim('already set up')}`);
      if (r.note && r.files.length) console.log(`  ${yellow(r.note)}`);
    }

    // Watcher (opt-in)
    if (!only) {
      const on = f.watch || readWatchConfig().enabled || (rl ? await yesNo('Resume a stopped Claude Code or Codex session when someone comments? (runs their resume command while the viewer is open)', false) : false);
      if (on) {
        setWatch(true);
        console.log(`  ${green('✓')} Watcher on ${dim('(arteffect watch status; arteffect watch disable to turn it off)')}\n`);
      }
    }

    // Doctor
    console.log(`\n${bold('Checking…')}`);
    const checks = await doctor(detectAgents().filter((a) => picked.some((p) => p.id === a.id)));
    for (const c of checks) console.log(c.ok ? `${green('✓')} ${c.name}` : `${yellow('!')} ${c.name}: ${c.problem}`);
    if (!checks.length) console.log(dim('  No agents connected.'));

    if (!only) updateConfig({ onboarded: new Date().toISOString() });
    console.log(`\nDone. Try asking your agent: ${yellow('"Make an exhibit that explains this repo"')}`);
    console.log(`Open the library: arteffect dev ${dim('or open the desktop app')}`);
    console.log(`Other agents can learn the CLI from the arteffect skill: ${yellow(SKILL_INSTALL)}`);
  } finally {
    rl?.close();
  }
}

/**
 * `arteffect doctor`: checks each agent's tools, hooks and the arteffect build they run,
 * printing a one-line fix for each problem. With `fix`, runs every fix (or the one named).
 */
export async function runDoctor(o: { fix?: string | true; json?: boolean } = {}): Promise<boolean> {
  const opts = { notes: true, viewerUrl: 'http://127.0.0.1:4400/api/presence' };
  if (o.fix) {
    const ids = o.fix === true ? (await healthCheck(opts)).filter((i) => i.level === 'problem' && i.fixable).map((i) => i.id) : [o.fix];
    if (!ids.length && !o.json) console.log('Nothing to fix.');
    let allOk = true;
    const results = [];
    for (const id of ids) {
      const r = await fixIssue(id, opts);
      results.push({ id, ...r });
      allOk &&= r.ok && r.fixed;
      if (o.json) continue;
      if (r.ok && r.fixed) console.log(`${green('✓')} Fixed ${id}${r.after ? dim(`. ${r.after}`) : ''}`);
      else console.log(`${yellow('!')} ${id}: ${r.error ?? 'still not right after the fix; run arteffect doctor to see why'}`);
    }
    if (o.json) console.log(JSON.stringify(results, null, 2));
    return allOk;
  }
  const issues = await healthCheck(opts);
  const problems = issues.filter((i) => i.level === 'problem');
  if (o.json) {
    console.log(JSON.stringify({ ok: !problems.length, issues }, null, 2));
    return !problems.length;
  }
  console.log(`Config  ${tildify(configPath())}`);
  console.log(`Home    ${tildify(homeStorePath())}${process.env.ARTEFFECT_HOME ? dim(' (from ARTEFFECT_HOME)') : ''}\n`);
  const agents = detectAgents();
  const connected = agents.filter((a) => a.mcp || a.hooks);
  if (!connected.length) console.log('No agents are connected. Run: arteffect setup');
  for (const a of connected) if (!problems.some((i) => i.agent === a.id)) console.log(`${green('✓')} ${label(a)}`);
  for (const i of problems) {
    console.log(`${yellow('!')} ${i.title}`);
    if (i.detail) console.log(`    ${dim(i.detail)}`);
    console.log(`    Fix: ${i.command}`);
  }
  for (const a of agents.filter((x) => x.installed && !x.mcp && !x.hooks && !problems.some((i) => i.agent === x.id))) console.log(`${dim('–')} ${label(a)} ${dim('found, not connected')}`);
  for (const i of issues.filter((x) => x.level === 'note')) {
    console.log(`${dim('·')} ${i.title}`);
    if (i.detail) console.log(`    ${dim(i.detail)}`);
    console.log(`    ${dim(i.command)}`);
  }
  if (problems.length > 1) console.log(`\nFix them all: ${cliCommand()} doctor --fix`);
  return !problems.length;
}
