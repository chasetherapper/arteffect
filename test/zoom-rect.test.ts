import { describe, expect, it } from 'vitest';
import { ZOOM_RECT_JS, zoomToRect } from '../src/viewer/zoom-rect.js';

const view = { z: 1, tx: 0, ty: 0 };
// Where a world point lands on screen in a view.
const screen = (v: { z: number; tx: number; ty: number }, wx: number, wy: number) => [wx * v.z + v.tx, wy * v.z + v.ty];

describe('zoom to selection', () => {
  it('fills the canvas with the box, centered', () => {
    const to = zoomToRect(view, 100, 100, 300, 200, 800, 400);
    expect(to.z).toBe(4); // 800/200 = 4, 400/100 = 4
    expect(screen(to, 100, 100)).toEqual([0, 0]);
    expect(screen(to, 300, 200)).toEqual([800, 400]);
  });

  it('fits the box by its tighter side and centers the other', () => {
    const to = zoomToRect(view, 0, 0, 400, 100, 800, 400);
    expect(to.z).toBe(2);
    expect(screen(to, 200, 50)).toEqual([400, 200]);
  });

  it('works whichever way the box was dragged', () => {
    expect(zoomToRect(view, 300, 200, 100, 100, 800, 400)).toEqual(zoomToRect(view, 100, 100, 300, 200, 800, 400));
  });

  it('reads the box through the current zoom and pan', () => {
    const from = { z: 0.5, tx: 40, ty: -20 };
    // World box (0,0)-(400,200) is on screen at (40,-20)-(240,80).
    const to = zoomToRect(from, 40, -20, 240, 80, 800, 400);
    expect(to.z).toBe(2);
    expect(screen(to, 0, 0)).toEqual([0, 0]);
    expect(screen(to, 400, 200)).toEqual([800, 400]);
  });

  it('keeps the zoom within its limits', () => {
    const tiny = zoomToRect(view, 10, 10, 12, 12, 800, 400);
    expect(tiny.z).toBe(4);
    expect(screen(tiny, 11, 11)).toEqual([400, 200]);
    expect(zoomToRect(view, 0, 0, 100000, 100000, 800, 400).z).toBe(0.05);
    expect(zoomToRect(view, 0, 0, 10, 10, 800, 400, 0.1, 8).z).toBe(8);
  });

  it('survives a box with no width or height', () => {
    const to = zoomToRect(view, 50, 50, 50, 50, 800, 400);
    expect(Number.isFinite(to.z) && Number.isFinite(to.tx) && Number.isFinite(to.ty)).toBe(true);
  });

  it('inlines as plain JavaScript', () => {
    const f = new Function(ZOOM_RECT_JS + '\nreturn zoomToRect;')();
    expect(f(view, 100, 100, 300, 200, 800, 400)).toEqual(zoomToRect(view, 100, 100, 300, 200, 800, 400));
  });
});
