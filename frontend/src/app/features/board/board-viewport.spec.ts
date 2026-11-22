import {
  BUTTON_ZOOM_STEP,
  DRAG_THRESHOLD_PX,
  MAX_ZOOM_FACTOR,
  MIN_LABEL_PX,
  Size,
  aspectRatioValue,
  clampView,
  distance,
  doubleTapView,
  exceedsDragThreshold,
  fitScale,
  fitView,
  keyAction,
  midpoint,
  panBy,
  pinchStep,
  revealPoint,
  scaleLimits,
  shouldShowLabels,
  toWorld,
  viewTransform,
  wheelFactor,
  zoomAt,
} from './board-viewport';

const CONTENT: Size = { width: 1872, height: 864 };
const PHONE: Size = { width: 375, height: 300 };
const DESKTOP: Size = { width: 900, height: 416 };

describe('board-viewport: fit and limits', () => {
  it('fits the whole map in the viewport: width-limited when the box is tall enough (fit-to-width)', () => {
    expect(fitScale(PHONE, CONTENT)).toBeCloseTo(375 / 1872, 10);
    expect(fitScale(DESKTOP, CONTENT)).toBeCloseTo(900 / 1872, 10);
  });

  it('is height-limited when the box is short, so the whole map always fits', () => {
    expect(fitScale({ width: 1872, height: 432 }, CONTENT)).toBeCloseTo(0.5, 10);
  });

  it('scale limits go from fit to 5x fit', () => {
    const { min, max } = scaleLimits(PHONE, CONTENT);
    expect(min).toBeCloseTo(375 / 1872, 10);
    expect(max).toBeCloseTo((375 / 1872) * MAX_ZOOM_FACTOR, 10);
    expect(MAX_ZOOM_FACTOR).toBe(5);
  });

  it('fitView centres the map in the viewport (vertical letterbox on a tall box)', () => {
    const view = fitView(PHONE, CONTENT);
    const s = 375 / 1872;
    expect(view.scale).toBeCloseTo(s, 10);
    expect(view.x).toBeCloseTo(0, 10);
    expect(view.y).toBeCloseTo((300 - 864 * s) / 2, 10);
    // a different viewport gives a different centring (not a constant)
    const wide = fitView({ width: 1000, height: 900 }, CONTENT);
    expect(wide.y).toBeCloseTo((900 - 864 * (1000 / 1872)) / 2, 10);
  });

  it('a viewport with no size gives scale 1 at the origin instead of NaN', () => {
    expect(fitView({ width: 0, height: 0 }, CONTENT)).toEqual({ scale: 1, x: 0, y: 0 });
    expect(fitScale({ width: 0, height: 100 }, CONTENT)).toBe(1);
  });
});

describe('board-viewport: clamp keeps the map inside', () => {
  it('clamps the scale into the limits', () => {
    const { min, max } = scaleLimits(PHONE, CONTENT);
    expect(clampView({ scale: 100, x: 0, y: 0 }, PHONE, CONTENT).scale).toBeCloseTo(max, 10);
    expect(clampView({ scale: 0.0001, x: 0, y: 0 }, PHONE, CONTENT).scale).toBeCloseTo(min, 10);
  });

  it('when zoomed in the map edges never leave the viewport', () => {
    const s = 1;
    // content 1872x864 at scale 1 in a 375x300 box: x in [375-1872, 0], y in [300-864, 0]
    expect(clampView({ scale: s, x: 500, y: 500 }, PHONE, CONTENT)).toMatchObject({ x: 0, y: 0 });
    expect(clampView({ scale: s, x: -99999, y: -99999 }, PHONE, CONTENT)).toMatchObject({ x: 375 - 1872, y: 300 - 864 });
    expect(clampView({ scale: s, x: -100, y: -50 }, PHONE, CONTENT)).toMatchObject({ x: -100, y: -50 });
  });

  it('an axis where the map is smaller than the viewport stays centred', () => {
    const fit = scaleLimits(PHONE, CONTENT).min;
    const clamped = clampView({ scale: fit, x: 99, y: 99 }, PHONE, CONTENT);
    expect(clamped.x).toBeCloseTo(0, 10);
    expect(clamped.y).toBeCloseTo((300 - 864 * fit) / 2, 10);
  });
});

describe('board-viewport: pan', () => {
  const zoomed = { scale: 1, x: -200, y: -100 };

  it('moves by the given delta', () => {
    expect(panBy(zoomed, 30, 20, PHONE, CONTENT)).toEqual({ scale: 1, x: -170, y: -80 });
    expect(panBy(zoomed, -30, -20, PHONE, CONTENT)).toEqual({ scale: 1, x: -230, y: -120 });
  });

  it('stops at the map edge', () => {
    expect(panBy(zoomed, 5000, 5000, PHONE, CONTENT)).toEqual({ scale: 1, x: 0, y: 0 });
  });
});

describe('board-viewport: zoom at a point', () => {
  const start = fitView(DESKTOP, CONTENT);

  it('keeps the world point under the pointer fixed', () => {
    const point = { x: 450, y: 208 };
    const before = toWorld(start, point);
    const zoomed = zoomAt(start, 2, point, DESKTOP, CONTENT);
    expect(zoomed.scale).toBeCloseTo(start.scale * 2, 10);
    const after = toWorld(zoomed, point);
    expect(after.x).toBeCloseTo(before.x, 6);
    expect(after.y).toBeCloseTo(before.y, 6);
  });

  it('also holds for an off-centre point once the map is zoomed in', () => {
    const mid = zoomAt(start, 3, { x: 450, y: 208 }, DESKTOP, CONTENT);
    const point = { x: 200, y: 120 };
    const before = toWorld(mid, point);
    const zoomed = zoomAt(mid, 1.4, point, DESKTOP, CONTENT);
    const after = toWorld(zoomed, point);
    expect(after.x).toBeCloseTo(before.x, 6);
    expect(after.y).toBeCloseTo(before.y, 6);
  });

  it('never zooms past 5x fit nor below fit', () => {
    const { min, max } = scaleLimits(DESKTOP, CONTENT);
    expect(zoomAt(start, 1000, { x: 10, y: 10 }, DESKTOP, CONTENT).scale).toBeCloseTo(max, 10);
    expect(zoomAt(start, 0.001, { x: 10, y: 10 }, DESKTOP, CONTENT).scale).toBeCloseTo(min, 10);
  });

  it('zooming out from a zoomed-in corner comes back centred on fit', () => {
    const corner = zoomAt(start, 4, { x: 0, y: 0 }, DESKTOP, CONTENT);
    const out = zoomAt(corner, 0.001, { x: 0, y: 0 }, DESKTOP, CONTENT);
    expect(out).toEqual(fitView(DESKTOP, CONTENT));
  });

  it('the button step is a real zoom in and out', () => {
    expect(BUTTON_ZOOM_STEP).toBeGreaterThan(1);
    const bigger = zoomAt(start, BUTTON_ZOOM_STEP, { x: 450, y: 208 }, DESKTOP, CONTENT);
    expect(bigger.scale).toBeCloseTo(start.scale * BUTTON_ZOOM_STEP, 10);
    const back = zoomAt(bigger, 1 / BUTTON_ZOOM_STEP, { x: 450, y: 208 }, DESKTOP, CONTENT);
    expect(back.scale).toBeCloseTo(start.scale, 10);
  });
});

describe('board-viewport: pinch', () => {
  const start = fitView(DESKTOP, CONTENT);
  const a = { x: 400, y: 200 };
  const b = { x: 500, y: 200 };

  it('measures distance and midpoint', () => {
    expect(distance({ x: 0, y: 0 }, { x: 3, y: 4 })).toBe(5);
    expect(midpoint({ x: 0, y: 0 }, { x: 10, y: 20 })).toEqual({ x: 5, y: 10 });
  });

  it('fingers moving apart zoom in by the ratio of the distances, around the midpoint', () => {
    const next: [typeof a, typeof b] = [{ x: 350, y: 200 }, { x: 550, y: 200 }]; // 100 -> 200
    const zoomed = pinchStep(start, [a, b], next, DESKTOP, CONTENT);
    expect(zoomed.scale).toBeCloseTo(start.scale * 2, 10);
    const mid = midpoint(a, b);
    const worldBefore = toWorld(start, mid);
    const worldAfter = toWorld(zoomed, midpoint(next[0], next[1]));
    expect(worldAfter.x).toBeCloseTo(worldBefore.x, 6);
    expect(worldAfter.y).toBeCloseTo(worldBefore.y, 6);
  });

  it('fingers coming together zoom out (down to fit)', () => {
    const zoomed = zoomAt(start, 4, { x: 450, y: 208 }, DESKTOP, CONTENT);
    const out = pinchStep(zoomed, [{ x: 350, y: 200 }, { x: 550, y: 200 }], [a, b], DESKTOP, CONTENT);
    expect(out.scale).toBeCloseTo(zoomed.scale / 2, 10);
  });

  it('two fingers moving together at the same distance pan without zooming', () => {
    const zoomed = zoomAt(start, 4, { x: 450, y: 208 }, DESKTOP, CONTENT);
    const moved = pinchStep(
      zoomed,
      [a, b],
      [
        { x: 410, y: 210 },
        { x: 510, y: 210 },
      ],
      DESKTOP,
      CONTENT,
    );
    expect(moved.scale).toBeCloseTo(zoomed.scale, 10);
    expect(moved.x).toBeCloseTo(zoomed.x + 10, 6);
    expect(moved.y).toBeCloseTo(zoomed.y + 10, 6);
  });

  it('fingers at the same spot (zero distance) do not divide by zero', () => {
    const zoomed = pinchStep(start, [a, a], [a, b], DESKTOP, CONTENT);
    expect(Number.isFinite(zoomed.scale)).toBe(true);
    expect(zoomed.scale).toBeCloseTo(start.scale, 10);
  });
});

describe('board-viewport: wheel, double tap, drag threshold, keys', () => {
  it('wheel up zooms in, wheel down zooms out, symmetric', () => {
    expect(wheelFactor(-100, 0)).toBeGreaterThan(1);
    expect(wheelFactor(100, 0)).toBeLessThan(1);
    expect(wheelFactor(-100, 0) * wheelFactor(100, 0)).toBeCloseTo(1, 10);
    expect(wheelFactor(0, 0)).toBe(1);
  });

  it('line-mode wheels (Firefox) count as bigger steps than pixel mode', () => {
    expect(wheelFactor(-3, 1)).toBeGreaterThan(wheelFactor(-3, 0));
  });

  it('a single huge wheel delta is limited', () => {
    expect(wheelFactor(-100000, 0)).toBeCloseTo(wheelFactor(-300, 0), 10);
  });

  it('double tap zooms in at the point, and from the top zoom goes back to fit', () => {
    const start = fitView(DESKTOP, CONTENT);
    const point = { x: 300, y: 100 };
    const zoomed = doubleTapView(start, point, DESKTOP, CONTENT);
    expect(zoomed.scale).toBeCloseTo(start.scale * 2, 10);
    const world = toWorld(start, point);
    expect(toWorld(zoomed, point).x).toBeCloseTo(world.x, 6);
    const top = zoomAt(start, 1000, point, DESKTOP, CONTENT);
    expect(doubleTapView(top, point, DESKTOP, CONTENT)).toEqual(fitView(DESKTOP, CONTENT));
  });

  it('a drag only counts after moving more than 6px', () => {
    expect(DRAG_THRESHOLD_PX).toBe(6);
    expect(exceedsDragThreshold({ x: 10, y: 10 }, { x: 13, y: 12 })).toBe(false);
    expect(exceedsDragThreshold({ x: 10, y: 10 }, { x: 10, y: 16 })).toBe(false); // exactly 6
    expect(exceedsDragThreshold({ x: 10, y: 10 }, { x: 10, y: 17 })).toBe(true);
    expect(exceedsDragThreshold({ x: 0, y: 0 }, { x: 5, y: 5 })).toBe(true); // diagonal 7.07
  });

  it('maps keys to actions: + - 0 and the arrows', () => {
    expect(keyAction('+')).toEqual({ kind: 'zoom', factor: BUTTON_ZOOM_STEP });
    expect(keyAction('=')).toEqual({ kind: 'zoom', factor: BUTTON_ZOOM_STEP });
    expect(keyAction('-')).toEqual({ kind: 'zoom', factor: 1 / BUTTON_ZOOM_STEP });
    expect(keyAction('_')).toEqual({ kind: 'zoom', factor: 1 / BUTTON_ZOOM_STEP });
    expect(keyAction('0')).toEqual({ kind: 'fit' });
    expect(keyAction('ArrowLeft')).toMatchObject({ kind: 'pan', dx: expect.any(Number), dy: 0 });
    const left = keyAction('ArrowLeft');
    const right = keyAction('ArrowRight');
    const up = keyAction('ArrowUp');
    const down = keyAction('ArrowDown');
    // the view moves towards the arrow: the map slides the other way
    expect(left && left.kind === 'pan' && left.dx).toBeGreaterThan(0);
    expect(right && right.kind === 'pan' && right.dx).toBeLessThan(0);
    expect(up && up.kind === 'pan' && up.dy).toBeGreaterThan(0);
    expect(down && down.kind === 'pan' && down.dy).toBeLessThan(0);
    expect(keyAction('a')).toBeNull();
    expect(keyAction('Enter')).toBeNull();
    expect(keyAction(' ')).toBeNull();
  });
});

describe('board-viewport: reveal a point and transform', () => {
  it('shifts the view just enough to bring an off-screen world point into the margin', () => {
    const zoomed = { scale: 1, x: 0, y: 0 };
    // world (900, 100) is at screen x=900: outside a 375px box
    const shifted = revealPoint(zoomed, { x: 900, y: 100 }, PHONE, CONTENT, 40);
    expect(shifted.x + 900 * shifted.scale).toBeCloseTo(375 - 40, 6);
    expect(shifted.y).toBe(0);
  });

  it('leaves the view alone when the point is already visible', () => {
    const view = { scale: 1, x: -100, y: -50 };
    expect(revealPoint(view, { x: 300, y: 200 }, PHONE, CONTENT, 40)).toEqual(view);
  });

  it('an out-of-view point on the other side shifts the other way', () => {
    const view = { scale: 1, x: -800, y: 0 };
    const shifted = revealPoint(view, { x: 100, y: 100 }, PHONE, CONTENT, 40);
    expect(shifted.x + 100 * shifted.scale).toBeCloseTo(40, 6);
  });

  it('builds the SVG transform for the world group', () => {
    expect(viewTransform({ scale: 2, x: -10, y: 5 })).toBe('translate(-10 5) scale(2)');
    expect(viewTransform({ scale: 0.5, x: 0, y: 12.5 })).toBe('translate(0 12.5) scale(0.5)');
  });
});

describe('board-viewport: aspect ratio of the box (CSS value derived from the geometry)', () => {
  it('is "<width> / <height>" of the content', () => {
    expect(aspectRatioValue(CONTENT)).toBe('1872 / 864');
    expect(aspectRatioValue({ width: 100, height: 50 })).toBe('100 / 50');
  });

  it('falls back to a safe ratio for a content without size', () => {
    expect(aspectRatioValue({ width: 0, height: 0 })).toBe('1 / 1');
    expect(aspectRatioValue({ width: 10, height: 0 })).toBe('1 / 1');
  });
});

describe('board-viewport: shouldShowLabels (territory names need a readable size)', () => {
  it('the threshold is about 7 CSS px', () => {
    expect(MIN_LABEL_PX).toBe(7);
  });

  it('hides the names when the effective font is smaller than the threshold', () => {
    expect(shouldShowLabels(0.135, 19)).toBe(false); // a 320 px phone, fitted: 2.6 px
    expect(shouldShowLabels(0.164, 19)).toBe(false); // 375 px: 3.1 px
    expect(shouldShowLabels(6.9 / 19, 19)).toBe(false);
  });

  it('shows them from the threshold up (desktop fit, fullscreen, zoomed)', () => {
    expect(shouldShowLabels(7 / 19, 19)).toBe(true);
    expect(shouldShowLabels(0.59, 19)).toBe(true); // desktop: 11 px
    expect(shouldShowLabels(0.164 * MAX_ZOOM_FACTOR, 19)).toBe(true); // a phone zoomed to the maximum
  });

  it('depends on the font size of the label: a smaller one needs more scale', () => {
    expect(shouldShowLabels(0.4, 19)).toBe(true); // 7.6 px
    expect(shouldShowLabels(0.4, 15)).toBe(false); // 6 px
  });

  it('is monotone in the scale', () => {
    let shown = false;
    for (let scale = 0.05; scale <= 3; scale += 0.05) {
      const now = shouldShowLabels(scale, 19);
      expect(now || !shown).toBe(true); // once shown it stays shown
      shown = shown || now;
    }
  });

  it('never shows anything for a scale or a font that is not positive and finite', () => {
    for (const bad of [0, -1, NaN, Infinity]) {
      expect(shouldShowLabels(bad, 19)).toBe(false);
      expect(shouldShowLabels(1, bad)).toBe(false);
    }
  });

  it('the minimum is a parameter', () => {
    expect(shouldShowLabels(0.2, 19, 3)).toBe(true);
    expect(shouldShowLabels(0.2, 19, 4)).toBe(false);
  });
});
