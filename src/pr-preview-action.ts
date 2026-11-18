#!/usr/bin/env node
import { readFile, mkdir, writeFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { gitIn } from './git.js';
import { changedExhibits, commentBody, previewFiles, pushPreviewFiles, renderChanges, upsertComment } from './pr-preview.js';

/**
 * Entry point for the PR preview GitHub Action (action.yml). On a pull_request event it
 * draws each changed exhibit before and after, pushes the images to a preview branch and
 * posts or updates one comment on the PR.
 *
 * Locally, `node dist/pr-preview-action.js --base main --head HEAD --out previews/` writes
 * the images and the comment as Markdown instead, without touching GitHub.
 */

function log(msg: string) {
  process.stdout.write(msg + '\n');
}

async function main() {
  const { values } = parseArgs({
    options: {
      base: { type: 'string' },
      head: { type: 'string' },
      out: { type: 'string' },
      repo: { type: 'string' },
      width: { type: 'string' },
      height: { type: 'string' },
    },
  });
  const repo = resolve(values.repo ?? process.env.GITHUB_WORKSPACE ?? '.');
  const width = Number(values.width ?? process.env.INPUT_WIDTH ?? 1280) || 1280;
  const height = Number(values.height ?? process.env.INPUT_HEIGHT ?? 800) || 800;
  const browser = process.env.INPUT_BROWSER || undefined;

  if (values.out) {
    // Local mode.
    const base = values.base ?? 'main', head = values.head ?? 'HEAD';
    const headSha = (await gitIn(repo, ['rev-parse', head])).trim();
    const changes = await changedExhibits(repo, await mergeBase(repo, base, head), head);
    const items = await renderChanges(changes, { width, height, browser });
    const out = resolve(values.out);
    const files = previewFiles(items, '.');
    for (const [path, png] of Object.entries(files)) {
      await mkdir(dirname(join(out, path)), { recursive: true });
      await writeFile(join(out, path), png);
    }
    await mkdir(out, { recursive: true });
    await writeFile(join(out, 'comment.md'), commentBody(items, { head: headSha, dir: '.', url: (p) => p }));
    log(`${items.length} changed exhibit(s); wrote ${Object.keys(files).length} image(s) and comment.md to ${out}`);
    return;
  }

  const eventPath = process.env.GITHUB_EVENT_PATH;
  if (!eventPath) throw new Error('Not running in GitHub Actions: pass --out <dir> (and --base, --head) to preview locally');
  const event = JSON.parse(await readFile(eventPath, 'utf8'));
  const pr = event.pull_request;
  if (!pr) {
    log('Not a pull_request event; nothing to preview.');
    return;
  }
  const token = process.env.INPUT_TOKEN || process.env.GITHUB_TOKEN;
  if (!token) throw new Error('No GitHub token: set the action\'s github-token input');
  const fullName: string = process.env.GITHUB_REPOSITORY ?? event.repository?.full_name;
  const branch = process.env.INPUT_PREVIEW_BRANCH || 'arteffect-previews';
  const server = process.env.GITHUB_SERVER_URL ?? 'https://github.com';
  const headSha: string = pr.head.sha, baseSha: string = pr.base.sha;

  // The checkout may be shallow; make sure both sides and their merge base are here.
  await gitIn(repo, ['fetch', '--quiet', '--no-tags', 'origin', baseSha, headSha]).catch(() => '');
  await gitIn(repo, ['fetch', '--quiet', '--no-tags', '--deepen=200', 'origin', baseSha, headSha]).catch(() => '');
  const changes = await changedExhibits(repo, await mergeBase(repo, baseSha, headSha), headSha);
  log(`${changes.length} changed exhibit(s) between ${baseSha.slice(0, 7)} and ${headSha.slice(0, 7)}`);
  const ctx = { repo: fullName, pr: Number(pr.number), token, api: process.env.GITHUB_API_URL };

  if (!changes.length) {
    const result = await upsertComment(ctx, commentBody([], { head: headSha, dir: '', url: (p) => p }), false);
    log(result === 'none' ? 'No exhibit changes; no comment posted.' : 'No exhibit changes any more; updated the earlier comment.');
    return;
  }
  if (pr.head.repo?.full_name && pr.head.repo.full_name !== fullName) {
    log(`::warning::This PR comes from a fork (${pr.head.repo.full_name}); its token can't push preview images or comment, so no preview is posted.`);
    return;
  }

  const items = await renderChanges(changes, { width, height, browser });
  for (const it of items) for (const side of [it.before, it.after]) if (side?.error) log(`::warning::exhibits/${it.folder}: ${side.error}`);
  const dir = `pr-${pr.number}/${headSha.slice(0, 12)}`;
  const files = previewFiles(items, dir);
  let commit = '';
  if (Object.keys(files).length) {
    commit = await pushPreviewFiles(repo, files, { branch, message: `Preview images for #${pr.number} at ${headSha.slice(0, 7)}` });
    log(`Pushed ${Object.keys(files).length} image(s) to ${branch} (${commit.slice(0, 7)})`);
  }
  const url = (p: string) => `${server}/${fullName}/blob/${commit}/${p.split('/').map(encodeURIComponent).join('/')}?raw=true`;
  const result = await upsertComment(ctx, commentBody(items, { head: headSha, dir, url }), true);
  log(`Preview comment ${result}.`);
}

async function mergeBase(repo: string, base: string, head: string): Promise<string> {
  return (await gitIn(repo, ['merge-base', base, head]).catch(() => base)).trim() || base;
}

main().catch((err) => {
  process.stdout.write(`::error::${err instanceof Error ? err.message : String(err)}\n`);
  process.exit(1);
});
