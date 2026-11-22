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

  it('an unknown 422 rule violation names its code', () => {
    expect(apiErrorMessage(err('NOT_ADJACENT', 422))).toBe('La jugada no es válida (NOT_ADJACENT).');
  });

  it('any other unknown error falls back to a generic Spanish sentence, never the English detail', () => {
    const text = apiErrorMessage(err('SOMETHING_NEW', 418));
    expect(text).toBe('No se pudo completar la acción. Probá de nuevo.');
  });
});
