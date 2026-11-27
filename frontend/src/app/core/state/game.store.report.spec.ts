import { TestBed } from '@angular/core/testing';
import { of } from 'rxjs';
import type { ApiError } from '../api/api-error';
import { GamesApiService } from '../api/games-api.service';
import { GAME_ID, MAP, makeGame } from '../api/game.fixtures';
import { GameStore } from './game.store';
import { GAME_SESSION_STORAGE } from './game-session';

const error: ApiError = { status: 0, code: 'NETWORK_ERROR', kind: 'NETWORK', message: 'down' };

describe('GameStore.reportError: a failure of somebody else (the bot runner) put on the banner', () => {
  function setup() {
    const api = { getGame: vi.fn(() => of(makeGame())), getMap: vi.fn(() => of(MAP)), getEvents: vi.fn(() => of([])) };
    TestBed.configureTestingModule({ providers: [{ provide: GamesApiService, useValue: api }, { provide: GAME_SESSION_STORAGE, useValue: null }] });
    return TestBed.inject(GameStore);
  }

  it('shows the error and keeps the game and the status as they were', async () => {
    const store = setup();
    await store.load(GAME_ID);
    store.reportError(error);
    expect(store.error()).toBe(error);
    expect(store.game()!.id).toBe(GAME_ID);
    expect(store.status()).toBe('ready');
  });

  it('can be dismissed, and offers no retry of its own (nothing to repeat in the store)', async () => {
    const store = setup();
    await store.load(GAME_ID);
    store.reportError(error);
    expect(store.canRetry()).toBe(false);
    store.dismissError();
    expect(store.error()).toBeNull();
  });
});
