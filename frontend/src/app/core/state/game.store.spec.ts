import { TestBed } from '@angular/core/testing';
import { Subject, of, throwError } from 'rxjs';
import type { Mock } from 'vitest';
import type { ApiError } from '../api/api-error';
import type { ActionResponse, ApiCommand, CreateGameRequest, GameView } from '../api/api-types';
import { GamesApiService } from '../api/games-api.service';
import { GAME_ID, MAP, makeGame, participant } from '../api/game.fixtures';
import { GameStore } from './game.store';
import { COMMAND_ID_FACTORY, CURRENT_GAME_KEY, GAME_SESSION_STORAGE, SessionStorageLike } from './game-session';

type Fake = {
  createGame: Mock<GamesApiService['createGame']>;
  getGame: Mock<GamesApiService['getGame']>;
  submitAction: Mock<GamesApiService['submitAction']>;
  getMap: Mock<GamesApiService['getMap']>;
};

const apiError = (status: number, code: string, over: Partial<ApiError> = {}): ApiError => ({
  status,
  code,
  kind: 'K',
  message: `detail ${code}`,
  ...over,
});

class MemoryStorage implements SessionStorageLike {
  readonly data = new Map<string, string>();
  getItem(key: string) {
    return this.data.get(key) ?? null;
  }
  setItem(key: string, value: string) {
    this.data.set(key, value);
  }
  removeItem(key: string) {
    this.data.delete(key);
  }
}

const throwingStorage: SessionStorageLike = {
  getItem: () => {
    throw new Error('blocked');
  },
  setItem: () => {
    throw new Error('blocked');
  },
  removeItem: () => {
    throw new Error('blocked');
  },
};

const CREATE_REQUEST: CreateGameRequest = {
  participants: [
    { name: 'Ana', kind: 'Human', color: 'Azul' },
    { name: 'Bruno', kind: 'Human', color: 'Rojo' },
  ],
};
const END_TURN: ApiCommand = { type: 'EndTurn', seat: 0 };

function setup(storage: SessionStorageLike | null = new MemoryStorage()) {
  const api: Fake = {
    createGame: vi.fn<GamesApiService['createGame']>(() => of(makeGame())),
    getGame: vi.fn<GamesApiService['getGame']>(() => of(makeGame())),
    submitAction: vi.fn<GamesApiService['submitAction']>(() => of({ game: makeGame({ version: 8 }), events: [] })),
    getMap: vi.fn<GamesApiService['getMap']>(() => of(MAP)),
  };
  let n = 0;
  TestBed.configureTestingModule({
    providers: [
      { provide: GamesApiService, useValue: api },
      { provide: GAME_SESSION_STORAGE, useValue: storage },
      { provide: COMMAND_ID_FACTORY, useValue: () => `cmd-${++n}` },
    ],
  });
  return { api, store: TestBed.inject(GameStore), storage };
}

describe('GameStore', () => {
  describe('initial state and derived signals', () => {
    it('starts idle, with no game, no error, no notice, no map', () => {
      const { store } = setup();
      expect(store.game()).toBeNull();
      expect(store.status()).toBe('idle');
      expect(store.error()).toBeNull();
      expect(store.notice()).toBeNull();
      expect(store.map()).toBeNull();
      expect(store.activeParticipant()).toBeNull();
      expect(store.isHumanTurn()).toBe(false);
      expect(store.isBotTurn()).toBe(false);
      expect(store.isFinished()).toBe(false);
    });

    it('a human active participant: activeParticipant, isHumanTurn', async () => {
      const { store } = setup();
      await store.load(GAME_ID);
      expect(store.activeParticipant()?.name).toBe('Ana');
      expect(store.isHumanTurn()).toBe(true);
      expect(store.isBotTurn()).toBe(false);
      expect(store.isFinished()).toBe(false);
    });

    it('a bot active participant: isBotTurn, not isHumanTurn', async () => {
      const { store, api } = setup();
      api.getGame.mockReturnValue(of(makeGame({ activeSeat: 2 })));
      await store.load(GAME_ID);
      expect(store.activeParticipant()?.name).toBe('Cora');
      expect(store.isBotTurn()).toBe(true);
      expect(store.isHumanTurn()).toBe(false);
    });

    it('a finished game: isFinished and nobody has the turn', async () => {
      const { store, api } = setup();
      api.getGame.mockReturnValue(of(makeGame({ status: 'Finished', phase: 'Finished', winner: 0, activePrivate: null })));
      await store.load(GAME_ID);
      expect(store.isFinished()).toBe(true);
      expect(store.isHumanTurn()).toBe(false);
      expect(store.isBotTurn()).toBe(false);
    });

    it('the active participant follows activeSeat when the turn passes', async () => {
      const { store, api } = setup();
      await store.load(GAME_ID);
      api.submitAction.mockReturnValue(of({ game: makeGame({ version: 8, activeSeat: 1 }), events: [] }));
      await store.submit(END_TURN);
      expect(store.activeParticipant()).toEqual(participant(1));
    });
  });

  describe('create', () => {
    it('sends the request, keeps the view, is ready, remembers ONLY the id and loads the map', async () => {
      const { store, api, storage } = setup();
      const result = await store.create(CREATE_REQUEST);
      expect(api.createGame).toHaveBeenCalledWith(CREATE_REQUEST);
      expect(result?.id).toBe(GAME_ID);
      expect(store.game()?.id).toBe(GAME_ID);
      expect(store.status()).toBe('ready');
      expect(store.error()).toBeNull();
      expect([...(storage as MemoryStorage).data]).toEqual([[CURRENT_GAME_KEY, GAME_ID]]);
      expect(store.map()).toEqual(MAP);
    });

    it('is loading while the request is in flight', async () => {
      const { store, api } = setup();
      const pending = new Subject<GameView>();
      api.createGame.mockReturnValue(pending);
      const done = store.create(CREATE_REQUEST);
      expect(store.status()).toBe('loading');
      pending.next(makeGame());
      pending.complete();
      await done;
      expect(store.status()).toBe('ready');
    });

    it('a failure exposes the error, returns null, writes nothing', async () => {
      const { store, api, storage } = setup();
      api.createGame.mockReturnValue(throwError(() => apiError(400, 'NO_HUMAN_PARTICIPANT')));
      const result = await store.create(CREATE_REQUEST);
      expect(result).toBeNull();
      expect(store.error()?.code).toBe('NO_HUMAN_PARTICIPANT');
      expect(store.status()).toBe('error');
      expect(store.game()).toBeNull();
      expect((storage as MemoryStorage).data.size).toBe(0);
    });
  });

  describe('load', () => {
    it('loads the game by id and is ready', async () => {
      const { store, api } = setup();
      expect(await store.load(GAME_ID)).toBe(true);
      expect(api.getGame).toHaveBeenCalledWith(GAME_ID);
      expect(store.status()).toBe('ready');
      expect(store.map()).toEqual(MAP);
    });

    it('404: error NOT_FOUND, status error, no game, and the saved id is forgotten if it was this game', async () => {
      const storage = new MemoryStorage();
      storage.setItem(CURRENT_GAME_KEY, GAME_ID);
      const { store, api } = setup(storage);
      api.getGame.mockReturnValue(throwError(() => apiError(404, 'NOT_FOUND')));
      expect(await store.load(GAME_ID)).toBe(false);
      expect(store.error()?.code).toBe('NOT_FOUND');
      expect(store.status()).toBe('error');
      expect(store.game()).toBeNull();
      expect(storage.data.has(CURRENT_GAME_KEY)).toBe(false);
    });

    it('a 404 for ANOTHER id leaves the saved id alone', async () => {
      const storage = new MemoryStorage();
      storage.setItem(CURRENT_GAME_KEY, GAME_ID);
      const { store, api } = setup(storage);
      api.getGame.mockReturnValue(throwError(() => apiError(404, 'NOT_FOUND')));
      await store.load('other-id');
      expect(storage.getItem(CURRENT_GAME_KEY)).toBe(GAME_ID);
    });

    it('loading ANOTHER game drops the current one at once (its private data is never shown for the new id)', async () => {
      const { store, api } = setup();
      await store.load(GAME_ID);
      const pending = new Subject<GameView>();
      api.getGame.mockReturnValue(pending);
      const done = store.load('another-game');
      expect(store.game()).toBeNull();
      expect(store.status()).toBe('loading');
      pending.next(makeGame({ id: 'another-game' }));
      pending.complete();
      await done;
      expect(store.game()?.id).toBe('another-game');
    });

    it('reloading the SAME game keeps it on screen while refreshing', async () => {
      const { store, api } = setup();
      await store.load(GAME_ID);
      const pending = new Subject<GameView>();
      api.getGame.mockReturnValue(pending);
      const done = store.load(GAME_ID);
      expect(store.game()?.version).toBe(7);
      expect(store.status()).toBe('ready');
      pending.next(makeGame({ version: 9 }));
      pending.complete();
      await done;
      expect(store.game()?.version).toBe(9);
    });

    it('a slow answer for an older load never overwrites a newer one', async () => {
      const { store, api } = setup();
      const slow = new Subject<GameView>();
      api.getGame.mockReturnValueOnce(slow);
      api.getGame.mockReturnValueOnce(of(makeGame({ id: 'second' })));
      const first = store.load('first');
      await store.load('second');
      slow.next(makeGame({ id: 'first' }));
      slow.complete();
      await first;
      expect(store.game()?.id).toBe('second');
    });

    it('a failed refresh of the same game keeps the last good game and shows the error', async () => {
      const { store, api } = setup();
      await store.load(GAME_ID);
      api.getGame.mockReturnValue(throwError(() => apiError(0, 'NETWORK_ERROR')));
      await store.load(GAME_ID);
      expect(store.game()?.version).toBe(7);
      expect(store.status()).toBe('ready');
      expect(store.error()?.code).toBe('NETWORK_ERROR');
    });
  });

  describe('submit', () => {
    it('does nothing without a game', async () => {
      const { store, api } = setup();
      expect(await store.submit(END_TURN)).toBe(false);
      expect(api.submitAction).not.toHaveBeenCalled();
    });

    it('200: sends expectedVersion = current version and a fresh commandId, then REPLACES the game', async () => {
      const { store, api } = setup();
      await store.load(GAME_ID);
      expect(await store.submit(END_TURN)).toBe(true);
      expect(api.submitAction).toHaveBeenCalledWith(GAME_ID, { expectedVersion: 7, commandId: 'cmd-1', command: END_TURN });
      expect(store.game()?.version).toBe(8);
      expect(store.error()).toBeNull();
      expect(store.notice()).toBeNull();
    });

    it('two different user actions get two different commandIds and follow the new version', async () => {
      const { store, api } = setup();
      await store.load(GAME_ID);
      await store.submit(END_TURN);
      api.submitAction.mockReturnValue(of({ game: makeGame({ version: 9 }), events: [] }));
      await store.submit(END_TURN);
      expect(api.submitAction.mock.calls[0][1]).toMatchObject({ expectedVersion: 7, commandId: 'cmd-1' });
      expect(api.submitAction.mock.calls[1][1]).toMatchObject({ expectedVersion: 8, commandId: 'cmd-2' });
    });

    it('ignores a second submit while one is in flight', async () => {
      const { store, api } = setup();
      await store.load(GAME_ID);
      const pending = new Subject<ActionResponse>();
      api.submitAction.mockReturnValue(pending);
      const first = store.submit(END_TURN);
      expect(store.submitting()).toBe(true);
      expect(await store.submit(END_TURN)).toBe(false);
      pending.next({ game: makeGame({ version: 8 }), events: [] });
      pending.complete();
      await first;
      expect(api.submitAction).toHaveBeenCalledTimes(1);
      expect(store.submitting()).toBe(false);
    });

    it('409 VERSION_CONFLICT: refetches the game, shows a non-blocking notice, no error', async () => {
      const { store, api } = setup();
      await store.load(GAME_ID);
      api.submitAction.mockReturnValue(throwError(() => apiError(409, 'VERSION_CONFLICT')));
      api.getGame.mockClear();
      api.getGame.mockReturnValue(of(makeGame({ version: 11 })));
      expect(await store.submit(END_TURN)).toBe(false);
      expect(api.getGame).toHaveBeenCalledTimes(1);
      expect(store.game()?.version).toBe(11);
      expect(store.notice()).toContain('cambió');
      expect(store.error()).toBeNull();
      expect(store.status()).toBe('ready');
    });

    it('409 VERSION_CONFLICT whose refetch fails: keeps the old game and shows that error', async () => {
      const { store, api } = setup();
      await store.load(GAME_ID);
      api.submitAction.mockReturnValue(throwError(() => apiError(409, 'VERSION_CONFLICT')));
      api.getGame.mockReturnValue(throwError(() => apiError(0, 'NETWORK_ERROR')));
      await store.submit(END_TURN);
      expect(store.game()?.version).toBe(7);
      expect(store.error()?.code).toBe('NETWORK_ERROR');
    });

    it('409 ALREADY_APPLIED: uses the game of the problem as the current view, without another request', async () => {
      const { store, api } = setup();
      await store.load(GAME_ID);
      api.getGame.mockClear();
      const current = makeGame({ version: 8, activeSeat: 1 });
      api.submitAction.mockReturnValue(throwError(() => apiError(409, 'ALREADY_APPLIED', { game: current })));
      expect(await store.submit(END_TURN)).toBe(true);
      expect(store.game()).toBe(current);
      expect(api.getGame).not.toHaveBeenCalled();
      expect(store.error()).toBeNull();
    });

    it('409 ALREADY_APPLIED without a game falls back to a refetch', async () => {
      const { store, api } = setup();
      await store.load(GAME_ID);
      api.getGame.mockClear();
      api.getGame.mockReturnValue(of(makeGame({ version: 8 })));
      api.submitAction.mockReturnValue(throwError(() => apiError(409, 'ALREADY_APPLIED')));
      await store.submit(END_TURN);
      expect(api.getGame).toHaveBeenCalledTimes(1);
      expect(store.game()?.version).toBe(8);
    });

    it('422: keeps the state (same object) and exposes code and message; a later success clears it', async () => {
      const { store, api } = setup();
      await store.load(GAME_ID);
      const before = store.game();
      api.submitAction.mockReturnValue(throwError(() => apiError(422, 'WRONG_PHASE')));
      expect(await store.submit(END_TURN)).toBe(false);
      expect(store.game()).toBe(before);
      expect(store.status()).toBe('ready');
      expect(store.error()?.code).toBe('WRONG_PHASE');
      expect(store.error()?.status).toBe(422);

      api.submitAction.mockReturnValue(of({ game: makeGame({ version: 8 }), events: [] }));
      await store.submit(END_TURN);
      expect(store.error()).toBeNull();
    });

    it('dismissError clears the banner', async () => {
      const { store, api } = setup();
      await store.load(GAME_ID);
      api.submitAction.mockReturnValue(throwError(() => apiError(422, 'WRONG_PHASE')));
      await store.submit(END_TURN);
      store.dismissError();
      expect(store.error()).toBeNull();
    });

    it('a rejected action does not reuse its commandId for the next, different action', async () => {
      const { store, api } = setup();
      await store.load(GAME_ID);
      api.submitAction.mockReturnValueOnce(throwError(() => apiError(422, 'WRONG_PHASE')));
      await store.submit(END_TURN);
      await store.submit(END_TURN);
      expect(api.submitAction.mock.calls.map((c) => c[1].commandId)).toEqual(['cmd-1', 'cmd-2']);
    });

    describe('network failure: the state is kept and the retry is idempotent', () => {
      it('keeps the game, shows NETWORK_ERROR, and repeating the SAME action reuses the SAME commandId', async () => {
        const { store, api } = setup();
        await store.load(GAME_ID);
        const before = store.game();
        api.submitAction.mockReturnValueOnce(throwError(() => apiError(0, 'NETWORK_ERROR', { kind: 'NETWORK' })));
        expect(await store.submit(END_TURN)).toBe(false);
        expect(store.game()).toBe(before);
        expect(store.error()?.code).toBe('NETWORK_ERROR');

        expect(await store.submit(END_TURN)).toBe(true);
        const ids = api.submitAction.mock.calls.map((c) => c[1].commandId);
        expect(ids).toEqual(['cmd-1', 'cmd-1']);
        expect(store.error()).toBeNull();
      });

      it('retry() repeats the last command with the same commandId and version', async () => {
        const { store, api } = setup();
        await store.load(GAME_ID);
        api.submitAction.mockReturnValueOnce(throwError(() => apiError(0, 'NETWORK_ERROR')));
        await store.submit(END_TURN);
        expect(await store.retry()).toBe(true);
        expect(api.submitAction.mock.calls[1]).toEqual(api.submitAction.mock.calls[0]);
        expect(store.game()?.version).toBe(8);
      });

      it('retry() with nothing to repeat does nothing', async () => {
        const { store, api } = setup();
        await store.load(GAME_ID);
        expect(await store.retry()).toBe(false);
        expect(api.submitAction).not.toHaveBeenCalled();
      });

      it('a DIFFERENT action after a network failure gets its own commandId', async () => {
        const { store, api } = setup();
        await store.load(GAME_ID);
        api.submitAction.mockReturnValueOnce(throwError(() => apiError(0, 'NETWORK_ERROR')));
        await store.submit(END_TURN);
        await store.submit({ type: 'StartRegroup', seat: 0 });
        expect(api.submitAction.mock.calls.map((c) => c[1].commandId)).toEqual(['cmd-1', 'cmd-2']);
      });

      it('a 500 is treated the same way (the transaction rolled back, the retry is safe)', async () => {
        const { store, api } = setup();
        await store.load(GAME_ID);
        api.submitAction.mockReturnValueOnce(throwError(() => apiError(500, 'INTERNAL_ERROR')));
        await store.submit(END_TURN);
        await store.submit(END_TURN);
        expect(api.submitAction.mock.calls.map((c) => c[1].commandId)).toEqual(['cmd-1', 'cmd-1']);
      });
    });
  });

  describe('single game session in localStorage (only the id)', () => {
    it('remembers the id of a loaded, active game under teg.currentGameId', async () => {
      const { store, storage } = setup();
      await store.load(GAME_ID);
      expect(CURRENT_GAME_KEY).toBe('teg.currentGameId');
      expect((storage as MemoryStorage).getItem('teg.currentGameId')).toBe(GAME_ID);
    });

    it('stores nothing but that one key, and never the objective, the cards or a seed', async () => {
      const { store, storage } = setup();
      await store.create(CREATE_REQUEST);
      await store.submit(END_TURN);
      const data = (storage as MemoryStorage).data;
      expect([...data.keys()]).toEqual([CURRENT_GAME_KEY]);
      const everything = JSON.stringify([...data]);
      expect(everything).not.toMatch(/objective|cards|seed|Occupation|argentina/i);
      expect(data.get(CURRENT_GAME_KEY)).toBe(GAME_ID);
    });

    it('forgets the id when the game finishes (a finished game is not offered by Continuar)', async () => {
      const { store, api, storage } = setup();
      await store.load(GAME_ID);
      api.submitAction.mockReturnValue(
        of({ game: makeGame({ version: 8, status: 'Finished', phase: 'Finished', winner: 0, activePrivate: null }), events: [] }),
      );
      await store.submit(END_TURN);
      expect((storage as MemoryStorage).data.has(CURRENT_GAME_KEY)).toBe(false);
      expect(store.resumableId()).toBeNull();
    });

    it('a finished game stays loadable by id (only not offered)', async () => {
      const { store, api } = setup();
      api.getGame.mockReturnValue(of(makeGame({ status: 'Finished', phase: 'Finished', winner: 1, activePrivate: null })));
      expect(await store.load(GAME_ID)).toBe(true);
      expect(store.isFinished()).toBe(true);
    });

    it.each([
      ['a storage that throws on every access', throwingStorage],
      ['no storage at all', null],
    ])('works with %s', async (_label, storage) => {
      const { store, api } = setup(storage);
      expect(await store.create(CREATE_REQUEST)).not.toBeNull();
      expect(await store.load(GAME_ID)).toBe(true);
      expect(await store.submit(END_TURN)).toBe(true);
      expect(store.game()?.version).toBe(8);
      api.getGame.mockReturnValue(throwError(() => apiError(404, 'NOT_FOUND')));
      await store.load('x');
      expect(await store.resume()).toBeNull();
      expect(store.resumableId()).toBeNull();
    });
  });

  describe('resume', () => {
    it('with nothing saved: null, resumableId null, no request', async () => {
      const { store, api } = setup();
      expect(await store.resume()).toBeNull();
      expect(store.resumableId()).toBeNull();
      expect(api.getGame).not.toHaveBeenCalled();
    });

    it('with a saved id: loads that game and offers it; resuming is true while it loads', async () => {
      const storage = new MemoryStorage();
      storage.setItem(CURRENT_GAME_KEY, GAME_ID);
      const { store, api } = setup(storage);
      const pending = new Subject<GameView>();
      api.getGame.mockReturnValue(pending);
      const done = store.resume();
      expect(store.resuming()).toBe(true);
      pending.next(makeGame());
      pending.complete();
      expect(await done).toBe(GAME_ID);
      expect(store.resuming()).toBe(false);
      expect(store.resumableId()).toBe(GAME_ID);
      expect(store.game()?.id).toBe(GAME_ID);
    });

    it('API answers 404: the saved id is cleared and nothing is offered', async () => {
      const storage = new MemoryStorage();
      storage.setItem(CURRENT_GAME_KEY, GAME_ID);
      const { store, api } = setup(storage);
      api.getGame.mockReturnValue(throwError(() => apiError(404, 'NOT_FOUND')));
      expect(await store.resume()).toBeNull();
      expect(storage.data.has(CURRENT_GAME_KEY)).toBe(false);
      expect(store.resumableId()).toBeNull();
    });

    it('a saved game that is Finished is cleared and not offered', async () => {
      const storage = new MemoryStorage();
      storage.setItem(CURRENT_GAME_KEY, GAME_ID);
      const { store, api } = setup(storage);
      api.getGame.mockReturnValue(of(makeGame({ status: 'Finished', phase: 'Finished', winner: 0, activePrivate: null })));
      expect(await store.resume()).toBeNull();
      expect(storage.data.has(CURRENT_GAME_KEY)).toBe(false);
      expect(store.resumableId()).toBeNull();
    });

    it('a network failure keeps the saved id and still offers it (the game probably exists)', async () => {
      const storage = new MemoryStorage();
      storage.setItem(CURRENT_GAME_KEY, GAME_ID);
      const { store, api } = setup(storage);
      api.getGame.mockReturnValue(throwError(() => apiError(0, 'NETWORK_ERROR')));
      expect(await store.resume()).toBe(GAME_ID);
      expect(storage.getItem(CURRENT_GAME_KEY)).toBe(GAME_ID);
    });

    it('an empty saved value counts as nothing saved', async () => {
      const storage = new MemoryStorage();
      storage.setItem(CURRENT_GAME_KEY, '');
      const { store, api } = setup(storage);
      expect(await store.resume()).toBeNull();
      expect(api.getGame).not.toHaveBeenCalled();
    });
  });

  describe('reset', () => {
    it('clears game, status, error and notice, but not the saved id', async () => {
      const { store, api, storage } = setup();
      await store.load(GAME_ID);
      api.submitAction.mockReturnValue(throwError(() => apiError(422, 'WRONG_PHASE')));
      await store.submit(END_TURN);
      store.reset();
      expect(store.game()).toBeNull();
      expect(store.status()).toBe('idle');
      expect(store.error()).toBeNull();
      expect(store.notice()).toBeNull();
      expect((storage as MemoryStorage).getItem(CURRENT_GAME_KEY)).toBe(GAME_ID);
    });
  });

  describe('default commandId factory', () => {
    it('makes a uuid per call', () => {
      TestBed.configureTestingModule({});
      const make = TestBed.inject(COMMAND_ID_FACTORY);
      const a = make();
      expect(a).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/);
      expect(make()).not.toBe(a);
    });
  });
});
