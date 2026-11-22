// Piloto de 12 territorios del tablero (recorte del Atlántico).
//
// FUENTE DE LAS FORMAS: cada territorio es un polígono en COORDENADAS DE CUADRÍCULA
// (1 unidad = 1 celda). El generador rasteriza cada polígono en celdas (centro de celda
// dentro del polígono) y trabaja con las celdas: así las fronteras terrestres son bordes
// de celda compartidos y se pueden validar contra docs/mapa.json.
//
// Los polígonos que son vecinos por tierra COMPARTEN vértices exactos en su frontera.
// Los vecinos por mar quedan separados por agua (mínimo 2 celdas).

export const GRID = { width: 130, height: 72, cell: 8 };
export const META = { base: 'piloto-12', title: 'Tablero piloto: 12 territorios (recorte del Atlántico)' };
export const FONT = 21;

/** id -> polígono (vértices en sentido horario, coordenadas de cuadrícula). */
export const SHAPES = {
  // --- América del Norte ---
  mexico: [[6, 20], [14, 16], [22, 17], [28, 21], [31, 28], [24, 30], [20, 28], [16, 25], [10, 24]],
  groenlandia: [[26, 4], [34, 2], [42, 4], [46, 8], [44, 14], [40, 18], [36, 16], [32, 12], [28, 9]],

  // --- América del Sur ---
  colombia: [[24, 30], [31, 28], [40, 29], [42, 33], [40, 37], [34, 39], [30, 40], [26, 37]],
  brasil: [
    [40, 29], [48, 30], [56, 34], [62, 40], [61, 46], [57, 52], [51, 57], [45, 60], [40, 58],
    [38, 52], [34, 48], [34, 44], [34, 39], [40, 37], [42, 33],
  ],
  argentina: [[34, 48], [38, 52], [40, 58], [45, 60], [47, 64], [44, 68], [38, 69], [34, 66], [31, 58], [31, 52]],

  // --- Europa ---
  islandia: [[58, 8], [64, 6], [69, 8], [71, 12], [66, 15], [60, 14], [57, 11]],
  'gran-bretana': [[82, 12], [87, 10], [90, 14], [91, 20], [88, 26], [83, 27], [81, 22], [82, 17]],
  francia: [[94, 24], [102, 22], [108, 26], [108, 32], [102, 36], [96, 35], [94, 35], [93, 30]],
  espana: [[94, 35], [96, 35], [102, 36], [104, 40], [100, 44], [92, 45], [87, 42], [88, 38]],

  // --- África ---
  sahara: [[74, 52], [80, 50], [88, 49], [98, 48], [108, 50], [108, 62], [100, 62], [92, 60], [84, 62], [78, 60], [75, 57]],
  egipto: [[108, 50], [114, 47], [120, 48], [124, 52], [122, 56], [124, 60], [118, 63], [108, 62]],
  zaire: [[84, 62], [92, 60], [100, 62], [102, 66], [98, 71], [88, 71], [82, 67]],
};

/** Posiciones manuales opcionales (coordenadas de cuadrícula). Si falta, se calcula. */
export const LABEL_OVERRIDES = {
  // id: { x, y, anchor: 'middle' | 'start' | 'end' }
  argentina: { x: 38.5, y: 61.4, anchor: 'middle' }, // dentro, bajo la frontera con Brasil
  islandia: { x: 64.5, y: 4.8, anchor: 'middle' }, // fuera, sobre la isla
};
export const COUNTER_OVERRIDES = {
  // id: { x, y }
  argentina: { x: 38.5, y: 64.6 },
};

/**
 * Puntos de anclaje manuales de las rutas marítimas (centro de celda). Clave = ids ordenados
 * alfabéticamente "a|b"; `a` y `b` se ajustan a la celda de costa más cercana de cada territorio.
 */
export const ROUTE_OVERRIDES = {
  'francia|gran-bretana': { a: [93.5, 29.5], b: [90.5, 19.5] },
  'espana|gran-bretana': { a: [87.5, 40.5], b: [84.5, 26.5] },
  'espana|sahara': { a: [95.5, 44.5], b: [95.5, 49.5] },
};

/** Fronteras confirmadas por los ejemplos del reglamento (pares ordenados alfabéticamente). */
export const CONFIRMED_BY_RULEBOOK = new Set([
  'espana|francia',
  'espana|sahara',
  'espana|gran-bretana',
  'brasil|sahara',
  'argentina|brasil',
]);

/** Propietarios de ejemplo para la variante "propietarios". */
export const SAMPLE_OWNERS = {
  azul: ['mexico', 'colombia', 'brasil'],
  rojo: ['espana', 'francia', 'gran-bretana', 'islandia'],
  verde: ['sahara', 'zaire', 'egipto'],
  amarillo: ['groenlandia', 'argentina'],
};
