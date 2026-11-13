import { writeFileSync, mkdirSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { announce, livePresence, presenceDir, Workspace } from '../src/index.js';
import { startViewer } from '../src/viewer/server.js';
import { tempHome } from './helpers.js';

describe('presence', () => {
  it('announces this process and stops cleanly', async () => {
    const home = await tempHome();
    let agent: string | undefined;
    const p = announce(home.dir, { agent: () => agent });
    expect(livePresence(home.dir)).toHaveLength(1);
    expect(livePresence(home.dir)[0].agent).toBeUndefined();
    agent = 'claude-code';
    p.beat();
    expect(livePresence(home.dir)[0]).toMatchObject({ pid: process.pid, agent: 'claude-code' });
    p.stop();
    expect(livePresence(home.dir)).toEqual([]);
    await home.cleanup();
  });

  it('drops stale and dead entries', async () => {
    const home = await tempHome();
    const dir = presenceDir(home.dir);
    mkdirSync(dir, { recursive: true });
    const old = new Date(Date.now() - 120_000).toISOString();
    writeFileSync(join(dir, 'stale.json'), JSON.stringify({ pid: process.pid, startedAt: old, seenAt: old }));
    const now = new Date().toISOString();
    writeFileSync(join(dir, 'dead.json'), JSON.stringify({ pid: 2 ** 22 + 12345, startedAt: now, seenAt: now }));
    writeFileSync(join(dir, 'junk.json'), '{');
    expect(livePresence(home.dir)).toEqual([]);
    expect(existsSync(join(dir, 'stale.json'))).toBe(false);
    expect(existsSync(join(dir, 'dead.json'))).toBe(false);
    await home.cleanup();
  });

  it('is served by the viewer', async () => {
    const home = await tempHome();
    const ws = await Workspace.open();
    const viewer = await startViewer(ws, { port: 0 });
    try {
      expect((await (await fetch(`${viewer.url}/api/presence`)).json()).agents).toEqual([]);
      const p = announce(home.dir, { agent: () => 'claude-code' });
      const { agents } = await (await fetch(`${viewer.url}/api/presence`)).json();
      expect(agents).toEqual([expect.objectContaining({ agent: 'claude-code' })]);
      p.stop();
    } finally {
      await viewer.close();
      await home.cleanup();
    }
  });
});
