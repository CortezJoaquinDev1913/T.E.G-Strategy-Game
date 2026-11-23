import { ApiError, apiErrorMessage } from './api-error';

const err = (code: string, status = 400, over: Partial<ApiError> = {}): ApiError => ({
  status,
  code,
  kind: 'X',
  message: 'English detail',
  ...over,
});

describe('apiErrorMessage (Spanish copy by code)', () => {
  it.each([
    ['NO_HUMAN_PARTICIPANT', 'al menos un jugador humano'],
    ['DUPLICATE_COLOR', 'mismo color'],
    ['INVALID_PARTICIPANT_COUNT', '2 a 4 jugadores'],
    ['BLANK_NAME', 'nombre'],
    ['INVALID_COLOR', 'color'],
    ['NOT_FOUND', 'No encontramos esa partida'],
    ['VERSION_CONFLICT', 'cambió'],
    ['NETWORK_ERROR', 'conectar con el servidor'],
    ['INTERNAL_ERROR', 'Algo falló'],
  ])('%s -> a Spanish sentence mentioning "%s"', (code, fragment) => {
    const text = apiErrorMessage(err(code));
    expect(text).toContain(fragment);
    expect(text).not.toContain('English detail');
    expect(text.endsWith('.')).toBe(true);
  });

  it('the conflict message tells the board was updated', () => {
    expect(apiErrorMessage(err('VERSION_CONFLICT', 409))).toBe('La partida cambió; actualizamos el tablero.');
  });

  // Every code of Teg.Domain RuleViolations has its own readable sentence (never the code, never the English detail).
  it.each([
    ['GAME_FINISHED', 'terminó'],
    ['WRONG_PHASE', 'fase'],
    ['NOT_ACTIVE_PARTICIPANT', 'turno'],
    ['UNKNOWN_TERRITORY', 'no existe'],
    ['TERRITORY_NOT_OWNED', 'no es tuyo'],
    ['ORIGIN_NOT_OWNED', 'origen'],
    ['DESTINATION_NOT_ENEMY', 'otro jugador'],
    ['DESTINATION_NOT_OWN', 'tuyos'],
    ['NOT_ADJACENT', 'limítrofes'],
    ['ORIGIN_TOO_FEW_ARMIES', 'al menos 2'],
    ['INVALID_ARMY_COUNT', 'cantidad'],
    ['NOT_ENOUGH_ARMIES', 'origen'],
    ['WRONG_PLACEMENT_TOTAL', 'exactamente'],
    ['ARMIES_PENDING', 'por colocar'],
    ['TRADE_REQUIRED', 'canjear'],
    ['REINFORCEMENTS_EXCEEDED', 'más ejércitos'],
    ['CONTINENT_BONUS_MISPLACED', 'continente'],
    ['INVALID_CARD_COUNT', '3 tarjetas'],
    ['DUPLICATE_CARD', 'repetir'],
    ['CARD_NOT_IN_HAND', 'tu mano'],
    ['INVALID_CARD_COMBINATION', 'canje válido'],
    ['CONQUEST_PENDING', 'ocupar'],
    ['NO_CONQUEST_PENDING', 'conquista'],
    ['OCCUPATION_LIMIT_EXCEEDED', 'conquistado'],
    ['REGROUP_QUOTA_EXCEEDED', 'reagrupe'],
    ['ALREADY_APPLIED', 'ya'],
    ['NOT_BOT_TURN', 'bot'],
  ])('rule code %s -> its own readable sentence mentioning "%s"', (code, fragment) => {
    const text = apiErrorMessage(err(code, 422));
    expect(text).toContain(fragment);
    expect(text).not.toContain(code);
    expect(text).not.toContain('La jugada no es válida');
    expect(text.endsWith('.')).toBe(true);
  });

  it('an unknown 422 rule violation names its code', () => {
    expect(apiErrorMessage(err('SOMETHING_NEW_ON_THE_ENGINE', 422))).toBe('La jugada no es válida (SOMETHING_NEW_ON_THE_ENGINE).');
  });

  it('any other unknown error falls back to a generic Spanish sentence, never the English detail', () => {
    const text = apiErrorMessage(err('SOMETHING_NEW', 418));
    expect(text).toBe('No se pudo completar la acción. Probá de nuevo.');
  });
});
