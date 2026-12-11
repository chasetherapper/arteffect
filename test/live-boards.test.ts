import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { Workspace } from '../src/workspace.js';
import { parseCanvas } from '../src/manifest.js';
import { detectApp, findPrompt, isRoute, liveBoards, newLiveBoard, routeName, routesOf, saveLivePath, wordsName } from '../src/live-boards.js';
import { REPLAY_STEPS_JS } from '../src/live-steps.js';
import { tempHome, tempRepo } from './helpers.js';

const put = async (root: string, path: string, text = '') => {
  await mkdir(join(root, path, '..'), { recursive: true });
  await writeFile(join(root, path), text);
};

describe('live boards without an agent', () => {
  let home: Awaited<ReturnType<typeof tempHome>>;
  let repo: Awaited<ReturnType<typeof tempRepo>>;
  let ws: Workspace;
  beforeEach(async () => {
    home = await tempHome();
    repo = await tempRepo();
    ws = await Workspace.open({ repoPath: repo.dir });
  });
  afterEach(async () => {
    await home.cleanup();
    await repo.cleanup();
  });

  it('finds the dev server from package.json, its lockfile and its port', async () => {
    expect(await detectApp(repo.dir)).toBeNull();
    await put(repo.dir, 'package.json', JSON.stringify({ scripts: { dev: 'vite' }, devDependencies: { vite: '^6' } }));
    expect(await detectApp(repo.dir)).toMatchObject({ url: 'http://localhost:5173', start: 'npm run dev' });
    await put(repo.dir, 'vite.config.ts', 'export default { server: { port: 5199 } }');
    await put(repo.dir, 'pnpm-lock.yaml');
    expect(await detectApp(repo.dir)).toMatchObject({ url: 'http://localhost:5199', start: 'pnpm dev' });
    await put(repo.dir, 'package.json', JSON.stringify({ scripts: { start: 'next start -p 4001' }, dependencies: { next: '15' } }));
    expect(await detectApp(repo.dir)).toMatchObject({ url: 'http://localhost:4001', start: 'pnpm start' });
  });

  it('lists routes from the router\'s files, leaving out dynamic and private ones', async () => {
    for (const f of ['app/page.tsx', 'app/settings/billing/page.tsx', 'app/(marketing)/pricing/page.tsx', 'app/users/[id]/page.tsx', 'app/api/x/route.ts', 'app/_lib/page.tsx', 'src/pages/about.astro', 'src/pages/index.astro', 'src/pages/_draft.astro']) await put(repo.dir, f);
    expect(await routesOf(repo.dir)).toEqual(['/', '/about', '/pricing', '/settings/billing']);
  });

  it('makes a board of a route at Desktop only, and opens the same board again', async () => {
    await put(repo.dir, 'package.json', JSON.stringify({ scripts: { dev: 'vite' }, devDependencies: { vite: '^6' } }));
    const store = ws.repo!;
    const a = await newLiveBoard(store, repo.dir, { at: '/settings/billing' });
    expect(a).toMatchObject({ reused: false, find: false, app: { url: 'http://localhost:5173', start: 'npm run dev' } });
    const snap = await store.read(a.id);
    expect(snap.manifest.name).toBe('Settings › Billing');
    const canvas = parseCanvas(snap.files['canvas.json'] as string, snap.files);
    expect(canvas.pages[0].artboards.map((b) => [b.id, b.path, b.width])).toEqual([['desktop', '/settings/billing', 1440]]);
    const again = await newLiveBoard(store, repo.dir, { at: '/settings/billing', sizes: ['narrow'] });
    expect(again).toMatchObject({ id: a.id, reused: true });
    expect(await liveBoards(store)).toHaveLength(1);
    // A second route takes the app of the first board, even with no package.json.
    await put(repo.dir, 'package.json', '{}');
    const b = await newLiveBoard(store, repo.dir, { at: '/', sizes: ['desktop', 'narrow'] });
    const bc = parseCanvas((await store.read(b.id)).files['canvas.json'] as string, {});
    expect(bc.app?.url).toBe('http://localhost:5173');
    expect(bc.pages[0].artboards.map((x) => [x.id, x.x])).toEqual([['desktop', 0], ['narrow', 1520]]);
  });

  it('makes a board of a page in words at "/", then saves its route and clicks', async () => {
    const store = ws.repo!;
    await expect(newLiveBoard(store, repo.dir, { at: 'the invoice dialog' })).rejects.toThrow('No dev server');
    const r = await newLiveBoard(store, repo.dir, { at: 'the new invoice dialog', app: { url: 'http://localhost:3000' } });
    expect(r).toMatchObject({ find: true, reused: false });
    expect((await store.read(r.id)).manifest.name).toBe('New invoice dialog');
    expect(findPrompt(r.id, 'the new invoice dialog', 'npx arteffect')).toContain(`npx arteffect live save ${r.id} --path`);

    const saved = await saveLivePath(store, r.id, { path: '/invoices', steps: [{ click: 'New invoice' }, { click: ' ' }] });
    expect(saved.boards).toEqual(['desktop']);
    const c = parseCanvas(saved.snap.files['canvas.json'] as string, {});
    expect(c.pages[0].artboards[0]).toMatchObject({ path: '/invoices', steps: [{ click: 'New invoice' }] });
    // A board with steps isn't reused for the bare route.
    expect((await newLiveBoard(store, repo.dir, { at: '/invoices' })).reused).toBe(false);
    // Saving with no steps clears them.
    const plain = await saveLivePath(store, r.id, { path: '/invoices' });
    expect(parseCanvas(plain.snap.files['canvas.json'] as string, {}).pages[0].artboards[0].steps).toBeUndefined();
    await expect(saveLivePath(store, r.id, { path: 'invoices' })).rejects.toThrow('starts with "/"');
    await expect(saveLivePath(store, r.id, { path: '/x', board: 'nope' })).rejects.toThrow('no live artboard "nope"');
  });

  it('refuses steps on a board that isn\'t live', () => {
    const page = (b: object) => JSON.stringify({ app: { url: 'http://localhost:3000' }, pages: [{ id: 'p', name: 'P', artboards: [{ id: 'a', name: 'A', x: 0, y: 0, width: 100, height: 100, ...b }] }] });
    expect(() => parseCanvas(page({ file: 'a.html', steps: [{ click: 'Go' }] }), { 'a.html': '' })).toThrow('steps are for live boards');
    expect(() => parseCanvas(page({ path: '/', steps: [{ click: '' }] }), {})).toThrow();
    expect(parseCanvas(page({ path: '/', steps: [{ click: 'Go' }] }), {}).pages[0].artboards[0].steps).toEqual([{ click: 'Go' }]);
  });

  it('names boards and tells routes from words', () => {
    expect(isRoute('/settings')).toBe(true);
    expect(isRoute('settings page')).toBe(false);
    expect(isRoute('/ the settings')).toBe(false);
    expect(routeName('/')).toBe('Home');
    expect(routeName('/user-settings/billing?tab=1')).toBe('User settings › Billing');
    expect(wordsName('the billing page, with the plan dialog open.')).toBe('Billing page, with the plan dialog');
  });

  it('ships the replay as a function the browser can run', () => {
    expect(() => new Function(`return (${REPLAY_STEPS_JS})`)()).not.toThrow();
  });
});
