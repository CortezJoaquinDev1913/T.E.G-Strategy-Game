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
  VERSION_CONFLICT: 'La partida cambió mientras jugabas. Actualizamos el estado.',
  NETWORK_ERROR: 'No pudimos conectar con el servidor. Revisá que esté en marcha e intentá de nuevo.',
  INTERNAL_ERROR: 'Algo falló en el servidor. Probá de nuevo.',
};

/** The sentence the UI shows for an error: Spanish, by `code`, never the server's English detail. */
export function apiErrorMessage(error: ApiError): string {
  const known = MESSAGES[error.code];
  if (known) return known;
  if (error.status === 422) return `La jugada no es válida (${error.code}).`;
  return 'No se pudo completar la acción. Probá de nuevo.';
}
