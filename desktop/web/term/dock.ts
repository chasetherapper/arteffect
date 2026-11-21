// The exhibit dock (D27): in the workbench (the main window with --terminal), the viewer
// sits beside the terminals in an iframe. It can be shown or hidden (Ctrl+Shift+E, like
// tty7's side panel), moved to the other side, maximized, and resized by its divider.
// The viewer is the same page `arteffect dev` serves; the dock only frames it.
import { invoke } from '@tauri-apps/api/core';

type Side = 'right' | 'left';
interface State {
  open: boolean;
  side: Side;
  /** The dock's share of the width. */
  ratio: number;
  maximized: boolean;
}

const KEY = 'arteffect.dock.v2'; // v2: the default moved to the left, wide
const DEFAULT: State = { open: true, side: 'left', ratio: 0.65, maximized: false };

export class Dock {
  readonly enabled: Promise<boolean>;
  private state: State = load();
  private base: string | null = null;
  private pendingExhibit: string | null = null;
  private loads = 0;
  private readonly bench = document.getElementById('workbench')!;
  private readonly el = document.getElementById('dock')!;
  private readonly divider = document.getElementById('dock-divider')!;
  private readonly frame = document.getElementById('viewer') as HTMLIFrameElement;
  private readonly msg = document.getElementById('dock-msg')!;
  private readonly toggleButton = document.getElementById('dock-toggle')!;

  constructor(private readonly afterChange: () => void) {
    this.enabled = this.init();
  }

  private async init(): Promise<boolean> {
    let r: { workbench: boolean; url?: string | null; open?: string | null };
    try {
      r = await invoke('dock_viewer');
    } catch {
      return false;
    }
    if (!r.workbench) return false;
    document.body.classList.add('workbench');
    this.toggleButton.addEventListener('click', () => this.toggle());
    document.getElementById('dock-hide')!.addEventListener('click', () => this.toggle());
    document.getElementById('dock-swap')!.addEventListener('click', () => this.swap());
    document.getElementById('dock-max')!.addEventListener('click', () => this.maximize());
    this.dragDivider();
    this.frame.addEventListener('load', () => this.loads++);
    this.apply();
    // The viewer server may still be starting; ask until it's up.
    this.message('Starting the viewer…');
    while (!r.url) {
      await new Promise((res) => setTimeout(res, 400));
      r = await invoke('dock_viewer');
    }
    this.base = r.url;
    this.message('');
    this.frame.src = this.base + (r.open ?? this.pendingExhibit ? `#/${r.open ?? this.pendingExhibit}` : '');
    return true;
  }

  get open() {
    return this.state.open;
  }

  /** For the bench's smoke report. */
  describe() {
    return { ...this.state, src: this.frame.src, loads: this.loads, message: this.msg.hidden ? null : this.msg.textContent, width: this.el.getBoundingClientRect().width };
  }

  toggle() {
    this.state.open = !this.state.open;
    if (!this.state.open) this.state.maximized = false;
    this.apply();
  }

  swap() {
    this.state.side = this.state.side === 'right' ? 'left' : 'right';
    this.apply();
  }

  maximize() {
    this.state.maximized = !this.state.maximized;
    this.apply();
  }

  /** From Rust (a notification clicked, a second launch with an exhibit id). */
  openExhibit(id: string) {
    this.state.open = true;
    this.apply();
    if (!this.base) {
      this.pendingExhibit = id;
      return;
    }
    // Only the fragment changes, so the viewer follows it without reloading.
    this.frame.src = `${this.base}#/${id}`;
    this.frame.focus();
  }

  message(text: string, error = false) {
    this.msg.textContent = text;
    this.msg.classList.toggle('error', error);
    this.msg.hidden = !text;
  }

  private apply() {
    const s = this.state;
    this.bench.classList.toggle('dock-left', s.side === 'left');
    this.bench.classList.toggle('dock-open', s.open);
    this.bench.classList.toggle('dock-max', s.open && s.maximized);
    // Grow factors under 1 in total share out only that fraction of the space, so the
    // ratio applies only while both sides show; alone, either one takes the whole width.
    const both = s.open && !s.maximized;
    this.el.style.flex = both ? `${s.ratio} 1 0` : '1 1 0';
    document.getElementById('terms')!.style.flex = both ? `${1 - s.ratio} 1 0` : '1 1 0';
    this.toggleButton.classList.toggle('on', s.open);
    document.getElementById('dock-max')!.textContent = s.maximized ? '❐' : '□';
    try {
      localStorage.setItem(KEY, JSON.stringify(s));
    } catch {}
    this.afterChange();
  }

  private dragDivider() {
    this.divider.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      this.divider.setPointerCapture(e.pointerId);
      this.bench.classList.add('dragging'); // the iframe mustn't swallow the moves
      const move = (m: PointerEvent) => {
        const r = this.bench.getBoundingClientRect();
        const x = (m.clientX - r.left) / r.width;
        this.state.ratio = Math.min(0.85, Math.max(0.15, this.state.side === 'right' ? 1 - x : x));
        this.el.style.flex = `${this.state.ratio} 1 0`;
        document.getElementById('terms')!.style.flex = `${1 - this.state.ratio} 1 0`;
      };
      const up = () => {
        this.divider.removeEventListener('pointermove', move);
        this.divider.removeEventListener('pointerup', up);
        this.bench.classList.remove('dragging');
        this.apply();
      };
      this.divider.addEventListener('pointermove', move);
      this.divider.addEventListener('pointerup', up);
    });
  }
}

function load(): State {
  try {
    const s = JSON.parse(localStorage.getItem(KEY) ?? 'null');
    if (s && typeof s === 'object') {
      return {
        open: s.open !== false,
        side: s.side === 'right' ? 'right' : 'left',
        ratio: Number.isFinite(s.ratio) ? Math.min(0.85, Math.max(0.15, s.ratio)) : DEFAULT.ratio,
        maximized: s.maximized === true,
      };
    }
  } catch {}
  return { ...DEFAULT };
}
