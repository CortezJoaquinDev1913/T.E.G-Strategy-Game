import type { GameView } from '../../core/api/api-types';
import { PLAYER_VISUALS, type PlayerColor } from '../../shared/ui/player-shapes';

/** What the board needs to know about one territory: PUBLIC data only (owner and army count). */
export interface BoardTerritoryState {
  readonly ownerSeat: number | null;
  readonly ownerName: string | null;
  readonly ownerColor: PlayerColor | null;
  /** Undefined = do not show a counter. */
  readonly armies?: number;
}

/** Keyed by territory id (the ids of docs/mapa.json). A missing id is a neutral, counter-less territory. */
export type BoardState = Readonly<Record<string, BoardTerritoryState>>;

/** Derives the board state from the game view. `null` (no game yet) gives an empty state. */
export function toBoardState(game: GameView | null): BoardState {
  if (!game) return {};
  const bySeat = new Map(game.participants.map((p) => [p.seat, p]));
  const state: Record<string, BoardTerritoryState> = {};
  for (const territory of game.territories) {
    const owner = bySeat.get(territory.owner);
    state[territory.id] = {
      ownerSeat: territory.owner,
      ownerName: owner?.name ?? null,
      ownerColor: owner?.color ?? null,
      armies: territory.armies,
    };
  }
  return state;
}

/**
 * Ink of a territory name. Dark everywhere (on the sea, on tints, on the five coloured fills) except INSIDE a negro territory, where
 * dark ink would vanish: there the name switches to the light ink (tokens `--board-label-ink-inverse`, AA-tested on the negro fill).
 */
export function labelTone(ownerColor: PlayerColor | null, outside: boolean): 'dark' | 'light' {
  return ownerColor === 'Negro' && !outside ? 'light' : 'dark';
}

/**
 * "Brasil, dueño Ana (azul), 5 ejércitos" / "Brasil, sin dueño". `draft` = armies the player has put there and not confirmed yet:
 * "Brasil, dueño Ana (azul), 5 ejércitos, +2 por colocar".
 */
export function territoryAriaLabel(name: string, state: BoardTerritoryState | undefined, draft = 0): string {
  if (!state || state.ownerColor === null || state.ownerName === null) return `${name}, sin dueño`;
  const base = `${name}, dueño ${state.ownerName} (${PLAYER_VISUALS[state.ownerColor].label})`;
  const counted = state.armies === undefined ? base : `${base}, ${state.armies} ${state.armies === 1 ? 'ejército' : 'ejércitos'}`;
  return draft > 0 ? `${counted}, +${draft} por colocar` : counted;
}
