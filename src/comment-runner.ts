import { spawn, spawnSync, type ChildProcess } from 'node:child_process';
import { readFileSync, statSync } from 'node:fs';
import { basename, join } from 'node:path';
import { readActivity, isFresh } from './activity.js';
import { openCodeMajor, readAgentDefaults, withAgentDefaults } from './agent-defaults.js';
import { agentDisplayName } from './agent-names.js';
import {
  COMMENT_ENV,
  commentAgentArgv,
  commentAgentOn,
  commentPrompt,
  commentSettings,
  dropRunner,
  looseFolder,
  newSessionId,
  noteCommentSession,
  saveRunner,
  sessionToResume,
} from './comment-agent.js';
import { commentQueue, type CommentWork } from './comment-queue.js';
import { listFeedback } from './comments.js';
import { deliveries, personMessageIds, releaseFeedback } from './delivery.js';
import { cliCommand, sessionBin, STATUS_SLUG, type HookAgent } from './hooks.js';
import { detectAgents } from './setup.js';
import { buildInfo } from './health.js';
import { myPane } from './pane-env.js';
import { expectedProfile, profileEnv, readProfileRules } from './profiles.js';
import { cleanAgentEnv, sessionResumable } from './reconnect.js';
import { paneOf, savedPanes, type PaneStatus } from './workbench.js';
import { homeStorePath, Workspace } from './workspace.js';

/**
 * `arteffect comment-agent [--folder <project> | --loose]`: what a comment shell runs. It waits
 * for comments that go to the comment agent (comment-queue.ts) on this group's exhibits and
 * runs the agent for one exhibit at a time, in this terminal, so the person can watch it and
 * answer its questions.
 *
 * - A comment on the exhibit whose agent runs now reaches it as usual (its Stop hook, or the
 *   waiter its hook leaves while it's idle). If none took it after a while and the agent is
 *   idle, the agent is ended and its session resumed with the comment.
 * - A comment on another exhibit waits until the agent is idle (not mid-turn, not asking the
 *   person something), then the agent is ended and that exhibit's session is resumed (or started).
 */

const TICK_MS = 2000;
/** How long a comment on the running exhibit may wait for the agent's own hooks before it's resumed with it. */
const SAME_EXHIBIT_GRACE_MS = 20_000;
/**
 * How long a started agent may go without its status hooks saying anything before it counts
 * as stopped at a question in its terminal: "Do you trust this folder?", a sign-in, an update.
 * Those come before its first hook, so nothing else would tell the person.
 */
const FIRST_REPORT_MS = 20_000;
/** How often a silent agent's CPU use is read, and how much use in that time means "still starting". */
const BUSY_WINDOW_MS = 6_000;
const BUSY_CPU_S = 0.5;

/**
 * CPU seconds used so far by the agent started as `pid`: that process, its process group (it
 * leads one when started as the terminal's foreground job) and its direct children (OpenCode's
 * own server). `out` is `ps -A -o pid=,ppid=,pgid=,time=`; time reads [[dd-]hh:]mm:ss[.cc].
 */
export function agentCpuSeconds(out: string, pid: number): number {
  let total = 0;
  for (const line of out.split('\n')) {
    const m = /^\s*(\d+)\s+(\d+)\s+(\d+)\s+(\S+)\s*$/.exec(line);
    if (!m || ![m[1], m[2], m[3]].includes(String(pid))) continue;
    const [days, clock] = m[4].includes('-') ? m[4].split('-') : ['0', m[4]];
    const secs = clock.split(':').reduce((a, part) => a * 60 + Number(part), 0);
    if (Number.isFinite(secs)) total += Number(days) * 86_400 + secs;
  }
  return total;
}

/**
 * The question on a terminal's screen, from the raw bytes last written to it: the last short
 * piece of text ending in "?" ("Trust this folder?", "Do you trust the files in this folder?").
 * Undefined when nothing reads as a question.
 */
export function questionOnScreen(raw: string): string | undefined {
  // A full-screen program may place every word with its own cursor move (Codex does): a move
  // along the same row is a space, a move to another row is a break. Colours and the rest go.
  let row = -1;
  const pieces = raw
    .replace(/\x1b\][^\x07\x1b]*(?:\x07|\x1b\\)/g, '\n')
    .replace(/\x1b\[(\d*)(?:;\d*)?[Hf]/g, (_, r: string) => {
      const same = Number(r || 1) === row;
      row = Number(r || 1);
      return same ? ' ' : '\n';
    })
    .replace(/\x1b\[\d*C/g, ' ')
    .replace(/\x1b\[[0-9;:?<=>]*[ -/]*[@-~]/g, '')
    .replace(/\x1b[@-_]/g, '\n')
    .split(/[\x00-\x1f\x7f]+/)
    .map((p) => p.replace(/[\u2500-\u259f]/g, ' ').replace(/\s+/g, ' ').trim());
  for (let i = pieces.length - 1; i >= 0; i--) {
    const m = /([A-Z][^?.!]{6,110}\?)$/.exec(pieces[i]) ?? /([A-Z][^?.!]{6,110}\?)(?:\s|$)/.exec(pieces[i]);
    if (m && m[1].split(' ').length >= 2) return m[1];
  }
  return undefined;
}

/**
 * Whether a silent agent is busy rather than waiting on the person: it used real CPU time
 * between two reads. A program stopped at a question sits idle; one still starting (its
 * server, plugins, MCP servers) is working. Slow starters need no longer wait of their own.
 */
export function stillStarting(before: number, after: number): boolean {
  return after - before >= BUSY_CPU_S;
}

const say = (s: string) => process.stdout.write(s);
const title = (t: string) => say(`\x1b]0;${t.replace(/[\x00-\x1f\x7f]/g, ' ')}\x07`);
const dim = (s: string) => `\x1b[2m${s}\x1b[0m`;

/**
 * Whether an agent started at `startedAt` has said nothing through its shell's status yet, long
 * enough to be stopped at a question. A status from before the start (the last agent's) doesn't
 * count; one without a time might be this agent's, so it does.
 */
export function silentSinceStart(st: PaneStatus | undefined, startedAt: number, now: number): boolean {
  if (now - startedAt < FIRST_REPORT_MS) return false;
  return !st || (st.since !== undefined && st.since < startedAt - 1000);
}

/** How long an agent may sit idle after its session began, with the comment unanswered, before it counts as stopped. */
const STALL_MS = 15_000;

/** The agent reported since it started (its session began) and has been idle or done a while since. */
export function stalledAfterStart(st: PaneStatus | undefined, startedAt: number, now: number): boolean {
  if (!st || st.since === undefined || st.since < startedAt - 1000) return false;
  return (st.state === 'idle' || st.state === 'done') && now - st.since >= STALL_MS;
}

/**
 * The agent's command, run as the terminal's foreground job when `arteffect-session` can do it.
 *
 * The session daemon names a shell's agent from the foreground process group's leader. Started
 * plainly, the agent shares this runner's group, whose leader is the shell that started the
 * runner (`zsh -lc …`): the daemon reads "no agent" on every redraw and drops the status the
 * agent's hooks just reported, so the shell shows no state while the agent works.
 */
export function asForeground(argv: string[], bin: string | undefined): string[] {
  return bin ? [bin, 'fg', '--', ...argv] : argv;
}

/**
 * What `arteffect-session agents --json` says about one shell: its agent's state and when it
 * began, straight from the app's session daemon. null when the output isn't that (an older
 * binary prints plain lines), undefined when the shell has no agent in it yet.
 */
export function daemonPaneStatus(out: string, pane: number): PaneStatus | undefined | null {
  const lines = out.split('\n').map((l) => l.trim()).filter(Boolean);
  let json = false;
  for (const l of lines) {
    if (!l.startsWith('{')) continue;
    let v: { pane?: unknown; state?: unknown; since?: unknown; message?: unknown };
    try {
      v = JSON.parse(l);
    } catch {
      continue;
    }
    json = true;
    if (v.pane !== pane) continue;
    if (v.state !== 'idle' && v.state !== 'working' && v.state !== 'waiting' && v.state !== 'done') return null;
    return {
      state: v.state,
      ...(typeof v.since === 'number' && v.since > 0 ? { since: v.since } : {}),
      ...(typeof v.message === 'string' && v.message ? { message: v.message.slice(0, 200) } : {}),
    };
  }
  // Answered in JSON (or with no shells at all) and this shell isn't among them: no agent seen in it yet.
  return json || !lines.length ? undefined : null;
}

/** A worker's exit code for "arteffect was rebuilt: start me again from the new build". */
const RESTART_CODE = 75;
const WORKER_ENV = 'ARTEFFECT_COMMENT_WORKER';

/**
 * What a comment shell runs: a small keeper that runs the real runner as a child, and starts
 * it again when it ends asking for that (after a rebuild). The runner used to start its own
 * successor and wait on it, so every rebuild left one more idle process in the shell.
 */
export async function runCommentAgent(opts: { folder: string }): Promise<void> {
  if (process.env[WORKER_ENV]) return runCommentWorker(opts);
  let child: ChildProcess | undefined;
  let ending = false;
  const pass = (signal: NodeJS.Signals, code: number) => {
    ending = true;
    if (!child || child.exitCode !== null || child.signalCode !== null) process.exit(code);
    child.kill(signal);
    setTimeout(() => process.exit(code), 5000).unref();
  };
  process.on('SIGTERM', () => pass('SIGTERM', 143));
  process.on('SIGHUP', () => pass('SIGHUP', 129));
  // Ctrl+C reaches the worker and its agent from the terminal itself.
  process.on('SIGINT', () => undefined);
  for (;;) {
    child = spawn(process.execPath, process.argv.slice(1), { stdio: 'inherit', env: { ...process.env, [WORKER_ENV]: '1' } });
    const code = await new Promise<number>((r) => {
      child!.on('exit', (c, sig) => r(c ?? (sig ? 128 : 1)));
      child!.on('error', () => r(1));
    });
    if (ending || code !== RESTART_CODE) process.exit(code);
  }
}

async function runCommentWorker(opts: { folder: string }): Promise<void> {
  const home = homeStorePath();
  const folder = opts.folder;
  const cwd = folder || looseFolder();
  const group = folder ? basename(folder) : 'Loose';
  const ws = await Workspace.open(folder ? { repoPath: folder } : {});
  const cli = cliCommand();
  const pane = myPane();
  const since = new Date().toISOString();
  let child: ChildProcess | undefined;
  let current: CommentWork | undefined;
  /** The build this runner loaded: after a rebuild it hands over to a fresh runner, or it'd keep the old routing in memory. */
  const builtAt = buildInfo().builtAt;
  /** That fresh runner, once handed over. */
  let startedAt = 0;
  /** Whether this start was already reported as waiting on the person in the terminal. */
  let askedAtStart = false;
  /** Whether the agent was marked as stopped without answering, since it last worked. */
  let stalledMarked = false;
  let stallReadAt = 0;
  /** The started agent's status hooks report to the app's shells (so silence means something). */
  let statusHooksOn = false;
  let hooksReadAt = 0;

  const record = () =>
    saveRunner(home, {
      pid: process.pid,
      folder,
      ...(pane !== undefined ? { pane } : {}),
      ...(current && child ? { exhibit: current.exhibit, exhibitName: current.name, agent: current.agent, childPid: child.pid } : {}),
      since,
    });
  const cleanup = () => dropRunner(home, folder);
  process.on('exit', cleanup);
  // Ctrl+C reaches the agent; this runner only ends on it while no agent runs.
  process.on('SIGINT', () => {
    if (!child) process.exit(130);
  });
  // Ended with the agent mid-comment: the comment goes back in the queue, not held for 15 min.
  const endWith = (signal: NodeJS.Signals, code: number) => {
    const had = !!child;
    child?.kill(signal);
    const done = had ? releaseUnfinished() : Promise.resolve();
    void done.finally(() => process.exit(code));
    setTimeout(() => process.exit(code), 3000).unref();
  };
  process.on('SIGTERM', () => endWith('SIGTERM', 143));
  process.on('SIGHUP', () => endWith('SIGHUP', 129));

  const idleTitle = () => title(`Comments · ${group}`);
  const banner = () => {
    idleTitle();
    say(`\r\n\x1b[1mComment agent · ${group}\x1b[0m\r\n`);
    say(dim(`Comments on ${folder ? `${group}'s exhibits` : 'Loose exhibits'} are worked on here, one exhibit at a time.\r\n`));
    say(dim('Waiting for comments…\r\n'));
  };

  /** The agent isn't mid-turn or asking the person something: from its hooks' status in this shell, else from its working heartbeats. */
  const idle = async (): Promise<boolean> => {
    // On a host the app reaches over SSH, its report names shells by the app's ids; this
    // process is in its shell's process list either way (D99).
    const st = ownStatus();
    // The agent's status hooks are on but it hasn't reported since it started: it's stopped at a
    // question in this terminal (or still starting), never idle, or it'd be ended mid-question.
    if (current && statusHooksOn && (!st || (st.since !== undefined && st.since < startedAt - 1000))) return false;
    if (st) return st.state === 'idle' || st.state === 'done';
    if (!current) return true;
    const activity = await readActivity();
    const threads = await listFeedback(ws, { id: current.exhibit, status: 'all' }).catch(() => []);
    return !threads.some((t) => isFresh(activity[t.id]));
  };

  /**
   * The comments on the current exhibit that the agent started here took and never finished
   * (no reply or status change settled them): back to the queue, so the next start takes them.
   */
  const releaseUnfinished = async () => {
    if (!current) return;
    const agent = current.agent;
    const [ledger, threads] = await Promise.all([deliveries(home), listFeedback(ws, { id: current.exhibit, status: 'all' }).catch(() => [])]);
    const ids = threads
      .flatMap((t) => personMessageIds(t))
      .filter((id) => {
        const r = ledger[id];
        return !!r?.until && r.to === agent && Date.parse(r.at) >= startedAt - 1000;
      });
    if (ids.length) await releaseFeedback(ids).catch(() => undefined);
  };

  /**
   * This shell's status. From the app's session daemon when it can be asked: the app window's
   * report (below) only moves while the window is painting, so with the app hidden or the
   * screen locked it goes stale, and a stale status reads as an agent that never started.
   */
  let asked: { at: number; st: PaneStatus | undefined | null } | undefined;
  const fromDaemon = (): PaneStatus | undefined | null => {
    const bin = sessionBin();
    const dir = process.env.TTY7_CONFIG_DIR;
    const mine = Number(process.env.TTY7_PANE);
    if (!bin || !dir || pane === undefined || !Number.isInteger(mine)) return null;
    if (asked && Date.now() - asked.at < 1500) return asked.st;
    const r = spawnSync(bin, ['agents', '--json', '--config-dir', dir], { encoding: 'utf8', timeout: 1500, stdio: ['ignore', 'pipe', 'ignore'] });
    asked = { at: Date.now(), st: r.status === 0 && typeof r.stdout === 'string' ? daemonPaneStatus(r.stdout, mine) : null };
    return asked.st;
  };
  const ownStatus = () => {
    const direct = fromDaemon();
    if (direct !== null) return direct;
    const panes = savedPanes();
    // By this process first: on a host the app reaches over SSH, the report names shells by the
    // app's ids, so this server's pane id there can be another shell's.
    return (paneOf(panes, [process.pid]) ?? (pane !== undefined ? panes.find((p) => p.pane === pane) : undefined))?.status;
  };

  /**
   * The agent has said nothing through its status hooks since it started, though they're on:
   * it's stopped at a question in this terminal before its session began. Mark this shell
   * "Needs you" the way its own hooks would (the app's sidebar, and the comment's status), and
   * say so here. Its first real report (answered, session started) replaces the mark.
   */
  const hooksOn = (agent: string) => !!sessionBin() && detectAgents().some((a) => a.kind === agent && a.installed && a.status === 'on');
  let cpuRead: { at: number; used: number } | undefined;
  const cpuOf = (pid: number): number | undefined => {
    if (process.platform === 'win32') return undefined;
    const r = spawnSync('ps', ['-A', '-o', 'pid=,ppid=,pgid=,time='], { encoding: 'utf8', timeout: 1500, stdio: ['ignore', 'pipe', 'ignore'] });
    return r.status === 0 && r.stdout ? agentCpuSeconds(r.stdout, pid) : undefined;
  };
  const checkFirstReport = () => {
    if (askedAtStart || !current || !silentSinceStart(ownStatus(), startedAt, Date.now())) return;
    // Silent, but is it waiting on the person? Not while it is using the CPU: read its use
    // twice, a few seconds apart, and say "Needs you" only once it sits idle between the two.
    const now = Date.now();
    if (cpuRead && now - cpuRead.at < BUSY_WINDOW_MS) return;
    const used = child?.pid ? cpuOf(child.pid) : undefined;
    const last = cpuRead;
    cpuRead = used === undefined ? undefined : { at: now, used };
    // No reading on this system: the silence alone has to do, as before.
    if (used !== undefined && (!last || stillStarting(last.used, used))) return;
    const agent = (current?.agent ?? commentSettings().agent) as HookAgent;
    const bin = sessionBin();
    const slug = STATUS_SLUG[agent];
    if (!bin || !slug || !process.env.TTY7_PANE) return;
    // Read again now (and every 15s after), not only at the start: an install may have been
    // rewriting the hooks then.
    if (Date.now() - hooksReadAt < 15_000 && !statusHooksOn && hooksReadAt > startedAt) return;
    hooksReadAt = Date.now();
    statusHooksOn = hooksOn(agent);
    // Without status hooks it would say nothing even while working: no guess then. Asked again
    // on the next tick, so hooks turned on later (setup, doctor's Fix) still get the mark.
    if (!statusHooksOn) return;
    askedAtStart = true;
    const name = agentDisplayName(agent) || agent;
    const asked = screenQuestion();
    markNeedsYou(asked ? `${name} is asking: ${asked}` : `${name} hasn’t started: it may be asking something in this terminal`);
    // The daemon saves a shell's screen every 30s: look once more for the question's own words.
    if (!asked) lookAgainAt = Date.now() + 35_000;
  };
  let lookAgainAt = 0;
  /** What the agent's screen asks, from the daemon's saved copy of this shell (up to 30s old). */
  const screenQuestion = (): string | undefined => {
    const dir = process.env.TTY7_CONFIG_DIR;
    const pane = process.env.TTY7_PANE;
    if (!dir || !pane) return undefined;
    try {
      const file = join(dir, 'scrollback', `${pane}.bin`);
      // Only a copy written since this agent started shows this agent's screen.
      if (statSync(file).mtimeMs < startedAt) return undefined;
      return questionOnScreen(readFileSync(file).subarray(-16_384).toString('utf8'));
    } catch {
      return undefined;
    }
  };
  /** Still silent a while after the generic mark: name the question, if the screen shows one now. */
  const checkQuestionAgain = () => {
    if (!lookAgainAt || Date.now() < lookAgainAt || !current) return;
    lookAgainAt = 0;
    // Only while the generic mark still stands: any report of its own since has replaced it.
    const st = ownStatus();
    if (st?.state !== 'waiting' || !st.message?.includes('hasn’t started')) return;
    const asked = screenQuestion();
    if (asked) markNeedsYou(`${agentDisplayName(current.agent) || current.agent} is asking: ${asked}`);
  };

  /** Marks this shell "Needs you" through the agent's own status hook, as its hooks would. */
  const markNeedsYou = (message: string) => {
    const agent = (current?.agent ?? commentSettings().agent) as HookAgent;
    const bin = sessionBin();
    const slug = STATUS_SLUG[agent];
    if (!bin || !slug || !process.env.TTY7_PANE) return;
    const p = spawn(bin, ['hook', slug, 'permission-request'], { stdio: ['pipe', 'ignore', 'ignore'] });
    p.on('error', () => undefined);
    p.stdin?.on('error', () => undefined);
    p.stdin?.end(JSON.stringify({ message }));
  };

  /**
   * The agent's session began, but its turn ended without answering the comment it was
   * started for, and it isn't working on it: it stopped at something in this terminal
   * ("Login expired · Please run /login", a rate limit, an error). Mark the shell "Needs you".
   */
  const checkStalled = async () => {
    if (!current || !statusHooksOn) return;
    const st = ownStatus();
    if (st?.state === 'working') stalledMarked = false;
    if (stalledMarked || !st || st.since === undefined) return;
    const now = Date.now();
    if (!stalledAfterStart(st, startedAt, now) || now - stallReadAt < 10_000) return;
    stallReadAt = now;
    const [activity, threads] = await Promise.all([readActivity(), listFeedback(ws, { id: current.exhibit, status: 'open' }).catch(() => [])]);
    // Left before the agent went idle: a comment left since reaches it the usual way.
    const unanswered = threads.some((t) => {
      const last = t.messages[t.messages.length - 1];
      return last?.author.kind === 'person' && Date.parse(last.at) < st.since!;
    });
    if (!unanswered || threads.some((t) => isFresh(activity[t.id]))) return;
    stalledMarked = true;
    const agent = current.agent;
    markNeedsYou(`${agentDisplayName(agent) || agent} stopped before answering the comment: see this terminal`);
  };

  /** `arteffect-session`, when it is a build that has `fg`. Asked once. */
  let fgChecked: string | undefined | null = null;
  const fgBin = (): string | undefined => {
    if (fgChecked !== null) return fgChecked;
    const bin = process.platform !== 'win32' && process.stdin.isTTY ? sessionBin() : undefined;
    const r = bin ? spawnSync(bin, ['fg', '--check'], { encoding: 'utf8', timeout: 1500, stdio: ['ignore', 'pipe', 'ignore'] }) : undefined;
    return (fgChecked = bin && r?.status === 0 && r.stdout.trim() === 'fg 1' ? bin : undefined);
  };
  let ownGroup = false;
  const takeTerminalBack = (): boolean => {
    const bin = fgBin();
    if (!bin) return true;
    return spawnSync(bin, ['fg', '--back'], { stdio: 'inherit', timeout: 3000, killSignal: 'SIGKILL' }).status === 0;
  };

  /** When each exhibit's agent last failed to start, so it isn't tried on every look. */
  const failedStarts = new Map<string, number>();
  const startKey = (w: CommentWork) => `${w.exhibit}@${w.agent}`;
  const RETRY_START_MS = 60_000;
  /** Where arteffect's commands write besides the folder itself: the home store, and the repo's .git. */
  const ownWritable = (): string[] => {
    const git = join(cwd, '.git');
    let repo = false;
    try {
      repo = statSync(git).isDirectory();
    } catch {}
    return [homeStorePath(), ...(repo ? [git] : [])];
  };

  const start = (w: CommentWork) => {
    const agent = w.agent;
    const prev = sessionToResume(home, w.exhibit, agent, folder);
    const resume = prev && sessionResumable(agent, prev, cwd) ? prev : undefined;
    const fresh = !resume && agent === 'claude-code' ? newSessionId() : undefined;
    const argv = withAgentDefaults(agent, commentAgentArgv(agent, commentPrompt(w.exhibit, w.name, cli, agent), resume, fresh, agent === 'opencode' ? openCodeMajor() : undefined, agent === 'codex' ? ownWritable() : []), readAgentDefaults());
    // Picked here, so the exhibit's next comment resumes it even if it never takes one through a hook.
    if (fresh) noteCommentSession(home, w.exhibit, { agent, session: fresh, folder });
    else if (resume) noteCommentSession(home, w.exhibit, { agent, session: resume, folder });
    const env = {
      ...cleanAgentEnv(process.env, { keepKeys: true }),
      ...profileEnv(agent, expectedProfile(agent, cwd, readProfileRules())),
      [COMMENT_ENV]: w.exhibit,
      ARTEFFECT_COMMENT_FOLDER: folder,
      // The shell keeps its "Comments · <exhibit>" name.
      CLAUDE_CODE_DISABLE_TERMINAL_TITLE: '1',
    };
    title(`Comments · ${w.name}`);
    say(`\r\n\x1b[1m${agentDisplayName(agent) || agent} · ${w.name}\x1b[0m ${dim(resume ? '(resuming this exhibit’s comment session)' : '(new session)')}\r\n`);
    current = w;
    startedAt = Date.now();
    askedAtStart = false;
    lookAgainAt = 0;
    cpuRead = undefined;
    stalledMarked = false;
    statusHooksOn = hooksOn(agent);
    const run = asForeground(argv, fgBin());
    ownGroup = run !== argv;
    const c = (child = spawn(run[0], run.slice(1), { cwd, env, stdio: 'inherit' }));
    // It never ran (not on this shell's PATH, its folder is gone). Node reports that as an exit
    // too, so the runner used to say "Done with <exhibit>" and start it again on every look, for
    // as long as the comment waited, with nothing marking the shell. Say so once, mark the shell
    // "Needs you", and try again in a while.
    c.on('error', (e) => {
      const name = agentDisplayName(agent) || agent;
      say(`\r\nCouldn't start ${name} (${argv[0]}): ${e.message}\r\n`);
      if (child !== c) return;
      markNeedsYou(`${name} couldn’t start: see this terminal`);
      failedStarts.set(startKey(w), Date.now());
      child = undefined;
      current = undefined;
      idleTitle();
      record();
    });
    record();
  };

  let failed = { text: '', at: 0 };
  banner();
  record();
  for (;;) {
    await new Promise((r) => setTimeout(r, TICK_MS));
    // One look failing (a file that can't be read, an agent that can't be started) must not
    // end the runner: its shell would close under the agent, and the viewer would start another
    // that fails the same way. Said here, at most once a minute, and tried again on the next look.
    try {
      if (child) {
        if (child.exitCode !== null || child.signalCode !== null) {
          child = undefined;
          await releaseUnfinished();
          // The agent had the terminal as its own foreground job: take it back first, or `stty`
          // below would be stopped as a background job. No terminal left means the shell was closed.
          if (ownGroup && !takeTerminalBack()) process.exit(129);
          // The agent may leave the terminal in its own modes; put it back.
          say('\x1b[?1049l\x1b[?25h\x1b[0m\r\n');
          if (process.stdin.isTTY) spawnSync('stty', ['sane'], { stdio: 'inherit', timeout: 3000, killSignal: 'SIGKILL' });
          say(dim(`Done with ${current?.name ?? 'that exhibit'}. Waiting for comments…\r\n`));
          current = undefined;
          idleTitle();
          record();
          continue;
        }
        checkFirstReport();
        checkQuestionAgain();
        await checkStalled();
        if (!commentAgentOn(home)) continue;
        const queue = await commentQueue(ws, { folder }).catch(() => []);
        const mine = (w: CommentWork) => w.exhibit === current!.exhibit && w.agent === current!.agent;
        const here = queue.find(mine);
        // Another exhibit's comments, or this one's for another agent (an @OpenCode on a Claude Code run).
        const other = queue.find((w) => !mine(w));
        // Comments on this exhibit nobody took for a while: the agent's hooks didn't reach it.
        const stuck = here && Date.now() - Date.parse(here.since) > SAME_EXHIBIT_GRACE_MS;
        // Never right after a start: the agent shows as idle until its first turn begins.
        const settled = Date.now() - startedAt > SAME_EXHIBIT_GRACE_MS;
        // A rebuild: once the agent is idle, end it so a fresh runner (and the new routing) takes over.
        const rebuilt = !!builtAt && buildInfo().builtAt !== builtAt;
        if ((other || stuck || rebuilt) && settled && (await idle())) {
          say(dim(`\r\n${rebuilt && !other ? 'arteffect was updated: restarting the comment agent.' : other ? `A comment on ${other.name}${other.exhibit === current!.exhibit ? ` for ${agentDisplayName(other.agent) || other.agent}` : ''} is waiting: switching to it.` : 'A new comment is waiting: picking it up.'}\r\n`));
          const c = child;
          c.kill('SIGTERM');
          // A stubborn agent gets a harder stop.
          setTimeout(() => c.exitCode === null && c.signalCode === null && c.kill('SIGKILL'), 5000).unref();
        }
        continue;
      }
      if (builtAt && buildInfo().builtAt !== builtAt) return handOver();
      if (!commentAgentOn(home)) continue;
      const queue = await commentQueue(ws, { folder }).catch(() => []);
      const next = queue.find((w) => Date.now() - (failedStarts.get(startKey(w)) ?? 0) > RETRY_START_MS);
      if (next) start(next);
  
    } catch (e) {
      const text = e instanceof Error ? e.message : String(e);
      if (text !== failed.text || Date.now() - failed.at > 60_000) say(dim(`\r\nThe comment agent hit a problem and will try again: ${text}\r\n`));
      failed = { text, at: Date.now() };
    }
  }

  /** arteffect was rebuilt: run the new build's runner in this terminal, in this one's place. */
  async function handOver(): Promise<void> {
    say(dim('\r\narteffect was updated: restarting the comment agent…\r\n'));
    cleanup();
    process.exit(RESTART_CODE);
  }
}
