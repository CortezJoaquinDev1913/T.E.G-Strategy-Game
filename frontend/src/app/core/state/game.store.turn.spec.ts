import { TestBed } from '@angular/core/testing';
import { Subject, of, throwError } from 'rxjs';
import type { Mock } from 'vitest';
import type { ApiError } from '../api/api-error';
import type { ApiCommand, ApiEvent, HistoryEntry, LegalMovesView } from '../api/api-types';
import { GamesApiService } from '../api/games-api.service';
import { GAME_ID, MAP, makeGame, makeLegalMoves } from '../api/game.fixtures';
import { GameStore } from './game.store';
import { COMMAND_ID_FACTORY, GAME_SESSION_STORAGE } from './game-session';

type Fake = {
  createGame: Mock<GamesApiService['createGame']>;
  getGame: Mock<GamesApiService['getGame']>;
  submitAction: Mock<GamesApiService['submitAction']>;
  getMap: Mock<GamesApiService['getMap']>;
  getLegalMoves: Mock<GamesApiService['getLegalMoves']>;
  getEvents: Mock<GamesApiService['getEvents']>;
};

const apiError = (status: number, code: string, over: Partial<ApiError> = {}): ApiError => ({ status, code, kind: 'K', message: `detail ${code}`, ...over });
const END_TURN: ApiCommand = { type: 'EndTurn', seat: 0 };

const attackEvent = (over: Partial<Extract<ApiEvent, { type: 'AttackResolved' }>> = {}): ApiEvent => ({
  type: 'AttackResolved',
  seat: 0,
  from: 'argentina',
  to: 'brasil',
  attackerDice: [6, 3],
  defenderDice: [5],
  attackerLosses: 0,
  defenderLosses: 1,
  ...over,
});
const turnEnded: ApiEvent = { type: 'TurnEnded', seat: 0 };
const entry = (seq: number, event: ApiEvent): HistoryEntry => ({ seq, version: seq, commandId: `c${seq}`, actorSeat: 0, event });

function setup() {
  const api: Fake = {
    createGame: vi.fn<GamesApiService['createGame']>(() => of(makeGame())),
    getGame: vi.fn<GamesApiService['getGame']>(() => of(makeGame())),
    submitAction: vi.fn<GamesApiService['submitAction']>(() => of({ game: makeGame({ version: 8 }), events: [] })),
    getMap: vi.fn<GamesApiService['getMap']>(() => of(MAP)),
    getLegalMoves: vi.fn<GamesApiService['getLegalMoves']>(() => of(makeLegalMoves())),
    getEvents: vi.fn<GamesApiService['getEvents']>(() => of([])),
  };
  let n = 0;
  TestBed.configureTestingModule({
    providers: [
      { provide: GamesApiService, useValue: api },
      { provide: GAME_SESSION_STORAGE, useValue: null },
      { provide: COMMAND_ID_FACTORY, useValue: () => `cmd-${++n}` },
    ],
  });
  return { api, store: TestBed.inject(GameStore) };
}

describe('GameStore: legal moves', () => {
  it('starts with none and not loading', () => {
    const { store } = setup();
    expect(store.legalMoves()).toBeNull();
    expect(store.legalMovesLoading()).toBe(false);
  });

  it('without a game there is nothing to ask', async () => {
    const { store, api } = setup();
    expect(await store.loadLegalMoves()).toBe(false);
    expect(api.getLegalMoves).not.toHaveBeenCalled();
  });

  it('loads the legal moves of the game on screen and exposes them', async () => {
    const { store, api } = setup();
    await store.load(GAME_ID);
    const moves = makeLegalMoves({ pools: [{ continentId: null, armies: 5, territoryIds: ['brasil'] }] });
    api.getLegalMoves.mockReturnValue(of(moves));
    expect(await store.loadLegalMoves()).toBe(true);
    expect(api.getLegalMoves).toHaveBeenCalledWith(GAME_ID);
    expect(store.legalMoves()).toEqual(moves);
    expect(store.legalMovesLoading()).toBe(false);
  });

  it('is loading while the request is in flight', async () => {
    const { store, api } = setup();
    await store.load(GAME_ID);
    const pending = new Subject<LegalMovesView>();
    api.getLegalMoves.mockReturnValue(pending);
    const loading = store.loadLegalMoves();
    expect(store.legalMovesLoading()).toBe(true);
    pending.next(makeLegalMoves());
    pending.complete();
    await loading;
    expect(store.legalMovesLoading()).toBe(false);
  });

  it('never asks while a bot is active or the game is over (the descriptor is for a human who is playing)', async () => {
    const { store, api } = setup();
    api.getGame.mockReturnValue(of(makeGame({ activeSeat: 2, activePrivate: null })));
    await store.load(GAME_ID);
    expect(await store.loadLegalMoves()).toBe(false);
    api.getGame.mockReturnValue(of(makeGame({ status: 'Finished', phase: 'Finished', winner: 1, activePrivate: null })));
    await store.load(GAME_ID);
    expect(await store.loadLegalMoves()).toBe(false);
    expect(api.getLegalMoves).not.toHaveBeenCalled();
    expect(store.legalMoves()).toBeNull();
  });

  it('does not ask again for the same version, unless forced', async () => {
    const { store, api } = setup();
    await store.load(GAME_ID);
    await store.loadLegalMoves();
    await store.loadLegalMoves();
    expect(api.getLegalMoves).toHaveBeenCalledTimes(1);
    await store.loadLegalMoves({ force: true });
    expect(api.getLegalMoves).toHaveBeenCalledTimes(2);
  });

  it('what was loaded for a version is hidden the moment the game moves on (never act on stale moves)', async () => {
    const { store } = setup();
    await store.load(GAME_ID);
    await store.loadLegalMoves();
    expect(store.legalMoves()).not.toBeNull();
    await store.submit(END_TURN); // version 7 -> 8
    expect(store.game()?.version).toBe(8);
    expect(store.legalMoves()).toBeNull();
  });

  it('an answer for an older version never shows, even when it arrives after the game moved on', async () => {
    const { store, api } = setup();
    await store.load(GAME_ID);
    const pending = new Subject<LegalMovesView>();
    api.getLegalMoves.mockReturnValue(pending);
    const loading = store.loadLegalMoves();
    await store.submit(END_TURN);
    pending.next(makeLegalMoves({ canEndTurn: true }));
    pending.complete();
    await loading;
    expect(store.legalMoves()).toBeNull();
  });

  it('a slow first answer cannot overwrite a newer one', async () => {
    const { store, api } = setup();
    await store.load(GAME_ID);
    const slow = new Subject<LegalMovesView>();
    api.getLegalMoves.mockReturnValueOnce(slow);
    const first = store.loadLegalMoves();
    api.getLegalMoves.mockReturnValueOnce(of(makeLegalMoves({ canEndTurn: true })));
    await store.loadLegalMoves({ force: true });
    slow.next(makeLegalMoves({ canEndTurn: false }));
    slow.complete();
    await first;
    expect(store.legalMoves()?.canEndTurn).toBe(true);
  });

  it('clearLegalMoves drops them, and an answer that arrives afterwards is ignored', async () => {
    const { store, api } = setup();
    await store.load(GAME_ID);
    await store.loadLegalMoves();
    store.clearLegalMoves();
    expect(store.legalMoves()).toBeNull();

    const pending = new Subject<LegalMovesView>();
    api.getLegalMoves.mockReturnValue(pending);
    const loading = store.loadLegalMoves();
    store.clearLegalMoves();
    expect(store.legalMovesLoading()).toBe(false);
    pending.next(makeLegalMoves());
    pending.complete();
    await loading;
    expect(store.legalMoves()).toBeNull();
  });

  it('a failure keeps the game, shows the error and leaves no moves; a later success clears that error', async () => {
    const { store, api } = setup();
    await store.load(GAME_ID);
    const game = store.game();
    api.getLegalMoves.mockReturnValueOnce(throwError(() => apiError(0, 'NETWORK_ERROR')));
    expect(await store.loadLegalMoves()).toBe(false);
    expect(store.game()).toBe(game);
    expect(store.legalMoves()).toBeNull();
    expect(store.error()?.code).toBe('NETWORK_ERROR');
    expect(store.legalMovesLoading()).toBe(false);

    expect(await store.loadLegalMoves()).toBe(true);
    expect(store.error()).toBeNull();
    expect(store.legalMoves()).not.toBeNull();
  });

  it('a successful load does not erase an unrelated error', async () => {
    const { store, api } = setup();
    await store.load(GAME_ID);
    api.submitAction.mockReturnValueOnce(throwError(() => apiError(422, 'WRONG_PHASE')));
    await store.submit(END_TURN);
    await store.loadLegalMoves();
    expect(store.error()?.code).toBe('WRONG_PHASE');
  });

  it('loading another game or resetting forgets them', async () => {
    const { store, api } = setup();
    await store.load(GAME_ID);
    await store.loadLegalMoves();
    api.getGame.mockReturnValue(of(makeGame({ id: 'other' })));
    await store.load('other');
    api.getGame.mockReturnValue(of(makeGame()));
    await store.load(GAME_ID);
    expect(store.legalMoves()).toBeNull();

    await store.loadLegalMoves();
    store.reset();
    expect(store.legalMoves()).toBeNull();
  });
});

describe('GameStore: history of events', () => {
  it('starts empty', () => {
    expect(setup().store.history()).toEqual([]);
  });

  it('loadHistory asks for the events of the game and shows them in order', async () => {
    const { store, api } = setup();
    await store.load(GAME_ID);
    api.getEvents.mockReturnValue(of([entry(1, { type: 'RoundAdvanced', round: 2 }), entry(2, turnEnded)]));
    await store.loadHistory();
    expect(api.getEvents).toHaveBeenCalledWith(GAME_ID);
    expect(store.history().map((h) => h.event.type)).toEqual(['RoundAdvanced', 'TurnEnded']);
    expect(new Set(store.history().map((h) => h.id)).size).toBe(2);
  });

  it('keeps only the most recent 200', async () => {
    const { store, api } = setup();
    await store.load(GAME_ID);
    api.getEvents.mockReturnValue(of(Array.from({ length: 250 }, (_, i) => entry(i + 1, { type: 'RoundAdvanced', round: i + 1 }))));
    await store.loadHistory();
    expect(store.history().length).toBe(200);
    expect(store.history().at(-1)?.event).toEqual({ type: 'RoundAdvanced', round: 250 });
    expect(store.history()[0].event).toEqual({ type: 'RoundAdvanced', round: 51 });
  });

  it('a failure is silent (the history is not essential): no error, the old list stays', async () => {
    const { store, api } = setup();
    await store.load(GAME_ID);
    api.getEvents.mockReturnValueOnce(of([entry(1, turnEnded)]));
    await store.loadHistory();
    api.getEvents.mockReturnValue(throwError(() => apiError(0, 'NETWORK_ERROR')));
    await store.loadHistory();
    expect(store.error()).toBeNull();
    expect(store.history().length).toBe(1);
  });

  it('every accepted action appends the events of its answer, after the ones already shown', async () => {
    const { store, api } = setup();
    await store.load(GAME_ID);
    api.getEvents.mockReturnValue(of([entry(1, { type: 'RoundAdvanced', round: 3 })]));
    await store.loadHistory();
    api.submitAction.mockReturnValueOnce(of({ game: makeGame({ version: 8 }), events: [attackEvent(), turnEnded] }));
    await store.submit(END_TURN);
    expect(store.history().map((h) => h.event.type)).toEqual(['RoundAdvanced', 'AttackResolved', 'TurnEnded']);
    expect(new Set(store.history().map((h) => h.id)).size).toBe(3);
  });

  it('a rejected action appends nothing', async () => {
    const { store, api } = setup();
    await store.load(GAME_ID);
    api.submitAction.mockReturnValueOnce(throwError(() => apiError(422, 'WRONG_PHASE')));
    await store.submit(END_TURN);
    expect(store.history()).toEqual([]);
  });

  it('events that arrive while the list is being fetched are not lost: the list is fetched again', async () => {
    const { store, api } = setup();
    await store.load(GAME_ID);
    const first = new Subject<HistoryEntry[]>();
    api.getEvents.mockReturnValueOnce(first);
    const loading = store.loadHistory();
    api.submitAction.mockReturnValueOnce(of({ game: makeGame({ version: 8 }), events: [turnEnded] }));
    await store.submit(END_TURN);
    api.getEvents.mockReturnValueOnce(of([entry(1, { type: 'RoundAdvanced', round: 3 }), entry(2, turnEnded)]));
    first.next([entry(1, { type: 'RoundAdvanced', round: 3 })]);
    first.complete();
    await loading;
    expect(api.getEvents).toHaveBeenCalledTimes(2);
    expect(store.history().map((h) => h.event.type)).toEqual(['RoundAdvanced', 'TurnEnded']);
  });

  it('another game, a reset and a new game start with an empty list', async () => {
    const { store, api } = setup();
    await store.load(GAME_ID);
    api.getEvents.mockReturnValue(of([entry(1, turnEnded)]));
    await store.loadHistory();
    api.getGame.mockReturnValue(of(makeGame({ id: 'other' })));
    await store.load('other');
    expect(store.history()).toEqual([]);

    await store.loadHistory();
    expect(store.history().length).toBe(1);
    store.reset();
    expect(store.history()).toEqual([]);

    await store.load('other');
    await store.loadHistory();
    await store.create({ participants: [] });
    expect(store.history()).toEqual([]);
  });

  it('a version conflict and an already-applied answer reload the list from the server', async () => {
    const { store, api } = setup();
    await store.load(GAME_ID);
    api.getEvents.mockReturnValue(of([entry(9, turnEnded)]));
    api.submitAction.mockReturnValueOnce(throwError(() => apiError(409, 'VERSION_CONFLICT')));
    await store.submit(END_TURN);
    expect(api.getEvents).toHaveBeenCalledTimes(1);
    expect(store.history().length).toBe(1);

    api.getEvents.mockClear();
    api.submitAction.mockReturnValueOnce(throwError(() => apiError(409, 'ALREADY_APPLIED', { game: makeGame({ version: 9 }) })));
    await store.submit(END_TURN);
    expect(api.getEvents).toHaveBeenCalledTimes(1);
  });
});

describe('GameStore: the last attack', () => {
  it('starts with none; an action whose answer has an AttackResolved records it with who, where and all the events', async () => {
    const { store, api } = setup();
    expect(store.lastAttack()).toBeNull();
    await store.load(GAME_ID);
    const conquered: ApiEvent = { type: 'TerritoryConquered', seat: 0, from: 'argentina', to: 'brasil', previousOwner: 1 };
    api.submitAction.mockReturnValueOnce(of({ game: makeGame({ version: 8 }), events: [attackEvent(), conquered] }));
    await store.submit({ type: 'Attack', seat: 0, from: 'argentina', to: 'brasil' });
    const last = store.lastAttack()!;
    expect(last.gameId).toBe(GAME_ID);
    expect(last.seat).toBe(0);
    expect(last.round).toBe(3);
    expect(last.event.to).toBe('brasil');
    expect(last.events.map((e) => e.type)).toEqual(['AttackResolved', 'TerritoryConquered']);
  });

  it('a later action without an attack keeps it (the player still reads the dice while occupying)', async () => {
    const { store, api } = setup();
    await store.load(GAME_ID);
    api.submitAction.mockReturnValueOnce(of({ game: makeGame({ version: 8 }), events: [attackEvent()] }));
    await store.submit(END_TURN);
    api.submitAction.mockReturnValueOnce(of({ game: makeGame({ version: 9 }), events: [turnEnded] }));
    await store.submit(END_TURN);
    expect(store.lastAttack()?.event.type).toBe('AttackResolved');
  });

  it('a new attack replaces it; another game and a reset clear it', async () => {
    const { store, api } = setup();
    await store.load(GAME_ID);
    api.submitAction.mockReturnValueOnce(of({ game: makeGame({ version: 8 }), events: [attackEvent({ to: 'peru' })] }));
    await store.submit(END_TURN);
    api.submitAction.mockReturnValueOnce(of({ game: makeGame({ version: 9 }), events: [attackEvent({ to: 'chile' })] }));
    await store.submit(END_TURN);
    expect(store.lastAttack()?.event.to).toBe('chile');
    api.getGame.mockReturnValue(of(makeGame({ id: 'other' })));
    await store.load('other');
    expect(store.lastAttack()).toBeNull();
    store.reset();
    expect(store.lastAttack()).toBeNull();
  });
});

describe('GameStore: applyGame (the way a bot step feeds the same state)', () => {
  it('replaces the game, appends the events and records an attack', async () => {
    const { store } = setup();
    await store.load(GAME_ID);
    store.applyGame(makeGame({ version: 9, activeSeat: 2, activePrivate: null }), [attackEvent({ seat: 2 }), turnEnded]);
    expect(store.game()?.version).toBe(9);
    expect(store.history().map((h) => h.event.type)).toEqual(['AttackResolved', 'TurnEnded']);
    expect(store.lastAttack()?.seat).toBe(2);
  });

  it('works without events', async () => {
    const { store } = setup();
    await store.load(GAME_ID);
    store.applyGame(makeGame({ version: 9 }));
    expect(store.game()?.version).toBe(9);
    expect(store.history()).toEqual([]);
  });
});

describe('GameStore: retry and notice', () => {
  it('canRetry is true only while an action of unknown outcome can be repeated', async () => {
    const { store, api } = setup();
    await store.load(GAME_ID);
    expect(store.canRetry()).toBe(false);
    api.submitAction.mockReturnValueOnce(throwError(() => apiError(0, 'NETWORK_ERROR')));
    await store.submit(END_TURN);
    expect(store.canRetry()).toBe(true);
    await store.retry();
    expect(store.canRetry()).toBe(false);
  });

  it('a 422 is not retryable', async () => {
    const { store, api } = setup();
    await store.load(GAME_ID);
    api.submitAction.mockReturnValueOnce(throwError(() => apiError(422, 'WRONG_PHASE')));
    await store.submit(END_TURN);
    expect(store.canRetry()).toBe(false);
  });

  it('dismissNotice clears the notice', async () => {
    const { store, api } = setup();
    await store.load(GAME_ID);
    api.submitAction.mockReturnValueOnce(throwError(() => apiError(409, 'VERSION_CONFLICT')));
    api.getGame.mockReturnValue(of(makeGame({ version: 11 })));
    await store.submit(END_TURN);
    expect(store.notice()).toContain('cambió');
    store.dismissNotice();
    expect(store.notice()).toBeNull();
  });
});
