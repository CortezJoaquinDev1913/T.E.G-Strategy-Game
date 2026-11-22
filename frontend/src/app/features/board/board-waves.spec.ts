import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { BOARD_GEOMETRY } from './board-geometry';
import { rasterizeStepPath } from './board-raster';
import { BOARD_WAVES, waveGlyphPath, wavePositions } from './board-waves';

const { grid } = BOARD_GEOMETRY;

describe('sea waves (sparse glyphs in open water)', () => {
  it('there are about one per 200 cells: 126 on the 234x108 grid', () => {
    expect(BOARD_WAVES.length).toBe(Math.round((grid.width * grid.height) / 200));
    expect(BOARD_WAVES.length).toBe(126);
  });

  it('every glyph sits on the cell grid and inside the map', () => {
    for (const w of BOARD_WAVES) {
      expect(w.x % grid.cell).toBe(0);
      expect(w.y % grid.cell).toBe(0);
      expect(w.x).toBeGreaterThan(0);
      expect(w.x).toBeLessThan(grid.width * grid.cell);
      expect(w.y).toBeGreaterThan(0);
      expect(w.y).toBeLessThan(grid.height * grid.cell);
    }
  });

  it('no glyph touches land: the area around it is open sea, checked against the rasterized outlines', () => {
    const land = new Set<string>();
    for (const t of BOARD_GEOMETRY.territories) for (const [x, y] of rasterizeStepPath(t.d, grid.cell)) land.add(`${x},${y}`);
    expect(land.size).toBeGreaterThan(5000);
    for (const w of BOARD_WAVES) {
      const cx = w.x / grid.cell;
      const cy = w.y / grid.cell;
      for (let dy = -2; dy <= 2; dy++) for (let dx = -3; dx <= 4; dx++) expect(land.has(`${cx + dx},${cy + dy}`), `${cx},${cy}`).toBe(false);
    }
  });

  it('is deterministic: same occupancy, same waves (no random flicker between renders)', () => {
    expect(wavePositions(() => false, grid)).toEqual(wavePositions(() => false, grid));
    expect(BOARD_WAVES).toEqual(wavePositions((x, y) => land(x, y), grid));
  });

  it('land pushes waves away: a fully occupied map has none, an empty one has the target count', () => {
    expect(wavePositions(() => true, grid)).toEqual([]);
    expect(wavePositions(() => false, grid).length).toBe(126);
  });

  it('matches the waves of the approved reference SVG docs/tablero/tablero-50.svg one by one', () => {
    const svg = readFileSync(join(process.cwd(), '..', 'docs', 'tablero', 'tablero-50.svg'), 'utf8');
    const reference = [...svg.matchAll(/<path d="M(\d+) (\d+)q3 -3 6 0q3 3 6 0q3 -3 6 0"/g)].map((m) => ({ x: Number(m[1]), y: Number(m[2]) }));
    expect(reference.length).toBe(126);
    expect(BOARD_WAVES.map(({ x, y }) => ({ x, y }))).toEqual(reference);
  });

  it('draws the glyph as three little arcs from its position', () => {
    expect(waveGlyphPath({ x: 80, y: 40 })).toBe('M80 40q3 -3 6 0q3 3 6 0q3 -3 6 0');
  });
});

// the same occupancy the module derives, rebuilt here from the outlines
function land(x: number, y: number): boolean {
  return LAND.has(`${x},${y}`);
}
const LAND = new Set<string>();
for (const t of BOARD_GEOMETRY.territories) for (const [x, y] of rasterizeStepPath(t.d, grid.cell)) LAND.add(`${x},${y}`);
