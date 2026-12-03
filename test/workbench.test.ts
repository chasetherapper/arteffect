import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { inPaneTest, paneOf, publicPanes, readPanes, savedPanes, savePanes } from '../src/workbench.js';
import { tempHome } from './helpers.js';

describe('workbench panes (D41)', () => {
  it('keeps well-formed panes and drops the rest', () => {
    expect(readPanes(null)).toBeUndefined();
    expect(readPanes({ panes: {} })).toBeUndefined();
    expect(readPanes({ panes: [{ pane: 1, title: 'fish', pids: [1, 0, 42, -3, 'x', 2.5, 43] }, { pane: -1 }, { pane: 'x' }, null, { pane: 2 }] })).toEqual([
      { pane: 1, title: 'fish', pids: [42, 43] },
      { pane: 2, title: '', pids: [] },
    ]);
  });

  it('keeps an agent\'s name and state, and leaves the processes out of what pages see (D47)', () => {
    const panes = readPanes({ panes: [{ pane: 1, title: 'c', pids: [42], agent: 'Codex', status: { state: 'done', since: 5, unseen: true, message: '' } }, { pane: 2, agent: 7, status: { state: 'gone' } }] })!;
    expect(panes).toEqual([
      { pane: 1, title: 'c', pids: [42], agent: 'Codex', status: { state: 'done', since: 5, unseen: true } },
      { pane: 2, title: '', pids: [] },
    ]);
    expect(publicPanes(panes)).toEqual([{ pane: 1, title: 'c', agent: 'Codex', status: { state: 'done', since: 5, unseen: true } }, { pane: 2, title: '' }]);
  });

  it('finds the pane by the agent or any of its MCP servers and hooks', () => {
    const panes = [
      { pane: 1, title: 'a', pids: [10, 11] },
      { pane: 2, title: 'b', pids: [20, 21, 22] },
    ];
    expect(paneOf(panes, [undefined, 22])?.pane).toBe(2);
    expect(paneOf(panes, [10])?.pane).toBe(1);
    expect(paneOf(panes, [99, undefined])).toBeUndefined();
    expect(paneOf(panes, [])).toBeUndefined();
    expect(paneOf([], [10])).toBeUndefined();
  });
});

describe('the saved report (D43)', () => {
  let home: Awaited<ReturnType<typeof tempHome>>;
  beforeEach(async () => (home = await tempHome()));
  afterEach(async () => home.cleanup());

  it('is read back while the server that saved it runs, and removed by it', () => {
    expect(savedPanes()).toEqual([]);
    savePanes([{ pane: 1, title: 'a', pids: [10] }]);
    expect(savedPanes()).toEqual([{ pane: 1, title: 'a', pids: [10] }]);
    savePanes([]);
    expect(savedPanes()).toEqual([]);
    // From a server that has exited: no workbench.
    writeFileSync(join(home.dir, 'workbench.json'), JSON.stringify({ pid: 2 ** 22 + 7, panes: [{ pane: 1, title: 'a', pids: [10] }] }));
    expect(savedPanes()).toEqual([]);
  });

  it('counts a process under a pane process as in it', () => {
    const table = new Map([
      [10, { pid: 10, ppid: 1, tty: 'pts/1', args: 'claude' }],
      [11, { pid: 11, ppid: 10, tty: '?', args: 'arteffect mcp' }],
      [12, { pid: 12, ppid: 1, tty: 'pts/2', args: 'codex' }],
    ]);
    const inPane = inPaneTest([{ pane: 1, title: 'claude', pids: [10] }], table);
    expect([inPane(11), inPane(10), inPane(12), inPane(undefined)]).toEqual([true, true, false, false]);
    expect(inPaneTest([], table)(10)).toBe(false);
  });
});
