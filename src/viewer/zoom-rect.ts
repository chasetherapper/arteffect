/**
 * Zoom to selection on a Board: hold Z and drag a box, and the view zooms and pans so the box
 * fills it. Pure functions, written as plain JavaScript (types aside) because the viewer inlines
 * their source into its page script.
 */

/**
 * The view (zoom `z` and pan `tx`, `ty`) that fits the box dragged from (x0, y0) to (x1, y1),
 * in canvas pixels, into a `width` by `height` canvas, centered. The box is read through the
 * current view `from`, and the new zoom stays within `min` and `max`.
 */
export function zoomToRect(
  from: { z: number; tx: number; ty: number },
  x0: number, y0: number, x1: number, y1: number,
  width: number, height: number,
  min = 0.05, max = 4,
): { z: number; tx: number; ty: number } {
  const w = Math.max(1, Math.abs(x1 - x0)) / from.z, h = Math.max(1, Math.abs(y1 - y0)) / from.z;
  const cx = ((x0 + x1) / 2 - from.tx) / from.z, cy = ((y0 + y1) / 2 - from.ty) / from.z;
  const z = Math.max(min, Math.min(max, Math.min(width / w, height / h)));
  return { z, tx: width / 2 - cx * z, ty: height / 2 - cy * z };
}

/** The page script's copy of these helpers. */
export const ZOOM_RECT_JS = [zoomToRect].map((f) => f.toString()).join('\n');
