import { BOARD_GEOMETRY } from './board-geometry';
import { rasterizeStepPath } from './board-raster';

/*
 * The sparse wave glyphs of the sea. The generator (tools/board/build-board.mjs) scatters them with a fixed-seed generator
 * on the open-water cells and does not export them, so the app repeats the SAME algorithm over the rasterized outlines and
 * gets the same sea as the approved reference SVG (a test compares them one by one). Deterministic: no flicker between renders.
 */

export interface WavePosition {
  readonly x: number;
  readonly y: number;
}

export interface WaveGrid {
  readonly width: number;
  readonly height: number;
  readonly cell: number;
}

/** One glyph per this many cells. */
const CELLS_PER_WAVE = 200;
const MAX_ATTEMPTS = 4000;
/** Open water required around a glyph, in cells: columns -3..+4, rows -2..+2. */
const CLEAR_COLUMNS: readonly [number, number] = [-3, 4];
const CLEAR_ROWS: readonly [number, number] = [-2, 2];

/** Positions (viewBox units) of the wave glyphs, given which grid cells are land. */
export function wavePositions(isLand: (column: number, row: number) => boolean, grid: WaveGrid): WavePosition[] {
  let seed = 7;
  const random = (): number => {
    seed = (seed * 1103515245 + 12345) & 0x7fffffff;
    return seed / 0x7fffffff;
  };
  const target = Math.round((grid.width * grid.height) / CELLS_PER_WAVE);
  const waves: WavePosition[] = [];
  for (let attempt = 0; attempt < MAX_ATTEMPTS && waves.length < target; attempt++) {
    const x = Math.floor(random() * (grid.width - 4)) + 1;
    const y = Math.floor(random() * (grid.height - 3)) + 1;
    let open = true;
    for (let dy = CLEAR_ROWS[0]; dy <= CLEAR_ROWS[1] && open; dy++) {
      for (let dx = CLEAR_COLUMNS[0]; dx <= CLEAR_COLUMNS[1]; dx++) {
        if (isLand(x + dx, y + dy)) {
          open = false;
          break;
        }
      }
    }
    if (open) waves.push({ x: x * grid.cell, y: y * grid.cell });
  }
  return waves;
}

/** Three little arcs. */
export function waveGlyphPath(wave: WavePosition): string {
  return `M${wave.x} ${wave.y}q3 -3 6 0q3 3 6 0q3 -3 6 0`;
}

function computeBoardWaves(): WavePosition[] {
  const land = new Set<string>();
  for (const territory of BOARD_GEOMETRY.territories) {
    for (const [x, y] of rasterizeStepPath(territory.d, BOARD_GEOMETRY.grid.cell)) land.add(`${x},${y}`);
  }
  return wavePositions((x, y) => land.has(`${x},${y}`), BOARD_GEOMETRY.grid);
}

/** The waves of the 50-territory board (computed once, at load). */
export const BOARD_WAVES: readonly WavePosition[] = computeBoardWaves();
