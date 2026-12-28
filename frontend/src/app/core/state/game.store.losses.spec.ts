import { TestBed } from '@angular/core/testing';
import { of } from 'rxjs';
import type { ApiEvent, GameView, HistoryEntry } from '../api/api-types';
import { GAME_ID, MAP, makeGame } from '../api/game.fixtures';
import { GamesApiService } from '../api/games-api.service';
import { GAME_SESSION_STORAGE } from './game-session';
import { GameStore } from './game.store';

// Ana (seat 0, human), Bruno (seat 1, human), Cora (seat 2, bot) of the 3-participant fixture.

const eliminated = (seat: number, by: number): ApiEvent => ({ type: 'ParticipantEliminated', eliminated: seat, by, inheritedCards: [] });
/** The 3-participant fixture where Cora is a human too. */
const humans = (version = 7): GameView => makeGame({ version, participants: [makeGame().participants[0], makeGame().participants[1], { ...makeGame().participants[2], kind: 'Human' }] });
const conquest = (seat: number): ApiEvent => ({ type: 'TerritoryConquered', seat, from: 'argentina', to: 'alaska', previousOwner: 1 });

function setup(initial: GameView = makeGame(), history: HistoryEntry[] = []) {
  const api = {
    getGame: vi.fn(() => of(initial)),
    getMap: vi.fn(() => of(MAP)),
    getEvents: vi.fn(() => of(history)),
    submitAction: vi.fn(),
  };
  TestBed.configureTestingModule({ providers: [{ provide: GamesApiService, useValue: api }, { provide: GAME_SESSION_STORAGE, useValue: null }] });
  return { api, store: TestBed.inject(GameStore) };
}

describe('GameStore.pendingLosses: "has perdido" for the humans eliminated while the game is on screen', () => {
  it('starts empty', async () => {
    const { store } = setup();
    await store.load(GAME_ID);
    expect(store.pendingLosses()).toEqual([]);
  });

  it('a human eliminated by a LIVE event of an answer (submit) is a pending loss, with the name and colour of both', async () => {
    const { api, store } = setup();
    await store.load(GAME_ID);
    const after = makeGame({ version: 8, participants: [makeGame().participants[0], { ...makeGame().participants[1], eliminated: true }, makeGame().participants[2]] });
    api.submitAction.mockReturnValue(of({ game: after, events: [conquest(0), eliminated(1, 0)] }));
    await store.submit({ type: 'Attack', seat: 0, from: 'argentina', to: 'alaska' });
    expect(store.pendingLosses()).toEqual([{ seat: 1, name: 'Bruno', color: 'Rojo', byName: 'Ana', byColor: 'Azul' }]);
  });

  it('a human eliminated by a bot (an answer of the bot runner, applyGame) is a pending loss naming the bot', async () => {
    const { store } = setup();
    await store.load(GAME_ID);
    store.applyGame(makeGame({ version: 8, activeSeat: 2 }), [eliminated(0, 2)]);
    expect(store.pendingLosses()).toEqual([{ seat: 0, name: 'Ana', color: 'Azul', byName: 'Cora', byColor: 'Verde' }]);
  });

  it('a BOT that is eliminated shows nothing', async () => {
    const { store } = setup();
    await store.load(GAME_ID);
    store.applyGame(makeGame({ version: 8 }), [conquest(0), eliminated(2, 0)]);
    expect(store.pendingLosses()).toEqual([]);
  });

  it('never from the initial fetch or a reload: the history of the server (an old elimination) is not a loss', async () => {
    const old: HistoryEntry = { seq: 1, version: 1, commandId: 'c1', actorSeat: 0, event: eliminated(1, 0) };
    const { store } = setup(makeGame({ participants: [makeGame().participants[0], { ...makeGame().participants[1], eliminated: true }, makeGame().participants[2]] }), [old]);
    await store.load(GAME_ID);
    await store.loadHistory();
    expect(store.history().length).toBe(1);
    expect(store.pendingLosses()).toEqual([]);
    await store.load(GAME_ID); // a second load of the same game: still none
    expect(store.pendingLosses()).toEqual([]);
  });

  it('two humans eliminated by one answer wait in order (the first to fall first)', async () => {
    const { store } = setup(humans());
    await store.load(GAME_ID);
    store.applyGame(humans(8), [eliminated(1, 0), eliminated(2, 0)]);
    expect(store.pendingLosses().map((l) => l.name)).toEqual(['Bruno', 'Cora']);
  });

  it('acknowledgeLoss() drops the first one only; with none it does nothing', async () => {
    const { store } = setup(humans());
    await store.load(GAME_ID);
    store.acknowledgeLoss();
    expect(store.pendingLosses()).toEqual([]);
    store.applyGame(humans(8), [eliminated(1, 0), eliminated(2, 0)]);
    store.acknowledgeLoss();
    expect(store.pendingLosses().map((l) => l.name)).toEqual(['Cora']);
    store.acknowledgeLoss();
    expect(store.pendingLosses()).toEqual([]);
  });

  it('an answer without that event leaves the list alone', async () => {
    const { store } = setup();
    await store.load(GAME_ID);
    store.applyGame(makeGame({ version: 8 }), [eliminated(1, 0)]);
    store.applyGame(makeGame({ version: 9 }), [conquest(0)]);
    expect(store.pendingLosses().length).toBe(1);
  });

  it('they belong to the game on screen: another game, a reset or a new game drop them', async () => {
    const { store } = setup();
    await store.load(GAME_ID);
    store.applyGame(makeGame({ version: 8 }), [eliminated(1, 0)]);
    store.reset();
    expect(store.pendingLosses()).toEqual([]);

    await store.load(GAME_ID);
    store.applyGame(makeGame({ version: 8 }), [eliminated(1, 0)]);
    await store.load('another-game'); // the fake API answers with the same view, but the id on screen changes
    expect(store.pendingLosses()).toEqual([]);
  });
});
