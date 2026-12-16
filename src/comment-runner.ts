import { spawn, spawnSync, type ChildProcess } from 'node:child_process';
import { basename } from 'node:path';
import { readActivity, isFresh } from './activity.js';
import { readAgentDefaults, withAgentDefaults } from './agent-defaults.js';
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
import { cliCommand } from './hooks.js';
import { myPane } from './pane-env.js';
import { expectedProfile, profileEnv, readProfileRules } from './profiles.js';
import { cleanAgentEnv, sessionResumable } from './reconnect.js';
import { paneOf, savedPanes } from './workbench.js';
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

const say = (s: string) => process.stdout.write(s);
const title = (t: string) => say(`\x1b]0;${t.replace(/[\x00-\x1f\x7f]/g, ' ')}\x07`);
const dim = (s: string) => `\x1b[2m${s}\x1b[0m`;

export async function runCommentAgent(opts: { folder: string }): Promise<void> {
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
  let startedAt = 0;

  const record = () =>
    saveRunner(home, {
      pid: process.pid,
      folder,
      ...(pane !== undefined ? { pane } : {}),
      ...(current && child ? { exhibit: current.exhibit, exhibitName: current.name, agent: commentSettings().agent, childPid: child.pid } : {}),
      since,
    });
  const cleanup = () => dropRunner(home, folder);
  process.on('exit', cleanup);
  // Ctrl+C reaches the agent; this runner only ends on it while no agent runs.
  process.on('SIGINT', () => {
    if (!child) process.exit(130);
  });
  process.on('SIGTERM', () => {
    child?.kill('SIGTERM');
    process.exit(143);
  });
  process.on('SIGHUP', () => {
    child?.kill('SIGHUP');
    process.exit(129);
  });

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
    const panes = savedPanes();
    const st = ((pane !== undefined ? panes.find((p) => p.pane === pane) : undefined) ?? paneOf(panes, [process.pid]))?.status;
    if (st) return st.state === 'idle' || st.state === 'done';
    if (!current) return true;
    const activity = await readActivity();
    const threads = await listFeedback(ws, { id: current.exhibit, status: 'all' }).catch(() => []);
    return !threads.some((t) => isFresh(activity[t.id]));
  };

  const start = (w: CommentWork) => {
    const agent = commentSettings().agent;
    const prev = sessionToResume(home, w.exhibit, agent, folder);
    const resume = prev && sessionResumable(agent, prev, cwd) ? prev : undefined;
    const fresh = !resume && agent === 'claude-code' ? newSessionId() : undefined;
    const argv = withAgentDefaults(agent, commentAgentArgv(agent, commentPrompt(w.exhibit, w.name, cli), resume, fresh), readAgentDefaults());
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
    child = spawn(argv[0], argv.slice(1), { cwd, env, stdio: 'inherit' });
    child.on('error', (e) => say(`\r\nCouldn't start ${argv[0]}: ${e.message}\r\n`));
    record();
  };

  banner();
  record();
  for (;;) {
    await new Promise((r) => setTimeout(r, TICK_MS));
    if (child) {
      if (child.exitCode !== null || child.signalCode !== null) {
        child = undefined;
        // The agent may leave the terminal in its own modes; put it back.
        say('\x1b[?1049l\x1b[?25h\x1b[0m\r\n');
        if (process.stdin.isTTY) spawnSync('stty', ['sane'], { stdio: 'inherit' });
        say(dim(`Done with ${current?.name ?? 'that exhibit'}. Waiting for comments…\r\n`));
        current = undefined;
        idleTitle();
        record();
        continue;
      }
      if (!commentAgentOn(home)) continue;
      const queue = await commentQueue(ws, { folder }).catch(() => []);
      const here = queue.find((w) => w.exhibit === current!.exhibit);
      const other = queue.find((w) => w.exhibit !== current!.exhibit);
      // Comments on this exhibit nobody took for a while: the agent's hooks didn't reach it.
      const stuck = here && Date.now() - Date.parse(here.since) > SAME_EXHIBIT_GRACE_MS;
      // Never right after a start: the agent shows as idle until its first turn begins.
      const settled = Date.now() - startedAt > SAME_EXHIBIT_GRACE_MS;
      if ((other || stuck) && settled && (await idle())) {
        say(dim(`\r\n${other ? `A comment on ${other.name} is waiting: switching to it.` : 'A new comment is waiting: picking it up.'}\r\n`));
        const c = child;
        c.kill('SIGTERM');
        // A stubborn agent gets a harder stop.
        setTimeout(() => c.exitCode === null && c.signalCode === null && c.kill('SIGKILL'), 5000).unref();
      }
      continue;
    }
    if (!commentAgentOn(home)) continue;
    const queue = await commentQueue(ws, { folder }).catch(() => []);
    if (queue.length) start(queue[0]);
  }
}
