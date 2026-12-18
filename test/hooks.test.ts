import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { mkdtemp, readFile, rm, writeFile, mkdir } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Client, InMemoryTransport } from '@modelcontextprotocol/client';
import { Workspace } from '../src/workspace.js';
import { addComment, updateThread } from '../src/comments.js';
import { claimFeedback, noteRepo, peekFeedback } from '../src/delivery.js';
import { checkHook, daemonBinToAdopt, isPrintMode, installHooks, rememberSessionBin, sessionBin, statusHooksState, stopHook, wakeHook, writeStatusHooks, WAKE_HOOK_TIMEOUT_S } from '../src/hooks.js';
import { createServer } from '../src/mcp.js';
import { tempHome } from './helpers.js';

const files = { 'index.html': '<h1>Home</h1>' };
const chase = { kind: 'person' as const, name: 'chase' };
const claude = { kind: 'agent' as const, name: 'claude' };

describe('handing comments to agents', () => {
  let home: Awaited<ReturnType<typeof tempHome>>;
  let ws: Workspace;
  let id: string;
  let proj: string;
  beforeEach(async () => {
    home = await tempHome();
    proj = await mkdtemp(join(tmpdir(), 'arteffect-proj-'));
    ws = await Workspace.open({ repoPath: proj });
    id = (await ws.create({ name: 'Page', type: 'html', files })).manifest.id;
    await noteRepo(id, ws.repoPath);
  });
  afterEach(async () => {
    await home.cleanup();
    await rm(proj, { recursive: true, force: true });
  });

  it('hands each person comment over once, including ones left before any agent ran', async () => {
    const t = await addComment(ws, id, { body: 'Bigger title', author: chase });
    expect((await peekFeedback(ws)).count).toBe(1);
    const first = await claimFeedback(ws, { agent: 'claude-code', session: 's1' });
    expect(first.threads.map((x) => x.id)).toEqual([t.id]);
    expect((await claimFeedback(ws, { agent: 'codex' })).count).toBe(0);

    // An agent's reply is not new feedback; the person's next reply is.
    await updateThread(ws, id, t.id, { author: claude, body: 'Done' });
    expect((await claimFeedback(ws, { agent: 'cli' })).count).toBe(0);
    await updateThread(ws, id, t.id, { author: chase, body: 'Bigger still' });
    const again = await claimFeedback(ws, { agent: 'cli' });
    expect(again.count).toBe(1);
    expect(again.threads[0].messages.map((m) => m.body)).toEqual(['Bigger title', 'Done', 'Bigger still']);

    const ledger = JSON.parse(await readFile(join(home.dir, 'delivered.json'), 'utf8'));
    expect(Object.values(ledger.messages)).toContainEqual(expect.objectContaining({ to: 'claude-code', session: 's1' }));
  });

  it('skips threads that are no longer open', async () => {
    const t = await addComment(ws, id, { body: 'Fix it', author: chase });
    await updateThread(ws, id, t.id, { author: claude, status: 'addressed' });
    expect((await claimFeedback(ws, { agent: 'cli' })).count).toBe(0);
  });

  it('never gives the same comment to two agents claiming at once', async () => {
    await addComment(ws, id, { body: 'One', author: chase });
    await addComment(ws, id, { body: 'Two', author: chase });
    const results = await Promise.all(Array.from({ length: 6 }, (_, i) => claimFeedback(ws, { agent: `a${i}` })));
    expect(results.reduce((n, r) => n + r.count, 0)).toBe(2);
  });

  it('answers a Stop hook in each agent’s format', async () => {
    expect(await stopHook('claude-code', { cwd: proj })).toBe('{}');
    await addComment(ws, id, { body: 'Make it blue', author: chase, anchor: { element: { selector: 'h1', tag: 'h1', text: 'Home' } } });
    const out = JSON.parse(await stopHook('claude-code', { session_id: 's', cwd: proj }));
    expect(out.hookSpecificOutput.hookEventName).toBe('Stop');
    expect(out.hookSpecificOutput.additionalContext).toContain('Make it blue');
    expect(out.hookSpecificOutput.additionalContext).toContain('Selector: h1');
    expect(out.hookSpecificOutput.additionalContext).toContain('feedback reply');

    await addComment(ws, id, { body: 'For codex', author: chase });
    const codex = JSON.parse(await stopHook('codex', { session_id: 's', cwd: proj }));
    expect(codex).toMatchObject({ decision: 'block', reason: expect.stringContaining('For codex') });

    await addComment(ws, id, { body: 'For cursor', author: chase });
    expect(await stopHook('cursor', { conversation_id: 'c', status: 'aborted', workspace_roots: [proj] })).toBe('{}');
    const cursor = JSON.parse(await stopHook('cursor', { conversation_id: 'c', status: 'completed', workspace_roots: [proj] }));
    expect(cursor.followup_message).toContain('For cursor');
  });

  it('tells claude -p from an interactive claude by its command line', () => {
    expect(isPrintMode('claude -p say ok')).toBe(true);
    expect(isPrintMode('/opt/homebrew/bin/claude --model opus --print hi')).toBe(true);
    expect(isPrintMode('node /usr/lib/node_modules/@anthropic-ai/claude-code/cli.js -p x')).toBe(true);
    expect(isPrintMode('claude')).toBe(false);
    expect(isPrintMode('claude --permission-mode auto')).toBe(false);
    expect(isPrintMode('/bin/zsh -c arteffect hook wake -p')).toBe(false);
  });

  it("doesn't wait in claude -p or the Agent SDK", async () => {
    const was = process.env.CLAUDE_CODE_ENTRYPOINT;
    process.env.CLAUDE_CODE_ENTRYPOINT = 'sdk-cli';
    try {
      const t = Date.now();
      expect(await wakeHook('claude-code', { session_id: 'p1', cwd: proj }, { timeoutMs: 5000, intervalMs: 20 })).toBeUndefined();
      expect(Date.now() - t).toBeLessThan(1000);
      expect(existsSync(join(home.dir, 'hooks', 'wake-p1.pid'))).toBe(false);
    } finally {
      if (was === undefined) delete process.env.CLAUDE_CODE_ENTRYPOINT;
      else process.env.CLAUDE_CODE_ENTRYPOINT = was;
    }
  });

  it('wakes on a new comment and gives up quietly on timeout', async () => {
    expect(await wakeHook('claude-code', { session_id: 'w1', cwd: proj }, { timeoutMs: 150, intervalMs: 20 })).toBeUndefined();
    const waiting = wakeHook('codex', { session_id: 'w2', cwd: proj }, { timeoutMs: 5000, intervalMs: 20 });
    await new Promise((r) => setTimeout(r, 100));
    await addComment(ws, id, { body: 'Wake up', author: chase });
    const h = await waiting;
    expect(h?.threads[0].messages[0].body).toBe('Wake up');
    expect(h?.ids).toHaveLength(1);
    expect(existsSync(join(home.dir, 'hooks', 'wake-w2.pid'))).toBe(false);
  });

  it('gives OpenCode plain text, and puts back comments that could not be passed on', async () => {
    expect(await checkHook('opencode', { cwd: proj })).toBe('');
    await addComment(ws, id, { body: 'Plain please', author: chase });
    const { releaseFeedback } = await import('../src/delivery.js');
    const h = await claimFeedback(ws, { agent: 'codex' });
    await releaseFeedback(h.ids);
    expect(await checkHook('opencode', { session_id: 'ses_1', cwd: proj })).toContain('Plain please');
    expect(await checkHook('opencode', { session_id: 'ses_1', cwd: proj })).toBe('');
  });

  it('gives a comment only to agents working on the exhibit’s project', async () => {
    const other = await mkdtemp(join(tmpdir(), 'arteffect-other-'));
    const otherWs = await Workspace.open({ repoPath: other });
    const theirs = (await otherWs.create({ name: 'Theirs', type: 'html', files })).manifest.id;
    await noteRepo(theirs, otherWs.repoPath);
    const unknown = (await ws.create({ name: 'Made by hand', type: 'html', files })).manifest.id;
    await addComment(ws, theirs, { body: 'For the other project', author: chase });
    await addComment(ws, unknown, { body: 'Nobody knows where this came from', author: chase });
    expect(await stopHook('codex', { cwd: proj })).toBe('{}');
    expect(await checkHook('opencode', { cwd: other })).toContain('For the other project');
    // Unscoped (`feedback check --all`) still reaches the rest.
    const all = await claimFeedback(ws, { agent: 'cli' }, undefined, { scoped: false });
    expect(all.threads.map((t) => t.exhibit.id)).toEqual([unknown]);
    await rm(other, { recursive: true, force: true });
  });

  it('marks feedback an agent listed over MCP as handed over', async () => {
    await addComment(ws, id, { body: 'Seen via MCP', author: chase });
    const [a, b] = InMemoryTransport.createLinkedPair();
    await createServer().connect(a);
    const client = new Client({ name: 'test-agent', version: '1' });
    await client.connect(b);
    await client.callTool({ name: 'exhibit_feedback_list', arguments: {} });
    expect((await peekFeedback(ws)).count).toBe(0);
    await client.close();
  });
});

describe('hooks install', () => {
  let project: string;
  const command = 'arteffect';
  beforeEach(async () => {
    project = await mkdtemp(join(tmpdir(), 'arteffect-project-'));
  });
  afterEach(() => rm(project, { recursive: true, force: true }));

  const json = async (p: string) => JSON.parse(await readFile(join(project, p), 'utf8'));

  it('adds Claude Code Stop and wake hooks next to existing ones, once', async () => {
    await mkdir(join(project, '.claude'));
    const mine = { type: 'command', command: 'npm run lint' };
    await writeFile(join(project, '.claude/settings.json'), JSON.stringify({ model: 'x', hooks: { Stop: [{ hooks: [mine] }] } }));
    const r = await installHooks('claude-code', { project, command });
    expect(r.changed).toBe(true);
    const cfg = await json('.claude/settings.json');
    expect(cfg.model).toBe('x');
    expect(cfg.hooks.Stop).toEqual([
      { hooks: [mine] },
      {
        hooks: [
          { type: 'command', command: 'arteffect hook stop --agent claude-code', timeout: 30 },
          { type: 'command', command: expect.stringMatching(/^arteffect hook wake --agent claude-code --timeout \d+$/), asyncRewake: true, timeout: WAKE_HOOK_TIMEOUT_S },
        ],
      },
    ]);
    expect(cfg.hooks.SessionStart[0].hooks[0]).toMatchObject({ asyncRewake: true });

    expect((await installHooks('claude-code', { project, command })).changed).toBe(false);
    await installHooks('claude-code', { project, command: '"/usr/bin/node" "/x/arteffect/dist/cli.js"' });
    expect((await json('.claude/settings.json')).hooks.Stop).toHaveLength(2);

    await installHooks('claude-code', { project, command, remove: true });
    expect(await json('.claude/settings.json')).toEqual({ model: 'x', hooks: { Stop: [{ hooks: [mine] }] } });
  });

  it('writes Codex and Cursor stop hooks', async () => {
    const codex = await installHooks('codex', { project, command });
    expect(codex.note).toContain('/hooks');
    const cx = await json('.codex/hooks.json');
    expect(cx.hooks.Stop[0].hooks).toEqual([
      { type: 'command', command: 'arteffect hook stop --agent codex', timeout: 30 },
      { type: 'command', command: expect.stringMatching(/^arteffect hook wake --agent codex --timeout \d+$/), async: true, timeout: WAKE_HOOK_TIMEOUT_S },
    ]);
    expect(cx.hooks.SessionStart[0].hooks[0]).toMatchObject({ async: true });

    await installHooks('cursor', { project, command });
    expect(await json('.cursor/hooks.json')).toEqual({ version: 1, hooks: { stop: [{ command: 'arteffect hook stop --agent cursor', timeout: 30, loop_limit: null }] } });
    await installHooks('cursor', { project, command, remove: true });
    expect(await json('.cursor/hooks.json')).toEqual({ version: 1, hooks: {} });
  });

  it('OpenCode 1 plugin delivers to the newest idle session without seeing an idle event', async () => {
    const cli = `node -e "process.stdout.write('comment for you')"`;
    const r = await installHooks('opencode', { project, command: cli });
    const mod = await import(r.file + '?t=' + Date.now());
    const sent: { id: string; text: string }[] = [];
    const client = {
      session: {
        list: async () => ({ data: [
          { id: 'old', directory: project, time: { updated: 1 } },
          { id: 'child', parentID: 'new', directory: project, time: { updated: 3 } },
          { id: 'new', directory: project, time: { updated: 2 } },
        ] }),
        status: async () => ({ data: {} }),
        promptAsync: async (a: { path: { id: string }; body: { parts: { text: string }[] } }) => void sent.push({ id: a.path.id, text: a.body.parts[0].text }),
      },
    };
    await mod.default.server({ client, directory: project });
    for (let i = 0; i < 60 && !sent.length; i++) await new Promise((res) => setTimeout(res, 100));
    expect(sent[0]).toEqual({ id: 'new', text: 'comment for you' });
  });

  it('OpenCode 2 plugin hands comments to the session going idle, and polls while it stays idle', async () => {
    const marker = join(project, 'once');
    // Prints the comment the first time only, like a claim.
    const cli = `node -e "const f=require('fs');if(!f.existsSync(process.argv[1])){f.writeFileSync(process.argv[1],'');process.stdout.write('comment for you')}" ${JSON.stringify(marker)}`;
    const r = await installHooks('opencode', { project, command: cli });
    const mod = await import(r.file + '?t=' + Date.now());
    const sent: { sessionID: string; text: string; delivery?: string }[] = [];
    let idleHook: ((i: { sessionID: string }) => Promise<void>) | undefined;
    const sessions: Record<string, { id: string; parentID?: string; time: { updated: number; busy?: number; idle?: number } }> = {
      main: { id: 'main', time: { updated: 2, busy: 5, idle: 4 } },
      sub: { id: 'sub', parentID: 'main', time: { updated: 3 } },
    };
    const ctx = {
      location: { directory: project },
      session: {
        get: async ({ sessionID }: { sessionID: string }) => sessions[sessionID],
        list: async () => ({ data: Object.values(sessions) }),
        prompt: async (i: { sessionID: string; text: string; delivery?: string }) => void sent.push(i),
        hook: async (name: string, cb: (i: { sessionID: string }) => Promise<void>) => {
          if (name === 'experimental.idle') idleHook = cb;
          return { dispose: async () => {} };
        },
      },
    };
    const cleanup = await mod.default.setup(ctx);
    expect(idleHook).toBeDefined();
    // A subagent going idle is not the person's session.
    await idleHook!({ sessionID: 'sub' });
    expect(sent).toEqual([]);
    // The main session is busy, so polling waits; then it goes idle.
    await new Promise((res) => setTimeout(res, 3500));
    expect(sent).toEqual([]);
    await idleHook!({ sessionID: 'main' });
    expect(sent).toEqual([{ sessionID: 'main', text: 'comment for you', delivery: 'queue', resume: true }]);
    await cleanup();
  }, 15000);

  it('writes and removes the OpenCode plugin', async () => {
    const r = await installHooks('opencode', { project, command: 'npx -y arteffect' });
    expect(r.file).toBe(join(project, '.opencode/plugin/arteffect.js'));
    const src = await readFile(r.file, 'utf8');
    expect(src).toContain('const CLI = "npx -y arteffect"');
    expect(src).toContain('session.idle');
    expect(src).toContain('promptAsync');
    // The plugin must at least parse as an ES module.
    const mod = await import(r.file + '?t=' + Date.now());
    // OpenCode 2 needs default { id, setup | effect }; OpenCode 1 reads default { id?, server } and
    // refuses one that also has tui, or any other export that isn't a plugin.
    expect(Object.keys(mod)).toEqual(['default']);
    expect(typeof mod.default.id).toBe('string');
    expect(typeof mod.default.setup).toBe('function');
    expect(typeof mod.default.server).toBe('function');
    expect(mod.default.tui).toBeUndefined();
    expect((await installHooks('opencode', { project, command: 'npx -y arteffect' })).changed).toBe(false);
    await installHooks('opencode', { project, remove: true });
    expect(existsSync(r.file)).toBe(false);
  });

  it('adds, updates and removes its block in AGENTS.md', async () => {
    await writeFile(join(project, 'AGENTS.md'), '# Project\n\nUse pnpm.\n');
    await installHooks('agents-md', { project, command });
    let md = await readFile(join(project, 'AGENTS.md'), 'utf8');
    expect(md).toMatch(/^# Project\n\nUse pnpm.\n\n<!-- arteffect:start -->/);
    expect(md).toContain('arteffect feedback check');
    await installHooks('agents-md', { project, command: 'npx -y arteffect' });
    md = await readFile(join(project, 'AGENTS.md'), 'utf8');
    expect(md.match(/arteffect:start/g)).toHaveLength(1);
    expect(md).toContain('npx -y arteffect feedback check');
    await installHooks('agents-md', { project, command, remove: true });
    expect(await readFile(join(project, 'AGENTS.md'), 'utf8')).toBe('# Project\n\nUse pnpm.\n');
  });
});

describe('status hooks (D45)', () => {
  let dir: string;
  let bin: string;
  let home: Awaited<ReturnType<typeof tempHome>>;
  beforeEach(async () => {
    home = await tempHome();
    dir = await mkdtemp(join(tmpdir(), 'arteffect-agent-'));
    bin = join(dir, 'app bin', 'arteffect-session');
    await mkdir(join(dir, 'app bin'));
    await writeFile(bin, '');
  });
  afterEach(async () => {
    await home.cleanup();
    await rm(dir, { recursive: true, force: true });
  });
  const json = async (p: string) => JSON.parse(await readFile(join(dir, p), 'utf8'));

  it('adds a status hook per event next to the comment hooks, and takes them out again', async () => {
    const mine = { type: 'command', command: 'npm run lint' };
    await mkdir(join(dir, 'claude'));
    await writeFile(join(dir, 'claude/settings.json'), JSON.stringify({ hooks: { Stop: [{ hooks: [mine] }] } }));
    await installHooks('claude-code', { project: dir, user: true, configDir: join(dir, 'claude'), command: 'arteffect', sessionBin: bin });
    const cfg = await json('claude/settings.json');
    expect(Object.keys(cfg.hooks).sort()).toEqual(['Notification', 'PermissionRequest', 'PostToolUse', 'PreToolUse', 'SessionEnd', 'SessionStart', 'Stop', 'UserPromptSubmit']);
    expect(cfg.hooks.Stop).toEqual([
      { hooks: [mine] },
      { hooks: [expect.objectContaining({ command: 'arteffect hook stop --agent claude-code' }), expect.anything()] },
      { hooks: [{ type: 'command', command: `"${bin}" hook claude stop` }] },
    ]);
    // Never tty7's marker, or tty7 would take it for a stale copy of its own and replace it.
    expect(JSON.stringify(cfg)).not.toContain('agent-hook claude');
    const text = await readFile(join(dir, 'claude/settings.json'), 'utf8');
    expect(statusHooksState('claude-code', text, bin)).toBe('on');
    expect(statusHooksState('claude-code', text, join(dir, 'elsewhere'))).toBe('outdated');
    // Installing again changes nothing; installing without the app leaves them out.
    expect((await installHooks('claude-code', { project: dir, user: true, configDir: join(dir, 'claude'), command: 'arteffect', sessionBin: bin })).changed).toBe(false);
    await installHooks('claude-code', { project: dir, user: true, configDir: join(dir, 'claude'), command: 'arteffect', remove: true });
    expect(await json('claude/settings.json')).toEqual({ hooks: { Stop: [{ hooks: [mine] }] } });
    expect(statusHooksState('claude-code', await readFile(join(dir, 'claude/settings.json'), 'utf8'), bin)).toBe('off');
  });

  it('knows its hooks on a host, where the session server has its build in the name', async () => {
    const hostBin = join(dir, '.local/share/arteffect/bin/arteffect-session-c12p6');
    await installHooks('claude-code', { project: dir, user: true, configDir: join(dir, 'claude'), command: 'arteffect', sessionBin: hostBin });
    const file = join(dir, 'claude/settings.json');
    expect(statusHooksState('claude-code', await readFile(file, 'utf8'), hostBin)).toBe('on');
    // Installing again doesn't add a second set.
    expect((await installHooks('claude-code', { project: dir, user: true, configDir: join(dir, 'claude'), command: 'arteffect', sessionBin: hostBin })).changed).toBe(false);
    expect(JSON.stringify(await json('claude/settings.json')).split('arteffect-session-c12p6').length - 1).toBe(8);
  });

  it('writes flat entries for Cursor, and knows tty7’s own hooks', async () => {
    await installHooks('cursor', { project: dir, user: true, configDir: join(dir, 'cursor'), command: 'arteffect', sessionBin: bin });
    const cfg = await json('cursor/hooks.json');
    expect(cfg.hooks.beforeSubmitPrompt).toEqual([{ command: `"${bin}" hook cursor prompt-submit` }]);
    expect(cfg.hooks.stop).toHaveLength(2);
    const tty7 = JSON.stringify({ hooks: { Stop: [{ hooks: [{ type: 'command', command: '"/usr/lib/tty7/tty7-app" agent-hook codex stop' }] }] } });
    expect(statusHooksState('codex', tty7, bin)).toBe('tty7');
    expect(statusHooksState('codex', undefined, bin)).toBe('off');
    expect(statusHooksState('opencode', undefined, bin)).toBe('off');
    expect(statusHooksState('codex', undefined, '')).toBeUndefined();
  });

  it('remembers the app’s binary, and repoints installed status hooks at a new one', async () => {
    const file = join(dir, 'codex', 'hooks.json');
    await installHooks('codex', { project: dir, user: true, configDir: join(dir, 'codex'), command: 'arteffect', sessionBin: bin });
    expect(sessionBin()).toBeUndefined();
    expect(rememberSessionBin(bin)).toBe(true);
    expect(rememberSessionBin(bin)).toBe(false);
    expect(sessionBin()).toBe(bin);
    const moved = join(dir, 'arteffect-session');
    await writeFile(moved, '');
    expect(statusHooksState('codex', await readFile(file, 'utf8'))).toBe('on');
    rememberSessionBin(moved);
    expect(statusHooksState('codex', await readFile(file, 'utf8'))).toBe('outdated');
    expect(await writeStatusHooks(file, 'codex')).toBe(true);
    expect(statusHooksState('codex', await readFile(file, 'utf8'))).toBe('on');
    expect((await json('codex/hooks.json')).hooks.Stop.at(-1).hooks[0].command).toBe(`${moved} hook codex stop`);
  });

  it('on a host with no app, uses the session server whose pane it runs in (D98)', async () => {
    const server = join(dir, 'arteffect-session-c12p6');
    await writeFile(server, '');
    const saved = process.env.ARTEFFECT_DAEMON_BIN;
    try {
      process.env.ARTEFFECT_DAEMON_BIN = server;
      expect(sessionBin()).toBe(server);
      // `arteffect setup` there writes status hooks on it.
      await installHooks('claude-code', { project: dir, user: true, configDir: join(dir, 'claude'), command: 'arteffect' });
      expect((await json('claude/settings.json')).hooks.UserPromptSubmit.at(-1).hooks[0].command).toBe(`${server} hook claude prompt-submit`);
      // The forwarded viewer adopts it only while no app here has recorded a binary that exists.
      expect(daemonBinToAdopt()).toBe(server);
      rememberSessionBin(bin);
      expect(sessionBin()).toBe(bin);
      expect(daemonBinToAdopt()).toBeUndefined();
      await rm(bin);
      expect(daemonBinToAdopt()).toBe(server);
      process.env.ARTEFFECT_DAEMON_BIN = join(dir, 'gone');
      expect(daemonBinToAdopt()).toBeUndefined();
    } finally {
      if (saved === undefined) delete process.env.ARTEFFECT_DAEMON_BIN;
      else process.env.ARTEFFECT_DAEMON_BIN = saved;
    }
  });
});

describe('OpenCode status (D52)', () => {
  let dir: string;
  let bin: string;
  let log: string;
  let home: Awaited<ReturnType<typeof tempHome>>;
  const env: Record<string, string | undefined> = {};
  const PANE = { TTY7: '26.10.0', TTY7_CONFIG_DIR: '/x/arteffect/session', TTY7_PANE: '7' };
  const setEnv = (v: Partial<typeof PANE>) => {
    for (const k of Object.keys(PANE) as (keyof typeof PANE)[]) {
      if (v[k] === undefined) delete process.env[k];
      else process.env[k] = v[k];
    }
  };
  beforeEach(async () => {
    home = await tempHome();
    for (const k of Object.keys(PANE)) env[k] = process.env[k];
    dir = await mkdtemp(join(tmpdir(), 'arteffect-oc-'));
    log = join(dir, 'reports.log');
    // Stands in for arteffect-session: records each report's arguments and stdin.
    bin = join(dir, 'app bin', 'arteffect-session');
    await mkdir(join(dir, 'app bin'));
    await writeFile(bin, `#!/bin/sh\nprintf '%s %s %s ' "$1" "$2" "$3" >> ${JSON.stringify(log)}\ncat >> ${JSON.stringify(log)}\necho >> ${JSON.stringify(log)}\n`, { mode: 0o755 });
  });
  afterEach(async () => {
    setEnv(env as Partial<typeof PANE>);
    await home.cleanup();
    await rm(dir, { recursive: true, force: true });
  });
  const reports = async () => (existsSync(log) ? (await readFile(log, 'utf8')).trim().split('\n') : []);
  const install = (o: { sessionBin?: string | null; remove?: boolean } = {}) =>
    installHooks('opencode', { project: dir, user: true, configDir: join(dir, 'opencode'), command: 'true', sessionBin: bin, ...o });
  const load = async (file: string) => (await import(file + '?t=' + Date.now() + Math.random())).default;
  const settle = async (n: number) => {
    for (let i = 0; i < 50 && (await reports()).length < n; i++) await new Promise((r) => setTimeout(r, 50));
  };

  it('puts the status section in the same plugin, knows its state, and repoints it', async () => {
    const r = await install();
    const plugin = join(dir, 'opencode', 'plugin', 'arteffect.js');
    expect(r.file).toBe(plugin);
    const text = await readFile(plugin, 'utf8');
    expect(text).toContain(`const SESSION_BIN = ${JSON.stringify(bin)};`);
    expect(text).toContain("spawn(SESSION_BIN, ['hook', 'opencode', event]");
    // Never tty7's marker, or tty7 would take our file for a stale copy of its own.
    expect(text).not.toContain('agent-hook opencode');
    expect(statusHooksState('opencode', text, bin)).toBe('on');
    expect(statusHooksState('opencode', text, join(dir, 'elsewhere'))).toBe('outdated');
    expect(statusHooksState('opencode', text, bin, '// tty7 agent-hook opencode bridge')).toBe('tty7');
    expect(statusHooksState('opencode', undefined, bin)).toBe('off');
    expect(statusHooksState('opencode', text, '')).toBeUndefined();
    expect((await install()).changed).toBe(false);

    // Installed without the app: the plugin has comments only, and its status reads off.
    await install({ sessionBin: null });
    expect(statusHooksState('opencode', await readFile(plugin, 'utf8'), bin)).toBe('off');
    // The status fix adds it, keeping the plugin's comment command.
    expect(await writeStatusHooks(plugin, 'opencode', bin)).toBe(true);
    const fixed = await readFile(plugin, 'utf8');
    expect(fixed).toContain('const CLI = "true";');
    expect(statusHooksState('opencode', fixed, bin)).toBe('on');
    expect(await writeStatusHooks(plugin, 'opencode', bin)).toBe(false);
    // With no plugin of ours, the status fix writes nothing (connecting installs it).
    expect(await writeStatusHooks(join(dir, 'none', 'plugin', 'arteffect.js'), 'opencode', bin)).toBe(false);
  });

  it('removing it leaves the other plugins, and a file it did not write, alone', async () => {
    const folder = join(dir, 'opencode', 'plugin');
    await mkdir(folder, { recursive: true });
    await writeFile(join(folder, 'mine.js'), 'export default {}\n');
    await install();
    await install({ remove: true });
    expect(existsSync(join(folder, 'arteffect.js'))).toBe(false);
    expect(await readFile(join(folder, 'mine.js'), 'utf8')).toBe('export default {}\n');
    // Someone else's arteffect.js is neither replaced nor removed.
    await writeFile(join(folder, 'arteffect.js'), '// my own\n');
    await expect(install()).rejects.toThrow(/wasn't written by arteffect/);
    expect((await install({ remove: true })).changed).toBe(false);
    expect(await readFile(join(folder, 'arteffect.js'), 'utf8')).toBe('// my own\n');
  });

  it('OpenCode 1: reports turns, permission prompts and the end, skipping subagents', async () => {
    const plugin = await load((await install()).file);
    setEnv(PANE);
    const client = { session: { list: async () => ({ data: [] }), status: async () => ({ data: {} }), get: async () => ({ data: {} }) } };
    const hooks = await plugin.server({ client, directory: dir });
    await hooks.event({ event: { type: 'session.created', properties: { info: { id: 'kid', parentID: 'main' } } } });
    await hooks.event({ event: { type: 'session.status', properties: { sessionID: 'kid', status: { type: 'busy' } } } });
    expect(await reports()).toEqual([]);
    await hooks.event({ event: { type: 'session.status', properties: { sessionID: 'main', status: { type: 'busy' } } } });
    await hooks['permission.ask']({ sessionID: 'main', title: 'Run rm -rf build' }, { status: 'ask' });
    await hooks.event({ event: { type: 'session.idle', properties: { sessionID: 'main' } } });
    await hooks.dispose();
    expect(await reports()).toEqual([
      'hook opencode session-start {"session_id":"main"}',
      'hook opencode prompt-submit {"session_id":"main"}',
      'hook opencode permission-request {"session_id":"main","message":"OpenCode needs your permission: Run rm -rf build"}',
      'hook opencode stop {"session_id":"main"}',
      'hook opencode session-end {"session_id":"main"}',
    ]);
  });

  it('OpenCode 1 outside a pane reports nothing, and the comment side still works', async () => {
    const plugin = await load((await install()).file);
    setEnv({});
    const client = { session: { list: async () => ({ data: [] }), status: async () => ({ data: {} }), get: async () => ({ data: {} }) } };
    const hooks = await plugin.server({ client, directory: dir });
    await hooks.event({ event: { type: 'session.status', properties: { sessionID: 'main', status: { type: 'busy' } } } });
    await hooks['permission.ask']({ sessionID: 'main' }, {});
    await hooks.dispose();
    expect(typeof hooks.event).toBe('function');
    expect(await reports()).toEqual([]);
  });

  it('OpenCode 2: reports from the event stream, and stays quiet in the shared background service', async () => {
    const plugin = await load((await install()).file);
    setEnv(PANE);
    const events = [
      { type: 'session.created', data: { sessionID: 'kid', parentID: 'main' } },
      { type: 'session.status', data: { sessionID: 'kid', status: { type: 'busy' } } },
      { type: 'session.status', data: { sessionID: 'main', status: { type: 'busy' } } },
      { type: 'permission.asked', data: { sessionID: 'main' } },
      { type: 'permission.replied', data: { sessionID: 'main' } },
      { type: 'session.status', data: { sessionID: 'main', status: { type: 'idle' } } },
    ];
    const ctx = (list: object[]) => ({
      location: { directory: dir },
      event: { subscribe: async function* () { yield* list; } },
      session: { get: async () => undefined, list: async () => ({ data: [] }), prompt: async () => {}, hook: async () => ({ dispose: async () => {} }) },
    });
    const cleanup = await plugin.setup(ctx(events));
    await settle(5);
    await cleanup();
    expect(await reports()).toEqual([
      'hook opencode session-start {"session_id":"main"}',
      'hook opencode prompt-submit {"session_id":"main"}',
      'hook opencode permission-request {"session_id":"main","message":"OpenCode needs your permission"}',
      'hook opencode prompt-submit {"session_id":"main"}',
      'hook opencode stop {"session_id":"main"}',
      'hook opencode session-end {"session_id":"main"}',
    ]);
    await rm(log, { force: true });
    process.argv.push('--service');
    try {
      const done = await plugin.setup(ctx(events));
      await new Promise((r) => setTimeout(r, 300));
      await done();
    } finally {
      process.argv.pop();
    }
    expect(await reports()).toEqual([]);
  });

  it('OpenCode 2: a silent event stream still reports turns, by asking the session', async () => {
    const plugin = await load((await install()).file);
    setEnv(PANE);
    // The session as OpenCode keeps it: busy while time.busy is newer than time.idle.
    const time: { busy?: number; idle?: number; updated: number } = { updated: 1 };
    const ctx = {
      location: { directory: dir },
      // Subscribes and never yields, like the live 2.3.2 server did.
      event: { subscribe: async function* ({ signal }: { signal: AbortSignal }) { await new Promise((r) => signal.addEventListener('abort', r)); } },
      session: {
        get: async () => ({ id: 'main', time: { ...time } }),
        list: async () => ({ data: [{ id: 'main', time: { ...time } }, { id: 'kid', parentID: 'main', time: { updated: 9 } }] }),
        prompt: async () => {},
        hook: async () => ({ dispose: async () => {} }),
      },
    };
    const cleanup = await plugin.setup(ctx);
    // Idle when found: the session has started, and no turn is told.
    await settle(1);
    await new Promise((r) => setTimeout(r, 1200));
    expect(await reports()).toEqual(['hook opencode session-start {"session_id":"main"}']);
    time.busy = 10;
    await settle(2);
    time.idle = 11;
    await settle(3);
    await cleanup();
    expect(await reports()).toEqual([
      'hook opencode session-start {"session_id":"main"}',
      'hook opencode prompt-submit {"session_id":"main"}',
      'hook opencode stop {"session_id":"main"}',
      'hook opencode session-end {"session_id":"main"}',
    ]);
  }, 15_000);
});
