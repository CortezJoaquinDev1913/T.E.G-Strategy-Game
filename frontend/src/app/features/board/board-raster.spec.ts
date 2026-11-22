import { Cell, cellDistance, rasterizeStepPath, sharedEdgePairs } from './board-raster';

const sorted = (cells: readonly Cell[]) => cells.map(([x, y]) => `${x},${y}`).sort();

describe('rasterizeStepPath (axis-aligned pixel outline -> grid cells)', () => {
  it('a rectangle gives every cell it covers (path units / cell size)', () => {
    const cells = rasterizeStepPath('M16 8L40 8L40 24L16 24Z', 8);
    expect(sorted(cells)).toEqual(['2,1', '2,2', '3,1', '3,2', '4,1', '4,2']);
  });

  it('an L shape leaves the notch empty', () => {
    const cells = rasterizeStepPath('M0 0L16 0L16 8L8 8L8 16L0 16Z', 8);
    expect(sorted(cells)).toEqual(['0,0', '0,1', '1,0']);
  });

  it('the orientation of the loop does not matter', () => {
    const clockwise = rasterizeStepPath('M0 0L16 0L16 8L0 8Z', 8);
    const counter = rasterizeStepPath('M0 0L0 8L16 8L16 0Z', 8);
    expect(sorted(clockwise)).toEqual(['0,0', '1,0']);
    expect(sorted(counter)).toEqual(sorted(clockwise));
  });

  it('a second loop inside the first is a hole (even-odd)', () => {
    const cells = rasterizeStepPath('M0 0L24 0L24 24L0 24Z M8 8L8 16L16 16L16 8Z', 8);
    expect(cells.length).toBe(8);
    expect(sorted(cells)).not.toContain('1,1');
  });

  it('two separate loops give the cells of both', () => {
    const cells = rasterizeStepPath('M0 0L8 0L8 8L0 8Z M24 24L32 24L32 32L24 32Z', 8);
    expect(sorted(cells)).toEqual(['0,0', '3,3']);
  });

  it('refuses a diagonal edge: the board is a pixel grid', () => {
    expect(() => rasterizeStepPath('M0 0L16 8L0 8Z', 8)).toThrow(/axis-aligned/);
  });

  it('refuses coordinates that are not whole cells', () => {
    expect(() => rasterizeStepPath('M0 0L12 0L12 8L0 8Z', 8)).toThrow(/multiple of the cell/);
  });
});

describe('sharedEdgePairs (which territories touch by an edge)', () => {
  const rect = (x0: number, y0: number, x1: number, y1: number): Cell[] => {
    const cells: Cell[] = [];
    for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) cells.push([x, y]);
    return cells;
  };

  it('two rectangles side by side touch; the pair key is sorted', () => {
    const pairs = sharedEdgePairs(
      new Map([
        ['zeta', rect(0, 0, 2, 2)],
        ['alfa', rect(2, 0, 4, 2)],
      ]),
    );
    expect([...pairs]).toEqual(['alfa|zeta']);
  });

  it('stacked rectangles touch too (the vertical neighbour)', () => {
    const pairs = sharedEdgePairs(new Map([['a', rect(0, 0, 2, 2)], ['b', rect(0, 2, 2, 4)]]));
    expect([...pairs]).toEqual(['a|b']);
  });

  it('a corner-only contact is NOT an edge (and a one-cell gap is not either)', () => {
    const corner = sharedEdgePairs(new Map([['a', rect(0, 0, 2, 2)], ['b', rect(2, 2, 4, 4)]]));
    expect(corner.size).toBe(0);
    const gap = sharedEdgePairs(new Map([['a', rect(0, 0, 2, 2)], ['b', rect(3, 0, 5, 2)]]));
    expect(gap.size).toBe(0);
  });

  it('finds every pair among three territories', () => {
    const pairs = sharedEdgePairs(new Map([['a', rect(0, 0, 2, 1)], ['b', rect(2, 0, 4, 1)], ['c', rect(0, 1, 4, 2)]]));
    expect([...pairs].sort()).toEqual(['a|b', 'a|c', 'b|c']);
  });

  it('a cell claimed by two territories is an error', () => {
    expect(() => sharedEdgePairs(new Map([['a', rect(0, 0, 2, 2)], ['b', rect(1, 1, 3, 3)]]))).toThrow(/both claim/);
  });
});

describe('cellDistance (Chebyshev distance between two sets of cells)', () => {
  it('touching cells are at distance 1 (no sea between)', () => {
    expect(cellDistance([[0, 0]], [[1, 0]])).toBe(1);
    expect(cellDistance([[0, 0]], [[1, 1]])).toBe(1); // diagonal corner
  });

  it('distance minus one is the number of sea cells between them', () => {
    expect(cellDistance([[0, 0]], [[3, 0]])).toBe(3); // 2 sea cells
    // the closest pair wins: (0,4)-(2,5) is 2 apart, every other pair is further
    expect(cellDistance([[0, 0], [0, 4]], [[2, 5], [9, 0]])).toBe(2);
  });
});
