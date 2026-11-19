import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { Workspace } from '../src/workspace.js';
import { startViewer, type Viewer } from '../src/viewer/server.js';
import { requestRefresh } from '../src/comments.js';
import { claimFeedback } from '../src/delivery.js';
import { formatThread } from '../src/mcp.js';
import { tempHome, tempRepo } from './helpers.js';

const PAGE = '<script>fetch("data/issues.json")</script>';
const SOURCE = { file: 'data/issues.json', server: 'linear', tool: 'list_issues', arguments: { limit: 250 }, instructions: 'Count open issues by state.' };
const person = { kind: 'person' as const, name: 'Sam' };

describe('live data', () => {
  let home: Awaited<ReturnType<typeof tempHome>>;
  let ws: Workspace;
  let viewer: Viewer;
  beforeEach(async () => {
    home = await tempHome();
    ws = await Workspace.open();
    viewer = await startViewer(ws, { port: 0 });
  });
  afterEach(async () => {
    await viewer.close();
    await home.cleanup();
  });

  const dashboard = () =>
    ws.create({ name: 'Issues', files: { 'index.html': PAGE, 'data/issues.json': '{"total":1}' }, dataSources: [SOURCE] });
  const post = (path: string, body: unknown) =>
    fetch(`${viewer.url}${path}`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-arteffect': '1' }, body: JSON.stringify(body) });

  it('checks that each data source points at a file in the exhibit', async () => {
    await expect(ws.create({ name: 'Bad', files: { 'index.html': PAGE }, dataSources: [SOURCE] })).rejects.toThrow(/missing file "data\/issues.json"/);
    await expect(
      ws.create({ name: 'Twice', files: { 'index.html': PAGE, 'data/issues.json': '{}' }, dataSources: [SOURCE, SOURCE] }),
    ).rejects.toThrow(/Two data sources/);
    const a = await dashboard();
    expect(a.manifest.dataSources).toEqual([SOURCE]);
  });

  it('shows when the data was last saved, and a refresh is a normal new version', async () => {
    const a = await dashboard();
    const id = a.manifest.id;
    const first = await (await fetch(`${viewer.url}/api/exhibits/${id}`)).json();
    expect(first.liveData.sources).toEqual([expect.objectContaining({ file: 'data/issues.json', server: 'linear', tool: 'list_issues', version: a.version })]);
    expect(first.liveData.updatedAt).toBe(first.history[0].date);

    // Changing only the page leaves the data's time alone.
    const page = await ws.storeFor(id).patch(id, { writes: [{ path: 'index.html', content: PAGE + '<h1>Issues</h1>' }] });
    let detail = await (await fetch(`${viewer.url}/api/exhibits/${id}`)).json();
    expect(detail.liveData.sources[0].version).toBe(a.version);

    // The agent refreshes: writes the file and saves it.
    const fresh = await ws.storeFor(id).patch(id, { writes: [{ path: 'data/issues.json', content: '{"total":7}' }], provenance: { agent: 'claude-code' } });
    detail = await (await fetch(`${viewer.url}/api/exhibits/${id}`)).json();
    expect(detail.liveData.sources[0]).toMatchObject({ version: fresh.version, agent: 'claude-code' });
    expect(detail.history.map((h: { version: string }) => h.version)).toEqual([fresh.version, page.version, a.version]);
    const served = await (await fetch(`${viewer.contentOrigin}/a/${id}/latest/data/issues.json`)).text();
    expect(served).toBe('{"total":7}');
  });

  it('sends the Refresh button to the agent as feedback, once', async () => {
    const a = await dashboard();
    const id = a.manifest.id;
    const r = await post(`/api/exhibits/${id}/refresh`, {});
    expect(r.status).toBe(200);
    const out = await r.json();
    expect(out.existing).toBe(false);
    expect(out.thread.anchor).toEqual({ refresh: { files: ['data/issues.json'] } });
    expect(out.thread.messages[0].body).toContain('"list_issues" tool on the "linear" MCP server with arguments {"limit":250}');

    // Pressing it again while the request is open doesn't pile up requests.
    const again = await (await post(`/api/exhibits/${id}/refresh`, {})).json();
    expect(again).toMatchObject({ existing: true, thread: { id: out.thread.id } });

    const handed = await claimFeedback(ws, { agent: 'claude-code' });
    expect(handed.threads.map((t) => t.id)).toEqual([out.thread.id]);
    expect(formatThread(handed.threads[0])).toContain('data refresh request');
    expect(formatThread(handed.threads[0])).toContain('data/issues.json');
  });

  it('dates data files in a repo store too', async () => {
    const repo = await tempRepo();
    try {
      const rws = await Workspace.open({ repoPath: repo.dir });
      const a = await rws.create({ name: 'Issues', files: { 'index.html': PAGE, 'data/issues.json': '{}' }, dataSources: [SOURCE] });
      expect(a.store).toBe('repo');
      const store = rws.storeFor(a.manifest.id);
      const next = await store.patch(a.manifest.id, { writes: [{ path: 'data/issues.json', content: '{"total":2}' }] });
      expect((await store.fileUpdates(a.manifest.id, ['data/issues.json']))['data/issues.json'].version).toBe(next.version);
    } finally {
      await repo.cleanup();
    }
  });

  it('leaves exhibits without data sources as they were', async () => {
    const a = await ws.create({ name: 'Plain', files: { 'index.html': '<h1>Hi</h1>' } });
    const detail = await (await fetch(`${viewer.url}/api/exhibits/${a.manifest.id}`)).json();
    expect(detail.liveData).toBeUndefined();
    expect(detail.manifest.dataSources).toBeUndefined();
    const r = await post(`/api/exhibits/${a.manifest.id}/refresh`, {});
    expect(r.status).toBe(400);
    await expect(requestRefresh(ws, a.manifest.id, person)).rejects.toThrow(/no data sources/);
    expect(await ws.storeFor(a.manifest.id).comments(a.manifest.id)).toEqual([]);
  });
});
