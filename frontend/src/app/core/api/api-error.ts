import { HttpErrorResponse } from '@angular/common/http';
import type { ApiProblem, GameView } from './api-types';

/**
 * What every failed call of the API becomes. `status` 0 = no answer at all (network); `code` is the most specific stable code
 * (NO_HUMAN_PARTICIPANT, VERSION_CONFLICT, WRONG_PHASE...), `kind` its family (VALIDATION, NOT_FOUND, RULE_VIOLATION...).
 * `message` is the server's English detail (for logs): the UI shows `apiErrorMessage`, in Spanish. `game` is only present for
 * 409 ALREADY_APPLIED: the game as it is now.
 */
export interface ApiError {
  readonly status: number;
  readonly code: string;
  readonly kind: string;
  readonly message: string;
  readonly game?: GameView;
}

export function isApiError(value: unknown): value is ApiError {
  if (typeof value !== 'object' || value === null) return false;
  const v = value as Record<string, unknown>;
  return typeof v['status'] === 'number' && typeof v['code'] === 'string' && typeof v['kind'] === 'string' && typeof v['message'] === 'string';
}

function isProblem(body: unknown): body is Partial<ApiProblem> & { code: string; kind: string } {
  if (typeof body !== 'object' || body === null) return false;
  const b = body as Record<string, unknown>;
  return typeof b['code'] === 'string' && typeof b['kind'] === 'string';
}

/** Maps whatever HttpClient threw into an ApiError. Already-mapped errors pass through. */
export function toApiError(error: unknown): ApiError {
  if (isApiError(error)) return error;

  if (error instanceof HttpErrorResponse) {
    if (error.status === 0) {
      return { status: 0, code: 'NETWORK_ERROR', kind: 'NETWORK', message: 'The server did not answer.' };
    }
    const body: unknown = error.error;
    if (isProblem(body)) {
      const base = { status: error.status, code: body.code, kind: body.kind, message: body.detail ?? body.title ?? error.message };
      return body.game ? { ...base, game: body.game } : base;
    }
    return { status: error.status, code: `HTTP_${error.status}`, kind: 'UNKNOWN', message: error.message };
  }

  return { status: 0, code: 'CLIENT_ERROR', kind: 'UNKNOWN', message: error instanceof Error ? error.message : 'Unexpected error.' };
}

const MESSAGES: Readonly<Record<string, string>> = {
  NO_HUMAN_PARTICIPANT: 'Tiene que haber al menos un jugador humano.',
  DUPLICATE_COLOR: 'Dos jugadores tienen el mismo color. Cambiá uno.',
  INVALID_PARTICIPANT_COUNT: 'La partida es de 2 a 4 jugadores.',
  BLANK_NAME: 'Todos los jugadores necesitan un nombre.',
  INVALID_COLOR: 'Alguno de los colores no es válido.',
  NOT_FOUND: 'No encontramos esa partida.',
  VERSION_CONFLICT: 'La partida cambió; actualizamos el tablero.',
  ALREADY_APPLIED: 'Esa jugada ya estaba aplicada.',
  NOT_BOT_TURN: 'Ahora no juega un bot.',
  NETWORK_ERROR: 'No pudimos conectar con el servidor. Revisá que esté en marcha e intentá de nuevo.',
  INTERNAL_ERROR: 'Algo falló en el servidor. Probá de nuevo.',

  // The rule violations of the engine (Teg.Domain RuleViolations): what went wrong, in plain words.
  GAME_FINISHED: 'La partida ya terminó.',
  WRONG_PHASE: 'Esa jugada no se puede hacer en esta fase.',
  NOT_ACTIVE_PARTICIPANT: 'No es tu turno.',
  UNKNOWN_TERRITORY: 'Ese territorio no existe.',
  TERRITORY_NOT_OWNED: 'Ese territorio no es tuyo.',
  ORIGIN_NOT_OWNED: 'El territorio de origen no es tuyo.',
  DESTINATION_NOT_ENEMY: 'Solo podés atacar territorios de otro jugador.',
  DESTINATION_NOT_OWN: 'Solo podés mover ejércitos a territorios tuyos.',
  NOT_ADJACENT: 'Los dos territorios no son limítrofes.',
  ORIGIN_TOO_FEW_ARMIES: 'El territorio de origen necesita al menos 2 ejércitos.',
  INVALID_ARMY_COUNT: 'La cantidad de ejércitos no es válida.',
  NOT_ENOUGH_ARMIES: 'El origen no tiene ejércitos para mover: tiene que quedar al menos uno.',
  WRONG_PLACEMENT_TOTAL: 'Tenés que colocar exactamente todos los ejércitos.',
  ARMIES_PENDING: 'Todavía tenés ejércitos por colocar.',
  TRADE_REQUIRED: 'Con 5 o más tarjetas tenés que canjear antes de colocar.',
  REINFORCEMENTS_EXCEEDED: 'Intentaste colocar más ejércitos de los que tenés.',
  CONTINENT_BONUS_MISPLACED: 'Los ejércitos de un continente solo van a países de ese continente.',
  INVALID_CARD_COUNT: 'Un canje lleva exactamente 3 tarjetas.',
  DUPLICATE_CARD: 'No podés repetir una tarjeta en el canje.',
  CARD_NOT_IN_HAND: 'Esa tarjeta no está en tu mano.',
  INVALID_CARD_COMBINATION: 'Esas tarjetas no forman un canje válido.',
  CONQUEST_PENDING: 'Primero tenés que ocupar el país conquistado.',
  NO_CONQUEST_PENDING: 'No hay ninguna conquista para ocupar.',
  OCCUPATION_LIMIT_EXCEEDED: 'No podés pasar tantos ejércitos al país conquistado.',
  REGROUP_QUOTA_EXCEEDED: 'Ese territorio no puede mover tantos ejércitos en el reagrupe.',
};

/** The sentence the UI shows for an error: Spanish, by `code`, never the server's English detail. */
export function apiErrorMessage(error: ApiError): string {
  const known = MESSAGES[error.code];
  if (known) return known;
  if (error.status === 422) return `La jugada no es válida (${error.code}).`;
  return 'No se pudo completar la acción. Probá de nuevo.';
}
