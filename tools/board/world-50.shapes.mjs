// Tablero completo: 50 territorios, planisferio centrado en el Atlántico.
//
// Cada territorio es una unión de rectángulos en COORDENADAS DE CUADRÍCULA [x0, y0, x1, y1]
// (x1 e y1 EXCLUSIVOS). Las coordenadas se escriben "limpias" y el generador les suma OFFSET.
// Dos territorios son vecinos por tierra si comparten el borde de una celda; el generador falla si
// eso no coincide EXACTAMENTE con las fronteras terrestres de docs/mapa.json, y exige >= 2 celdas de
// agua entre todo par que no se toca. Después erosiona las esquinas de la costa sin romper contactos.

// Margen lateral amplio (OFFSET x = 10, ancho 234): en los bordes izquierdo y derecho caben los
// nombres de destino de las rutas que cruzan el mapa (Pacífico) sin pisar ningún territorio.
export const GRID = { width: 234, height: 108, cell: 8 };
export const OFFSET = [10, 4];
export const META = { base: 'tablero-50', title: 'Tablero: 50 territorios (planisferio del Atlántico)' };
export const FONT = 19;
export const ROUGHEN = { prob: 0.8, passes: 6, floor: 0.8 };

export const SHAPES = {
  // --- América del Norte ---
  alaska: { rects: [[6, 8, 18, 18]] },
  yukon: { rects: [[18, 8, 30, 18]] },
  canada: { rects: [[30, 8, 48, 20], [48, 8, 58, 14]] },
  labrador: { rects: [[48, 14, 58, 20]] },
  oregon: { rects: [[20, 18, 30, 28], [30, 20, 36, 28]] },
  'nueva-york': { rects: [[36, 20, 46, 30]] },
  terranova: { rects: [[46, 20, 58, 30]] },
  california: { rects: [[18, 28, 36, 36]] },
  mexico: { rects: [[36, 30, 44, 38], [40, 38, 50, 44]] },
  groenlandia: { rects: [[62, 2, 76, 12]] },

  // --- América del Sur ---
  colombia: { rects: [[44, 44, 58, 52]] },
  brasil: { rects: [[58, 44, 76, 52], [52, 52, 76, 62]] },
  peru: { rects: [[40, 52, 52, 60]] },
  chile: { rects: [[36, 60, 46, 74]] },
  argentina: { rects: [[46, 62, 60, 80]] },
  uruguay: { rects: [[60, 62, 70, 72]] },

  // --- Europa ---
  islandia: { rects: [[80, 6, 90, 14]] },
  'gran-bretana': { rects: [[94, 14, 102, 30]] },
  francia: { rects: [[106, 22, 120, 34]] },
  espana: { rects: [[98, 34, 114, 44]] },
  italia: { rects: [[120, 30, 130, 42]] },
  alemania: { rects: [[120, 20, 132, 30]] },
  polonia: { rects: [[132, 20, 142, 30]] },
  suecia: { rects: [[126, 6, 142, 16]] },
  rusia: { rects: [[142, 6, 158, 34]] },

  // --- África ---
  sahara: { rects: [[90, 48, 116, 64]] },
  egipto: { rects: [[116, 50, 130, 60]] },
  etiopia: { rects: [[116, 60, 132, 72]] },
  zaire: { rects: [[100, 64, 116, 78]] },
  sudafrica: { rects: [[102, 78, 118, 92]] },
  madagascar: { rects: [[124, 76, 132, 88]] },

  // --- Asia ---
  turquia: { rects: [[134, 34, 150, 46]] },
  israel: { rects: [[130, 46, 142, 58]] },
  arabia: { rects: [[142, 50, 156, 62]] },
  iran: { rects: [[150, 34, 164, 46], [152, 46, 160, 50]] },
  aral: { rects: [[158, 16, 172, 34]] },
  india: { rects: [[160, 46, 172, 60]] },
  tartaria: { rects: [[160, 6, 178, 16]] },
  taimir: { rects: [[166, 0, 186, 6]] },
  siberia: { rects: [[178, 6, 192, 16]] },
  mongolia: { rects: [[172, 16, 192, 26]] },
  gobi: { rects: [[172, 26, 182, 36]] },
  china: { rects: [[168, 34, 172, 40], [172, 36, 194, 50], [182, 26, 190, 36]] },
  kamchatka: { rects: [[192, 6, 202, 30]] },
  malasia: { rects: [[172, 50, 186, 62]] },
  japon: { rects: [[198, 34, 208, 46]] },

  // --- Oceanía ---
  sumatra: { rects: [[168, 66, 180, 74]] },
  borneo: { rects: [[186, 66, 198, 76]] },
  java: { rects: [[178, 80, 194, 88]] },
  australia: { rects: [[198, 80, 214, 98]] },
};

/** Rutas marítimas que cruzan el borde del mapa (Pacífico): salen por un lado y entran por el otro. */
export const WRAPS = ['alaska|kamchatka', 'australia|chile'];

// Posiciones manuales (coordenadas ya con OFFSET). `size` achica la tipografía de una etiqueta puntual.
export const LABEL_OVERRIDES = {
  'nueva-york': { x: 51, y: 27.6, anchor: 'middle', size: 15 }, // encajonada entre Canadá, Oregón, Terranova y México
  colombia: { x: 61, y: 50.2, anchor: 'middle' }, // territorio bajo: nombre arriba, contador abajo
};
export const COUNTER_OVERRIDES = {
  'nueva-york': { x: 51, y: 30.4 },
  colombia: { x: 61, y: 53.6 },
};
export const ROUTE_OVERRIDES = {
  // Egipto -> Turquía rodeando Israel por el norte (coordenadas ya con OFFSET)
  'egipto|turquia': { a: [130.5, 54.5], b: [144.5, 46.5] },
};

/** Conexiones respaldadas por los ejemplos de los reglamentos (pares ordenados alfabéticamente). */
export const CONFIRMED_BY_RULEBOOK = new Set([
  'espana|francia', 'espana|sahara', 'espana|gran-bretana', 'brasil|sahara', 'argentina|brasil',
  'australia|chile', 'egipto|turquia', 'california|oregon', 'canada|oregon',
]);

/** Propietarios de ejemplo para la variante "propietarios" (4 jugadores, cubre los 50). */
export const SAMPLE_OWNERS = {
  azul: ['alaska', 'yukon', 'canada', 'oregon', 'california', 'mexico', 'colombia', 'peru', 'chile'],
  rojo: ['nueva-york', 'terranova', 'labrador', 'groenlandia', 'islandia', 'gran-bretana', 'francia', 'espana', 'alemania', 'italia'],
  verde: ['polonia', 'rusia', 'suecia', 'turquia', 'israel', 'arabia', 'iran', 'aral', 'egipto', 'sahara', 'etiopia', 'zaire', 'sudafrica', 'madagascar'],
  amarillo: ['brasil', 'argentina', 'uruguay', 'tartaria', 'siberia', 'taimir', 'mongolia', 'kamchatka', 'gobi', 'china', 'india', 'malasia', 'japon', 'borneo', 'java', 'sumatra', 'australia'],
};
