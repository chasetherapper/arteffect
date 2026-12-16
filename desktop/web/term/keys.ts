// Keybindings: tty7's Linux/Windows defaults (src/ui/keymap.rs at 5cc39fd), so muscle
// memory carries over; on macOS, ⌘ takes Ctrl's place as tty7's "secondary" does.
// Each action has a name; settings.json's terminal.keys can rebind any of them (D37):
// "newTab": "ctrl+t", several keys separated by commas, or "" to unbind it.

export type Action =
  | { do: 'newTab' }
  | { do: 'closePane' }
  | { do: 'split'; dir: 'row' | 'column' }
  | { do: 'tab'; delta: number }
  | { do: 'tabAt'; index: number }
  | { do: 'focus'; way: 'left' | 'right' | 'up' | 'down' }
  | { do: 'cyclePane'; delta: number }
  | { do: 'maximize' }
  | { do: 'copy' }
  | { do: 'paste' }
  /** Find in the active pane's scrollback (tty7's FindInTerminal, FindNext, FindPrevious);
   * `way` -1 is older (up), 1 newer. */
  | { do: 'find' }
  | { do: 'findAgain'; way: 1 | -1 }
  /** Scroll to the previous (-1) or next (1) prompt (shell integration, D36). */
  | { do: 'prompt'; way: 1 | -1 }
  | { do: 'font'; delta: number | null }
  | { do: 'diagnose' }
  /** An exhibit pane beside the active pane (D28); `before`: left of it or above. */
  | { do: 'exhibit'; dir: 'row' | 'column'; before?: boolean }
  /** Hide or show the tab's exhibit panes (tty7's side-panel toggle). */
  | { do: 'toggleExhibits' }
  /** Show or hide the sidebar (D29). */
  | { do: 'sidebar' }
  /** The sidebar's + menu: a new exhibit, or a session of the index'th agent listed there. */
  | { do: 'newExhibit' }
  | { do: 'newAgent'; index: number }
  /** The + menu's GitHub Dashboard: the project's, opened or shown. */
  | { do: 'github' }
  /** The next shell in the needs-you queue (D48). */
  | { do: 'needsYou' };

const mac = typeof navigator !== 'undefined' && /Mac/.test(navigator.platform);

/** Every action by name, what it does, and its keys on Linux/Windows and on macOS. */
export const ACTIONS: { name: string; label: string; action: Action; keys: string; mac: string }[] = [
  { name: 'newTab', label: 'New terminal', action: { do: 'newTab' }, keys: 'ctrl+shift+t', mac: 'cmd+t' },
  { name: 'closePane', label: 'End the pane’s shell', action: { do: 'closePane' }, keys: 'ctrl+shift+w', mac: 'cmd+w' },
  { name: 'splitRight', label: 'Split right', action: { do: 'split', dir: 'row' }, keys: 'ctrl+shift+d', mac: 'cmd+d' },
  { name: 'splitDown', label: 'Split down', action: { do: 'split', dir: 'column' }, keys: 'ctrl+alt+shift+d', mac: 'cmd+shift+d' },
  // tty7's side-panel toggle; here it hides and shows the exhibit panes (D28).
  { name: 'toggleExhibits', label: 'Hide or show exhibit panes', action: { do: 'toggleExhibits' }, keys: 'ctrl+shift+e', mac: 'cmd+e' },
  { name: 'exhibitRight', label: 'Exhibit pane beside this one', action: { do: 'exhibit', dir: 'row' }, keys: 'ctrl+alt+shift+e', mac: 'cmd+shift+e' },
  { name: 'nextPane', label: 'Next pane', action: { do: 'cyclePane', delta: 1 }, keys: 'ctrl+shift+]', mac: 'cmd+]' },
  { name: 'prevPane', label: 'Previous pane', action: { do: 'cyclePane', delta: -1 }, keys: 'ctrl+shift+[', mac: 'cmd+[' },
  { name: 'nextTab', label: 'Next terminal', action: { do: 'tab', delta: 1 }, keys: 'ctrl+pagedown, ctrl+tab', mac: 'cmd+shift+], ctrl+tab' },
  { name: 'prevTab', label: 'Previous terminal', action: { do: 'tab', delta: -1 }, keys: 'ctrl+pageup, ctrl+shift+tab', mac: 'cmd+shift+[, ctrl+shift+tab' },
  { name: 'focusLeft', label: 'Focus the pane to the left', action: { do: 'focus', way: 'left' }, keys: 'alt+left', mac: 'cmd+alt+left' },
  { name: 'focusRight', label: 'Focus the pane to the right', action: { do: 'focus', way: 'right' }, keys: 'alt+right', mac: 'cmd+alt+right' },
  { name: 'focusUp', label: 'Focus the pane above', action: { do: 'focus', way: 'up' }, keys: 'alt+up', mac: 'cmd+alt+up' },
  { name: 'focusDown', label: 'Focus the pane below', action: { do: 'focus', way: 'down' }, keys: 'alt+down', mac: 'cmd+alt+down' },
  ...Array.from({ length: 9 }, (_, i) => ({
    name: `tab${i + 1}`,
    label: `Terminal ${i + 1}`,
    action: { do: 'tabAt', index: i } as Action,
    keys: `alt+${i + 1}`,
    mac: `cmd+${i + 1}`,
  })),
  { name: 'maximize', label: 'Maximize the pane', action: { do: 'maximize' }, keys: 'ctrl+shift+enter', mac: 'cmd+shift+enter' },
  { name: 'copy', label: 'Copy', action: { do: 'copy' }, keys: 'ctrl+shift+c', mac: 'cmd+c' },
  { name: 'paste', label: 'Paste', action: { do: 'paste' }, keys: 'ctrl+shift+v', mac: 'cmd+v' },
  { name: 'find', label: 'Find', action: { do: 'find' }, keys: 'ctrl+shift+f', mac: 'cmd+f' },
  { name: 'findNext', label: 'Find older', action: { do: 'findAgain', way: -1 }, keys: 'f3', mac: 'cmd+g' },
  { name: 'findPrevious', label: 'Find newer', action: { do: 'findAgain', way: 1 }, keys: 'shift+f3', mac: 'cmd+shift+g' },
  { name: 'promptUp', label: 'Previous prompt', action: { do: 'prompt', way: -1 }, keys: 'ctrl+shift+up', mac: 'cmd+up' },
  { name: 'promptDown', label: 'Next prompt', action: { do: 'prompt', way: 1 }, keys: 'ctrl+shift+down', mac: 'cmd+down' },
  // Ctrl++ is Ctrl+Shift+= on US layouts.
  { name: 'fontBigger', label: 'Bigger text', action: { do: 'font', delta: 1 }, keys: 'ctrl+=, ctrl+shift+=', mac: 'cmd+=, cmd+shift+=' },
  { name: 'fontSmaller', label: 'Smaller text', action: { do: 'font', delta: -1 }, keys: 'ctrl+-', mac: 'cmd+-' },
  { name: 'fontReset', label: 'Text size from settings', action: { do: 'font', delta: null }, keys: 'ctrl+0', mac: 'cmd+0' },
  // Ours: the needs-you queue's next shell, the one waiting longest (D48).
  { name: 'needsYou', label: 'Go to the shell that needs you', action: { do: 'needsYou' }, keys: 'ctrl+shift+j', mac: 'cmd+shift+j' },
  { name: 'sidebar', label: 'Hide or show the sidebar', action: { do: 'sidebar' }, keys: 'ctrl+shift+b', mac: 'cmd+shift+b' },
  // The + menu's items. On macOS Ctrl+Shift is free (the app's keys use Cmd); elsewhere
  // Ctrl+Shift+E hides the exhibit panes, so a new exhibit is Ctrl+Shift+N.
  { name: 'newExhibit', label: 'New exhibit', action: { do: 'newExhibit' }, keys: 'ctrl+shift+n', mac: 'ctrl+shift+e' },
  { name: 'githubDashboard', label: 'GitHub Dashboard', action: { do: 'github' }, keys: 'ctrl+shift+g', mac: 'ctrl+shift+g' },
  ...Array.from({ length: 9 }, (_, i) => ({
    name: `agent${i + 1}`,
    label: `New session of agent ${i + 1} in the + menu`,
    action: { do: 'newAgent', index: i } as Action,
    keys: `ctrl+shift+${i + 1}`,
    mac: `ctrl+shift+${i + 1}`,
  })),
  // Ours, not tty7's: write the page's state to a file in the session dir (desktop/src/terminal.rs).
  { name: 'diagnose', label: 'Write diagnostics', action: { do: 'diagnose' }, keys: 'ctrl+shift+f12', mac: 'cmd+shift+f12' },
];

const NAMED: Record<string, string> = {
  up: 'ArrowUp', down: 'ArrowDown', left: 'ArrowLeft', right: 'ArrowRight',
  pageup: 'PageUp', pagedown: 'PageDown', home: 'Home', end: 'End', enter: 'Enter', return: 'Enter',
  tab: 'Tab', space: 'Space', escape: 'Escape', esc: 'Escape', backspace: 'Backspace', delete: 'Delete', insert: 'Insert',
  '=': 'Equal', plus: 'Equal', '-': 'Minus', minus: 'Minus', '[': 'BracketLeft', ']': 'BracketRight',
  ';': 'Semicolon', "'": 'Quote', ',': 'Comma', comma: 'Comma', '.': 'Period', '/': 'Slash', '\\': 'Backslash', '`': 'Backquote',
};

/** "ctrl+shift+t" as the lookup key binding() builds from an event ("ctrl+shift+KeyT"),
 * or null if it doesn't parse. `cmd`, `meta` and `super` are the same key. */
export function parseChord(chord: string): string | null {
  const parts = chord.trim().toLowerCase().split('+');
  // "ctrl++": the last key is +.
  if (parts.length > 1 && parts.at(-1) === '' && parts.at(-2) === '') parts.splice(-2, 2, 'plus');
  const key = parts.pop();
  if (!key) return null;
  const mods = new Set<string>();
  for (const m of parts) {
    if (m === 'ctrl' || m === 'control') mods.add('ctrl');
    else if (m === 'alt' || m === 'option' || m === 'opt') mods.add('alt');
    else if (m === 'shift') mods.add('shift');
    else if (m === 'cmd' || m === 'meta' || m === 'super' || m === 'win') mods.add('meta');
    else return null;
  }
  let code: string | undefined;
  if (/^[a-z]$/.test(key)) code = `Key${key.toUpperCase()}`;
  else if (/^[0-9]$/.test(key)) code = `Digit${key}`;
  else if (/^f([1-9]|1[0-9]|2[0-4])$/.test(key)) code = key.toUpperCase();
  else if (key.startsWith('arrow') && NAMED[key.slice(5)]) code = NAMED[key.slice(5)];
  else code = NAMED[key];
  if (!code) return null;
  return [...['ctrl', 'alt', 'shift', 'meta'].filter((m) => mods.has(m)), code].join('+');
}

let table = new Map<string, Action>();

/** Explicit shortcuts take precedence over defaults. Report malformed shortcuts and
 * conflicts between two overrides, keeping the first action in the latter case. */
export function setKeys(overrides: Record<string, string> = {}, layout: 'keys' | 'mac' = mac ? 'mac' : 'keys'): string[] {
  const bad: string[] = [];
  const next = new Map<string, Action>();
  bound = {};
  for (const explicit of [true, false]) {
    for (const a of ACTIONS) {
      const override = overrides[a.name];
      if ((override != null) !== explicit) continue;
      bound[a.name] = '';
      for (const k of (override ?? a[layout]).split(',').map((s) => s.trim()).filter(Boolean)) {
        const c = parseChord(k);
        if (!c || next.has(c)) {
          if (explicit && (!c || next.get(c) !== a.action)) bad.push(`${a.name}: ${k}`);
          continue;
        }
        next.set(c, a.action);
        bound[a.name] ||= k;
      }
    }
  }
  table = next;
  return bad;
}

let bound: Record<string, string> = {};
/** Each action's first key in effect (overrides applied), e.g. "cmd+t", for menus to show. */
export const boundKeys = () => bound;
setKeys();

/** Each action's name, label and default keys on this platform (for the Settings page). */
export const defaultKeys = () => ACTIONS.map((a) => ({ name: a.name, label: a.label, keys: mac ? a.mac : a.keys }));

export function binding(e: Pick<KeyboardEvent, 'code' | 'ctrlKey' | 'shiftKey' | 'altKey' | 'metaKey'>): Action | null {
  const mods = [e.ctrlKey && 'ctrl', e.altKey && 'alt', e.shiftKey && 'shift', e.metaKey && 'meta'].filter(Boolean);
  return table.get([...mods, e.code].join('+')) ?? null;
}
