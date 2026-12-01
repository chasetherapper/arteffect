import { describe, expect, it } from 'vitest';
import { paneOf, readPanes } from '../src/workbench.js';

describe('workbench panes (D41)', () => {
  it('keeps well-formed panes and drops the rest', () => {
    expect(readPanes(null)).toBeUndefined();
    expect(readPanes({ panes: {} })).toBeUndefined();
    expect(readPanes({ panes: [{ pane: 1, title: 'fish', pids: [1, 0, 42, -3, 'x', 2.5, 43] }, { pane: -1 }, { pane: 'x' }, null, { pane: 2 }] })).toEqual([
      { pane: 1, title: 'fish', pids: [42, 43] },
      { pane: 2, title: '', pids: [] },
    ]);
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
