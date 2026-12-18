#!/usr/bin/env node
/**
 * After npm run build: node scripts/perf-inbox.mjs [dist dir] [iterations]
 * What one idle comment check costs: the MCP server's comment push and a waiting hook each
 * run one every couple of seconds for as long as an agent is open. Uses a throwaway home
 * store (19 exhibits) and repo (37), a third of them with comments, none of them new.
 * Pass another build's dist folder (inside this repo, so it finds node_modules) to compare.
 */
import { execFileSync } from 'node:child_process';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
const dist = pathToFileURL(resolve(process.argv[2] ?? new URL('../dist', import.meta.url).pathname) + '/');
const n = Number(process.argv[3] ?? 100);
const dir = await mkdtemp(join(tmpdir(), 'af-inbox-'));
process.env.ARTEFFECT_HOME = join(dir, 'home');
process.env.ARTEFFECT_CONFIG = join(dir, 'config.json');
process.env.ARTEFFECT_COMMENTS_ON_BRANCH = '0';
const repo = join(dir, 'repo');
execFileSync('git', ['init', '-q', repo]);
const { Workspace } = await import(new URL('workspace.js', dist));
const { addComment, agentInbox } = await import(new URL('comments.js', dist));
const { claimFeedback } = await import(new URL('delivery.js', dist));
const ws = await Workspace.open({ repoPath: repo });
for (let i = 0; i < 56; i++) {
  const id = `page-${i}`;
  await ws.create({ id, name: `Draft ${i}`, files: { 'index.md': `# Page ${i}` }, store: i < 19 ? 'home' : 'repo' });
  if (i % 3 === 0) for (let k = 0; k < 4; k++) await addComment(ws, id, { author: { kind: 'person', name: 'Sam' }, body: 'Please review this part of the page, it reads a bit off '.repeat(3) });
}
await claimFeedback(ws, { agent: 'claude-code', session: 's1' });
// A ref that changed in the last couple of seconds is always re-read; time the settled state.
await new Promise((r) => setTimeout(r, 3000));
for (const [name, fn] of [['agentInbox', () => agentInbox(ws)], ['claimFeedback', () => claimFeedback(ws, { agent: 'claude-code', session: 's1' })]]) {
  const r0 = process.resourceUsage(), t0 = performance.now();
  for (let i = 0; i < n; i++) await fn();
  const r1 = process.resourceUsage(), wall = (performance.now() - t0) / n;
  console.log(name, 'wall/call', wall.toFixed(2) + 'ms', 'node cpu/call', ((r1.userCPUTime + r1.systemCPUTime - r0.userCPUTime - r0.systemCPUTime) / 1000 / n).toFixed(2) + 'ms');
}
await rm(dir, { recursive: true, force: true });
