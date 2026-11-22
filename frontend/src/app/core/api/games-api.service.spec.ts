import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { firstValueFrom } from 'rxjs';
import { ApiError, isApiError } from './api-error';
import type { ApiCommand, CreateGameRequest, GameView, MapView } from './api-types';
import { GamesApiService } from './games-api.service';
import { GAME_ID, MAP, makeGame } from './game.fixtures';

const problem = (status: number, code: string, kind: string, detail = `detail of ${code}`, extra: object = {}) => ({
  type: `urn:teg:problem:${kind.toLowerCase().replace(/_/g, '-')}`,
  title: 'A title',
  status,
  detail,
  code,
  kind,
  traceId: 'trace-1',
  ...extra,
});

describe('GamesApiService', () => {
  let api: GamesApiService;
  let http: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({ providers: [provideHttpClient(), provideHttpClientTesting()] });
    api = TestBed.inject(GamesApiService);
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => http.verify());

  /** Subscribes, lets the test answer the request, and returns the settled outcome. */
  async function settle<T>(call: Promise<T>): Promise<{ ok: true; value: T } | { ok: false; error: unknown }> {
    return call.then(
      (value) => ({ ok: true as const, value }),
      (error: unknown) => ({ ok: false as const, error }),
    );
  }

  describe('requests', () => {
    it('createGame: POST /api/games with the request as body, answers the GameView', async () => {
      const body: CreateGameRequest = {
        participants: [
          { name: 'Ana', kind: 'Human', color: 'Azul' },
          { name: 'Bot 2', kind: 'Bot', color: 'Rojo' },
        ],
      };
      const result = firstValueFrom(api.createGame(body));
      const req = http.expectOne('/api/games');
      expect(req.request.method).toBe('POST');
      expect(req.request.body).toEqual(body);
      req.flush(makeGame(), { status: 201, statusText: 'Created' });
      expect((await result).id).toBe(GAME_ID);
    });

    it('getGame: GET /api/games/{id}', async () => {
      const result = firstValueFrom(api.getGame(GAME_ID));
      const req = http.expectOne(`/api/games/${GAME_ID}`);
      expect(req.request.method).toBe('GET');
      req.flush(makeGame());
      expect((await result).version).toBe(7);
    });

    it('listGames: GET /api/games without a status by default, with ?status= when given', async () => {
      const first = firstValueFrom(api.listGames());
      const plain = http.expectOne('/api/games');
      expect(plain.request.method).toBe('GET');
      expect(plain.request.params.keys()).toEqual([]);
      plain.flush([]);
      await first;

      const second = firstValueFrom(api.listGames('Finished'));
      const filtered = http.expectOne((r) => r.url === '/api/games' && r.params.get('status') === 'Finished');
      filtered.flush([]);
      expect(await second).toEqual([]);
    });

    it('getLegalMoves: GET /api/games/{id}/legal-moves', async () => {
      const result = firstValueFrom(api.getLegalMoves(GAME_ID));
      const req = http.expectOne(`/api/games/${GAME_ID}/legal-moves`);
      expect(req.request.method).toBe('GET');
      req.flush({ seat: 0, phase: 'Attack' });
      expect((await result).phase).toBe('Attack');
    });

    it('submitAction: POST /api/games/{id}/actions with exactly {expectedVersion, commandId, command}', async () => {
      const command: ApiCommand = { type: 'Attack', seat: 0, from: 'argentina', to: 'brasil' };
      const result = firstValueFrom(api.submitAction(GAME_ID, { expectedVersion: 7, commandId: 'cmd-1', command }));
      const req = http.expectOne(`/api/games/${GAME_ID}/actions`);
      expect(req.request.method).toBe('POST');
      expect(req.request.body).toEqual({ expectedVersion: 7, commandId: 'cmd-1', command });
      expect(Object.keys(req.request.body as object).sort()).toEqual(['command', 'commandId', 'expectedVersion']);
      req.flush({ game: makeGame({ version: 8 }), events: [] });
      expect((await result).game.version).toBe(8);
    });

    it('botTurn: POST /api/games/{id}/bot-turn with no body by default and {expectedVersion} when given', async () => {
      const first = firstValueFrom(api.botTurn(GAME_ID));
      const bare = http.expectOne(`/api/games/${GAME_ID}/bot-turn`);
      expect(bare.request.method).toBe('POST');
      expect(bare.request.body).toBeNull();
      bare.flush({ game: makeGame(), events: [], command: { type: 'EndTurn', seat: 2 } });
      await first;

      const second = firstValueFrom(api.botTurn(GAME_ID, { expectedVersion: 9 }));
      const versioned = http.expectOne(`/api/games/${GAME_ID}/bot-turn`);
      expect(versioned.request.body).toEqual({ expectedVersion: 9 });
      versioned.flush({ game: makeGame({ version: 10 }), events: [], command: { type: 'EndTurn', seat: 2 } });
      expect((await second).game.version).toBe(10);
    });

    it('getEvents: GET /api/games/{id}/events, with ?afterSeq= only when given', async () => {
      const first = firstValueFrom(api.getEvents(GAME_ID));
      const plain = http.expectOne(`/api/games/${GAME_ID}/events`);
      expect(plain.request.params.keys()).toEqual([]);
      plain.flush([]);
      await first;

      const second = firstValueFrom(api.getEvents(GAME_ID, 12));
      http.expectOne((r) => r.url === `/api/games/${GAME_ID}/events` && r.params.get('afterSeq') === '12').flush([]);
      expect(await second).toEqual([]);
    });

    it('getMap: GET /api/map ONCE: later calls are served from the cache', async () => {
      const first = firstValueFrom(api.getMap());
      http.expectOne('/api/map').flush(MAP);
      expect(await first).toEqual(MAP);

      const second = await firstValueFrom(api.getMap());
      http.expectNone('/api/map');
      expect(second).toEqual(MAP);
    });

    it('getMap: two callers at the same time share one request', async () => {
      const a = firstValueFrom(api.getMap());
      const b = firstValueFrom(api.getMap());
      http.expectOne('/api/map').flush(MAP);
      expect(await a).toEqual(await b);
    });

    it('getMap: a failed request is NOT cached (the next call asks again)', async () => {
      const failed = settle(firstValueFrom(api.getMap()));
      http.expectOne('/api/map').flush(problem(500, 'INTERNAL_ERROR', 'INTERNAL_ERROR'), { status: 500, statusText: 'Server Error' });
      expect((await failed).ok).toBe(false);

      const retry = firstValueFrom(api.getMap());
      http.expectOne('/api/map').flush(MAP as MapView);
      expect(await retry).toEqual(MAP);
    });
  });

  describe('errors become a typed ApiError', () => {
    async function failWith(status: number, body: object | string, statusText = 'Error'): Promise<ApiError> {
      const outcome = settle(firstValueFrom(api.getGame(GAME_ID)));
      http.expectOne(`/api/games/${GAME_ID}`).flush(body, { status, statusText });
      const result = await outcome;
      if (result.ok) throw new Error('expected a failure');
      expect(isApiError(result.error)).toBe(true);
      return result.error as ApiError;
    }

    it('400 keeps status, code, kind and the detail as message', async () => {
      const error = await failWith(400, problem(400, 'NO_HUMAN_PARTICIPANT', 'VALIDATION', 'At least one human.'));
      expect(error).toEqual({ status: 400, code: 'NO_HUMAN_PARTICIPANT', kind: 'VALIDATION', message: 'At least one human.' });
    });

    it('404 NOT_FOUND', async () => {
      const error = await failWith(404, problem(404, 'NOT_FOUND', 'NOT_FOUND', 'No game.'));
      expect(error.status).toBe(404);
      expect(error.code).toBe('NOT_FOUND');
      expect(error.kind).toBe('NOT_FOUND');
      expect(error.game).toBeUndefined();
    });

    it('409 VERSION_CONFLICT', async () => {
      const error = await failWith(409, problem(409, 'VERSION_CONFLICT', 'VERSION_CONFLICT'));
      expect(error.status).toBe(409);
      expect(error.code).toBe('VERSION_CONFLICT');
      expect(error.game).toBeUndefined();
    });

    it('409 ALREADY_APPLIED carries the current game', async () => {
      const game: GameView = makeGame({ version: 12 });
      const error = await failWith(409, problem(409, 'ALREADY_APPLIED', 'ALREADY_APPLIED', 'x', { game }));
      expect(error.code).toBe('ALREADY_APPLIED');
      expect(error.game).toEqual(game);
    });

    it('422 keeps the engine code (WRONG_PHASE) and the family (RULE_VIOLATION)', async () => {
      const error = await failWith(422, problem(422, 'WRONG_PHASE', 'RULE_VIOLATION', 'Not now.'));
      expect(error).toEqual({ status: 422, code: 'WRONG_PHASE', kind: 'RULE_VIOLATION', message: 'Not now.' });
    });

    it('500 INTERNAL_ERROR', async () => {
      const error = await failWith(500, problem(500, 'INTERNAL_ERROR', 'INTERNAL_ERROR', 'It has been logged.'));
      expect(error).toEqual({ status: 500, code: 'INTERNAL_ERROR', kind: 'INTERNAL_ERROR', message: 'It has been logged.' });
    });

    it('a body that is not a ProblemDetails (a proxy 502 in HTML) becomes HTTP_<status>', async () => {
      const error = await failWith(502, '<html>Bad gateway</html>', 'Bad Gateway');
      expect(error.status).toBe(502);
      expect(error.code).toBe('HTTP_502');
      expect(error.kind).toBe('UNKNOWN');
      expect(error.message.length).toBeGreaterThan(0);
    });

    it('a network failure (no answer at all) is status 0 / NETWORK_ERROR', async () => {
      const outcome = settle(firstValueFrom(api.getGame(GAME_ID)));
      http.expectOne(`/api/games/${GAME_ID}`).error(new ProgressEvent('error'));
      const result = await outcome;
      if (result.ok) throw new Error('expected a failure');
      const error = result.error as ApiError;
      expect(isApiError(error)).toBe(true);
      expect(error.status).toBe(0);
      expect(error.code).toBe('NETWORK_ERROR');
      expect(error.kind).toBe('NETWORK');
    });

    it('every call maps errors, not only getGame (submitAction 422)', async () => {
      const outcome = settle(
        firstValueFrom(api.submitAction(GAME_ID, { expectedVersion: 1, commandId: 'c', command: { type: 'EndTurn', seat: 0 } })),
      );
      http.expectOne(`/api/games/${GAME_ID}/actions`).flush(problem(422, 'WRONG_PHASE', 'RULE_VIOLATION'), { status: 422, statusText: 'x' });
      const result = await outcome;
      expect(result.ok).toBe(false);
      expect(isApiError((result as { error: unknown }).error)).toBe(true);
    });
  });

  it('isApiError is false for anything else', () => {
    expect(isApiError(new Error('x'))).toBe(false);
    expect(isApiError(null)).toBe(false);
    expect(isApiError({ status: 'x' })).toBe(false);
  });
});
