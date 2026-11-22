/*
 * Rasterizes the stepped outlines of the board back into grid cells, so the app can CHECK the geometry itself (adjacency, gaps) and
 * place the sea waves, instead of trusting the generator. Pure functions.
 * An outline is made of axis-aligned segments between multiples of the cell size ("M16 8L40 8L40 24L16 24Z", possibly several
 * loops; holes follow the even-odd rule).
 */

/** A grid cell `[column, row]`. */
export type Cell = readonly [number, number];

/** `a|b` with the two ids sorted. */
const pairKey = (a: string, b: string): string => (a < b ? `${a}|${b}` : `${b}|${a}`);

/** Vertical edges of the outline in CELL units: `[x, yTop, yBottom]`. */
function verticalEdges(d: string, cell: number): [number, number, number][] {
  const edges: [number, number, number][] = [];
  const toCell = (value: number): number => {
    if (!Number.isInteger(value / cell)) throw new Error(`coordinate ${value} is not a multiple of the cell size ${cell}`);
    return value / cell;
  };
  for (const loop of d.split(/(?=M)/).filter((part) => part.trim() !== '')) {
    const points = [...loop.matchAll(/(-?\d+(?:\.\d+)?)[ ,](-?\d+(?:\.\d+)?)/g)].map((m) => [toCell(Number(m[1])), toCell(Number(m[2]))] as const);
    for (let i = 0; i < points.length; i++) {
      const [x1, y1] = points[i];
      const [x2, y2] = points[(i + 1) % points.length]; // the loop closes (Z)
      if (x1 !== x2 && y1 !== y2) throw new Error(`the outline has a diagonal edge: it must be axis-aligned (${x1},${y1} -> ${x2},${y2})`);
      if (x1 === x2 && y1 !== y2) edges.push([x1, Math.min(y1, y2), Math.max(y1, y2)]);
    }
  }
  return edges;
}

/** The cells inside an outline (scanline at each row centre, even-odd). */
export function rasterizeStepPath(d: string, cell: number): Cell[] {
  const edges = verticalEdges(d, cell);
  if (edges.length === 0) return [];
  const rows = new Map<number, number[]>();
  for (const [x, top, bottom] of edges) {
    for (let y = top; y < bottom; y++) {
      const crossings = rows.get(y);
      if (crossings) crossings.push(x);
      else rows.set(y, [x]);
    }
  }
  const cells: Cell[] = [];
  for (const [y, crossings] of rows) {
    crossings.sort((p, q) => p - q);
    for (let i = 0; i + 1 < crossings.length; i += 2) {
      for (let x = crossings[i]; x < crossings[i + 1]; x++) cells.push([x, y]);
    }
  }
  return cells;
}

/** Every pair of territories that share at least one cell EDGE (corner contacts do not count). Keys are `a|b`, sorted. */
export function sharedEdgePairs(territories: ReadonlyMap<string, readonly Cell[]>): Set<string> {
  const owner = new Map<string, string>();
  for (const [id, cells] of territories) {
    for (const [x, y] of cells) {
      const at = `${x},${y}`;
      const previous = owner.get(at);
      if (previous !== undefined && previous !== id) throw new Error(`${previous} and ${id} both claim the cell ${at}`);
      owner.set(at, id);
    }
  }
  const pairs = new Set<string>();
  for (const [id, cells] of territories) {
    for (const [x, y] of cells) {
      for (const [dx, dy] of [[1, 0], [0, 1]]) {
        const other = owner.get(`${x + dx},${y + dy}`);
        if (other !== undefined && other !== id) pairs.add(pairKey(id, other));
      }
    }
  }
  return pairs;
}

/** Smallest Chebyshev distance between two sets of cells: 1 = touching, N = N-1 cells of sea between them. */
export function cellDistance(a: readonly Cell[], b: readonly Cell[]): number {
  let best = Infinity;
  for (const [x1, y1] of a) {
    for (const [x2, y2] of b) {
      const d = Math.max(Math.abs(x1 - x2), Math.abs(y1 - y2));
      if (d < best) best = d;
    }
  }
  return best;
}
