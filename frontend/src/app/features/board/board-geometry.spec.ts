import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { BOARD_GEOMETRY } from './board-geometry';
import { Cell, cellDistance, rasterizeStepPath, sharedEdgePairs } from './board-raster';

// Spec U4 / task 15.2: the board drawn in the app must agree with docs/mapa.json (the single source of adjacencies).
interface MapaJson {
  territories: { id: string; name: string; continent: string }[];
  borders: { a: string; b: string; type: 'land' | 'bridge' }[];
}
const mapa = JSON.parse(readFileSync(join(process.cwd(), '..', 'docs', 'mapa.json'), 'utf8')) as MapaJson;

const key = (a: string, b: string) => [a, b].sort().join('|');
const land = mapa.borders.filter((b) => b.type === 'land');
const bridges = mapa.borders.filter((b) => b.type === 'bridge');
const geometry = BOARD_GEOMETRY;
const byId = new Map(geometry.territories.map((t) => [t.id, t]));
const { width: VW, height: VH } = geometry.viewBox;

describe('board geometry vs docs/mapa.json: territories', () => {
  it('mapa.json has what the test expects (50 territories, 63 land borders, 23 bridges)', () => {
    expect(mapa.territories.length).toBe(50);
    expect(land.length).toBe(63);
    expect(bridges.length).toBe(23);
  });

  it('the id set is exactly the 50 ids of mapa.json: none missing, none extra', () => {
    const expected = mapa.territories.map((t) => t.id).sort();
    const actual = geometry.territories.map((t) => t.id).sort();
    expect(actual.filter((id) => !expected.includes(id)), 'extra ids').toEqual([]);
    expect(expected.filter((id) => !actual.includes(id)), 'missing ids').toEqual([]);
    expect(actual).toEqual(expected);
    expect(new Set(actual).size).toBe(50);
    expect(geometry.territoryCount).toBe(50);
  });

  it('the data file carries no colours (they live in tokens.css)', () => {
    const text = readFileSync(join(process.cwd(), 'src', 'app', 'features', 'board', 'data', 'board-geometry.json'), 'utf8');
    expect(text).not.toMatch(/#[0-9a-fA-F]{3,8}\b/);
    expect(text).not.toMatch(/\b(?:rgba?|hsla?)\(/);
  });

  it('every territory has the name and continent of mapa.json', () => {
    for (const t of mapa.territories) {
      const g = byId.get(t.id)!;
      expect(g.name, t.id).toBe(t.name);
      expect(g.continent, t.id).toBe(t.continent);
    }
  });

  it('every territory has a non-empty outline and its label and counter inside the viewBox', () => {
    for (const t of geometry.territories) {
      expect(t.d.length, `${t.id} d`).toBeGreaterThan(10);
      expect(t.d.startsWith('M'), `${t.id} d starts with M`).toBe(true);
      for (const [name, p] of [['labelPos', t.labelPos], ['counterPos', t.counterPos]] as const) {
        expect(p.x, `${t.id} ${name}.x`).toBeGreaterThan(0);
        expect(p.x, `${t.id} ${name}.x`).toBeLessThan(VW);
        expect(p.y, `${t.id} ${name}.y`).toBeGreaterThan(0);
        expect(p.y, `${t.id} ${name}.y`).toBeLessThan(VH);
      }
      expect(['start', 'middle', 'end'], `${t.id} anchor`).toContain(t.labelPos.anchor);
    }
  });
});

describe('board geometry vs docs/mapa.json: connections and routes', () => {
  const asSet = (list: readonly { a: string; b: string; type: string }[]) => new Set(list.map((c) => `${key(c.a, c.b)}:${c.type}`));

  it('connections equal the borders of mapa.json as sets (same pairs, same land/bridge type)', () => {
    const expected = asSet(mapa.borders);
    const actual = asSet(geometry.connections);
    expect([...actual].filter((c) => !expected.has(c)), 'extra connections').toEqual([]);
    expect([...expected].filter((c) => !actual.has(c)), 'missing connections').toEqual([]);
    expect(geometry.connections.length).toBe(mapa.borders.length); // no duplicates
  });

  it('there is exactly one route per bridge, 23 in all, each with 2 ports', () => {
    expect(geometry.routes.length).toBe(23);
    const routeKeys = geometry.routes.map((r) => key(r.a, r.b)).sort();
    expect(routeKeys).toEqual(bridges.map((b) => key(b.a, b.b)).sort());
    expect(new Set(routeKeys).size).toBe(23);
    for (const r of geometry.routes) {
      expect(r.ports.length, r.id).toBe(2);
      expect(r.paths.length, r.id).toBeGreaterThan(0);
      expect(r.id).toBe(`route-${r.a}-${r.b}`);
      for (const p of r.ports) {
        expect(p.x, r.id).toBeGreaterThan(0);
        expect(p.x, r.id).toBeLessThan(VW);
        expect(p.y, r.id).toBeGreaterThan(0);
        expect(p.y, r.id).toBeLessThan(VH);
      }
    }
  });

  it('exactly 2 routes wrap around the map edge: alaska|kamchatka and australia|chile', () => {
    const wraps = geometry.routes.filter((r) => r.wrap);
    expect(wraps.map((r) => key(r.a, r.b)).sort()).toEqual(['alaska|kamchatka', 'australia|chile']);
    for (const r of geometry.routes.filter((x) => !x.wrap)) {
      expect(r.labels, r.id).toEqual([]);
      expect(r.paths.length, r.id).toBe(1);
    }
  });

  it('each wrap route has 2 labels naming the OTHER territory, on the edge where you leave the map', () => {
    for (const r of geometry.routes.filter((x) => x.wrap)) {
      const nameA = byId.get(r.a)!.name.toUpperCase();
      const nameB = byId.get(r.b)!.name.toUpperCase();
      expect(r.labels.length, r.id).toBe(2);
      expect(r.labels.map((l) => l.text).sort(), r.id).toEqual([nameA, nameB].sort());
      expect(r.paths.length, r.id).toBe(2);
      expect(r.marks.length, r.id).toBe(2);
      // the label on the LEFT edge names the territory that is on the right side of the map, and the other way round
      const centreX = (id: string) => {
        const xs = [...byId.get(id)!.d.matchAll(/[ML]\s*(-?\d+(?:\.\d+)?)/g)].map((m) => Number(m[1]));
        return (Math.min(...xs) + Math.max(...xs)) / 2;
      };
      const [leftLabel, rightLabel] = [...r.labels].sort((p, q) => p.x - q.x);
      const leftTerritory = centreX(r.a) < centreX(r.b) ? r.a : r.b;
      const rightTerritory = leftTerritory === r.a ? r.b : r.a;
      expect(leftLabel.text, r.id).toBe(byId.get(rightTerritory)!.name.toUpperCase());
      expect(rightLabel.text, r.id).toBe(byId.get(leftTerritory)!.name.toUpperCase());
      expect(leftLabel.anchor, r.id).toBe('start');
      expect(rightLabel.anchor, r.id).toBe('end');
    }
  });
});

describe('board geometry vs docs/mapa.json: GEOMETRIC adjacency, recomputed here from the outlines', () => {
  const cell = geometry.grid.cell;
  const cells = new Map<string, Cell[]>(geometry.territories.map((t) => [t.id, rasterizeStepPath(t.d, cell)]));

  it('the viewBox is the grid times the cell size', () => {
    expect(VW).toBe(geometry.grid.width * cell);
    expect(VH).toBe(geometry.grid.height * cell);
  });

  it('every outline rasterizes to a non-empty set of cells, matching the "cells" count of the file', () => {
    for (const t of geometry.territories) {
      const list = cells.get(t.id)!;
      expect(list.length, t.id).toBeGreaterThan(0);
      expect(list.length, `${t.id} cells`).toBe(t.cells);
      for (const [x, y] of list) {
        expect(x >= 0 && x < geometry.grid.width && y >= 0 && y < geometry.grid.height, `${t.id} inside the grid`).toBe(true);
      }
    }
  });

  it('two territories share a cell edge IF AND ONLY IF their pair is a LAND border in mapa.json', () => {
    const touching = sharedEdgePairs(cells);
    const expected = new Set(land.map((b) => key(b.a, b.b)));
    expect([...touching].filter((p) => !expected.has(p)), 'touch but are not a land border').toEqual([]);
    expect([...expected].filter((p) => !touching.has(p)), 'land border without a shared edge').toEqual([]);
    expect(touching.size).toBe(63);
  });

  it('every bridge pair has at least 2 sea cells between (cell distance >= 3)', () => {
    for (const b of bridges) {
      const distance = cellDistance(cells.get(b.a)!, cells.get(b.b)!);
      expect(distance, `${b.a} - ${b.b}`).toBeGreaterThanOrEqual(3);
    }
  });

  it('no other pair is closer than 2 sea cells either (no corner contacts, no 1-cell channels)', () => {
    const landKeys = new Set(land.map((b) => key(b.a, b.b)));
    const ids = geometry.territories.map((t) => t.id);
    const tooClose: string[] = [];
    for (let i = 0; i < ids.length; i++) {
      for (let j = i + 1; j < ids.length; j++) {
        if (landKeys.has(key(ids[i], ids[j]))) continue;
        if (cellDistance(cells.get(ids[i])!, cells.get(ids[j])!) < 3) tooClose.push(`${ids[i]}|${ids[j]}`);
      }
    }
    expect(tooClose).toEqual([]);
  });

  it('each territory is one connected region (no stray island of cells)', () => {
    for (const t of geometry.territories) {
      const set = new Set(cells.get(t.id)!.map(([x, y]) => `${x},${y}`));
      const first = [...set][0].split(',').map(Number);
      const seen = new Set([[first[0], first[1]].join(',')]);
      const stack = [[first[0], first[1]]];
      while (stack.length) {
        const [x, y] = stack.pop()!;
        for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
          const k = `${x + dx},${y + dy}`;
          if (set.has(k) && !seen.has(k)) {
            seen.add(k);
            stack.push([x + dx, y + dy]);
          }
        }
      }
      expect(seen.size, t.id).toBe(set.size);
    }
  });

  it('the army counter of every territory sits on one of its own cells', () => {
    const owner = new Map<string, string>();
    for (const [id, list] of cells) for (const [x, y] of list) owner.set(`${x},${y}`, id);
    for (const t of geometry.territories) {
      const c = owner.get(`${Math.floor(t.counterPos.x / cell)},${Math.floor(t.counterPos.y / cell)}`);
      expect(c, `${t.id} counter`).toBe(t.id);
    }
  });
});
