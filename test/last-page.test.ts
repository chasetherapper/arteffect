import { describe, expect, it } from 'vitest';
import { notePage, pickPage } from '../src/viewer/last-page.js';
import { findBrowser, screenshotLive, type StepsResult } from '../src/export.js';
import { Workspace } from '../src/workspace.js';
import { startViewer } from '../src/viewer/server.js';
import { tempHome } from './helpers.js';

const pages = (...ids: string[]) => ids.map((id) => ({ id }));

describe('last page per exhibit', () => {
  it('reopens the saved page when it still exists', () => {
    expect(pickPage(pages('p1', 'p2', 'p3'), 'p3')).toBe('p3');
  });

  it('falls back to the first page when the saved page is gone or never saved', () => {
    expect(pickPage(pages('p1', 'p2'), 'deleted')).toBe('p1');
    expect(pickPage(pages('p1', 'p2'), undefined)).toBe('p1');
    expect(pickPage(pages('p1', 'p2'), null)).toBe('p1');
    expect(pickPage(pages('p1', 'p2'), 3)).toBe('p1');
    expect(pickPage([], 'p1')).toBeNull();
  });

  it('notes a page per exhibit without touching its input', () => {
    const before = { a: 'p1' };
    const after = notePage(before, 'b', 'p3');
    expect(after).toEqual({ a: 'p1', b: 'p3' });
    expect(before).toEqual({ a: 'p1' });
    expect(notePage(after, 'a', 'p2')).toEqual({ b: 'p3', a: 'p2' });
  });

  it('treats a malformed saved value as empty', () => {
    expect(notePage('junk', 'a', 'p1')).toEqual({ a: 'p1' });
    expect(notePage(['x'], 'a', 'p1')).toEqual({ a: 'p1' });
    expect(notePage({ b: 7, c: 'p2' }, 'a', 'p1')).toEqual({ c: 'p2', a: 'p1' });
  });

  it('drops the least recently noted exhibits past the cap', () => {
    let saved: Record<string, string> = {};
    for (const id of ['a', 'b', 'c']) saved = notePage(saved, id, 'p');
    saved = notePage(saved, 'a', 'q');
    expect(Object.keys(notePage(saved, 'd', 'p', 3))).toEqual(['c', 'a', 'd']);
  });

  it.skipIf(!findBrowser())('restores the selected page after visiting another board', async (ctx) => {
    const home = await tempHome();
    ctx.onTestFinished(() => home.cleanup());
    const ws = await Workspace.open();
    const board = (id: string, ids: string[]) => {
      const pages = ids.map((page) => ({
        id: page, name: page,
        artboards: [{ id: page, name: page, file: 'a.html', x: 0, y: 0, width: 400, height: 300 }],
      }));
      return ws.create({ id, name: id, type: 'canvas', files: { 'canvas.json': JSON.stringify({ pages }), 'a.html': '<p>Board</p>' } });
    };
    await board('one', ['first', 'second']);
    await board('two', ['other']);
    const viewer = await startViewer(ws, { port: 0 });
    ctx.onTestFinished(() => viewer.close());
    const clicks = [
      '[data-menu="pages"]', '[data-page="second"]', '[data-board="second"]',
      '#list a[data-id="two"]', '[data-board="other"]',
      '#list a[data-id="one"]', '[data-board="second"]',
    ];
    let result: StepsResult | undefined;
    await screenshotLive(viewer.url + '/?view=classic#/one', {
      width: 1280, height: 800, wait: 0, deadline: 25_000,
      steps: clicks.map((click) => ({ click })), onSteps: (r) => { result = r; },
    });
    expect(result).toEqual({ ok: true });
  }, 30_000);
});
