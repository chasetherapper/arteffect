import { describe, expect, it } from 'vitest';
import { DEFAULT_SETTINGS, DEFAULT_TERMINAL, mergeSettings } from '../src/settings.js';

describe('settings', () => {
  it('fills in the terminal defaults for an old file', () => {
    expect(mergeSettings(DEFAULT_SETTINGS, { notify: { badge: false } })).toEqual({ notify: { replies: true, exhibits: true, badge: false, agents: true }, terminal: DEFAULT_TERMINAL });
  });

  it('takes good terminal values and keeps the old ones for bad ones', () => {
    const t = mergeSettings(DEFAULT_SETTINGS, {
      terminal: { fontFamily: ' JetBrains Mono ', fontSize: 13, lineHeight: 3, theme: 'dark', cursorStyle: 'beam', cursorBlink: false, copyOnSelect: 'no' },
    }).terminal;
    expect(t).toMatchObject({ fontFamily: 'JetBrains Mono', fontSize: 13, lineHeight: 1.17, theme: 'dark', cursorStyle: 'block', cursorBlink: false, copyOnSelect: true });
    expect(mergeSettings(DEFAULT_SETTINGS, { terminal: { fontFamily: 'x; } body { color: red' } }).terminal.fontFamily).toBe('');
  });

  it('merges keyboard shortcuts by action, null for the default', () => {
    const a = mergeSettings(DEFAULT_SETTINGS, { terminal: { keys: { newTab: 'Ctrl+T', split: 'ctrl+shift+d', 'bad key': 'x' } } });
    expect(a.terminal.keys).toEqual({ newTab: 'ctrl+t', split: 'ctrl+shift+d' });
    const b = mergeSettings(a, { terminal: { keys: { newTab: null, find: '' } } });
    expect(b.terminal.keys).toEqual({ split: 'ctrl+shift+d', find: '' });
    expect(a.terminal.keys).toEqual({ newTab: 'ctrl+t', split: 'ctrl+shift+d' });
  });
});
