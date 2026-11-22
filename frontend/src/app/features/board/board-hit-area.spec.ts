import { HIT_MAX_RADIUS, HIT_SMALL_CELLS, HIT_TARGET_PX, hitRadius } from './board-hit-area';

describe('hitRadius (invisible tap target around a small territory)', () => {
  it('is half the 44px target divided by the scale: 22 CSS px at any zoom', () => {
    expect(HIT_TARGET_PX).toBe(44);
    // scale 1: 22 units; scale 0.8: 27.5 units (still under the cap)
    expect(hitRadius(1, 50)).toBeCloseTo(22, 10);
    expect(hitRadius(0.8, 50)).toBeCloseTo(27.5, 10);
    // on screen the radius is always 22px while uncapped
    expect(hitRadius(0.8, 50) * 0.8).toBeCloseTo(22, 10);
  });

  it('is capped so that a zoomed-out map does not hand a whole ocean to one island', () => {
    expect(hitRadius(0.18, 50)).toBe(HIT_MAX_RADIUS);
    expect(hitRadius(0.01, 50)).toBe(HIT_MAX_RADIUS);
    expect(HIT_MAX_RADIUS).toBeGreaterThan(22 / 1.5); // above the radius at 1.5x zoom: the cap only bites zoomed out
  });

  it('only small territories get one (fewer cells than the threshold)', () => {
    expect(HIT_SMALL_CELLS).toBe(110);
    expect(hitRadius(1, HIT_SMALL_CELLS - 1)).toBeGreaterThan(0);
    expect(hitRadius(1, HIT_SMALL_CELLS)).toBe(0);
    expect(hitRadius(1, 433)).toBe(0); // Rusia
  });

  it('zooming in shrinks it in world units, down to a tiny circle', () => {
    expect(hitRadius(4, 50)).toBeCloseTo(5.5, 10);
    expect(hitRadius(4, 50)).toBeLessThan(hitRadius(1, 50));
  });

  it('an invalid scale gives no circle instead of Infinity or NaN', () => {
    expect(hitRadius(0, 50)).toBe(0);
    expect(hitRadius(-1, 50)).toBe(0);
    expect(hitRadius(Number.NaN, 50)).toBe(0);
  });
});
