// Keybindings: tty7's Linux/Windows defaults (src/ui/keymap.rs at 5cc39fd), so muscle
// memory carries over; on macOS, ⌘ takes Ctrl's place as tty7's "secondary" does.
// Configurable bindings come with M1 settings.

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
  | { do: 'sidebar' };

const mac = /Mac/.test(navigator.platform);

export function binding(e: Pick<KeyboardEvent, 'code' | 'ctrlKey' | 'shiftKey' | 'altKey' | 'metaKey'>): Action | null {
  const sec = mac ? e.metaKey : e.ctrlKey; // tty7's "secondary"
  const { shiftKey: shift, altKey: alt, code } = e;
  const only = (s: boolean, sh: boolean, al: boolean) => sec === s && shift === sh && alt === al && (mac ? !e.ctrlKey : !e.metaKey);

  if (mac) {
    if (only(true, false, false) && code === 'KeyT') return { do: 'newTab' };
    if (only(true, false, false) && code === 'KeyW') return { do: 'closePane' };
    if (only(true, false, false) && code === 'KeyD') return { do: 'split', dir: 'row' };
    if (only(true, true, false) && code === 'KeyD') return { do: 'split', dir: 'column' };
    if (only(true, false, false) && code === 'KeyE') return { do: 'toggleExhibits' };
    if (only(true, true, false) && code === 'KeyE') return { do: 'exhibit', dir: 'row' };
    if (only(true, false, false) && code === 'BracketRight') return { do: 'cyclePane', delta: 1 };
    if (only(true, false, false) && code === 'BracketLeft') return { do: 'cyclePane', delta: -1 };
    if (only(true, true, false) && code === 'BracketRight') return { do: 'tab', delta: 1 };
    if (only(true, true, false) && code === 'BracketLeft') return { do: 'tab', delta: -1 };
    if (only(true, false, true) && code.startsWith('Arrow')) return { do: 'focus', way: arrow(code) };
    if (only(true, false, false) && /^Digit[1-9]$/.test(code)) return { do: 'tabAt', index: Number(code[5]) - 1 };
    if (only(true, false, false) && code === 'KeyC') return { do: 'copy' };
    if (only(true, false, false) && code === 'KeyV') return { do: 'paste' };
    if (only(true, false, false) && code === 'KeyF') return { do: 'find' };
    if (only(true, false, false) && code === 'KeyG') return { do: 'findAgain', way: -1 };
    if (only(true, true, false) && code === 'KeyG') return { do: 'findAgain', way: 1 };
    if (only(true, false, false) && code === 'ArrowUp') return { do: 'prompt', way: -1 };
    if (only(true, false, false) && code === 'ArrowDown') return { do: 'prompt', way: 1 };
  } else {
    if (only(true, true, false) && code === 'KeyT') return { do: 'newTab' };
    if (only(true, true, false) && code === 'KeyW') return { do: 'closePane' };
    if (only(true, true, false) && code === 'KeyD') return { do: 'split', dir: 'row' };
    if (only(true, true, true) && code === 'KeyD') return { do: 'split', dir: 'column' };
    // tty7's side-panel toggle; here it hides and shows the tab's exhibit panes (D28). With
    // Alt, another exhibit pane beside this one.
    if (only(true, true, false) && code === 'KeyE') return { do: 'toggleExhibits' };
    if (only(true, true, true) && code === 'KeyE') return { do: 'exhibit', dir: 'row' };
    if (only(true, true, false) && code === 'BracketRight') return { do: 'cyclePane', delta: 1 };
    if (only(true, true, false) && code === 'BracketLeft') return { do: 'cyclePane', delta: -1 };
    if (only(true, false, false) && code === 'PageDown') return { do: 'tab', delta: 1 };
    if (only(true, false, false) && code === 'PageUp') return { do: 'tab', delta: -1 };
    if (only(false, false, true) && code.startsWith('Arrow')) return { do: 'focus', way: arrow(code) };
    if (only(false, false, true) && /^Digit[1-9]$/.test(code)) return { do: 'tabAt', index: Number(code[5]) - 1 };
    if (only(true, true, false) && code === 'KeyC') return { do: 'copy' };
    if (only(true, true, false) && code === 'KeyV') return { do: 'paste' };
    if (only(true, true, false) && code === 'KeyF') return { do: 'find' };
    if (only(false, false, false) && code === 'F3') return { do: 'findAgain', way: -1 };
    if (only(false, true, false) && code === 'F3') return { do: 'findAgain', way: 1 };
    if (only(true, true, false) && code === 'ArrowUp') return { do: 'prompt', way: -1 };
    if (only(true, true, false) && code === 'ArrowDown') return { do: 'prompt', way: 1 };
  }
  // Same on every platform.
  if (e.ctrlKey && !e.metaKey && !alt && code === 'Tab') return { do: 'tab', delta: shift ? -1 : 1 };
  if (only(true, true, false) && code === 'Enter') return { do: 'maximize' };
  if (only(true, false, false) && code === 'Equal') return { do: 'font', delta: 1 };
  if (only(true, true, false) && code === 'Equal') return { do: 'font', delta: 1 }; // Ctrl++ on US layouts
  if (only(true, false, false) && code === 'Minus') return { do: 'font', delta: -1 };
  if (only(true, false, false) && code === 'Digit0') return { do: 'font', delta: null };
  if (only(true, true, false) && code === 'KeyB') return { do: 'sidebar' };
  // Ours, not tty7's: write the page's state to a file in the session dir (desktop/src/terminal.rs).
  if (only(true, true, false) && code === 'F12') return { do: 'diagnose' };
  return null;
}

function arrow(code: string): 'left' | 'right' | 'up' | 'down' {
  return code === 'ArrowLeft' ? 'left' : code === 'ArrowRight' ? 'right' : code === 'ArrowUp' ? 'up' : 'down';
}
