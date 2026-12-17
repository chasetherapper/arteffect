// What the workbench page asks of its native shell, in one place. In the Mac app (Tauri) it
// is the app's IPC. In a browser (the viewer serves this same page at /, for Tailscale and
// any other browser) there is no shell: no terminals, no window to drag, no SSH hosts. The
// page then shows exhibits only, in the same layout, tabs and splits as the app.
import { invoke as tauriInvoke, type InvokeArgs, type InvokeOptions } from '@tauri-apps/api/core';

/** In the desktop app's webview (it injects its IPC before the page runs). */
export const IN_APP = typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window;

/** The page's address in a browser: the viewer that served it. */
function browserViewer() {
  const u = new URL('/', location.href);
  u.search = '?app=desktop&embed=1&host=browser';
  // /#/<id> (a link someone shared, a notification) opens that exhibit first.
  const m = /^#\/([a-z0-9][a-z0-9-]*)/.exec(location.hash);
  return { workbench: true, url: u.toString(), open: m ? m[1] : null };
}

/** The few app commands that have a browser answer; the rest fail as "not in the app". */
function inBrowser<T>(cmd: string): Promise<T> {
  switch (cmd) {
    case 'viewer_url':
      return Promise.resolve(browserViewer() as T);
    case 'term_panes':
      return Promise.resolve({ dir: 'browser', panes: [] } as T);
    case 'term_hosts':
      return Promise.resolve({ config: [], hosts: [] } as T);
    case 'term_bench_config':
      return Promise.resolve(null as T);
    default:
      return Promise.reject(new Error('Not in the app'));
  }
}

export function invoke<T>(cmd: string, args?: InvokeArgs, options?: InvokeOptions): Promise<T> {
  return IN_APP ? tauriInvoke<T>(cmd, args, options) : inBrowser<T>(cmd);
}
