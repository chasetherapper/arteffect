import { agentDisplayName, agentKey } from './agent-names.js';
import { updateConfig } from './config.js';
import { usage } from './errors.js';
import { livePresence, liveWaiters } from './presence.js';
import { mismatchMode, PROFILE_ENV, profileLabel, profileMismatch, readProfileRules, setProfileRule, tildePath } from './profiles.js';
import { homeStorePath } from './workspace.js';

/** `arteffect profiles`: list, set and remove folder rules for agent profiles. See profiles.ts. */
export async function profilesCommand(args: string[], f: { agent?: string; profile?: string; json?: boolean }): Promise<void> {
  const [sub, folder] = args;
  const agents = Object.keys(PROFILE_ENV).join('|');
  if (sub === 'set') {
    const k = agentKey(f.agent);
    if (!folder || !k || !PROFILE_ENV[k] || !f.profile) throw usage(`Usage: arteffect profiles set <folder> --agent ${agents} --profile <dir>`);
    setProfileRule(folder, k, f.profile);
  } else if (sub === 'unset') {
    if (!folder) throw usage(`Usage: arteffect profiles unset <folder> [--agent ${agents}]`);
    const ks = f.agent ? [agentKey(f.agent)] : Object.keys(PROFILE_ENV);
    for (const k of ks) if (k && PROFILE_ENV[k]) setProfileRule(folder, k, undefined);
  } else if (sub === 'mode') {
    if (folder !== 'hold' && folder !== 'warn') throw usage('Usage: arteffect profiles mode hold|warn');
    updateConfig({ profileMismatch: folder === 'warn' ? 'warn' : undefined });
  } else if (sub) {
    throw usage('Usage: arteffect profiles [set|unset|mode]');
  }

  const rules = readProfileRules();
  const mode = mismatchMode();
  const home = homeStorePath();
  const sessions = [...livePresence(home), ...liveWaiters(home)]
    .filter((s) => agentKey(s.agent) && s.profile && s.repo)
    .map((s) => ({ agent: agentKey(s.agent)!, folder: s.repo!, profile: s.profile!, pid: s.pid, wrong: profileMismatch(agentKey(s.agent)!, s.profile, s.repo, rules) }));
  if (f.json) return console.log(JSON.stringify({ mode, rules, sessions }, null, 2));
  if (!rules.length) console.log('No folder rules: every agent uses whichever profile it was started with.');
  for (const r of rules) {
    console.log(tildePath(r.folder));
    for (const [k, dir] of Object.entries(r.agents)) console.log(`  ${agentDisplayName(k).padEnd(12)} ${tildePath(dir)}${profileLabel(k, dir) ? '' : ' (default)'}`);
  }
  if (rules.length) console.log(`\nA session on another profile in these folders ${mode === 'hold' ? 'gets no comments there' : 'gets comments, with a warning in the viewer'}. Change with: arteffect profiles mode ${mode === 'hold' ? 'warn' : 'hold'}`);
  const wrong = sessions.filter((s) => s.wrong);
  for (const s of wrong) console.log(`\n! ${agentDisplayName(s.agent)} (pid ${s.pid}) in ${tildePath(s.folder)} runs on ${tildePath(s.profile)}, but ${tildePath(s.wrong!.rule)} uses ${tildePath(s.wrong!.expected)}`);
  if (!rules.length) console.log(`Add one with: arteffect profiles set ~/Clients/acme --agent claude-code --profile ~/.claude-acme`);
}
