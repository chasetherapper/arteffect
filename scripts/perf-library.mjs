#!/usr/bin/env node
/**
 * After npm run build: node scripts/perf-library.mjs [--exhibits 50] [--runs 7] [--baseline path/to/old/dist] [--viewer]
 * Time repeated library and inbox reads on the same throwaway workspace. With a baseline
 * build, also check every result against it. Fixture creation and workspace setup are untimed.
 */
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';

const { values } = parseArgs({ options: {
  exhibits: { type: 'string', default: '50' },
  runs: { type: 'string', default: '7' },
  baseline: { type: 'string' },
  viewer: { type: 'boolean' },
} });
const count = Number(values.exhibits);
const runs = Number(values.runs);
assert([count, runs].every((n) => Number.isSafeInteger(n) && n > 0), 'Use positive integers');

const viewers = [];
async function openBuild(dir, repoPath) {
  const { Workspace } = await import(new URL('workspace.js', dir));
  const { addComment, listFeedback } = await import(new URL('comments.js', dir));
  const ws = await Workspace.open({ repoPath });
  let viewer;
  if (values.viewer) {
    const { startViewer } = await import(new URL('viewer/server.js', dir));
    viewer = await startViewer(ws, { port: 0, live: false });
    viewers.push(viewer);
  }
  return {
    ws, addComment,
    library: () => ws.list(),
    inbox: () => listFeedback(ws, { status: 'all' }),
    single: () => listFeedback(ws, { id: 'page-0' }),
    async http() {
      const res = await fetch(viewer.url + '/api/exhibits');
      assert.equal(res.status, 200);
      return (await res.json()).exhibits;
    },
  };
}

const dir = await mkdtemp(join(tmpdir(), 'arteffect-library-'));
try {
  process.env.ARTEFFECT_HOME = join(dir, 'home');
  process.env.ARTEFFECT_CONFIG = join(dir, 'config.json');
  process.env.ARTEFFECT_COMMENTS_ON_BRANCH = '0';
  const repo = join(dir, 'repo');
  execFileSync('git', ['init', '-q', repo]);
  const current = await openBuild(new URL('../dist/', import.meta.url), repo);
  for (let i = 0; i < count; i++) {
    const id = `page-${i}`;
    await current.ws.create({ id, name: `Draft ${i}`, files: { 'index.md': `# Page ${i}` } });
    if (i % 5 === 0) await current.addComment(current.ws, id, { author: { kind: 'person', name: 'Sam' }, body: 'Please review' });
  }
  const baseline = values.baseline && await openBuild(pathToFileURL(resolve(values.baseline) + '/'), repo);
  const median = (times) => {
    times.sort((a, b) => a - b);
    return (times[Math.floor((runs - 1) / 2)] + times[Math.floor(runs / 2)]) / 2;
  };
  const sizes = { library: count, inbox: Math.ceil(count / 5), single: 1 };
  if (values.viewer) sizes.http = count;
  const results = {};
  for (const [task, size] of Object.entries(sizes)) {
    const expected = await (baseline || current)[task]();
    assert.equal(expected.length, size);
    assert.deepEqual(await current[task](), expected);
    const before = [], after = [];
    for (let i = 0; i < runs; i++) {
      for (const app of baseline ? [baseline, current] : [current]) {
        const start = performance.now();
        const result = await app[task]();
        (app === current ? after : before).push(performance.now() - start);
        assert.deepEqual(result, expected);
      }
    }
    const ms = median(after);
    results[task] = { medianMs: +ms.toFixed(2) };
    if (baseline) {
      const old = median(before);
      results[task].baselineMs = +old.toFixed(2);
      results[task].speedup = +(old / ms).toFixed(1);
    }
  }
  console.log(JSON.stringify({ exhibits: count, runs, results }, null, 2));
} finally {
  await Promise.all(viewers.map((v) => v.close()));
  await rm(dir, { recursive: true, force: true });
}
