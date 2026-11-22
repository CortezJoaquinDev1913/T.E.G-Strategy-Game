/*
 * Pan / zoom model of the board. PURE functions: no DOM, no Angular.
 *
 * A view is `{ scale, x, y }`: a world point (viewBox units of the board geometry) lands at screen `(world * scale + (x, y))`,
 * in CSS pixels of the board viewport. The component applies it as `<g transform="translate(x y) scale(s)">` inside an SVG whose
 * viewBox is the viewport size in px (so 1 user unit = 1 CSS px outside the world group).
 *
 * Rules:
 *  - the minimum scale is "fit": the WHOLE map is visible (width-limited on a box that is tall enough, which is the usual case).
 *  - the maximum scale is MAX_ZOOM_FACTOR x fit.
 *  - the map never leaves the viewport: an axis where the map is smaller than the viewport stays centred, otherwise the map edge
 *    cannot be dragged inside the box.
 */

export interface Size {
  readonly width: number;
  readonly height: number;
}

export interface Point {
  readonly x: number;
  readonly y: number;
}

export interface ViewState {
  readonly scale: number;
  readonly x: number;
  readonly y: number;
}

export type ViewAction =
  | { readonly kind: 'zoom'; readonly factor: number }
  | { readonly kind: 'pan'; readonly dx: number; readonly dy: number }
  | { readonly kind: 'fit' };

/** The map can be zoomed up to this many times its "fit" scale. */
export const MAX_ZOOM_FACTOR = 5;
/** Movement (px) from which a pointer gesture is a drag and not a click. */
export const DRAG_THRESHOLD_PX = 6;
/** One press of "+" / "-" (or the keys). */
export const BUTTON_ZOOM_STEP = 1.5;
/** Double click / double tap zooms in by this factor. */
export const DOUBLE_TAP_FACTOR = 2;
/** Arrow keys pan by this many px. */
export const KEY_PAN_PX = 80;
/** Wheel sensitivity: factor = exp(-delta * WHEEL_SENSITIVITY). */
const WHEEL_SENSITIVITY = 0.0015;
const WHEEL_MAX_DELTA = 300;
const WHEEL_LINE_PX = 16;
const WHEEL_PAGE_PX = 400;

const hasSize = (size: Size): boolean => size.width > 0 && size.height > 0;

/** The scale at which the whole content fits in the viewport (1 when the viewport has no size yet). */
export function fitScale(viewport: Size, content: Size): number {
  if (!hasSize(viewport) || !hasSize(content)) return 1;
  return Math.min(viewport.width / content.width, viewport.height / content.height);
}

export function scaleLimits(viewport: Size, content: Size): { readonly min: number; readonly max: number } {
  const min = fitScale(viewport, content);
  return { min, max: min * MAX_ZOOM_FACTOR };
}

/** Where a content of `scaled` px goes in a viewport of `box` px: centred when smaller, else kept covering the box. */
function placeAxis(offset: number, box: number, scaled: number): number {
  if (scaled <= box) return (box - scaled) / 2;
  return Math.min(0, Math.max(box - scaled, offset));
}

/** Scale into [fit, 5 x fit] and the position so that the map stays inside the viewport. */
export function clampView(view: ViewState, viewport: Size, content: Size): ViewState {
  if (!hasSize(viewport) || !hasSize(content)) return view;
  const { min, max } = scaleLimits(viewport, content);
  const scale = Math.min(max, Math.max(min, view.scale));
  return {
    scale,
    x: placeAxis(view.x, viewport.width, content.width * scale),
    y: placeAxis(view.y, viewport.height, content.height * scale),
  };
}

/** The whole map, centred. */
export function fitView(viewport: Size, content: Size): ViewState {
  if (!hasSize(viewport) || !hasSize(content)) return { scale: 1, x: 0, y: 0 };
  return clampView({ scale: fitScale(viewport, content), x: 0, y: 0 }, viewport, content);
}

export function panBy(view: ViewState, dx: number, dy: number, viewport: Size, content: Size): ViewState {
  return clampView({ scale: view.scale, x: view.x + dx, y: view.y + dy }, viewport, content);
}

/** Multiplies the scale by `factor` keeping the world point under `point` (screen px) where it is. */
export function zoomAt(view: ViewState, factor: number, point: Point, viewport: Size, content: Size): ViewState {
  if (!hasSize(viewport) || !hasSize(content)) return view;
  const { min, max } = scaleLimits(viewport, content);
  const scale = Math.min(max, Math.max(min, view.scale * factor));
  const ratio = scale / view.scale;
  return clampView({ scale, x: point.x - (point.x - view.x) * ratio, y: point.y - (point.y - view.y) * ratio }, viewport, content);
}

export const distance = (a: Point, b: Point): number => Math.hypot(a.x - b.x, a.y - b.y);

export const midpoint = (a: Point, b: Point): Point => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });

/** One incremental step of a two-finger gesture: zoom by the change of distance, then follow the midpoint. */
export function pinchStep(
  view: ViewState,
  previous: readonly [Point, Point],
  next: readonly [Point, Point],
  viewport: Size,
  content: Size,
): ViewState {
  const before = distance(previous[0], previous[1]);
  const after = distance(next[0], next[1]);
  const factor = before > 0 && after > 0 ? after / before : 1;
  const prevMid = midpoint(previous[0], previous[1]);
  const nextMid = midpoint(next[0], next[1]);
  const zoomed = zoomAt(view, factor, prevMid, viewport, content);
  return panBy(zoomed, nextMid.x - prevMid.x, nextMid.y - prevMid.y, viewport, content);
}

/** Zoom factor of a wheel event: up (negative delta) zooms in. `deltaMode`: 0 pixels, 1 lines, 2 pages. */
export function wheelFactor(deltaY: number, deltaMode: number): number {
  const px = deltaMode === 1 ? deltaY * WHEEL_LINE_PX : deltaMode === 2 ? deltaY * WHEEL_PAGE_PX : deltaY;
  const limited = Math.max(-WHEEL_MAX_DELTA, Math.min(WHEEL_MAX_DELTA, px));
  return Math.exp(-limited * WHEEL_SENSITIVITY);
}

/** Double click / double tap: zoom in at the point; when already at the top zoom, go back to the whole map. */
export function doubleTapView(view: ViewState, point: Point, viewport: Size, content: Size): ViewState {
  const { max } = scaleLimits(viewport, content);
  if (view.scale >= max * 0.999) return fitView(viewport, content);
  return zoomAt(view, DOUBLE_TAP_FACTOR, point, viewport, content);
}

export function exceedsDragThreshold(start: Point, now: Point, threshold = DRAG_THRESHOLD_PX): boolean {
  return distance(start, now) > threshold;
}

/** Screen px -> world units. */
export function toWorld(view: ViewState, point: Point): Point {
  return { x: (point.x - view.x) / view.scale, y: (point.y - view.y) / view.scale };
}

/** Keyboard: `+`/`=` zoom in, `-`/`_` zoom out, `0` whole map, arrows move the camera (the map slides the other way). */
export function keyAction(key: string): ViewAction | null {
  switch (key) {
    case '+':
    case '=':
      return { kind: 'zoom', factor: BUTTON_ZOOM_STEP };
    case '-':
    case '_':
      return { kind: 'zoom', factor: 1 / BUTTON_ZOOM_STEP };
    case '0':
      return { kind: 'fit' };
    case 'ArrowLeft':
      return { kind: 'pan', dx: KEY_PAN_PX, dy: 0 };
    case 'ArrowRight':
      return { kind: 'pan', dx: -KEY_PAN_PX, dy: 0 };
    case 'ArrowUp':
      return { kind: 'pan', dx: 0, dy: KEY_PAN_PX };
    case 'ArrowDown':
      return { kind: 'pan', dx: 0, dy: -KEY_PAN_PX };
    default:
      return null;
  }
}

/** Moves the view the minimum needed so that a world point is at least `margin` px inside the viewport. */
export function revealPoint(view: ViewState, world: Point, viewport: Size, content: Size, margin: number): ViewState {
  const sx = world.x * view.scale + view.x;
  const sy = world.y * view.scale + view.y;
  const shift = (screen: number, box: number): number => {
    if (screen < margin) return margin - screen;
    if (screen > box - margin) return box - margin - screen;
    return 0;
  };
  return panBy(view, shift(sx, viewport.width), shift(sy, viewport.height), viewport, content);
}

export function viewTransform(view: ViewState): string {
  return `translate(${view.x} ${view.y}) scale(${view.scale})`;
}

/** Territory names smaller than this (CSS px, scale x font size) are noise: they are hidden until the map is zoomed or enlarged. */
export const MIN_LABEL_PX = 7;

/** True when a label of `fontSize` world units is at least `minPx` CSS px tall at this scale. Counters do not use this: they stay. */
export function shouldShowLabels(scale: number, fontSize: number, minPx = MIN_LABEL_PX): boolean {
  if (!(Number.isFinite(scale) && scale > 0 && Number.isFinite(fontSize) && fontSize > 0)) return false;
  return scale * fontSize >= minPx;
}

/** The CSS `aspect-ratio` of a box that follows the content (no dead sea around the map). */
export function aspectRatioValue(content: Size): string {
  return hasSize(content) ? `${content.width} / ${content.height}` : '1 / 1';
}
