import { describe, expect, it } from 'vitest';
import { keepOrder, arrange, ORDER_JS, putBefore } from '../src/viewer/order.js';
import { LAST_PAGE_JS } from '../src/viewer/last-page.js';
import { APP_HTML } from '../src/viewer/app.js';

const ex = (...ids: string[]) => ids.map((id) => ({ id }));
const ids = (xs: { id: string }[]) => xs.map((x) => x.id);

describe('sidebar order', () => {
  it('keeps the incoming (most recent first) order with nothing saved', () => {
    expect(ids(arrange(ex('c', 'b', 'a'), undefined))).toEqual(['c', 'b', 'a']);
    expect(ids(arrange(ex('c', 'b', 'a'), []))).toEqual(['c', 'b', 'a']);
  });

  it('follows the saved order, skipping ids that no longer exist', () => {
    expect(ids(arrange(ex('c', 'b', 'a'), ['a', 'gone', 'c', 'b']))).toEqual(['a', 'c', 'b']);
  });

  it('puts exhibits the saved order has never seen first, newest first', () => {
    expect(ids(arrange(ex('new2', 'c', 'new1', 'b', 'a'), ['a', 'b', 'c']))).toEqual(['new2', 'new1', 'a', 'b', 'c']);
  });

  it('copes with duplicate saved ids and does not touch its input', () => {
    const items = ex('b', 'a');
    expect(ids(arrange(items, ['a', 'b', 'a']))).toEqual(['a', 'b']);
    expect(ids(items)).toEqual(['b', 'a']);
  });

  it('moves an id before another, or to the end', () => {
    expect(putBefore(['a', 'b', 'c'], 'c', 'a')).toEqual(['c', 'a', 'b']);
    expect(putBefore(['a', 'b', 'c'], 'a', null)).toEqual(['b', 'c', 'a']);
    expect(putBefore(['a', 'b', 'c'], 'a', 'c')).toEqual(['b', 'a', 'c']);
    expect(putBefore(['a', 'b'], 'x', 'b')).toEqual(['a', 'x', 'b']);
    expect(putBefore(['a', 'b'], 'x', 'missing')).toEqual(['a', 'b', 'x']);
  });

  it('ships the same helpers in the page script, and the script parses', () => {
    const script = APP_HTML.slice(APP_HTML.lastIndexOf('<script>') + 8, APP_HTML.lastIndexOf('</script>'));
    expect(script).toContain(ORDER_JS);
    expect(script).toContain(LAST_PAGE_JS);
    const scope = new Function(ORDER_JS + '\nreturn { arrange, putBefore };')() as { arrange: typeof arrange; putBefore: typeof putBefore };
    expect(ids(scope.arrange(ex('n', 'b', 'a'), ['a', 'b']))).toEqual(['n', 'a', 'b']);
    expect(scope.putBefore(['a', 'b'], 'b', 'a')).toEqual(['b', 'a']);
    expect(() => new Function(script)).not.toThrow();
  });
});

describe('project order', () => {
  it('never moves a project it has seen, and adds new ones at the bottom', () => {
    // First time: the order given.
    expect(keepOrder(undefined, ['/r/arteffect', '/r/channel13'])).toEqual(['/r/arteffect', '/r/channel13']);
    // Later the list would put channel13 first (a shell opened there): it stays where it was.
    expect(keepOrder(['/r/arteffect', '/r/channel13'], ['/r/channel13', '/r/arteffect'])).toEqual(['/r/arteffect', '/r/channel13']);
    expect(keepOrder(['/r/arteffect', '/r/channel13'], ['/r/new', '/r/channel13'])).toEqual(['/r/arteffect', '/r/channel13', '/r/new']);
    // A project nothing shows for right now keeps its place.
    expect(keepOrder(['/r/a', '/r/b', '/r/c'], ['/r/c', '/r/a'])).toEqual(['/r/a', '/r/b', '/r/c']);
    expect(keepOrder(['/r/a', '/r/a', ''], ['/r/a'])).toEqual(['/r/a']);
  });
});
