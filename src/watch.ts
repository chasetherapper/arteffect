import { execFile } from 'node:child_process';
import { serial, writeFileAtomic } from './file-lock.js';
import { readFileSync, realpathSync, rmSync, statSync, utimesSync, writeFileSync } from 'node:fs';
import { commandOf, recordAlive } from './procs.js';
import { mkdir, readFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { listFeedback, reachesAgent, type FeedbackItem } from './comments.js';
import { readConfig, updateConfig } from './config.js';
import { deliveries, exhibitRepos, isHeld, type DeliveryRecord } from './delivery.js';
import { cliCommand } from './hooks.js';
import { livePresence, type Presence } from './presence.js';
import { availableTerminal, cleanAgentEnv, opensInApp, launchSpec, reconnectConfig, sessionResumable, specLine, terminalArgv, WAKE_VISIBLE, type LaunchSpec } from './reconnect.js';
import { homeStorePath, type Workspace } from './workspace.js';
import { agentKey } from './agent-names.js';
import { expectedProfile, mismatchMode, profileEnv, profileMismatch, readProfileRules, type MismatchMode, type ProfileRule } from './profiles.js';
import { readAgentDefaults, withAgentDefaults, type AgentDefaults } from './agent-defaults.js';
import { forCommentAgent, isStopped, OWNER_HISTORY, ownerOf, readOwners, readStopped, targetOf, type StoppedSession } from './routing.js';
import { commentAgentOn, commentSettings } from './comment-agent.js';

/**
 * `arteffect watch`: wakes a stopped agent when someone comments. Comment push, the MCP
 * channel and the Stop/wake hooks only reach an agent that is running. When a person
 * comments on an exhibit and no agent working on that exhibit's project is live, the
 * watcher resumes the last session that took comments on that exhibit, with a resume
 * command the person configured for that agent (e.g. `codex exec resume {session} {prompt}`).
 *
 * The resumed agent is woken with a pointer, never the comment: the prompt names the
 * exhibit and thread and tells it to run `arteffect feedback check`, which hands the
 * comment over the usual way (with a lease). Nothing in a comment ever reaches the
 * command line: the command comes from the config file, the session id from the
 * delivery ledger (written by the agent's own hook), and the prompt is fixed text plus
 * ids checked against a strict pattern. Commands run without a shell.
 *
 * Off by default; `arteffect watch enable` (or `arteffect setup --watch`) turns it on.
 */

export interface WatchConfig {
  enabled?: boolean;
  /**
   * Per agent (the name its hook records, e.g. "claude-code", "codex", "cursor"), the
   * command that resumes a session, as an argv list. Placeholders: {session}, {prompt},
   * {exhibit}, {thread}, {repo}. Run without a shell, in the session's project folder.
   */
  resume?: Record<string, string[]>;
  /** How long a comment waits unclaimed (a live hook or agent may take it) before waking anyone. Default 15s. */
  graceMs?: number;
  /**
   * Per exhibit, overrides `enabled`: the viewer's Watch toggle turns watching on for one
   * exhibit (true) or off for one while the rest are watched (false).
   */
  exhibits?: Record<string, boolean>;
  /**
   * Open the woken session in a terminal window (the one Reconnect uses) instead of resuming
   * it in the background. Off by default. Agents without a visible command stay in the background.
   */
  visible?: boolean;
}

/** Whether comments on `exhibit` should wake a stopped agent. */
export function isWatched(cfg: WatchConfig, exhibit: string): boolean {
  return cfg.exhibits?.[exhibit] ?? !!cfg.enabled;
}

/** Whether the watcher has anything to do: on for everything, or for some exhibit. */
export function watchActive(cfg: WatchConfig): boolean {
  return !!cfg.enabled || Object.values(cfg.exhibits ?? {}).some(Boolean);
}

/** Resume commands `watch enable` writes for agents that have a headless resume. */
export const DEFAULT_RESUME: Record<string, string[]> = {
  'claude-code': ['claude', '--resume', '{session}', '-p', '{prompt}'],
  codex: ['codex', 'exec', 'resume', '{session}', '{prompt}'],
  opencode: ['opencode', 'run', '-s', '{session}', '{prompt}'],
};

export const DEFAULT_GRACE_MS = 15_000;
export const MAX_ATTEMPTS = 5;
const RUN_TIMEOUT_MS = 30 * 60_000;

/** Delay before retry `attempt` (1-based, the attempt that just failed): 1s doubling, at most 30s. */
export function backoffMs(attempt: number): number {
  return Math.min(1000 * 2 ** (attempt - 1), 30_000);
}

/** Ids and session ids that may go on a command line: no spaces, quotes, shell or option syntax. */
const SAFE_ID = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,199}$/;

export function readWatchConfig(): WatchConfig {
  const v: unknown = readConfig().watch;
  if (!v || typeof v !== 'object') return {};
  const w = v as Record<string, unknown>;
  const out: WatchConfig = {};
  if (typeof w.enabled === 'boolean') out.enabled = w.enabled;
  if (typeof w.graceMs === 'number' && w.graceMs >= 0) out.graceMs = w.graceMs;
  if (typeof w.visible === 'boolean') out.visible = w.visible;
  if (w.exhibits && typeof w.exhibits === 'object') {
    out.exhibits = {};
    for (const [id, on] of Object.entries(w.exhibits as Record<string, unknown>)) if (typeof on === 'boolean' && SAFE_ID.test(id)) out.exhibits[id] = on;
  }
  if (w.resume && typeof w.resume === 'object') {
    out.resume = {};
    for (const [agent, cmd] of Object.entries(w.resume as Record<string, unknown>)) {
      const argv = typeof cmd === 'string' ? cmd.trim().split(/\s+/) : cmd;
      if (Array.isArray(argv) && argv.length && argv.every((a) => typeof a === 'string' && a)) out.resume[agent] = argv as string[];
    }
  }
  return out;
}

/** Turns the watcher on (with the default resume commands unless some are set) or off. */
export function setWatch(enabled: boolean, resume?: Record<string, string[]>): WatchConfig {
  const cur = readWatchConfig();
  const next: WatchConfig = { ...cur, enabled, resume: { ...(cur.resume ?? DEFAULT_RESUME), ...resume } };
  updateConfig({ watch: next });
  return next;
}

/**
 * The viewer's Watch toggle: watch one exhibit, or stop watching it. Adds the default
 * resume commands when none are set yet, so one click is enough.
 */
export function setExhibitWatch(exhibit: string, on: boolean): WatchConfig {
  if (!SAFE_ID.test(exhibit)) throw new Error(`Not an exhibit id: ${exhibit}`);
  const cur = readWatchConfig();
  const exhibits = { ...cur.exhibits };
  // Matching the global setting needs no override; keeps the config file tidy.
  if (on === !!cur.enabled) delete exhibits[exhibit];
  else exhibits[exhibit] = on;
  const next: WatchConfig = { ...cur, resume: cur.resume ?? DEFAULT_RESUME, exhibits };
  if (!Object.keys(exhibits).length) delete next.exhibits;
  updateConfig({ watch: next });
  return next;
}

/** The Settings switch: wakes open a terminal window (true) or run in the background (false, the default). */
export function setWakeVisible(on: boolean): WatchConfig {
  const cur = readWatchConfig();
  const next: WatchConfig = { ...cur };
  if (on) next.visible = true;
  else delete next.visible;
  updateConfig({ watch: next });
  return next;
}

/** The fixed prompt a resumed agent gets: where to look, not what was said. */
export function wakePrompt(exhibit: string, threads: string[], cli = cliCommand(), agent?: string): string {
  const which = threads.length === 1 ? `thread ${threads[0]}` : `threads ${threads.join(', ')}`;
  const as = agent && SAFE_ID.test(agent) ? ` --agent ${agent}` : '';
  return `New feedback on arteffect exhibit ${exhibit} (${which}). Run \`${cli} feedback check${as}\` to read it, then make the change and reply in the thread as it describes.`;
}

/** Fills a resume command's placeholders. Only values from `vars` go in; the template comes from config. */
export function fillCommand(template: string[], vars: Record<'session' | 'prompt' | 'exhibit' | 'thread' | 'repo', string>): string[] {
  return template.map((arg) => arg.replace(/\{(session|prompt|exhibit|thread|repo)\}/g, (_, k: keyof typeof vars) => vars[k]));
}

function canonical(p: string): string {
  try {
    return realpathSync.native(p);
  } catch {
    return resolve(p);
  }
}

/** One resume to run: the exhibit, its waiting threads, and who to wake where. */
export interface WakePlan {
  exhibit: string;
  threads: string[];
  /** The person message ids waiting, so a retry can tell whether someone took them meanwhile. */
  messageIds: string[];
  agent: string;
  session: string;
  repo: string;
  argv: string[];
  /** Variables the command runs with: the session's profile (CLAUDE_CONFIG_DIR, CODEX_HOME), so it resumes on the same account. */
  env?: Record<string, string>;
  /** True when argv opens a terminal window rather than running the agent headless. */
  visible?: boolean;
  /** For a visible wake, the launch argv was built from. */
  spec?: LaunchSpec;
  /** "In the app" is the terminal (D38): a workbench opens it in a pane, if one is open;
   * argv (the system default terminal) is the fallback. */
  inApp?: boolean;
  /** A background wake a workbench opens as a shell in its sidebar, not on screen (D42); argv
   * (headless) is the fallback when none is open. */
  background?: boolean;
}

/** Opens a wake in the desktop app's workbench: false when no workbench is open. A background
 * wake becomes a shell in the sidebar without taking the screen (D42). */
export type AppLauncher = (spec: LaunchSpec, line: string, opts?: { background?: boolean }) => boolean;

export interface PlanInput {
  /** Every comment thread (any status), with its exhibit. */
  threads: FeedbackItem[];
  ledger: Record<string, DeliveryRecord>;
  presence: Presence[];
  /** Project folders each home-store exhibit was made or edited from. */
  repos: Record<string, string[]>;
  /** The project folder of the watcher's workspace, for exhibits in a repo store. */
  repoPath?: string;
  resume: Record<string, string[]>;
  /** Open wakes in a terminal window: the terminal setting, and the platform (for tests). */
  visible?: { terminal?: string | string[]; platform?: NodeJS.Platform };
  /** Background wakes: the terminal setting, when a workbench may run them in its shells (D42). */
  inApp?: { terminal?: string | string[] };
  /** Per agent, the model and effort picked in Settings (default: none). */
  defaults?: Record<string, AgentDefaults>;
  /** Whether the agent still has a session (default: assume it does). */
  resumable?: (agent: string, session: string, cwd: string, profile?: string) => boolean;
  /** Each exhibit's owner (an agent key), picked by a person or the last agent that saved it. */
  ownerOf?: (exhibit: string) => string | undefined;
  /** When the person picked the exhibit's owner, if they did. */
  ownerPickedAt?: (exhibit: string) => string | undefined;
  /** Sessions the person stopped in the viewer: never woken, and not counted as live. */
  stopped?: StoppedSession[];
  /** Which exhibits to wake for (default: all). */
  watched?: (exhibit: string) => boolean;
  /** Folder rules for agent profiles (default: none), and whether a session on another profile is kept from comments. */
  rules?: ProfileRule[];
  mismatch?: MismatchMode;
  now?: number;
  graceMs?: number;
  cli?: string;
}

/**
 * Decides which stopped sessions to wake. An exhibit gets one wake when it has person
 * comments no agent holds, older than the grace period, no live agent on its project,
 * and an earlier session (with a configured resume command) that took comments on it.
 */
export function planWakes(input: PlanInput): WakePlan[] {
  const now = input.now ?? Date.now();
  const grace = input.graceMs ?? DEFAULT_GRACE_MS;
  const stopped = input.stopped ?? [];
  const rules = input.rules ?? [];
  // A session on another profile than its folder's rule, when the person holds comments from those.
  const wrong = (agent: string | undefined, profile: string | undefined, folder: string | undefined) =>
    (input.mismatch ?? 'hold') === 'hold' && !!agent && !!profileMismatch(agentKey(agent) ?? agent, profile, folder, rules);
  const running = input.presence.filter((p) => p.repo && !isStopped(stopped, p) && !wrong(p.agent, p.profile, p.repo));
  const byExhibit = new Map<string, FeedbackItem[]>();
  for (const t of input.threads) byExhibit.set(t.exhibit.id, [...(byExhibit.get(t.exhibit.id) ?? []), t]);

  const plans: WakePlan[] = [];
  for (const [exhibit, threads] of byExhibit) {
    if (!SAFE_ID.test(exhibit) || (input.watched && !input.watched(exhibit))) continue;
    const waiting = threads
      .filter(reachesAgent)
      .map((t) => ({ t, msgs: t.messages.filter((m) => m.author.kind === 'person' && !isHeld(input.ledger[m.id], now)) }))
      .filter((x) => x.msgs.length && x.msgs.every((m) => now - Date.parse(m.at) >= grace) && SAFE_ID.test(x.t.id));
    if (!waiting.length) continue;

    const store = threads[0].exhibit.store;
    const repos = (store === 'repo' && input.repoPath ? [input.repoPath] : (input.repos[exhibit] ?? [])).map(canonical);
    // Who the comments are for: the agents the first one @mentions (only they may take it),
    // else the agent that has the thread or owns the exhibit (preferred, not required).
    const target = targetOf(waiting[0].t, waiting[0].msgs[0].id, { ownerOf: input.ownerOf ?? (() => undefined), ownerPickedAt: input.ownerPickedAt, ledger: input.ledger });
    const liveHere = new Set(running.filter((p) => repos.includes(canonical(p.repo!))).map((p) => agentKey(p.agent) ?? 'agent'));
    // A live agent that may take the comment gets it itself (hook, channel or feedback check).
    if (target.mentions.length ? target.mentions.some((k) => liveHere.has(k)) : liveHere.size) continue;

    // The last session that took comments on this exhibit, from an agent we know how to
    // resume: a mentioned agent's if the comment names one, else the preferred agent's if it
    // has one, else anyone's.
    const stoppedSessions = new Set(stopped.map((s) => s.session).filter(Boolean));
    const cands: DeliveryRecord[] = [];
    for (const t of threads) {
      for (const m of t.messages) {
        const r = input.ledger[m.id];
        if (!r?.session || !input.resume[r.to] || !SAFE_ID.test(r.session) || stoppedSessions.has(r.session)) continue;
        if (wrong(r.to, r.profile, r.repo ?? input.repoPath)) continue;
        // A session the agent no longer has can't be resumed; skip it rather than fail five times.
        if (input.resumable && !input.resumable(r.to, r.session, r.repo ?? input.repoPath ?? '', r.profile)) continue;
        cands.push(r);
      }
    }
    const newest = (list: DeliveryRecord[]) => list.reduce<DeliveryRecord | undefined>((m, r) => (!m || r.at > m.at ? r : m), undefined);
    const of = (keys: string[]) => cands.filter((r) => keys.includes(agentKey(r.to) ?? r.to));
    const last = target.mentions.length ? newest(of(target.mentions)) : newest(target.preferred ? of([target.preferred]) : []) ?? newest(cands);
    if (!last) continue;
    const repo = last.repo ?? repos[0];
    if (!repo) continue;
    // Someone live in the session's own folder who may take it gets it there.
    const liveThere = new Set(running.filter((p) => canonical(p.repo!) === canonical(repo)).map((p) => agentKey(p.agent) ?? 'agent'));
    if (target.mentions.length ? target.mentions.some((k) => liveThere.has(k)) : liveThere.size) continue;

    const ids = waiting.map((x) => x.t.id);
    const prompt = wakePrompt(exhibit, ids, input.cli, agentKey(last.to) ?? last.to);
    // The session's own profile (account), never whichever one the watcher runs under.
    // Records from before profiles were kept fall back on the folder's rule.
    const env = profileEnv(agentKey(last.to) ?? last.to, last.profile ?? expectedProfile(last.to, repo, rules));
    plans.push({
      exhibit,
      threads: ids,
      messageIds: waiting.flatMap((x) => x.msgs.map((m) => m.id)),
      agent: last.to,
      session: last.session!,
      repo,
      argv: withAgentDefaults(agentKey(last.to) ?? last.to, fillCommand(input.resume[last.to], { session: last.session!, prompt, exhibit, thread: ids[0], repo }), input.defaults ?? {}),
      ...(Object.keys(env).length ? { env } : {}),
    });
    if (input.visible && WAKE_VISIBLE[last.to]) {
      const interactive = withAgentDefaults(agentKey(last.to) ?? last.to, fillCommand(WAKE_VISIBLE[last.to], { session: last.session!, prompt, exhibit, thread: ids[0], repo }), input.defaults ?? {});
      const spec = launchSpec(interactive, repo, { agent: last.to, exhibit, env });
      const term = terminalArgv(specLine(spec), input.visible.platform, input.visible.terminal);
      if (term) Object.assign(plans[plans.length - 1], { argv: term, visible: true, spec, ...(opensInApp(input.visible.terminal) ? { inApp: true } : {}) });
    } else if (input.inApp && opensInApp(input.inApp.terminal) && WAKE_VISIBLE[last.to]) {
      // In the workbench, a background wake still runs where the person can find it: a shell
      // in the sidebar (D34, D42). Headless argv stays the fallback.
      const interactive = withAgentDefaults(agentKey(last.to) ?? last.to, fillCommand(WAKE_VISIBLE[last.to], { session: last.session!, prompt, exhibit, thread: ids[0], repo }), input.defaults ?? {});
      Object.assign(plans[plans.length - 1], { spec: launchSpec(interactive, repo, { agent: last.to, exhibit, env }), inApp: true, background: true });
    }
  }
  return plans;
}

// ---- status, for the viewer ------------------------------------------------------------

export interface WakeStatus {
  exhibit: string;
  threads: string[];
  agent: string;
  session: string;
  state: 'running' | 'resumed' | 'failed';
  attempts: number;
  at: string;
  error?: string;
}

const STATUS = 'watch.json';

/** What the watcher last did per exhibit, newest first. */
export async function watchStatus(home = homeStorePath()): Promise<WakeStatus[]> {
  try {
    const v = JSON.parse(await readFile(join(home, STATUS), 'utf8')).wakes ?? {};
    return (Object.values(v) as WakeStatus[]).sort((a, b) => b.at.localeCompare(a.at));
  } catch {
    return [];
  }
}

async function recordStatus(s: WakeStatus, home = homeStorePath()): Promise<void> {
  const file = join(home, STATUS);
  // Wakes for several exhibits run at once: one record at a time, or one's would be written away.
  await serial(file, async () => {
    let wakes: Record<string, WakeStatus> = {};
    try {
      wakes = JSON.parse(await readFile(file, 'utf8')).wakes ?? {};
    } catch {
      // First one.
    }
    wakes[s.exhibit] = s;
    await mkdir(home, { recursive: true });
    await writeFileAtomic(file, JSON.stringify({ wakes }, null, 2) + '\n');
  });
}

// ---- running ---------------------------------------------------------------------------

export type Runner = (argv: string[], cwd: string, env?: Record<string, string>) => Promise<{ ok: boolean; error?: string }>;

/** Runs a resume command without a shell, so nothing in its arguments is interpreted. */
export const runCommand: Runner = (argv, cwd, env) =>
  new Promise((done) => {
    execFile(argv[0], argv.slice(1), { cwd, env: { ...cleanAgentEnv(process.env, { keepKeys: true }), ...(env ?? {}) }, timeout: RUN_TIMEOUT_MS, maxBuffer: 16 * 1024 * 1024 }, (err, _out, stderr) => {
      if (!err) return done({ ok: true });
      const tail = String(stderr ?? '').trim().split('\n').slice(-3).join(' ').slice(0, 500);
      done({ ok: false, error: `${err.message.split('\n')[0]}${tail ? `: ${tail}` : ''}` });
    });
  });

/**
 * Runs one wake, retrying with backoff (1s doubling, at most 5 tries). Stops early if an
 * agent takes the comments meanwhile. Records each step in watch.json.
 */
export async function runWake(
  plan: WakePlan,
  deps: { run?: Runner; sleep?: (ms: number) => Promise<void>; stillWaiting?: () => Promise<boolean>; launch?: AppLauncher } = {},
): Promise<WakeStatus> {
  const run = deps.run ?? runCommand;
  const sleep = deps.sleep ?? ((ms) => new Promise((r) => setTimeout(r, ms)));
  const stillWaiting = deps.stillWaiting ?? (async () => {
    const ledger = await deliveries();
    return plan.messageIds.some((id) => !isHeld(ledger[id]));
  });
  const base = { exhibit: plan.exhibit, threads: plan.threads, agent: plan.agent, session: plan.session };
  let error: string | undefined;
  for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt++) {
    await recordStatus({ ...base, state: 'running', attempts: attempt, at: new Date().toISOString() }).catch(() => {});
    // A visible wake carries the variables in its terminal line already. In the app, the
    // workbench runs that line in a pane.
    const inApp = plan.inApp && plan.spec && deps.launch?.(plan.spec, specLine(plan.spec), plan.background ? { background: true } : undefined);
    const r = inApp ? { ok: true } : await run(plan.argv, plan.repo, plan.visible ? undefined : plan.env);
    if (r.ok) {
      const s: WakeStatus = { ...base, state: 'resumed', attempts: attempt, at: new Date().toISOString() };
      await recordStatus(s).catch(() => {});
      return s;
    }
    error = r.error ?? 'failed';
    if (attempt === MAX_ATTEMPTS) break;
    await sleep(backoffMs(attempt));
    if (!(await stillWaiting())) {
      const s: WakeStatus = { ...base, state: 'resumed', attempts: attempt, at: new Date().toISOString(), error: `${error} (an agent took the comment meanwhile)` };
      await recordStatus(s).catch(() => {});
      return s;
    }
  }
  const s: WakeStatus = { ...base, state: 'failed', attempts: MAX_ATTEMPTS, at: new Date().toISOString(), error };
  await recordStatus(s).catch(() => {});
  return s;
}

/**
 * Whether a process could be an older build's watcher (a viewer, the app, `arteffect watch`),
 * from its command line. One that can't be read gets the benefit of the doubt.
 */
export function couldBeWatcher(command: string): boolean {
  return !command || /arteffect|art\.fact|(^|[\/\s])node(\s|$)|cli\.js/i.test(command);
}

export interface Watcher {
  /** Looks once and starts any wakes due. Resolves when they have started, not finished. */
  tick(): Promise<WakePlan[]>;
  stop(): void;
}

/**
 * Starts watching. One watcher per machine: a second one (another viewer, or `arteffect
 * watch` beside the viewer) stays idle while the first lives. Each waiting message wakes
 * a session at most once per watcher run, so an agent that resumes but doesn't take the
 * comment isn't woken over and over.
 */
export function startWatcher(
  ws: Workspace,
  opts: { intervalMs?: number; run?: Runner; sleep?: (ms: number) => Promise<void>; config?: WatchConfig; autostart?: boolean; launch?: AppLauncher } = {},
): Watcher {
  const home = homeStorePath();
  const lock = join(home, 'watch.pid');
  const tried = new Set<string>();
  const busy = new Set<string>();
  let owner = false;
  let stopped = false;

  // The lock names its holder and says the holder renews it ("<pid> beat"): each look of the
  // holder touches the file, so a lock left by a watcher that was killed, or by one from before
  // a restart whose pid now belongs to another program, is taken over instead of leaving the
  // machine with no watcher. A lock with the pid alone is an older build's, which never renews.
  const staleMs = Math.max(6 * (opts.intervalMs ?? 5000), 30_000);
  const holdLock = (): boolean => {
    let text: string | undefined;
    let mtimeMs = 0;
    try {
      text = readFileSync(lock, 'utf8');
      mtimeMs = statSync(lock).mtimeMs;
    } catch {
      // No watcher yet.
    }
    const [pidText, beats] = (text ?? '').trim().split(' ');
    const pid = Number(pidText);
    if (pid === process.pid && owner) {
      try {
        const now = new Date();
        utimesSync(lock, now, now);
      } catch {
        // Renewed on the next look.
      }
      return true;
    }
    // Another watcher took the lock (this one was held up past the limit): it has the watch now.
    owner = false;
    if (pid && pid !== process.pid && recordAlive(pid, mtimeMs)) {
      if (beats === 'beat' ? Date.now() - mtimeMs < staleMs : couldBeWatcher(commandOf(pid))) return false;
    }
    try {
      // Removed, then made anew only if nobody else made it first: two watchers that find the
      // same dead lock don't both take it.
      if (text !== undefined) rmSync(lock, { force: true });
      writeFileSync(lock, `${process.pid} beat`, { flag: 'wx' });
      owner = true;
    } catch {
      return false;
    }
    return true;
  };

  const tick = async (): Promise<WakePlan[]> => {
    if (stopped) return [];
    const cfg = opts.config ?? readWatchConfig();
    const resume = cfg.resume ?? (watchActive(cfg) ? DEFAULT_RESUME : undefined);
    if (!watchActive(cfg) || !resume || !Object.keys(resume).length) return [];
    await mkdir(home, { recursive: true }).catch(() => {});
    if (!holdLock()) return [];
    const all = await listFeedback(ws, { status: 'all' });
    const ledger = await deliveries();
    // Owners only matter where comments wait; the default owner needs the exhibit's history.
    const owners = readOwners();
    // Comments the comment agent takes are its to start, not a stopped session's to wake.
    const commentAgent = commentAgentOn(home) ? commentSettings().agent : undefined;
    const toCommentAgent = (t: FeedbackItem) =>
      !!commentAgent && t.messages.some((m) => m.author.kind === 'person' && !isHeld(ledger[m.id]) && forCommentAgent(t, m.id, { commentAgent, ownerOf: (id) => owners[id]?.agent, ownerPickedAt: (id) => owners[id]?.at, ledger }));
    const threads = all.filter((t) => !toCommentAgent(t));
    const ownerKeys = new Map<string, string | undefined>();
    for (const id of new Set(threads.filter((t) => t.messages.some((m) => m.author.kind === 'person' && !isHeld(ledger[m.id]))).map((t) => t.exhibit.id))) {
      const history = owners[id] ? [] : await ws.storeFor(id).history(id, OWNER_HISTORY).catch(() => []);
      ownerKeys.set(id, ownerOf(id, history, owners)?.agent);
    }
    const plans = planWakes({
      threads,
      ledger,
      ownerOf: (id) => ownerKeys.get(id),
      ownerPickedAt: (id) => owners[id]?.at,
      stopped: readStopped(home),
      presence: livePresence(home),
      repos: await exhibitRepos(),
      repoPath: ws.repoPath,
      resume,
      watched: (exhibit) => isWatched(cfg, exhibit),
      resumable: (agent, session, cwd, profile) => !cwd || sessionResumable(agent, session, cwd, profile),
      rules: readProfileRules(),
      mismatch: mismatchMode(),
      visible: cfg.visible ? { terminal: availableTerminal(reconnectConfig().terminal) } : undefined,
      inApp: opts.launch ? { terminal: reconnectConfig().terminal } : undefined,
      defaults: readAgentDefaults(),
      graceMs: cfg.graceMs,
    }).filter((p) => !busy.has(p.session) && p.messageIds.some((id) => !tried.has(id)));
    for (const p of plans) {
      for (const id of p.messageIds) tried.add(id);
      busy.add(p.session);
      void runWake(p, { run: opts.run, sleep: opts.sleep, launch: opts.launch })
        .catch(() => {})
        .finally(() => busy.delete(p.session));
    }
    return plans;
  };

  let running = false;
  const timer = opts.autostart === false
    ? undefined
    : setInterval(() => {
        if (running) return;
        running = true;
        tick().catch(() => {}).finally(() => (running = false));
      }, opts.intervalMs ?? 5000);
  timer?.unref?.();

  return {
    tick,
    stop() {
      stopped = true;
      if (timer) clearInterval(timer);
      if (owner) {
        try {
          if (Number(readFileSync(lock, 'utf8').split(' ')[0]) === process.pid) rmSync(lock, { force: true });
        } catch {
          // Already gone.
        }
      }
    },
  };
}
