import { describe, expect, it } from 'vitest';
import { caseSensitive, pathCandidates } from '../desktop/web/term/links.js';
import { binding } from '../desktop/web/term/keys.js';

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
