import { describe, expect, it } from 'vitest';
import { LAST_PAGE_JS, notePage, pickPage } from '../src/viewer/last-page.js';
import { APP_HTML } from '../src/viewer/app.js';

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

  it('ships the same helpers in the page script, wired into the board', () => {
    const script = APP_HTML.slice(APP_HTML.lastIndexOf('<script>') + 8, APP_HTML.lastIndexOf('</script>'));
    expect(script).toContain(LAST_PAGE_JS);
    const scope = new Function(LAST_PAGE_JS + '\nreturn { pickPage, notePage };')() as { pickPage: typeof pickPage; notePage: typeof notePage };
    expect(scope.pickPage(pages('p1', 'p2'), 'p2')).toBe('p2');
    expect(scope.notePage({}, 'a', 'p1')).toEqual({ a: 'p1' });
    expect(script).toContain('rememberPage(page.id)');
    expect(() => new Function(script)).not.toThrow();
  });
});
