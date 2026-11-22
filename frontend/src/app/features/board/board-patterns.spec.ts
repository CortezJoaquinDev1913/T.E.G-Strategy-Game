import { PLAYER_COLORS, PLAYER_VISUALS } from '../../shared/ui/player-shapes';
import { MIN_PATTERN_TILE_PX, PATTERN_TILE, patternId, patternScale } from './board-patterns';

describe('board patterns (colour is never the only cue)', () => {
  it('there is one distinct motif per player colour, the same as the player badge', () => {
    const motifs = PLAYER_COLORS.map((c) => PLAYER_VISUALS[c].pattern.id);
    expect(new Set(motifs).size).toBe(6);
    expect(motifs).toEqual(['dots', 'diagonal', 'crosshatch', 'horizontal', 'vertical', 'grid']);
  });

  it('pattern ids are unique per board instance and per colour', () => {
    expect(patternId(3, 'Azul')).toBe('board-3-pat-azul');
    expect(patternId(3, 'Magenta')).toBe('board-3-pat-magenta');
    expect(patternId(4, 'Azul')).not.toBe(patternId(3, 'Azul'));
    expect(new Set(PLAYER_COLORS.map((c) => patternId(1, c))).size).toBe(6);
  });

  it('zoomed in (tile bigger than the minimum on screen) the motif keeps its size', () => {
    expect(PATTERN_TILE).toBe(8);
    expect(patternScale(1)).toBe(1);
    expect(patternScale(2.4)).toBe(1);
    expect(patternScale(MIN_PATTERN_TILE_PX / PATTERN_TILE)).toBe(1);
  });

  it('zoomed out the motif is enlarged so its tile never drops below the minimum on screen (no shimmering)', () => {
    // scale 0.18 (a phone at fit): an 8-unit tile is 1.44px; it must be scaled up to MIN px
    const k = patternScale(0.18);
    expect(k).toBeGreaterThan(3);
    expect(k * PATTERN_TILE * 0.18).toBeCloseTo(MIN_PATTERN_TILE_PX, 10);
    expect(patternScale(0.1)).toBeGreaterThan(patternScale(0.18));
  });

  it('an invalid scale falls back to 1', () => {
    expect(patternScale(0)).toBe(1);
    expect(patternScale(Number.NaN)).toBe(1);
  });
});
