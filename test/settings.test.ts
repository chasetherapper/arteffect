import { describe, expect, it } from 'vitest';
import { DEFAULT_SETTINGS, DEFAULT_GITHUB, DEFAULT_TERMINAL, mergeSettings } from '../src/settings.js';

describe('settings', () => {
  it('fills in the terminal defaults for an old file', () => {
    expect(mergeSettings(DEFAULT_SETTINGS, { notify: { badge: false } })).toEqual({ notify: { replies: true, exhibits: true, badge: false, agents: true }, terminal: DEFAULT_TERMINAL, github: DEFAULT_GITHUB });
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

  it('keeps hex terminal colours per theme, and goes back to the app\'s on null or empty', () => {
    const a = mergeSettings(DEFAULT_SETTINGS, { terminal: { colors: { dark: { background: ' #000000 ', foreground: 'red' }, light: { background: '#FFFFFF' } } } });
    expect(a.terminal.colors).toEqual({ light: { background: '#ffffff' }, dark: { background: '#000000' } });
    const b = mergeSettings(a, { terminal: { colors: { dark: { background: null }, light: { background: '' } } } });
    expect(b.terminal.colors).toEqual({ light: {}, dark: {} });
    expect(a.terminal.colors.dark).toEqual({ background: '#000000' });
  });

  it('keeps the terminal shell and its args, empty for automatic', () => {
    expect(DEFAULT_TERMINAL).toMatchObject({ shell: '', shellArgs: '-l' });
    const a = mergeSettings(DEFAULT_SETTINGS, { terminal: { shell: ' /opt/local/bin/fish ', shellArgs: ' -l -i ' } });
    expect(a.terminal).toMatchObject({ shell: '/opt/local/bin/fish', shellArgs: '-l -i' });
    expect(mergeSettings(a, { terminal: { shell: 'fish\nrm -rf', shellArgs: 7 } }).terminal).toMatchObject({ shell: '/opt/local/bin/fish', shellArgs: '-l -i' });
    expect(mergeSettings(a, { terminal: { shell: '', shellArgs: '' } }).terminal).toMatchObject({ shell: '', shellArgs: '' });
  });

  it('keeps the GitHub Dashboard prompts, and goes back to the defaults on null or empty', () => {
    const a = mergeSettings(DEFAULT_SETTINGS, { github: { commitPrompt: '  No attribution lines.  ', prPrompt: 7 } });
    expect(a.github).toEqual({ commitPrompt: 'No attribution lines.', prPrompt: DEFAULT_GITHUB.prPrompt });
    expect(mergeSettings(a, { github: { commitPrompt: null } }).github.commitPrompt).toBe(DEFAULT_GITHUB.commitPrompt);
    expect(mergeSettings(a, { github: { commitPrompt: ' ' } }).github.commitPrompt).toBe(DEFAULT_GITHUB.commitPrompt);
    expect(mergeSettings(a, {}).github.commitPrompt).toBe('No attribution lines.');
  });
});
