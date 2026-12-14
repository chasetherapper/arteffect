import { afterAll, afterEach, describe, expect, it, vi } from 'vitest';
import { caseSensitive, pathCandidates } from '../desktop/web/term/links.js';
import { ACTIONS, binding, boundKeys, parseChord, setKeys } from '../desktop/web/term/keys.js';

// keys.ts chooses its default shortcuts on import. Exercise Linux keys on any host.
vi.hoisted(() => vi.stubGlobal('navigator', { platform: 'Linux' }));
afterAll(() => { vi.unstubAllGlobals(); });

const words = (line: string) => pathCandidates(line).map((c) => c.text);

describe('paths in terminal output', () => {
  it('finds paths with a slash, from home, and file:line', () => {
    expect(words('error --> src/main.rs:12:5')).toEqual(['src/main.rs:12:5']);
    expect(words('see ~/notes.md or /etc/hosts.')).toEqual(['~/notes.md', '/etc/hosts']);
    expect(words('  main.rs:40: warning')).toEqual(['main.rs:40']);
    expect(words('open file:///tmp/a%20b')).toEqual(['file:///tmp/a%20b']);
    expect(words('("./x/y")')).toEqual(['./x/y']);
  });

  it('leaves web addresses, plain words, numbers and dates alone', () => {
    expect(words('https://example.com/a/b and http://x.y/z')).toEqual([]);
    expect(words('cargo build --release')).toEqual([]);
    expect(words('1/2 of 2026/12/01 at 10:30 / done')).toEqual([]);
  });

  it('gives each one its place on the line', () => {
    const [c] = pathCandidates('at src/a.ts:3');
    expect(c).toEqual({ text: 'src/a.ts:3', start: 3, end: 13 });
  });

  it('caps how many it checks', () => {
    expect(pathCandidates(Array.from({ length: 80 }, (_, i) => `a/${i}`).join(' ')).length).toBe(50);
  });

  it('searches case sensitively only for a query with a capital', () => {
    expect(caseSensitive('error')).toBe(false);
    expect(caseSensitive('Error')).toBe(true);
  });
});

describe('find keys', () => {
  const k = (code: string, mods: Partial<Record<'ctrlKey' | 'shiftKey' | 'altKey' | 'metaKey', boolean>> = {}) =>
    binding({ code, ctrlKey: false, shiftKey: false, altKey: false, metaKey: false, ...mods });
  it('are tty7s on Linux', () => {
    expect(k('KeyF', { ctrlKey: true, shiftKey: true })).toEqual({ do: 'find' });
    expect(k('F3')).toEqual({ do: 'findAgain', way: -1 });
    expect(k('F3', { shiftKey: true })).toEqual({ do: 'findAgain', way: 1 });
    expect(k('KeyF', { ctrlKey: true })).toBeNull(); // the shell's Ctrl+F
  });
  it('jump between prompts on Ctrl+Shift+arrows', () => {
    expect(k('ArrowUp', { ctrlKey: true, shiftKey: true })).toEqual({ do: 'prompt', way: -1 });
    expect(k('ArrowDown', { ctrlKey: true, shiftKey: true })).toEqual({ do: 'prompt', way: 1 });
    expect(k('ArrowUp', { ctrlKey: true })).toBeNull();
  });
});

describe('configurable keys', () => {
  afterEach(() => { setKeys(); });
  it('gives no two actions the same keys, on either platform (D48 added one)', () => {
    for (const k of ['keys', 'mac'] as const) {
      const seen = new Map<string, string>();
      for (const a of ACTIONS) for (const c of a[k].split(',').filter((x) => x.trim())) {
        const key = parseChord(c)!;
        expect(key, `${a.name}: ${c}`).not.toBeNull();
        expect(seen.get(key), `${a.name} and ${seen.get(key)} share ${c}`).toBeUndefined();
        seen.set(key, a.name);
      }
    }
  });

  it('parse key names into what a key press looks like', () => {
    expect(parseChord('Ctrl+Shift+T')).toBe('ctrl+shift+KeyT');
    expect(parseChord('shift+ctrl+t')).toBe('ctrl+shift+KeyT');
    expect(parseChord('cmd+alt+left')).toBe('alt+meta+ArrowLeft');
    expect(parseChord('ctrl++')).toBe('ctrl+Equal');
    expect(parseChord('f3')).toBe('F3');
    expect(parseChord('ctrl+pagedown')).toBe('ctrl+PageDown');
    expect(parseChord('hyper+t')).toBeNull();
    expect(parseChord('ctrl+')).toBeNull();
  });

  it('override and unbind actions, and report what they could not read', () => {
    const k = (code: string, mods: Partial<Record<'ctrlKey' | 'shiftKey' | 'altKey' | 'metaKey', boolean>> = {}) =>
      binding({ code, ctrlKey: false, shiftKey: false, altKey: false, metaKey: false, ...mods });
    expect(setKeys({ newTab: 'ctrl+alt+n, ctrl+shift+y', find: '', copy: 'hyper+c' })).toEqual(['copy: hyper+c']);
    expect(k('KeyN', { ctrlKey: true, altKey: true })).toEqual({ do: 'newTab' });
    expect(k('KeyY', { ctrlKey: true, shiftKey: true })).toEqual({ do: 'newTab' });
    expect(k('KeyT', { ctrlKey: true, shiftKey: true })).toBeNull();
    expect(k('KeyF', { ctrlKey: true, shiftKey: true })).toBeNull();
    expect(k('KeyW', { ctrlKey: true, shiftKey: true })).toEqual({ do: 'closePane' });
    setKeys();
    expect(k('KeyT', { ctrlKey: true, shiftKey: true })).toEqual({ do: 'newTab' });
  });

  it.each([
    ['keys', 'ctrl+shift+n', 'KeyN'],
    ['mac', 'ctrl+shift+e', 'KeyE'],
  ] as const)('honors an override that takes a default shortcut (%s)', (layout, shortcut, code) => {
    const press = () => binding({ code, ctrlKey: true, shiftKey: true, altKey: false, metaKey: false });
    setKeys({}, layout);
    expect(press()).toEqual({ do: 'newExhibit' });
    expect(setKeys({ newTab: shortcut }, layout)).toEqual([]);
    expect(press()).toEqual({ do: 'newTab' });
    expect(boundKeys()).toMatchObject({ newTab: shortcut, newExhibit: '' });
    setKeys({}, layout);
    expect(press()).toEqual({ do: 'newExhibit' });
    expect(boundKeys().newExhibit).toBe(shortcut);
  });

  it('reports conflicting overrides and shows the next working key in the menu', () => {
    expect(setKeys({ newTab: 'ctrl+y', newExhibit: 'control+y, ctrl+u' })).toEqual(['newExhibit: control+y']);
    expect(boundKeys()).toMatchObject({ newTab: 'ctrl+y', newExhibit: 'ctrl+u' });
    expect(binding({ code: 'KeyY', ctrlKey: true, shiftKey: false, altKey: false, metaKey: false })).toEqual({ do: 'newTab' });
  });
});
