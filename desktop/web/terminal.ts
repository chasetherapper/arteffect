// The in-app terminal page (TTY7 spike, M0). Bundled by scripts/build-terminal.mjs into
// desktop/dist/terminal/. Rust side: desktop/src/terminal.rs (channel tags documented there).
import { Terminal } from '@xterm/xterm';
import { FitAddon } from '@xterm/addon-fit';
import { WebglAddon } from '@xterm/addon-webgl';
import { Unicode11Addon } from '@xterm/addon-unicode11';
import { Channel, invoke } from '@tauri-apps/api/core';

type Bench = { file: string; rounds: number } | null;

const el = document.getElementById('term')!;
const status = document.getElementById('status')!;
const dark = matchMedia('(prefers-color-scheme: dark)').matches;
const term = new Terminal({
  allowProposedApi: true,
  cursorBlink: true,
  // Spike: the font stack from the user's tty7 config, plus the Nerd Font symbols
  // (Doom's icons). A font setting comes with M1 settings.
  fontFamily: 'Hack, "Symbols Nerd Font Mono", "Maple Mono NF CN", "DejaVu Sans Mono", "Noto Sans CJK SC", "Noto Color Emoji", monospace',
  // Matches what tty7 draws on the user's screen, measured from a screenshot: 9px columns,
  // 21px rows, i.e. Hack at 15px with tty7's 1.4 line height (its config says 17; the
  // difference is a zoom or GPUI's sizing). xterm multiplies the font's own line height
  // (Hack ≈ 1.16em → 18px at 15px), so 1.17 lands on 21px rows.
  fontSize: 15,
  lineHeight: 1.17,
  scrollback: 10000,
  theme: dark ? { background: '#141413', foreground: '#ececea' } : { background: '#fbfbfa', foreground: '#1f1f1e', cursor: '#1f1f1e', selectionBackground: '#c9cdf5' },
});
// Measure the grid with the real font: if it arrives after open(), the cell size is
// wrong until the next resize. Local fonts load fast; don't wait long for a missing one.
await Promise.race([document.fonts.load(`${term.options.fontSize}px Hack`), new Promise((r) => setTimeout(r, 500))]).catch(() => {});
const fit = new FitAddon();
term.loadAddon(fit);
const unicode = new Unicode11Addon();
term.loadAddon(unicode);
term.unicode.activeVersion = '11';
term.open(el);

let renderer = 'dom';
try {
  const webgl = new WebglAddon();
  webgl.onContextLoss(() => {
    webgl.dispose();
    renderer = 'dom (webgl lost)';
    show();
  });
  term.loadAddon(webgl);
  renderer = 'webgl';
} catch (e) {
  console.warn('WebGL renderer unavailable, using DOM', e);
}
fit.fit();

let pane = 0;
let reattached = false;
let exited = false;
function show(extra = '') {
  status.textContent = `pane ${pane || '…'} · ${term.cols}×${term.rows} · ${renderer}${extra ? ' · ' + extra : ''}`;
}

// Output sink. Everything the channel delivers goes through here, so the bench can watch it.
let onOutput: ((bytes: Uint8Array) => void) | null = null;
const chan = new Channel<ArrayBuffer>();
chan.onmessage = (buf) => {
  const u8 = new Uint8Array(buf);
  const view = new DataView(buf);
  switch (u8[0]) {
    case 0: {
      const bytes = u8.subarray(1);
      term.write(bytes);
      onOutput?.(bytes);
      break;
    }
    case 1:
      show(`daemon size ${view.getUint16(1, true)}×${view.getUint16(3, true)}`);
      break;
    case 2:
      exited = true;
      term.write(`\r\n\x1b[2m[process exited with ${view.getInt32(1, true)}; close and reopen the window for a new shell]\x1b[0m\r\n`);
      break;
    case 3:
      pane = Number(view.getBigUint64(1, true));
      term.reset(); // the daemon replays the pane's ring next
      show();
      break;
  }
};

const send = (data: string) => {
  if (!exited) invoke('term_input', { data }).catch((e) => console.error(e));
};
term.onData(send);
term.onBinary((s) => invoke('term_input_bytes', { bytes: Array.from(s, (c) => c.charCodeAt(0) & 0xff) }));

// Resize: refit on layout changes (debounced), tell the daemon the new grid.
let fitTimer = 0;
new ResizeObserver(() => {
  clearTimeout(fitTimer);
  fitTimer = window.setTimeout(() => fit.fit(), 30);
}).observe(el);
term.onResize(({ cols, rows }) => {
  show();
  invoke('term_resize', { cols, rows }).catch(() => {});
});

async function main() {
  try {
    const r = await invoke<{ pane: number; reattached: boolean }>('term_open', { cols: term.cols, rows: term.rows, onEvent: chan });
    pane = r.pane;
    reattached = r.reattached;
    show(r.reattached ? 'reattached' : 'new shell');
    term.focus();
  } catch (e) {
    term.write(`\x1b[31mCouldn't open a terminal session:\x1b[0m\r\n${String(e).replace(/\n/g, '\r\n')}\r\n`);
    return;
  }
  const bench = await invoke<Bench>('term_bench_config');
  if (bench) runBench(bench).catch((e) => invoke('term_bench_report', { report: { error: String(e) } }));
}

// --- Bench mode (ARTEFFECT_TERM_BENCH=<file>): measures what can be measured without a person.
// Frame timing comes from requestAnimationFrame gaps while output floods in; latency is
// input → shell echo → parsed by xterm → next frame.
const enc = new TextEncoder();
function waitFor(marker: string, timeoutMs: number): Promise<number> {
  const m = enc.encode(marker);
  return new Promise((resolve, reject) => {
    let tail = new Uint8Array(0);
    const timer = setTimeout(() => {
      onOutput = null;
      reject(new Error(`timed out waiting for ${marker}`));
    }, timeoutMs);
    onOutput = (b) => {
      const joined = new Uint8Array(tail.length + b.length);
      joined.set(tail);
      joined.set(b, tail.length);
      if (indexOf(joined, m) >= 0) {
        clearTimeout(timer);
        onOutput = null;
        // Resolve once xterm has parsed everything queued so far (write callback), then one frame.
        term.write('', () => requestAnimationFrame(() => resolve(performance.now())));
      }
      tail = joined.subarray(Math.max(0, joined.length - m.length));
    };
  });
}
function indexOf(h: Uint8Array, n: Uint8Array) {
  outer: for (let i = 0; i + n.length <= h.length; i++) {
    for (let j = 0; j < n.length; j++) if (h[i + j] !== n[j]) continue outer;
    return i;
  }
  return -1;
}
function frames() {
  const gaps: number[] = [];
  let last = performance.now();
  let on = true;
  const tick = (t: number) => {
    gaps.push(t - last);
    last = t;
    if (on) requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
  return () => {
    on = false;
    const s = [...gaps].sort((a, b) => a - b);
    const pct = (p: number) => s[Math.min(s.length - 1, Math.floor((p / 100) * s.length))] ?? 0;
    return { frames: gaps.length, p50: pct(50), p95: pct(95), p99: pct(99), max: s[s.length - 1] ?? 0, over50ms: gaps.filter((g) => g > 50).length, over100ms: gaps.filter((g) => g > 100).length };
  };
}
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
async function runBench(b: { file: string; rounds: number }) {
  await sleep(1500); // let the shell print its prompt
  if (b.rounds === 0) return invoke('term_bench_report', { report: { pane, reattached } });
  const report: Record<string, unknown> = { pane, reattached, renderer, cols: term.cols, rows: term.rows, ua: navigator.userAgent, dpr: devicePixelRatio };
  // Keystroke round trip, 40 samples of one printable char + its erase.
  const lat: number[] = [];
  send('stty -echo; printf "\\033[2J\\033[H"; stty echo\r');
  await sleep(500);
  for (let i = 0; i < 40; i++) {
    const ch = String.fromCharCode(97 + (i % 26));
    const t0 = performance.now();
    const done = waitFor(ch, 3000);
    send(ch);
    lat.push((await done) - t0);
    send('\x7f');
    await sleep(60);
  }
  lat.sort((a, c) => a - c);
  report.keystrokeMs = { p50: lat[20], p90: lat[36], max: lat[39], min: lat[0] };
  // Throughput: cat the file, wait for a marker, record wall time and frame gaps.
  const runs = [];
  for (let r = 0; r < b.rounds; r++) {
    const marker = `__BENCH_DONE_${r}_${Date.now()}__`;
    const [a, z] = [marker.slice(0, 8), marker.slice(8)];
    const stop = frames();
    const t0 = performance.now();
    const done = waitFor(marker, 600_000);
    // Split the marker so the echoed command line doesn't match it.
    send(`cat '${b.file}'; echo '${a}''${z}'\r`);
    const t1 = await done;
    runs.push({ ms: Math.round(t1 - t0), frames: stop() });
    await sleep(1000);
  }
  report.cat = runs;
  // Responsiveness under load: keystroke round trips while a flood is running.
  send(`clear\r`);
  await sleep(300);
  const marker = `__FLOOD_${Date.now()}__`;
  const flood = waitFor(marker, 600_000);
  send(`for i in 1 2 3; do cat '${b.file}'; done; echo '${marker.slice(0, 6)}''${marker.slice(6)}'\r`);
  await sleep(300);
  const busy = frames();
  const typed: number[] = [];
  const tFlood = performance.now();
  // An input event during the flood: time until the page's main thread runs our handler again
  // (event-loop delay, a proxy for how sluggish typing would feel).
  for (let i = 0; i < 20; i++) {
    const t0 = performance.now();
    await new Promise((r) => setTimeout(r, 0));
    typed.push(performance.now() - t0);
    await sleep(100);
  }
  await flood;
  report.flood = { ms: Math.round(performance.now() - tFlood), frames: busy(), eventLoopDelayMs: { p50: typed.sort((a, c) => a - c)[10], max: typed[19] } };
  await invoke('term_bench_report', { report });
}

main();
