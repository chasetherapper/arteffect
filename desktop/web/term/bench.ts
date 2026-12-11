// Bench mode (ARTEFFECT_TERM_BENCH=<file>, TTY7-ARCH §10): measures what can be measured
// without a person, on one pane. Frame timing comes from requestAnimationFrame gaps while
// output floods in; latency is input → shell echo → parsed by xterm → next frame.
import { invoke } from '@tauri-apps/api/core';
import type { Pane } from './pane.js';

const enc = new TextEncoder();
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

function indexOf(h: Uint8Array, n: Uint8Array) {
  outer: for (let i = 0; i + n.length <= h.length; i++) {
    for (let j = 0; j < n.length; j++) if (h[i + j] !== n[j]) continue outer;
    return i;
  }
  return -1;
}

function waitFor(p: Pane, marker: string, timeoutMs: number): Promise<number> {
  const m = enc.encode(marker);
  return new Promise((resolve, reject) => {
    let tail = new Uint8Array(0);
    const timer = setTimeout(() => {
      p.watchOutput(null);
      reject(new Error(`timed out waiting for ${marker}`));
    }, timeoutMs);
    p.watchOutput((b) => {
      const joined = new Uint8Array(tail.length + b.length);
      joined.set(tail);
      joined.set(b, tail.length);
      if (indexOf(joined, m) >= 0) {
        clearTimeout(timer);
        p.watchOutput(null);
        // Resolve once xterm has parsed everything queued so far (write callback), then one frame.
        p.term.write('', () => requestAnimationFrame(() => resolve(performance.now())));
      }
      tail = joined.subarray(Math.max(0, joined.length - m.length));
    });
  });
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
    const pct = (q: number) => s[Math.min(s.length - 1, Math.floor((q / 100) * s.length))] ?? 0;
    return { frames: gaps.length, p50: pct(50), p95: pct(95), p99: pct(99), max: s[s.length - 1] ?? 0, over50ms: gaps.filter((g) => g > 50).length, over100ms: gaps.filter((g) => g > 100).length };
  };
}

/** `layout`: the page's tabs as pane ids, reported with rounds = 0 (a smoke test of restore). */
export async function runBench(p: Pane, b: { file: string; rounds: number }, layout: () => unknown) {
  await sleep(1500); // let the shell print its prompt
  if (b.rounds === 0) return invoke('term_bench_report', { report: { pane: p.pane, reattached: p.reattached, layout: layout() } });
  const report: Record<string, unknown> = { pane: p.pane, reattached: p.reattached, renderer: p.renderer, cols: p.term.cols, rows: p.term.rows, ua: navigator.userAgent, dpr: devicePixelRatio };
  // Keystroke round trip, 40 samples of one printable char + its erase.
  const lat: number[] = [];
  p.send('stty -echo; printf "\\033[2J\\033[H"; stty echo\r');
  await sleep(500);
  for (let i = 0; i < 40; i++) {
    const ch = String.fromCharCode(97 + (i % 26));
    const t0 = performance.now();
    const done = waitFor(p, ch, 3000);
    p.send(ch);
    lat.push((await done) - t0);
    p.send('\x7f');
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
    const done = waitFor(p, marker, 600_000);
    // Split the marker so the echoed command line doesn't match it.
    p.send(`cat '${b.file}'; echo '${a}''${z}'\r`);
    const t1 = await done;
    runs.push({ ms: Math.round(t1 - t0), frames: stop() });
    await sleep(1000);
  }
  report.cat = runs;
  // Responsiveness under load: event-loop delay while a flood is running.
  p.send(`clear\r`);
  await sleep(300);
  const marker = `__FLOOD_${Date.now()}__`;
  const flood = waitFor(p, marker, 600_000);
  p.send(`for i in 1 2 3; do cat '${b.file}'; done; echo '${marker.slice(0, 6)}''${marker.slice(6)}'\r`);
  await sleep(300);
  const busy = frames();
  const typed: number[] = [];
  const tFlood = performance.now();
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
