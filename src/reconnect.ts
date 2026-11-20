import { execFile } from 'node:child_process';
import { existsSync } from 'node:fs';
import { homedir } from 'node:os';
import { delimiter, join } from 'node:path';
import { agentDisplayName, agentKey } from './agent-names.js';
import { readConfig, updateConfig } from './config.js';
import type { DeliveryRecord } from './delivery.js';
import type { Presence, Waiter } from './presence.js';
import { canonical } from './repos.js';
import { cliCommand } from './hooks.js';

/**
 * Who is on an exhibit, and how to get the last one back. The viewer shows the agents
 * running on an exhibit's project (and the idle sessions listening for its comments), or,
 * when none are, the last agent that worked on it, with a Reconnect button that opens that
 * session again in a terminal window the person can watch.
 *
 * Nothing a person typed goes on the command line: the resume command comes from this
 * file's defaults or the config file, the session id from the delivery ledger (written
 * by the agent's own hook) and must match a strict pattern, and the folder is one the
 * agent worked in.
 */

export interface AgentOnExhibit {
  /** Logo key: "claude-code", "codex", "cursor", "opencode", or "agent". */
  agent: string;
  /** Proper name, e.g. "Claude Code". */
  name: string;
  /** live: running on this exhibit's project. listening: idle, but woken by a comment. last: stopped. */
  state: 'live' | 'listening' | 'last';
  /** The project folder it works in. */
  folder?: string;
  /** Last active (live), listening since, or last worked on the exhibit. */
  at: string;
  /** A session id to resume, when one is known. */
  session?: string;
}

export interface ExhibitAgents {
  /** Running or listening now, most recent first. */
  agents: AgentOnExhibit[];
  /** The last agent that worked on the exhibit, when none is running. */
  last?: AgentOnExhibit & { canReconnect: boolean };
}

export interface SummaryInput {
  presence: Presence[];
  waiters: Waiter[];
  /** The exhibit's project folders: its repo, or the folders it was made or edited from. */
  folders: string[];
  /** Delivery records for the exhibit's comment messages. */
  deliveries: DeliveryRecord[];
  /** The exhibit's history (agent and date per version). */
  history: { agent?: string; date: string }[];
  resume?: Record<string, string[]>;
}

const SAFE_ID = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,199}$/;

/** Interactive resume commands. {session} is the session id; {prompt}, when present, only goes in if comments wait. */
export const RECONNECT_RESUME: Record<string, string[]> = {
  'claude-code': ['claude', '--resume', '{session}', '{prompt}'],
  codex: ['codex', 'resume', '{session}'],
};
/**
 * A comment wake in a visible window (watch.visible): the session opens interactively with
 * the pointer prompt, so it starts on the comment while the person watches.
 */
export const WAKE_VISIBLE: Record<string, string[]> = {
  'claude-code': ['claude', '--resume', '{session}', '{prompt}'],
  codex: ['codex', 'resume', '{session}', '{prompt}'],
};
/** The same, without a session id: the most recent session in the folder. */
export const RECONNECT_LAST: Record<string, string[]> = {
  'claude-code': ['claude', '--continue', '{prompt}'],
  codex: ['codex', 'resume', '--last'],
};

/** Saves the terminal Reconnect opens: an id from TERMINALS, or undefined for the default. */
export function setTerminal(id: string | undefined): void {
  const cur = readConfig().reconnect ?? {};
  const next = { ...cur };
  if (id && terminalId(id)) next.terminal = terminalId(id);
  else delete next.terminal;
  updateConfig({ reconnect: Object.keys(next).length ? next : undefined });
}

export function reconnectConfig(): { resume: Record<string, string[]>; last: Record<string, string[]>; terminal?: string | string[] } {
  const r = readConfig().reconnect ?? {};
  const argvs = (v: unknown): Record<string, string[]> => {
    const out: Record<string, string[]> = {};
    if (v && typeof v === 'object') {
      for (const [k, a] of Object.entries(v as Record<string, unknown>)) {
        if (Array.isArray(a) && a.length && a.every((x) => typeof x === 'string' && x)) out[k] = a as string[];
      }
    }
    return out;
  };
  const terminal = typeof r.terminal === 'string' || (Array.isArray(r.terminal) && r.terminal.every((x) => typeof x === 'string')) ? r.terminal : undefined;
  return { resume: { ...RECONNECT_RESUME, ...argvs(r.resume) }, last: { ...RECONNECT_LAST, ...argvs(r.resumeLast) }, terminal };
}

const keyOf = (raw: string | undefined) => agentKey(raw) ?? 'agent';
const nameOf = (raw: string | undefined) => agentDisplayName(raw) || 'Agent';

/** Who is on the exhibit now, or who was last. */
export function summarizeAgents(input: SummaryInput): ExhibitAgents {
  const folders = new Set(input.folders.map(canonical));
  const on = (repo: string | undefined) => !!repo && folders.has(canonical(repo));
  const agents: AgentOnExhibit[] = [];

  for (const p of input.presence) {
    if (!on(p.repo)) continue;
    agents.push({ agent: keyOf(p.agent), name: nameOf(p.agent), state: 'live', folder: canonical(p.repo!), at: p.seenAt });
  }
  for (const w of input.waiters) {
    if (!on(w.repo)) continue;
    // A session with an MCP server shows as live already; listening says more, so it wins.
    const same = agents.find((a) => a.agent === keyOf(w.agent) && a.folder === canonical(w.repo!) && a.state === 'live');
    const entry: AgentOnExhibit = { agent: keyOf(w.agent), name: nameOf(w.agent), state: 'listening', folder: canonical(w.repo!), at: w.since, ...(w.session && SAFE_ID.test(w.session) ? { session: w.session } : {}) };
    if (same) Object.assign(same, entry, { at: same.at > entry.at ? same.at : entry.at });
    else agents.push(entry);
  }
  // One entry per agent and folder (several MCP servers from one app are one agent to a person).
  const seen = new Set<string>();
  const unique = agents
    .sort((a, b) => (a.state === b.state ? b.at.localeCompare(a.at) : a.state === 'listening' ? -1 : 1))
    .filter((a) => {
      const k = `${a.agent}\0${a.folder}`;
      if (seen.has(k)) return false;
      seen.add(k);
      return true;
    })
    .sort((a, b) => b.at.localeCompare(a.at));
  if (unique.length) return { agents: unique };

  // Nobody is on it: the last agent that took its comments or saved a version.
  type Cand = { raw: string; at: string; session?: string; repo?: string };
  const cands: Cand[] = [];
  for (const r of input.deliveries) {
    if (!agentKey(r.to)) continue;
    cands.push({ raw: r.to, at: r.at, ...(r.session && SAFE_ID.test(r.session) ? { session: r.session } : {}), ...(r.repo ? { repo: r.repo } : {}) });
  }
  for (const h of input.history) if (agentKey(h.agent)) cands.push({ raw: h.agent!, at: h.date });
  if (!cands.length) return { agents: [] };
  const latest = cands.reduce((m, c) => (Date.parse(c.at) > Date.parse(m.at) ? c : m));
  const key = keyOf(latest.raw);
  // A save carries no session id; a hand-over from the same agent in the same folder does.
  const session = latest.session ?? cands.filter((c) => c.session && keyOf(c.raw) === key).sort((a, b) => b.at.localeCompare(a.at))[0]?.session;
  const sessionRec = cands.find((c) => c.session === session);
  const folder = latest.repo ?? sessionRec?.repo ?? input.folders[0];
  const resume = input.resume ?? RECONNECT_RESUME;
  return {
    agents: [],
    last: {
      agent: key,
      name: nameOf(latest.raw),
      state: 'last',
      ...(folder ? { folder: canonical(folder) } : {}),
      at: latest.at,
      ...(session ? { session } : {}),
      canReconnect: !!folder && !!resume[key],
    },
  };
}

/** What a reconnected agent is told when comments wait for it: where to look, never the comments. */
export function reconnectPrompt(exhibit: string, waiting: number, cli = cliCommand()): string {
  if (!waiting) return '';
  return `${waiting === 1 ? 'A comment is' : `${waiting} comments are`} waiting on arteffect exhibit ${exhibit}. Run \`${cli} feedback check\` to read ${waiting === 1 ? 'it' : 'them'}, then make the change and reply in the thread as it describes.`;
}

/** The command that reopens `last`, as argv, or undefined when this agent has none. */
export function reconnectArgv(
  last: Pick<AgentOnExhibit, 'agent' | 'session'>,
  prompt: string,
  cfg: { resume: Record<string, string[]>; last: Record<string, string[]> } = { resume: RECONNECT_RESUME, last: RECONNECT_LAST },
): string[] | undefined {
  const session = last.session && SAFE_ID.test(last.session) ? last.session : undefined;
  const template = session ? cfg.resume[last.agent] : cfg.last[last.agent];
  if (!template) return undefined;
  const out: string[] = [];
  for (const arg of template) {
    if (arg === '{prompt}') {
      if (prompt) out.push(prompt);
      continue;
    }
    if (arg.includes('{session}') && !session) return undefined;
    out.push(arg.replace(/\{session\}/g, session ?? '').replace(/\{prompt\}/g, prompt));
  }
  return out;
}

/** POSIX shell quoting, only where needed so the line stays readable. */
export function shellQuote(arg: string): string {
  return /^[\w@%+=:,./-]+$/.test(arg) ? arg : `'${arg.replace(/'/g, `'\\''`)}'`;
}

/** The line typed into the terminal: go to the folder, then resume. Also what Copy command copies. */
export function shellLine(argv: string[], cwd: string): string {
  return `cd ${shellQuote(cwd)} && ${argv.map(shellQuote).join(' ')}`;
}

const appleString = (s: string) => `"${s.replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"`;

/** Terminal apps Reconnect (and a visible wake) can open. `mac` is the app name, `bin` the Linux command. */
export const TERMINALS: { id: string; name: string; mac?: string; bin?: string }[] = [
  { id: 'terminal', name: 'Terminal', mac: 'Terminal' },
  { id: 'iterm', name: 'iTerm', mac: 'iTerm' },
  { id: 'ghostty', name: 'Ghostty', mac: 'Ghostty', bin: 'ghostty' },
  { id: 'wezterm', name: 'WezTerm', mac: 'WezTerm', bin: 'wezterm' },
  { id: 'kitty', name: 'kitty', mac: 'kitty', bin: 'kitty' },
  { id: 'alacritty', name: 'Alacritty', mac: 'Alacritty', bin: 'alacritty' },
];

/** The terminals installed here, for the Settings menu. On Linux the system default comes first. */
export function installedTerminals(platform: NodeJS.Platform = process.platform, home = homedir()): { id: string; name: string }[] {
  if (platform === 'darwin') {
    const has = (app: string) => app === 'Terminal' || ['/Applications', '/System/Applications/Utilities', join(home, 'Applications')].some((d) => existsSync(join(d, `${app}.app`)) || (app === 'iTerm' && existsSync(join(d, 'iTerm2.app'))));
    return TERMINALS.filter((t) => t.mac && has(t.mac)).map(({ id, name }) => ({ id, name }));
  }
  if (platform === 'linux') {
    const onPath = (bin: string) => (process.env.PATH ?? '').split(delimiter).some((d) => d && existsSync(join(d, bin)));
    return [{ id: 'default', name: 'System default' }, ...TERMINALS.filter((t) => t.bin && onPath(t.bin)).map(({ id, name }) => ({ id, name }))];
  }
  return [];
}

/** The id of a configured terminal ("Ghostty", "ghostty", "iTerm2" all work), or undefined for the default. */
export function terminalId(terminal: string | undefined): string | undefined {
  if (!terminal) return undefined;
  const t = terminal.toLowerCase().replace(/[^a-z]/g, '').replace(/^iterm\d*$/, 'iterm');
  return TERMINALS.some((x) => x.id === t) ? t : undefined;
}

/**
 * How to open a terminal window running `line`, as argv, or undefined where we don't know
 * how. `terminal` is a name from TERMINALS (default: Terminal on macOS, x-terminal-emulator
 * on Linux) or an argv with {command}. Apps other than Terminal and iTerm run the line in
 * the person's login shell, so their PATH applies, and stay open on a shell afterwards.
 */
export function terminalArgv(line: string, platform: NodeJS.Platform = process.platform, terminal?: string | string[], shell = process.env.SHELL || (platform === 'darwin' ? '/bin/zsh' : '/bin/sh')): string[] | undefined {
  if (Array.isArray(terminal)) return terminal.length ? terminal.map((a) => a.replace(/\{command\}/g, line)) : undefined;
  const id = terminalId(terminal);
  const run = [shell, '-lc', `${line}; exec ${shellQuote(shell)} -l`];
  if (platform === 'darwin') {
    if (id === 'iterm') {
      return ['osascript', '-e', 'tell application "iTerm"', '-e', 'activate', '-e', 'set w to (create window with default profile)', '-e', `tell current session of w to write text ${appleString(line)}`, '-e', 'end tell'];
    }
    if (id === 'ghostty') return ['open', '-na', 'Ghostty', '--args', '-e', ...run];
    if (id === 'wezterm') return ['open', '-na', 'WezTerm', '--args', 'start', '--', ...run];
    if (id === 'kitty') return ['open', '-na', 'kitty', '--args', ...run];
    if (id === 'alacritty') return ['open', '-na', 'Alacritty', '--args', '-e', ...run];
    return ['osascript', '-e', 'tell application "Terminal"', '-e', 'activate', '-e', `do script ${appleString(line)}`, '-e', 'end tell'];
  }
  if (platform === 'linux') {
    if (id === 'ghostty') return ['ghostty', '-e', ...run];
    if (id === 'wezterm') return ['wezterm', 'start', '--', ...run];
    if (id === 'kitty') return ['kitty', ...run];
    if (id === 'alacritty') return ['alacritty', '-e', ...run];
    return ['x-terminal-emulator', '-e', 'sh', '-c', `${line}; exec "\${SHELL:-sh}"`];
  }
  return undefined;
}

export interface ReconnectResult {
  ok: boolean;
  /** The line to paste into a terminal, for Copy command and when no terminal could open. */
  command: string;
  error?: string;
}

export type Launcher = (argv: string[]) => Promise<{ ok: boolean; error?: string }>;

const launch: Launcher = (argv) =>
  new Promise((done) => {
    execFile(argv[0], argv.slice(1), { timeout: 15_000 }, (err, _out, stderr) => {
      if (!err) return done({ ok: true });
      const why = String(stderr ?? '').trim().split('\n').pop() || err.message.split('\n')[0];
      done({ ok: false, error: why.slice(0, 300) });
    });
  });

/** Opens the last agent's session in a new terminal window. */
export async function reconnect(
  last: Pick<AgentOnExhibit, 'agent' | 'session' | 'folder'>,
  prompt: string,
  deps: { launcher?: Launcher; platform?: NodeJS.Platform } = {},
): Promise<ReconnectResult> {
  const cfg = reconnectConfig();
  const argv = reconnectArgv(last, prompt, cfg);
  if (!argv || !last.folder) return { ok: false, command: '', error: `Don't know how to resume ${agentDisplayName(last.agent) || 'this agent'}` };
  if (!existsSync(last.folder)) return { ok: false, command: '', error: `The folder ${last.folder} is gone` };
  const command = shellLine(argv, last.folder);
  const term = terminalArgv(command, deps.platform, cfg.terminal);
  if (!term) return { ok: false, command, error: 'No terminal to open here. Copy the command instead' };
  const r = await (deps.launcher ?? launch)(term);
  return { ok: r.ok, command, ...(r.error ? { error: r.error } : {}) };
}
