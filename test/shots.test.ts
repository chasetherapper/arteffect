import { describe, expect, it } from 'vitest';
import { mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { readShot, saveShot, shotsOf, withShots } from '../src/shots.js';

describe('live board pictures', () => {
  it('keeps before and after per message and adds them to threads', async () => {
    const home = await mkdtemp(join(tmpdir(), 'shots-'));
    await saveShot(home, 'ex-1', 't1', 'm1', 'before', Buffer.from('a'));
    await saveShot(home, 'ex-1', 't1', 'm2', 'after', Buffer.from('b'));
    const idx = await shotsOf(home, 'ex-1');
    expect(idx).toEqual({ t1: { m1: { before: 't1-m1-before.png' }, m2: { after: 't1-m2-after.png' } } });
    expect((await readShot(home, 'ex-1', 't1-m2-after.png'))?.toString()).toBe('b');
    expect(await readShot(home, 'ex-1', '../x.png')).toBeNull();
    const threads = withShots([{ id: 't1', messages: [{ id: 'm1' }, { id: 'm2' }, { id: 'm3' }] }, { id: 't2', messages: [{ id: 'x' }] }], idx, (n) => '/s/' + n);
    expect(threads[0].messages).toEqual([{ id: 'm1', shots: { before: '/s/t1-m1-before.png' } }, { id: 'm2', shots: { after: '/s/t1-m2-after.png' } }, { id: 'm3' }]);
    expect(threads[1]).toEqual({ id: 't2', messages: [{ id: 'x' }] });
  });

  it('refuses ids that could leave the folder', async () => {
    const home = await mkdtemp(join(tmpdir(), 'shots-'));
    await expect(saveShot(home, '../x', 't', 'm', 'before', Buffer.from(''))).rejects.toThrow();
    await expect(saveShot(home, 'ex', '../t', 'm', 'before', Buffer.from(''))).rejects.toThrow();
  });
});
