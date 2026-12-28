import type { GamePhase, MapCardSymbol, ObjectiveView, PlayerColor, StandingStatus, WinReason } from '../../core/api/api-types';

/** Colour names as they appear in sentences. */
export const COLOR_NAMES: Readonly<Record<PlayerColor, string>> = {
  Azul: 'azul',
  Rojo: 'rojo',
  Negro: 'negro',
  Amarillo: 'amarillo',
  Verde: 'verde',
  Magenta: 'magenta',
};

/** The occupation objectives 1-9 of docs/reglas.md section 8, in short Spanish. */
const OCCUPATION: Readonly<Record<number, string>> = {
  1: 'Conquistar África, 5 países de América del Norte y 4 de Europa.',
  2: 'Conquistar América del Sur, 7 países de Europa y 3 países limítrofes entre sí en cualquier lugar.',
  3: 'Conquistar Asia y 2 países de América del Sur.',
  4: 'Conquistar Europa, 4 países de Asia y 2 de América del Sur.',
  5: 'Conquistar América del Norte, 2 países de Oceanía y 4 de Asia.',
  6: 'Conquistar 2 países de Oceanía, 2 de África, 2 de América del Sur, 3 de Europa, 4 de América del Norte y 3 de Asia.',
  7: 'Conquistar Oceanía, América del Norte y 2 países de Europa.',
  8: 'Conquistar América del Sur, África y 4 países de Asia.',
  9: 'Conquistar Oceanía, África y 5 países de América del Norte.',
};

/**
 * The text of a secret objective. A destruction objective (10-15) names its FINAL target colour: the server already replaced it by
 * the player on the right when the colour was the owner's own or nobody's. `None` is the single objective of 2-3 player games;
 * `Common` is what a destruction objective becomes when somebody else destroyed its target first.
 */
export function objectiveText(objective: ObjectiveView): string {
  switch (objective.kind) {
    case 'None':
      return 'Conquistar los 50 países.';
    case 'Common':
      return 'Ocupar 30 países.';
    case 'Destruction':
      return objective.target ? `Destruir al ejército ${COLOR_NAMES[objective.target]}.` : 'Destruir a un ejército enemigo.';
    case 'Occupation':
      return (objective.number !== null ? OCCUPATION[objective.number] : undefined) ?? `Objetivo secreto número ${objective.number}.`;
  }
}

const PHASES: Readonly<Record<GamePhase, string>> = {
  InitialPlacement: 'Colocación inicial',
  Reinforcement: 'Refuerzo',
  Attack: 'Ataque',
  Regroup: 'Reagrupe',
  Card: 'Tarjetas',
  Finished: 'Terminada',
};

export function phaseLabel(phase: GamePhase): string {
  return PHASES[phase];
}

const SYMBOLS: Readonly<Record<MapCardSymbol, string>> = { galeon: 'Galeón', globo: 'Globo', canon: 'Cañón' };

/** The symbol of a country card, as a word (never colour alone). */
export function symbolLabel(symbol: MapCardSymbol): string {
  return SYMBOLS[symbol];
}

const WIN_REASONS: Readonly<Record<WinReason, string>> = {
  Elimination: 'por eliminación de todos los demás',
  CommonObjective: 'con el objetivo común',
  SecretObjective: 'con su objetivo secreto',
};

export function winReasonLabel(reason: WinReason): string {
  return WIN_REASONS[reason];
}

/**
 * Countries of the common objective: 30 with 4 players, 50 with 2 or 3 (docs/reglas.md section 8). The view only says how many
 * participants the game has, and that is what decides it.
 */
export function commonObjectiveTarget(participantCount: number): number {
  return participantCount === 4 ? 30 : 50;
}

const CLOSE_REASONS: Readonly<Record<WinReason, string>> = {
  Elimination: 'Último jugador en pie',
  CommonObjective: 'Objetivo común cumplido',
  SecretObjective: 'Misión cumplida',
};

/**
 * How the game CLOSED, for the end-of-game screens. When the score decided it, that is the news (the winner is not necessarily who
 * closed it); otherwise the reason says it. Null when the view carries no reason.
 */
export function closeReasonLabel(reason: WinReason | null, byScore: boolean): string | null {
  if (byScore) return 'Mayor puntaje entre los candidatos';
  return reason ? CLOSE_REASONS[reason] : null;
}

const STANDING_STATUS: Readonly<Record<StandingStatus, string>> = { Alive: 'Vivo', Eliminated: 'Eliminado', Winner: 'Ganador' };

export function standingStatusLabel(status: StandingStatus): string {
  return STANDING_STATUS[status];
}

/** Points and weights as Spanish numbers: "100", "15,5". */
export function formatPoints(value: number): string {
  return String(value).replace('.', ',');
}
