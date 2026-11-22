/** The six colours exactly as the backend enum PlayerColor sends them. */
export const PLAYER_COLORS = ['Azul', 'Rojo', 'Negro', 'Amarillo', 'Verde', 'Magenta'] as const;
export type PlayerColor = (typeof PLAYER_COLORS)[number];

export type ShapeId = 'circle' | 'triangle' | 'square' | 'diamond' | 'hexagon' | 'cross';
export type PatternId = 'dots' | 'diagonal' | 'crosshatch' | 'horizontal' | 'vertical' | 'grid';
export type PlayerState = 'normal' | 'active' | 'eliminated';

/** Geometry in a 24x24 viewBox. */
export type ShapeGeometry =
  | { readonly id: ShapeId; readonly kind: 'circle'; readonly radius: number }
  | { readonly id: ShapeId; readonly kind: 'polygon'; readonly points: string };

export interface PlayerVisual {
  /** Suffix of the CSS tokens `--player-<token>-fill|stroke`. */
  readonly token: string;
  /** Spanish colour name used in accessible labels. */
  readonly label: string;
  readonly shape: ShapeGeometry;
  readonly pattern: { readonly id: PatternId };
}

export const PLAYER_VISUALS: Readonly<Record<PlayerColor, PlayerVisual>> = {
  Azul: { token: 'azul', label: 'azul', shape: { id: 'circle', kind: 'circle', radius: 10 }, pattern: { id: 'dots' } },
  Rojo: {
    token: 'rojo',
    label: 'rojo',
    shape: { id: 'triangle', kind: 'polygon', points: '12,2 22,21 2,21' },
    pattern: { id: 'diagonal' },
  },
  Negro: {
    token: 'negro',
    label: 'negro',
    shape: { id: 'square', kind: 'polygon', points: '3,3 21,3 21,21 3,21' },
    pattern: { id: 'crosshatch' },
  },
  Amarillo: {
    token: 'amarillo',
    label: 'amarillo',
    shape: { id: 'diamond', kind: 'polygon', points: '12,1 23,12 12,23 1,12' },
    pattern: { id: 'horizontal' },
  },
  Verde: {
    token: 'verde',
    label: 'verde',
    shape: { id: 'hexagon', kind: 'polygon', points: '6,3 18,3 23,12 18,21 6,21 1,12' },
    pattern: { id: 'vertical' },
  },
  Magenta: {
    token: 'magenta',
    label: 'magenta',
    shape: { id: 'cross', kind: 'polygon', points: '9,2 15,2 15,9 22,9 22,15 15,15 15,22 9,22 9,15 2,15 2,9 9,9' },
    pattern: { id: 'grid' },
  },
};

export function playerAriaLabel(name: string, color: PlayerColor, state: PlayerState): string {
  const base = `Jugador ${name}, color ${PLAYER_VISUALS[color].label}`;
  if (state === 'active') return `${base}, turno actual`;
  if (state === 'eliminated') return `${base}, eliminado`;
  return base;
}
