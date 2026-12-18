import { describe, expect, it } from 'vitest';
import { APP_HTML } from '../src/viewer/app.js';

// The viewer's page is one long document whose script comes last. A short script at the top of
// <body> says which frame of the workbench this is (and the theme) before anything is drawn:
// without it the sidebar first shows the full viewer's buttons and its footer jumps.
const body = APP_HTML.indexOf('<body>');
const early = APP_HTML.slice(APP_HTML.indexOf('<script>', body) + 8, APP_HTML.indexOf('</script>', body));

function firstPaint(search: string, prefs?: unknown) {
  const classes = new Set<string>();
  const dataset: Record<string, string> = {};
  const document = {
    documentElement: { dataset },
    body: { classList: { toggle: (c: string, on: boolean) => { if (on) classes.add(c); else classes.delete(c); } } },
  };
  const localStorage = { getItem: () => (prefs === undefined ? null : typeof prefs === 'string' ? prefs : JSON.stringify(prefs)) };
  new Function('document', 'location', 'localStorage', early)(document, { search }, localStorage);
  return { classes: [...classes].sort(), theme: dataset.theme };
}

describe('the viewer page before its script has run', () => {
  it('comes first in the body, ahead of everything it styles', () => {
    expect(body).toBeGreaterThan(0);
    expect(APP_HTML.slice(body, body + 15)).toBe('<body>\n<script>');
    expect(APP_HTML.indexOf('<script>', body)).toBeLessThan(APP_HTML.indexOf('<nav id="side"'));
    // The page's own script is still the last one (other tests read it from there).
    expect(APP_HTML.lastIndexOf('<script>')).toBeGreaterThan(APP_HTML.indexOf('<nav id="side"'));
  });

  it('marks each frame of the workbench the way the page later does', () => {
    expect(firstPaint('?app=desktop&embed=list&host=browser').classes).toEqual(['sidelist']);
    expect(firstPaint('?app=desktop&embed=1').classes).toEqual(['embed', 'h']);
    expect(firstPaint('?app=desktop&embed=settings').classes).toEqual(['setonly']);
    expect(firstPaint('?app=desktop&embed=switcher&standby=1').classes).toEqual(['swonly']);
    // Tabs on top: the sidebar frame is the bar. A pane is laid out the same either way.
    expect(firstPaint('?app=desktop&embed=list', { tabs: 'horizontal' }).classes).toEqual(['sidelist', 'tbar']);
    expect(firstPaint('?app=desktop&embed=1', { tabs: 'vertical' }).classes).toEqual(['embed', 'h']);
  });

  it('lays out the plain viewer by its saved tabs, and the app\'s old window with tabs on top', () => {
    expect(firstPaint('?view=classic').classes).toEqual([]);
    expect(firstPaint('?view=classic', { tabs: 'horizontal' }).classes).toEqual(['h']);
    expect(firstPaint('?app=desktop').classes).toEqual(['h']);
    expect(firstPaint('?app=desktop', { tabs: 'vertical' }).classes).toEqual([]);
    // embed means nothing outside the app.
    expect(firstPaint('?embed=list').classes).toEqual([]);
  });

  it('takes the saved theme, and survives prefs it cannot read', () => {
    expect(firstPaint('?app=desktop&embed=list', { theme: 'dark' }).theme).toBe('dark');
    expect(firstPaint('?app=desktop&embed=list', { theme: 'system' }).theme).toBeUndefined();
    expect(firstPaint('?app=desktop&embed=list', '{not json')).toEqual({ classes: ['sidelist'], theme: undefined });
    expect(firstPaint('?app=desktop&embed=list', 'null')).toEqual({ classes: ['sidelist'], theme: undefined });
  });
});
