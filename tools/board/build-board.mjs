// Generador del tablero: cuadrícula de píxeles -> SVG por capas + JSON + tabla.
// Uso (desde la raíz del repo):
//   node tools/board/build-board.mjs            # tablero completo (world-50.shapes.mjs)
//   node tools/board/build-board.mjs pilot-12   # piloto de 12 territorios
// Sale con código 1 si las adyacencias del dibujo no coinciden con docs/mapa.json.

import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
const slug = process.argv[2] ?? 'world-50';
const S = await import(pathToFileURL(resolve(dirname(fileURLToPath(import.meta.url)), `${slug}.shapes.mjs`)).href);
const OUT = resolve(ROOT, 'docs', 'tablero');
mkdirSync(OUT, { recursive: true });

const { width: W, height: H, cell: C } = S.GRID;
const META = S.META ?? { base: slug, title: slug, short: slug };
const [DX, DY] = S.OFFSET ?? [0, 0];
const LABEL_OVERRIDES = S.LABEL_OVERRIDES ?? {}, COUNTER_OVERRIDES = S.COUNTER_OVERRIDES ?? {}, ROUTE_OVERRIDES = S.ROUTE_OVERRIDES ?? {};
const CONFIRMED = S.CONFIRMED_BY_RULEBOOK ?? new Set(), WRAPS = new Set(S.WRAPS ?? []);
const map = JSON.parse(readFileSync(resolve(ROOT, 'docs', 'mapa.json'), 'utf8'));
const ids = Object.keys(S.SHAPES);
const byId = new Map(map.territories.map((t) => [t.id, t]));
function fail(msg) { console.error('ERROR: ' + msg); process.exit(1); }
for (const id of ids) if (!byId.has(id)) fail(`id fuera del catálogo: ${id}`);
const key = (a, b) => [a, b].sort().join('|');

// ---------- 1. Rasterización (polígonos o uniones de rectángulos) ----------
const owner = Array.from({ length: H }, () => Array(W).fill(null));
const inPoly = (px, py, poly) => {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, yi] = poly[i], [xj, yj] = poly[j];
    if ((yi > py) !== (yj > py) && px < ((xj - xi) * (py - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
};
const overlaps = [];
const put = (x, y, id) => {
  if (x < 0 || y < 0 || x >= W || y >= H) fail(`${id}: celda fuera de la cuadrícula (${x},${y})`);
  if (owner[y][x] && owner[y][x] !== id) overlaps.push(`${owner[y][x]}/${id}@${x},${y}`); else owner[y][x] = id;
};
for (const id of ids) {
  const sh = S.SHAPES[id];
  if (Array.isArray(sh)) {
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) if (inPoly(x + 0.5 - DX, y + 0.5 - DY, sh)) put(x, y, id);
  } else {
    for (const [x0, y0, x1, y1] of sh.rects) for (let y = y0 + DY; y < y1 + DY; y++) for (let x = x0 + DX; x < x1 + DX; x++) put(x, y, id);
  }
}
if (overlaps.length) fail('formas que se pisan: ' + overlaps.slice(0, 8).join('; '));
const at = (x, y) => (x < 0 || y < 0 || x >= W || y >= H ? null : owner[y][x]);
const N4 = [[1, 0], [-1, 0], [0, 1], [0, -1]];
const cellsOf = (id) => { const l = []; for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) if (owner[y][x] === id) l.push([x, y]); return l; };

// ---------- 2. Adyacencia esperada (docs/mapa.json) ----------
const expectedLand = new Set(), expectedBridge = new Set();
for (const b of map.borders) {
  if (!S.SHAPES[b.a] || !S.SHAPES[b.b]) continue;
  (b.type === 'land' ? expectedLand : expectedBridge).add(key(b.a, b.b));
}
const touchCount = () => {
  const m = new Map();
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const a = owner[y][x]; if (!a) continue;
    for (const [dx, dy] of [[1, 0], [0, 1]]) { const b = at(x + dx, y + dy); if (b && b !== a) m.set(key(a, b), (m.get(key(a, b)) ?? 0) + 1); }
  }
  return m;
};
const connected = (id) => {
  const list = cellsOf(id); if (!list.length) return false;
  const seen = new Set([list[0].join(',')]); const st = [list[0]];
  while (st.length) { const [x, y] = st.pop(); for (const [dx, dy] of N4) { const nx = x + dx, ny = y + dy; if (at(nx, ny) === id && !seen.has(nx + ',' + ny)) { seen.add(nx + ',' + ny); st.push([nx, ny]); } } }
  return seen.size === list.length;
};
const gapOf = (a, b) => {
  let best = Infinity; const ca = cellsOf(a), cb = cellsOf(b);
  for (const [x1, y1] of ca) for (const [x2, y2] of cb) { const d = Math.max(Math.abs(x1 - x2), Math.abs(y1 - y2)); if (d < best) best = d; }
  return best - 1;
};
function validate(label) {
  const errors = [];
  for (const id of ids) if (!connected(id)) errors.push(`${id}: vacío o no conexo`);
  const tc = touchCount();
  for (const k of expectedLand) if (!tc.has(k)) errors.push(`frontera terrestre sin contacto: ${k}`);
  for (const k of tc.keys()) if (!expectedLand.has(k)) errors.push(`contacto que NO es frontera terrestre en mapa.json: ${k}`);
  const gaps = {};
  for (let i = 0; i < ids.length; i++) for (let j = i + 1; j < ids.length; j++) {
    const k = key(ids[i], ids[j]); if (expectedLand.has(k)) continue;
    const g = gapOf(ids[i], ids[j]);
    if (expectedBridge.has(k)) gaps[k] = g;
    if (g < 2) errors.push(`${k}: separación por mar de ${g} celda(s) (mínimo 2)`);
  }
  if (errors.length) { console.error(`VALIDACIÓN FALLIDA (${label}):\n- ` + errors.join('\n- ')); process.exit(1); }
  return gaps;
}
validate('formas base');

// ---------- 3. Erosión de costas (suaviza esquinas sin romper contactos) ----------
if (S.ROUGHEN) {
  let seed = 12345; const rnd = () => (seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff;
  const base = new Map(ids.map((id) => [id, cellsOf(id).length]));
  const size = new Map(base);
  for (let pass = 0; pass < (S.ROUGHEN.passes ?? 2); pass++) {
    const tc = touchCount();
    const order = []; for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) if (owner[y][x]) order.push([x, y]);
    for (let i = order.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [order[i], order[j]] = [order[j], order[i]]; }
    for (const [x, y] of order) {
      const t = owner[y][x]; if (!t || rnd() > (S.ROUGHEN.prob ?? 0.6)) continue;
      const sea = N4.filter(([dx, dy]) => at(x + dx, y + dy) === null);
      if (sea.length < 2) continue;
      const hasPerp = sea.some(([ax, ay]) => sea.some(([bx, by]) => ax * bx + ay * by === 0));
      if (!hasPerp) continue;
      if (size.get(t) - 1 < base.get(t) * (S.ROUGHEN.floor ?? 0.86)) continue;
      const mates = N4.filter(([dx, dy]) => at(x + dx, y + dy) === t);
      if (mates.length === 2) { // los dos vecinos propios deben seguir unidos por la diagonal
        const [m1, m2] = mates; if (at(x + m1[0] + m2[0], y + m1[1] + m2[1]) !== t) continue;
      } else if (mates.length === 0) continue;
      let ok = true; const lost = new Map();
      for (const [dx, dy] of N4) { const n = at(x + dx, y + dy); if (n && n !== t) lost.set(key(t, n), (lost.get(key(t, n)) ?? 0) + 1); }
      for (const [k, v] of lost) if ((tc.get(k) ?? 0) - v < 2) ok = false;
      if (!ok) continue;
      owner[y][x] = null; size.set(t, size.get(t) - 1);
      for (const [k, v] of lost) tc.set(k, tc.get(k) - v);
    }
  }
}
const gaps = validate('tras la erosión');
const cells = new Map(ids.map((id) => [id, cellsOf(id)]));

// ---------- 4. Contorno (path escalonado) ----------
function outline(id) {
  const out = new Map();
  const add = (sx, sy, ex, ey) => { const k = sx + ',' + sy; if (!out.has(k)) out.set(k, []); out.get(k).push({ sx, sy, ex, ey, used: false }); };
  for (const [x, y] of cells.get(id)) {
    if (at(x, y - 1) !== id) add(x, y, x + 1, y);
    if (at(x + 1, y) !== id) add(x + 1, y, x + 1, y + 1);
    if (at(x, y + 1) !== id) add(x + 1, y + 1, x, y + 1);
    if (at(x - 1, y) !== id) add(x, y + 1, x, y);
  }
  const loops = [];
  for (const list of out.values()) for (const first of list) {
    if (first.used) continue;
    const pts = [[first.sx, first.sy]]; let e = first; e.used = true;
    for (;;) {
      pts.push([e.ex, e.ey]);
      const cands = (out.get(e.ex + ',' + e.ey) || []).filter((c) => !c.used);
      if (!cands.length) break;
      const ix = e.ex - e.sx, iy = e.ey - e.sy;
      cands.sort((p, q) => (ix * (q.ey - q.sy) - iy * (q.ex - q.sx)) - (ix * (p.ey - p.sy) - iy * (p.ex - p.sx)));
      e = cands[0]; e.used = true;
    }
    loops.push(pts);
  }
  return loops.map((pts) => {
    const clean = [];
    for (let i = 0; i < pts.length - 1; i++) {
      const p = pts[(i + pts.length - 2) % (pts.length - 1)], q = pts[i], r = pts[i + 1];
      if ((q[0] - p[0]) * (r[1] - q[1]) - (q[1] - p[1]) * (r[0] - q[0]) !== 0) clean.push(q);
    }
    return 'M' + clean.map(([x, y]) => `${x * C} ${y * C}`).join('L') + 'Z';
  }).join('');
}

// ---------- 5. Posiciones: contador (polo de inaccesibilidad) y nombre ----------
function pole(id) {
  const dist = new Map(); const queue = [];
  for (const [x, y] of cells.get(id)) if (N4.some(([dx, dy]) => at(x + dx, y + dy) !== id)) { dist.set(x + ',' + y, 1); queue.push([x, y]); }
  for (let h = 0; h < queue.length; h++) {
    const [x, y] = queue[h]; const d = dist.get(x + ',' + y);
    for (const [dx, dy] of N4) { const nx = x + dx, ny = y + dy; if (at(nx, ny) === id && !dist.has(nx + ',' + ny)) { dist.set(nx + ',' + ny, d + 1); queue.push([nx, ny]); } }
  }
  let best = null;
  for (const [x, y] of cells.get(id)) { const d = dist.get(x + ',' + y); if (!best || d > best.d) best = { x, y, d }; }
  return best;
}
const FONT = S.FONT ?? 19;
const labelWidth = (text, size = FONT) => text.length * size * 0.42;
const placedLabels = [];
const info = {};
for (const id of ids) {
  const t = byId.get(id); const p = pole(id); const list = cells.get(id);
  const xs = list.map((c) => c[0]), ys = list.map((c) => c[1]);
  const bbox = { x0: Math.min(...xs), x1: Math.max(...xs) + 1, y0: Math.min(...ys), y1: Math.max(...ys) + 1 };
  const text = t.name.toUpperCase();
  const counter = COUNTER_OVERRIDES[id] ?? { x: p.x + 0.5, y: p.y + 0.5 };
  const rowSpan = (y) => { const r = list.filter((c) => c[1] === Math.floor(y)); return r.length ? (Math.max(...r.map((c) => c[0])) + 1 - Math.min(...r.map((c) => c[0]))) * C : 0; };
  let label = LABEL_OVERRIDES[id]; let outside = false;
  if (label) { label = { anchor: 'middle', ...label }; outside = !!label.outside; }
  else {
    const ly = counter.y - 3, cx = (bbox.x0 + bbox.x1) / 2, cy = (bbox.y0 + bbox.y1) / 2;
    const candidates = [];
    if (p.d >= 4 && rowSpan(ly) >= labelWidth(text) + 6) candidates.push({ x: counter.x, y: counter.y - 2.35, anchor: 'middle', inside: true });
    candidates.push({ x: cx, y: bbox.y0 - 0.9, anchor: 'middle' }, { x: cx, y: bbox.y1 + 2.6, anchor: 'middle' },
      { x: bbox.x1 + 0.6, y: cy + 0.5, anchor: 'start' }, { x: bbox.x0 - 0.6, y: cy + 0.5, anchor: 'end' });
    const boxOf = (l) => { const w = labelWidth(text) + 4; const x0 = l.anchor === 'start' ? l.x * C : l.anchor === 'end' ? l.x * C - w : l.x * C - w / 2; return { x0, x1: x0 + w, y0: l.y * C - FONT * 0.75, y1: l.y * C + FONT * 0.2 }; };
    const clean = (l) => {
      const b = boxOf(l);
      if (b.x0 < 0 || b.x1 > W * C || b.y0 < 0) return false;
      for (let y = Math.floor(b.y0 / C); y <= Math.floor(b.y1 / C); y++) for (let x = Math.floor(b.x0 / C); x <= Math.floor(b.x1 / C); x++) { const o = at(x, y); if (o && o !== id) return false; }
      return !placedLabels.some((q) => q.x0 < b.x1 && q.x1 > b.x0 && q.y0 < b.y1 && q.y1 > b.y0);
    };
    const pick = candidates.find(clean) ?? candidates[0];
    label = { x: pick.x, y: pick.y, anchor: pick.anchor }; outside = !pick.inside;
    placedLabels.push(boxOf(label));
  }
  info[id] = { id, name: t.name, continent: t.continent, cells: list.length, bbox, poleDepth: p.d, counter, label, labelOutside: outside, d: outline(id) };
}

// ---------- 5b. Control de legibilidad: etiquetas y contadores ----------
{
  const boxes = ids.map((id) => {
    const l = info[id].label, w = labelWidth(info[id].name.toUpperCase(), l.size) + 4, c = info[id].counter;
    return { id, label: { x0: l.x * C - w / 2, x1: l.x * C + w / 2, y0: l.y * C - FONT * 0.75, y1: l.y * C + FONT * 0.2 }, counter: { x0: c.x * C - 14, x1: c.x * C + 14, y0: c.y * C - 14, y1: c.y * C + 14 } };
  });
  const hit = (a, b) => a.x0 < b.x1 && a.x1 > b.x0 && a.y0 < b.y1 && a.y1 > b.y0;
  const warns = [];
  for (const a of boxes) {
    for (const b of boxes) {
      if (a.id < b.id && hit(a.label, b.label)) warns.push(`etiquetas ${a.id} y ${b.id} se superponen`);
      if (a.id !== b.id && hit(a.label, b.counter)) warns.push(`etiqueta ${a.id} tapa el contador de ${b.id}`);
    }
    if (hit(a.label, a.counter)) warns.push(`etiqueta ${a.id} toca su propio contador`);
    // la etiqueta no debe pisar territorios ajenos
    const foreign = new Set();
    for (let y = Math.floor(a.label.y0 / C); y <= Math.floor(a.label.y1 / C); y++) for (let x = Math.floor(a.label.x0 / C); x <= Math.floor(a.label.x1 / C); x++) { const o = at(x, y); if (o && o !== a.id) foreign.add(o); }
    if (foreign.size) warns.push(`etiqueta ${a.id} pisa ${[...foreign].join(', ')}`);
    if (a.label.x0 < 0 || a.label.x1 > W * C || a.label.y0 < 0) warns.push(`etiqueta ${a.id} se sale del mapa`);
  }
  if (warns.length) console.warn('LEGIBILIDAD (' + warns.length + '):\n- ' + warns.join('\n- '));
}

// ---------- 6. Rutas marítimas ----------
const coastCells = (id) => cells.get(id).filter(([x, y]) => N4.some(([dx, dy]) => at(x + dx, y + dy) === null));
const snap = (id, [px, py]) => coastCells(id).reduce((m, [x, y]) => { const d = (x + 0.5 - px) ** 2 + (y + 0.5 - py) ** 2; return !m || d < m.d ? { d, p: [x + 0.5, y + 0.5] } : m; }, null).p;
const routes = [];
for (const k of [...expectedBridge].sort()) {
  const [a, b] = k.split('|'); const conf = CONFIRMED.has(k);
  const meta = { a, b, type: 'bridge', status: conf ? 'aprobada' : 'pendiente', source: conf ? 'reglamento' : 'criterio propio', seaGap: gaps[k] };
  if (WRAPS.has(k)) { // cruza el borde del mapa (Pacífico): sale por un lado y entra por el otro
    const cx = (id) => cells.get(id).reduce((s, c) => s + c[0], 0) / cells.get(id).length;
    const [left, right] = cx(a) < cx(b) ? [a, b] : [b, a];
    const lc = coastCells(left).reduce((m, c) => (!m || c[0] < m[0] ? c : m), null), rc = coastCells(right).reduce((m, c) => (!m || c[0] > m[0] ? c : m), null);
    routes.push({ ...meta, wrap: true, left, right, from: { x: lc[0] + 0.5, y: lc[1] + 0.5 }, to: { x: rc[0] + 0.5, y: rc[1] + 0.5 }, hits: 0 });
    continue;
  }
  const ov = ROUTE_OVERRIDES[k]; let best = null;
  if (ov) best = { p: snap(a, ov.a), q: snap(b, ov.b) };
  else for (const [x1, y1] of coastCells(a)) for (const [x2, y2] of coastCells(b)) {
    const d = (x1 - x2) ** 2 + (y1 - y2) ** 2; if (!best || d < best.d) best = { d, p: [x1 + 0.5, y1 + 0.5], q: [x2 + 0.5, y2 + 0.5] };
  }
  const [x1, y1] = best.p, [x2, y2] = best.q;
  const mx = (x1 + x2) / 2, my = (y1 + y2) / 2, len = Math.hypot(x2 - x1, y2 - y1), nx = -(y2 - y1) / len, ny = (x2 - x1) / len;
  let chosen = null;
  for (const sign of [1, -1]) {
    const cx = mx + nx * len * 0.2 * sign, cy = my + ny * len * 0.2 * sign; let hits = 0;
    for (let s = 0.08; s < 0.93; s += 0.02) {
      const bx = (1 - s) ** 2 * x1 + 2 * (1 - s) * s * cx + s * s * x2, by = (1 - s) ** 2 * y1 + 2 * (1 - s) * s * cy + s * s * y2;
      const o = at(Math.floor(bx), Math.floor(by)); if (o && o !== a && o !== b) hits++;
    }
    if (!chosen || hits < chosen.hits) chosen = { cx, cy, hits };
  }
  routes.push({ ...meta, from: { x: x1, y: y1 }, to: { x: x2, y: y2 }, ctrl: { x: chosen.cx, y: chosen.cy }, hits: chosen.hits });
}
const landConnections = [...expectedLand].sort().map((k) => {
  const [a, b] = k.split('|'); const conf = CONFIRMED.has(k);
  return { a, b, type: 'land', status: conf ? 'aprobada' : 'pendiente', source: conf ? 'reglamento' : 'criterio propio' };
});
const crossing = routes.filter((r) => r.hits > 0);
if (crossing.length) console.warn('AVISO: rutas que cruzan otros territorios: ' + crossing.map((r) => `${r.a}-${r.b}(${r.hits})`).join(', '));

// ---------- 7. SVG ----------
const font = readFileSync(resolve(ROOT, 'frontend', 'src', 'assets', 'fonts', 'vt323-latin-400-normal.woff2')).toString('base64');
const TINT = { 'america-del-norte': '#f5a03a', 'america-del-sur': '#74e04c', europa: '#c9a0f2', africa: '#f6c945', asia: '#7fe6b0', oceania: '#ff8fb0' };
const PLAYER = { azul: '#3d8bff', rojo: '#ff4d5e', verde: '#2ee86b', amarillo: '#ffd23f' };
const ownerOf = Object.fromEntries(Object.entries(S.SAMPLE_OWNERS ?? {}).flatMap(([p, list]) => list.map((id) => [id, p])));
const armies = (id) => S.SAMPLE_ARMIES?.[id] ?? 1 + ([...id].reduce((s, ch) => s * 31 + ch.charCodeAt(0), 7) % 9);
const waves = (() => {
  let s = 7; const rnd = () => (s = (s * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff; const out = []; const target = Math.round((W * H) / 200);
  for (let n = 0; n < 4000 && out.length < target; n++) {
    const x = Math.floor(rnd() * (W - 4)) + 1, y = Math.floor(rnd() * (H - 3)) + 1; let ok = true;
    for (let dy = -2; dy <= 2 && ok; dy++) for (let dx = -3; dx <= 4; dx++) if (at(x + dx, y + dy)) { ok = false; break; }
    if (ok) out.push([x * C, y * C]);
  }
  return out;
})();
const pnt = (p) => `${(p.x * C).toFixed(1)} ${(p.y * C).toFixed(1)}`;

function routeSvg(r) {
  const head = `<g id="route-${r.a}-${r.b}" data-a="${r.a}" data-b="${r.b}" data-status="${r.status}"${r.wrap ? ' data-wrap="true"' : ''}>`;
  const port = (p) => `<circle class="port" cx="${p.x * C}" cy="${p.y * C}" r="7"/><circle class="portdot" cx="${p.x * C}" cy="${p.y * C}" r="2.5"/>`;
  if (r.wrap) {
    // `from` es SIEMPRE el extremo del territorio de la izquierda y `to` el del de la derecha.
    const l = r.from, rr = r.to;
    const leftName = info[r.left].name.toUpperCase(), rightName = info[r.right].name.toUpperCase();
    // En el borde izquierdo se lee el destino (el territorio de la derecha) y viceversa.
    return `${head}
      <path class="route" d="M${pnt(l)}L${26} ${l.y * C}"/><path class="route" d="M${W * C - 26} ${rr.y * C}L${pnt(rr)}"/>
      ${port(l)}${port(rr)}
      <path class="wrapmark" d="M20 ${l.y * C - 9}l-9 9l9 9"/><path class="wrapmark" d="M${W * C - 20} ${rr.y * C - 9}l9 9l-9 9"/>
      <text class="wraplabel" x="30" y="${l.y * C - 12}" text-anchor="start">${rightName}</text>
      <text class="wraplabel" x="${W * C - 30}" y="${rr.y * C - 12}" text-anchor="end">${leftName}</text>
    </g>`;
  }
  return `${head}
      <path class="route" d="M${pnt(r.from)}Q${pnt(r.ctrl)} ${pnt(r.to)}"/>
      ${port(r.from)}${port(r.to)}
    </g>`;
}

function svg(mode) {
  const own = mode === 'propietarios';
  const defs = own ? ['azul', 'rojo', 'verde', 'amarillo'].map((p) => {
    const motif = { azul: '<rect x="3" y="3" width="2" height="2" fill="#0b0d1a" opacity=".55"/>', rojo: '<path d="M0 8L8 0" stroke="#0b0d1a" stroke-width="2" opacity=".5"/>',
      verde: '<rect x="3" width="2" height="8" fill="#0b0d1a" opacity=".45"/>', amarillo: '<rect y="3" width="8" height="2" fill="#0b0d1a" opacity=".45"/>' }[p];
    return `<pattern id="p-${p}" width="8" height="8" patternUnits="userSpaceOnUse"><rect width="8" height="8" fill="${PLAYER[p]}"/>${motif}</pattern>`;
  }).join('\n    ') : '';
  const fill = (id) => (own ? `url(#p-${ownerOf[id]})` : TINT[info[id].continent]);
  const el = (id) => info[id];
  return `<?xml version="1.0" encoding="UTF-8"?>
<!-- ${META.title}. Generado por tools/board/build-board.mjs (${slug}). NO editar a mano. Variante: ${mode}. -->
<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W * C} ${H * C}" preserveAspectRatio="xMidYMid meet" role="img" aria-label="${META.title}" shape-rendering="crispEdges">
  <title>${META.title} (${mode})</title>
  <defs>
    <style>
      @font-face { font-family: 'VT323'; src: url(data:font/woff2;base64,${font}) format('woff2'); }
      .label { font-family: 'VT323', ui-monospace, monospace; font-size: ${FONT}px; fill: #0b1030; paint-order: stroke; stroke: #f5f7ff; stroke-width: 3px; stroke-linejoin: round; text-transform: uppercase; }
      .count { font-family: 'VT323', ui-monospace, monospace; font-size: 20px; fill: #0b0d1a; }
      .territory { stroke: #1b2a52; stroke-width: 2.5; stroke-linejoin: miter; fill-rule: evenodd; }
      .coast { fill: none; stroke: #e9fdff; stroke-width: 7; stroke-linejoin: miter; fill-rule: evenodd; opacity: .95; }
      .route { fill: none; stroke: #fff6c0; stroke-width: 5; stroke-linecap: round; stroke-dasharray: 0.1 10; }
      .wrapmark { fill: none; stroke: #fff6c0; stroke-width: 4; stroke-linecap: square; }
      .wraplabel { font-family: 'VT323', ui-monospace, monospace; font-size: 20px; fill: #0b1030; paint-order: stroke; stroke: #fff6c0; stroke-width: 4px; stroke-linejoin: round; }
      .port { fill: #fff6c0; stroke: #1b2a52; stroke-width: 2.5; }
      .portdot { fill: #1b2a52; }
      .counter-chip { fill: #f5f7ff; stroke: #1b2a52; stroke-width: 2.5; }
    </style>
    ${defs}
  </defs>

  <g id="sea">
    <rect width="${W * C}" height="${H * C}" fill="#19c6ec"/>
    ${Array.from({ length: Math.ceil(H / 9) }, (_, i) => `<rect y="${i * 9 * C + 4 * C}" width="${W * C}" height="${3 * C}" fill="#2fd3f3" opacity=".55"/>`).join('\n    ')}
    ${waves.map(([x, y]) => `<path d="M${x} ${y}q3 -3 6 0q3 3 6 0q3 -3 6 0" fill="none" stroke="#ffffff" stroke-width="2" opacity=".75"/>`).join('\n    ')}
  </g>

  <g id="coast" aria-hidden="true">
    ${ids.map((id) => `<path class="coast" d="${el(id).d}"/>`).join('\n    ')}
  </g>

  <g id="territories">
    ${ids.map((id) => `<path id="${id}" class="territory" data-id="${id}" data-continent="${el(id).continent}"${own ? ` data-owner="${ownerOf[id]}"` : ''} fill="${fill(id)}" d="${el(id).d}"><title>${el(id).name}</title></path>`).join('\n    ')}
  </g>

  <g id="routes">
    ${routes.map(routeSvg).join('\n    ')}
  </g>

  <g id="labels">
    ${ids.map((id) => `<text class="label" data-for="${id}" x="${(el(id).label.x * C).toFixed(1)}" y="${(el(id).label.y * C).toFixed(1)}" text-anchor="${el(id).label.anchor}"${el(id).label.size ? ` style="font-size:${el(id).label.size}px"` : ''}>${el(id).name}</text>`).join('\n    ')}
  </g>

  <g id="counters">
    ${ids.map((id) => `<g data-for="${id}" transform="translate(${(el(id).counter.x * C).toFixed(1)} ${(el(id).counter.y * C).toFixed(1)})"><circle class="counter-chip" r="13"/><text class="count" text-anchor="middle" y="6">${armies(id)}</text></g>`).join('\n    ')}
  </g>
</svg>
`;
}
writeFileSync(resolve(OUT, `${META.base}.svg`), svg('continentes'));
writeFileSync(resolve(OUT, `${META.base}-propietarios.svg`), svg('propietarios'));

// ---------- 8. JSON y tabla ----------
/** Geometría de cada ruta marítima en unidades del viewBox (para dibujarla en Angular). */
function routeData(r) {
  const id = `route-${r.a}-${r.b}`;
  const pt = (p) => ({ x: +(p.x * C).toFixed(1), y: +(p.y * C).toFixed(1) });
  if (r.wrap) { // `from` = extremo del territorio de la izquierda, `to` = el de la derecha
    const l = r.from, rr = r.to;
    return { id, a: r.a, b: r.b, status: r.status, wrap: true,
      paths: [`M${pnt(l)}L26 ${l.y * C}`, `M${W * C - 26} ${rr.y * C}L${pnt(rr)}`],
      marks: [`M20 ${l.y * C - 9}l-9 9l9 9`, `M${W * C - 20} ${rr.y * C - 9}l9 9l-9 9`],
      ports: [pt(l), pt(rr)],
      labels: [{ x: 30, y: l.y * C - 12, anchor: 'start', text: info[r.right].name.toUpperCase() }, { x: W * C - 30, y: rr.y * C - 12, anchor: 'end', text: info[r.left].name.toUpperCase() }] };
  }
  return { id, a: r.a, b: r.b, status: r.status, wrap: false, paths: [`M${pnt(r.from)}Q${pnt(r.ctrl)} ${pnt(r.to)}`], marks: [], ports: [pt(r.from), pt(r.to)], labels: [] };
}
const json = {
  version: 1, board: slug, territoryCount: ids.length, viewBox: { width: W * C, height: H * C }, grid: { width: W, height: H, cell: C },
  note: 'Posiciones en unidades del viewBox. Las adyacencias válidas son las de docs/mapa.json; este archivo solo agrega el estado de revisión.',
  territories: ids.map((id) => ({ id, name: info[id].name, continent: info[id].continent, cells: info[id].cells,
    labelPos: { x: +(info[id].label.x * C).toFixed(1), y: +(info[id].label.y * C).toFixed(1), anchor: info[id].label.anchor, outside: info[id].labelOutside, ...(info[id].label.size ? { size: info[id].label.size } : {}) },
    counterPos: { x: +(info[id].counter.x * C).toFixed(1), y: +(info[id].counter.y * C).toFixed(1) }, d: info[id].d })),
  routes: routes.map(routeData),
  connections: [...landConnections, ...routes.map(({ a, b, type, status, source, seaGap, wrap }) => ({ a, b, type, status, source, ...(wrap ? { wrapsAroundMapEdge: true } : { seaGapCells: seaGap }) }))],
};
writeFileSync(resolve(OUT, `${META.base}.json`), JSON.stringify(json, null, 2) + '\n');

const nm = (id) => info[id].name;
const neighbors = (id) => json.connections.filter((c) => c.a === id || c.b === id)
  .map((c) => `${nm(c.a === id ? c.b : c.a)}${c.type === 'bridge' ? (c.wrapsAroundMapEdge ? ' (mar, cruza el borde)' : ' (mar)') : ''}${c.status === 'pendiente' ? ' ⚠' : ''}`).join(', ');
const pending = json.connections.filter((c) => c.status === 'pendiente').length;
const md = `# ${META.title}

Archivos generados por \`node tools/board/build-board.mjs${slug === 'world-50' ? '' : ' ' + slug}\` (no editar a mano):

- [\`${META.base}.svg\`](${META.base}.svg): colores por continente, como en la imagen de referencia.
- [\`${META.base}-propietarios.svg\`](${META.base}-propietarios.svg): la misma geometría coloreada por **dueño**, con trama por jugador (así se ve el estado real del juego).
- [\`${META.base}.json\`](${META.base}.json): datos para Angular (posiciones, caminos y estado de cada conexión).

Capas dentro del mismo \`viewBox ${W * C}×${H * C}\`: \`sea\`, \`coast\`, \`territories\`, \`routes\`, \`labels\`, \`counters\`. Cada territorio es un \`<path id="…">\` con el ID estable de \`docs/mapa.json\`.

## Validación automática

El generador falla si el dibujo no coincide con \`docs/mapa.json\`:
- Cada territorio es una región conexa de celdas.
- Dos territorios se tocan **si y solo si** son fronteras terrestres en \`mapa.json\` (borde de celda compartido).
- Los que se conectan por mar quedan separados por al menos 2 celdas de agua y tienen una ruta dibujada. Las que cruzan el borde del mapa (Pacífico) salen por un lado y entran por el otro.

Resultado: **${ids.length} territorios, ${landConnections.length} fronteras terrestres, ${routes.length} rutas marítimas; ${pending} conexiones pendientes de revisión.**

## Territorios

| ID | Nombre | Continente | Celdas | Nombre (x, y) | Contador (x, y) | Conexiones (⚠ = pendiente, mar = ruta marítima) |
|---|---|---|---|---|---|---|
${json.territories.map((t) => `| \`${t.id}\` | ${t.name} | ${t.continent} | ${t.cells} | ${t.labelPos.x}, ${t.labelPos.y}${t.labelPos.outside ? ' (fuera)' : ''} | ${t.counterPos.x}, ${t.counterPos.y} | ${neighbors(t.id)} |`).join('\n')}

## Conexiones

| Tipo | Entre | Estado | Origen |
|---|---|---|---|
${json.connections.map((c) => `| ${c.type === 'land' ? 'terrestre' : 'marítima'} | \`${c.a}\` ↔ \`${c.b}\` | ${c.status === 'aprobada' ? 'aprobada' : '**pendiente de revisión**'} | ${c.source} |`).join('\n')}

Las "aprobadas" salen de los ejemplos del reglamento (Francia–España, España–Sahara, Gran Bretaña–España, Brasil–Sahara, Argentina–Brasil, Chile–Australia, Turquía–Egipto, California–Oregón–Canadá). El resto es criterio mío basado en la geografía y necesita tu revisión. **Para aprobar o cambiar una conexión hay que modificarla en \`docs/mapa.json\`**: es la única fuente de adyacencias que usa C#.
`;
writeFileSync(resolve(OUT, `${META.base}.md`), md);

console.log(`OK (${slug}): ${ids.length} territorios, ${expectedLand.size} fronteras terrestres validadas, ${routes.length} rutas marítimas (${routes.filter((r) => r.wrap).length} cruzan el borde).`);
console.log('Celdas mín/máx:', Math.min(...ids.map((i) => info[i].cells)), Math.max(...ids.map((i) => info[i].cells)), '| más chicos:', ids.map((i) => [i, info[i].cells]).sort((p, q) => p[1] - q[1]).slice(0, 5).map((p) => p.join('=')).join(', '));
console.log('Nombres fuera:', ids.filter((id) => info[id].labelOutside).join(', '));
