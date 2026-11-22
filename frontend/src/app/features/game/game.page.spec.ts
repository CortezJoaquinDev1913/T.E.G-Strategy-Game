import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { Observable, Subject, of, throwError } from 'rxjs';
import type { ApiError } from '../../core/api/api-error';
import type { GameView, MapView } from '../../core/api/api-types';
import { GAME_ID, MAP, makeGame } from '../../core/api/game.fixtures';
import { GamesApiService } from '../../core/api/games-api.service';
import { CURRENT_GAME_KEY, GAME_SESSION_STORAGE, SessionStorageLike } from '../../core/state/game-session';
import { GameStore } from '../../core/state/game.store';
import { GamePage } from './game.page';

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

// What Ana (seat 0) and Bruno (seat 1) secretly hold in the fixtures below.
const ANA_OBJECTIVE = 'Conquistar Asia y 2 países de América del Sur.';
const BRUNO_OBJECTIVE = 'Destruir al ejército verde.';
const bruno = (over: Partial<GameView> = {}): GameView =>
  makeGame({
    version: 8,
    activeSeat: 1,
    activePrivate: {
      seat: 1,
      objective: { kind: 'Destruction', number: 14, target: 'Verde' },
      cards: [{ territoryId: 'alaska', bonusClaimed: false }],
    },
    ...over,
  });

interface Options {
  storage?: MemoryStorage;
  id?: string;
  getGame?: () => Observable<GameView>;
  getMap?: () => Observable<MapView>;
  /** Runs against the store before the page exists (e.g. another game already loaded). */
  before?: (store: GameStore) => Promise<void>;
}

async function setup(options: Options = {}) {
  const storage = options.storage ?? new MemoryStorage();
  const api = {
    createGame: vi.fn<GamesApiService['createGame']>(),
    getGame: vi.fn<GamesApiService['getGame']>(options.getGame ?? (() => of(makeGame()))),
    submitAction: vi.fn<GamesApiService['submitAction']>(),
    getMap: vi.fn<GamesApiService['getMap']>(options.getMap ?? (() => of(MAP))),
  };
  TestBed.configureTestingModule({
    imports: [GamePage],
    providers: [provideRouter([]), { provide: GamesApiService, useValue: api }, { provide: GAME_SESSION_STORAGE, useValue: storage }],
  });
  const store = TestBed.inject(GameStore);
  await options.before?.(store);
  const fixture: ComponentFixture<GamePage> = TestBed.createComponent(GamePage);
  fixture.componentRef.setInput('id', options.id ?? GAME_ID);
  fixture.detectChanges();
  const el = fixture.nativeElement as HTMLElement;

  const settle = async () => {
    await fixture.whenStable();
    fixture.detectChanges();
  };
  const dialog = () => el.querySelector('[role="dialog"]');
  const startButton = () => [...el.querySelectorAll('button')].find((b) => b.textContent?.trim() === 'Empezar turno');
  const start = async () => {
    startButton()!.click();
    await settle();
  };
  /** Makes the store hold this game (what a server answer would do) and re-renders. */
  const receive = async (game: GameView) => {
    api.getGame.mockReturnValue(of(game));
    await store.load(game.id);
    await settle();
  };
  /** An accepted action whose answer is this game. */
  const act = async (game: GameView) => {
    api.submitAction.mockReturnValueOnce(of({ game, events: [] }));
    await store.submit({ type: 'EndTurn', seat: store.game()!.activeSeat });
    await settle();
  };
  const alerts = () => [...el.querySelectorAll('[role="alert"]')].map((a) => a.textContent ?? '');
  const hasText = (text: string) => (el.textContent ?? '').includes(text);
  const hasMarkup = (text: string) => el.innerHTML.includes(text);
  await settle();
  return { api, store, fixture, el, settle, dialog, startButton, start, receive, act, alerts, hasText, hasMarkup, storage };
}

const apiError = (status: number, code: string): ApiError => ({ status, code, kind: 'K', message: 'English detail' });

describe('GamePage', () => {
  describe('loading', () => {
    it('asks the store to load the game of the route', async () => {
      const t = await setup();
      expect(t.api.getGame).toHaveBeenCalledWith(GAME_ID);
      expect(t.store.game()?.id).toBe(GAME_ID);
    });

    it('shows a loading state while the game loads, and no handoff yet', async () => {
      const pending = new Subject<GameView>();
      const t = await setup({ getGame: () => pending });
      expect(t.el.querySelector('[role="status"]')!.textContent).toContain('Cargando partida');
      expect(t.dialog()).toBeNull();
    });

    it('404: a Spanish message, a link back to the menu, no game, no dialog', async () => {
      const t = await setup({ getGame: () => throwError(() => apiError(404, 'NOT_FOUND')) });
      expect(t.alerts().join(' ')).toContain('No encontramos esa partida');
      const link = [...t.el.querySelectorAll('a')].find((a) => a.textContent?.includes('Volver al menu'));
      expect(link?.getAttribute('href')).toBe('/');
      expect(t.dialog()).toBeNull();
      expect(t.el.textContent).not.toContain('English detail');
    });

    it('404 also forgets the saved game id', async () => {
      const storage = new MemoryStorage();
      storage.setItem(CURRENT_GAME_KEY, GAME_ID);
      await setup({ storage, getGame: () => throwError(() => apiError(404, 'NOT_FOUND')) });
      expect(storage.data.has(CURRENT_GAME_KEY)).toBe(false);
    });

    it('a network error without a game shows its message and the way back', async () => {
      const t = await setup({ getGame: () => throwError(() => apiError(0, 'NETWORK_ERROR')) });
      expect(t.alerts().join(' ')).toContain('conectar con el servidor');
      expect(t.el.querySelector('a[href="/"]')).toBeTruthy();
    });

    it('never shows ANOTHER game that happens to be in the store while this one loads', async () => {
      const pending = new Subject<GameView>();
      const t = await setup({
        id: 'game-b',
        getGame: () => pending,
        before: async (store) => {
          // the store still holds game A (e.g. from the home screen)
          const api = TestBed.inject(GamesApiService) as unknown as { getGame: ReturnType<typeof vi.fn> };
          api.getGame.mockReturnValueOnce(of(makeGame({ id: 'game-a' })));
          await store.load('game-a');
        },
      });
      expect(t.store.game()).toBeNull(); // dropped at once by load('game-b')
      expect(t.dialog()).toBeNull();
      expect(t.el.innerHTML).not.toContain('Ana');
      expect(t.el.innerHTML).not.toContain('Asia');
    });
  });

  describe('handoff: the first human', () => {
    it('shows the overlay for the active human, with one button "Empezar turno"', async () => {
      const t = await setup();
      const dialog = t.dialog()!;
      expect(dialog).toBeTruthy();
      expect(dialog.getAttribute('aria-modal')).toBe('true');
      expect(t.el.querySelector('[role="dialog"] app-player-badge')!.textContent).toContain('Ana');
      expect(t.startButton()).toBeTruthy();
    });

    it('the focus goes to the "Empezar turno" button', async () => {
      const t = await setup();
      expect(document.activeElement).toBe(t.startButton());
    });

    it('the objective and the cards are NOT in the DOM before pressing the button', async () => {
      const t = await setup();
      expect(t.hasText(ANA_OBJECTIVE)).toBe(false);
      for (const secret of ['Asia', 'objetivo', 'Argentina', 'Japón', 'argentina', 'japon', 'galeón', 'Cañón']) {
        expect(t.hasMarkup(secret), `"${secret}" must not be in the DOM`).toBe(false);
      }
    });

    it('the background content is inert while the overlay is up', async () => {
      const t = await setup();
      expect(t.el.querySelector('[data-testid="game-content"]')!.hasAttribute('inert')).toBe(true);
      await t.start();
      expect(t.el.querySelector('[data-testid="game-content"]')!.hasAttribute('inert')).toBe(false);
    });

    it('after "Empezar turno": the overlay is gone and the objective AND the cards are shown', async () => {
      const t = await setup();
      await t.start();
      expect(t.dialog()).toBeNull();
      expect(t.hasText(ANA_OBJECTIVE)).toBe(true);
      const cards = [...t.el.querySelectorAll('[data-card]')].map((c) => c.textContent!.replace(/\s+/g, ' ').trim());
      expect(cards.length).toBe(2);
      expect(cards[0]).toContain('Argentina');
      expect(cards[0]).toContain('Galeón');
      expect(cards[1]).toContain('Japón');
      expect(cards[1]).toContain('Cañón');
      expect(cards[1]).toContain('premio cobrado');
    });

    it('a card whose country the map does not know (map failed) still shows, by its id', async () => {
      const game = makeGame({
        activePrivate: { seat: 0, objective: { kind: 'None', number: null, target: null }, cards: [{ territoryId: 'atlantida', bonusClaimed: false }] },
      });
      const t = await setup({ getGame: () => of(game), getMap: () => throwError(() => apiError(0, 'NETWORK_ERROR')) });
      await t.start();
      expect(t.hasText('atlantida')).toBe(true);
    });

    it('the objective of 2-3 player games (none) and an empty hand', async () => {
      const game = makeGame({ activePrivate: { seat: 0, objective: { kind: 'None', number: null, target: null }, cards: [] } });
      const t = await setup({ getGame: () => of(game) });
      await t.start();
      expect(t.hasText('Conquistar los 50 países.')).toBe(true);
      expect(t.hasText('No tenés tarjetas')).toBe(true);
    });

    it('a fallen-back common objective', async () => {
      const game = makeGame({ activePrivate: { seat: 0, objective: { kind: 'Common', number: null, target: null }, cards: [] } });
      const t = await setup({ getGame: () => of(game) });
      await t.start();
      expect(t.hasText('Ocupar 30 países.')).toBe(true);
    });
  });

  describe('the handoff lives in memory only', () => {
    it('a RELOAD (a brand new store and page, same saved game) shows the overlay again and hides the secrets again', async () => {
      const storage = new MemoryStorage();
      const first = await setup({ storage });
      await first.start();
      expect(first.hasText(ANA_OBJECTIVE)).toBe(true);
      expect(storage.data.get(CURRENT_GAME_KEY)).toBe(GAME_ID);

      TestBed.resetTestingModule(); // the page is reloaded: nothing of memory survives
      const second = await setup({ storage });
      expect(second.dialog()).toBeTruthy();
      expect(second.hasText(ANA_OBJECTIVE)).toBe(false);
      expect(second.hasMarkup('Argentina')).toBe(false);
    });

    it('stores nothing about having started the turn', async () => {
      const t = await setup();
      await t.start();
      expect([...t.storage.data.keys()]).toEqual([CURRENT_GAME_KEY]);
      expect(JSON.stringify([...t.storage.data])).not.toMatch(/start|handoff|objective|cards/i);
    });

    it('when the turn passes to ANOTHER human the overlay shows again, and the previous secrets are gone', async () => {
      const t = await setup();
      await t.start();
      expect(t.hasText(ANA_OBJECTIVE)).toBe(true);

      await t.act(bruno());
      expect(t.dialog()).toBeTruthy();
      expect(t.el.querySelector('[role="dialog"] app-player-badge')!.textContent).toContain('Bruno');
      expect(t.hasText(ANA_OBJECTIVE)).toBe(false);
      expect(t.hasText(BRUNO_OBJECTIVE)).toBe(false);
      expect(t.hasMarkup('Alaska')).toBe(false);

      await t.start();
      expect(t.hasText(BRUNO_OBJECTIVE)).toBe(true);
      expect(t.hasText('Alaska')).toBe(true);
      expect(t.hasText(ANA_OBJECTIVE)).toBe(false);
    });

    it('when the turn comes BACK to the same human (a later round) the overlay shows again', async () => {
      const t = await setup();
      await t.start();
      await t.act(bruno());
      await t.start();
      await t.act(makeGame({ version: 9, round: 4, activeSeat: 0 }));
      expect(t.dialog()).toBeTruthy();
      expect(t.hasText(ANA_OBJECTIVE)).toBe(false);
    });

    it('an action by the same human in the same turn (new version) does NOT ask for the handoff again', async () => {
      const t = await setup();
      await t.start();
      await t.act(makeGame({ version: 8, phase: 'Attack' }));
      expect(t.dialog()).toBeNull();
      expect(t.hasText(ANA_OBJECTIVE)).toBe(true);
    });

    it('after a bot turn, the human who played before gets the overlay again (the round moved on)', async () => {
      const t = await setup();
      await t.start();
      await t.act(makeGame({ version: 8, activeSeat: 2, activePrivate: null }));
      expect(t.dialog()).toBeNull();
      await t.act(makeGame({ version: 9, activeSeat: 0, round: 4 }));
      expect(t.dialog()).toBeTruthy();
      expect(t.hasText(ANA_OBJECTIVE)).toBe(false);
    });
  });

  describe('a bot is active', () => {
    const botGame = () =>
      makeGame({
        activeSeat: 2,
        activePrivate: { seat: 2, objective: { kind: 'Occupation', number: 5, target: null }, cards: [{ territoryId: 'egipto', bonusClaimed: false }] },
      });

    it('shows the banner "Turno de Cora (bot)" and NO overlay', async () => {
      const t = await setup({ getGame: () => of(botGame()) });
      expect(t.dialog()).toBeNull();
      expect(t.el.querySelector('[data-testid="bot-banner"]')!.textContent).toContain('Turno de Cora (bot)');
    });

    it('never shows the bot\'s objective or cards', async () => {
      const t = await setup({ getGame: () => of(botGame()) });
      expect(t.hasText('2 países de Oceanía')).toBe(false);
      expect(t.hasText('Egipto')).toBe(false);
      expect(t.hasMarkup('egipto')).toBe(false);
    });

    it('does not act for the bot (the bot runner is phase 16)', async () => {
      const t = await setup({ getGame: () => of(botGame()) });
      expect(t.api.submitAction).not.toHaveBeenCalled();
    });

    it('a human turn shows no bot banner', async () => {
      const t = await setup();
      expect(t.el.querySelector('[data-testid="bot-banner"]')).toBeNull();
    });
  });

  describe('the game screen after the handoff', () => {
    it('header: round, phase in Spanish, whose turn it is (badge)', async () => {
      const t = await setup();
      await t.start();
      const header = t.el.querySelector('[data-testid="game-header"]')!;
      expect(header.textContent).toContain('Ronda');
      expect(header.textContent).toContain('3');
      expect(header.textContent).toContain('Refuerzo');
      expect(header.querySelector('app-player-badge')!.textContent).toContain('Ana');
    });

    it('participants scoreboard: one row each with territories, armies, cards', async () => {
      const t = await setup();
      await t.start();
      const rows = [...t.el.querySelectorAll('[data-participant]')];
      expect(rows.length).toBe(3);
      const stat = (row: Element, key: string) => row.querySelector(`[data-stat="${key}"]`)!.textContent!.trim();
      // Ana: argentina 4 + brasil 3; Bruno: alaska 5 + japon 2; Cora: egipto 6
      expect(rows.map((r) => [stat(r, 'territories'), stat(r, 'armies'), stat(r, 'cards')])).toEqual([
        ['2', '7', '2'],
        ['2', '7', '1'],
        ['1', '6', '0'],
      ]);
      expect(rows[0].textContent).toContain('Ana');
      expect(rows[2].textContent).toContain('Cora');
      expect(rows[2].textContent).toContain('bot');
    });

    it('the scoreboard marks the active participant and eliminated ones with text, not colour alone', async () => {
      const base = makeGame();
      const game = makeGame({ participants: base.participants.map((p) => (p.seat === 1 ? { ...p, eliminated: true, territoryCount: 0 } : p)) });
      const t = await setup({ getGame: () => of(game) });
      await t.start();
      const rows = [...t.el.querySelectorAll('[data-participant]')];
      expect(rows[0].textContent).toContain('TURNO');
      expect(rows[1].textContent).toContain('ELIMINADO');
    });

    it('a placeholder says the board is coming', async () => {
      const t = await setup();
      await t.start();
      expect(t.hasText('Tablero: próximamente')).toBe(true);
    });

    it('adds no game actions yet (no buttons at all)', async () => {
      const t = await setup();
      await t.start();
      expect(t.el.querySelectorAll('button').length).toBe(0);
    });

    it('a rule error keeps the game on screen and shows a Spanish banner', async () => {
      const t = await setup();
      await t.start();
      t.api.submitAction.mockReturnValue(throwError(() => apiError(422, 'WRONG_PHASE')));
      await t.store.submit({ type: 'EndTurn', seat: 0 });
      await t.settle();
      expect(t.alerts().join(' ')).toContain('La jugada no es válida (WRONG_PHASE).');
      expect(t.hasText(ANA_OBJECTIVE)).toBe(true);
      expect(t.el.querySelectorAll('[data-participant]').length).toBe(3);
    });

    it('a version conflict shows a non-blocking notice and the refreshed game', async () => {
      const t = await setup();
      await t.start();
      t.api.submitAction.mockReturnValue(throwError(() => apiError(409, 'VERSION_CONFLICT')));
      t.api.getGame.mockReturnValue(of(makeGame({ version: 11 })));
      await t.store.submit({ type: 'EndTurn', seat: 0 });
      await t.settle();
      expect(t.el.querySelector('[role="status"]')!.textContent).toContain('cambió');
      expect(t.alerts()).toEqual([]);
      expect(t.dialog()).toBeNull();
    });
  });

  describe('a finished game', () => {
    it('no overlay, no private panel, says who won and why', async () => {
      const game = makeGame({ status: 'Finished', phase: 'Finished', winner: 1, winReason: 'CommonObjective', activePrivate: null });
      const t = await setup({ getGame: () => of(game) });
      expect(t.dialog()).toBeNull();
      expect(t.hasText('Partida terminada')).toBe(true);
      expect(t.hasText('Bruno')).toBe(true);
      expect(t.hasText('común')).toBe(true);
      expect(t.hasText(ANA_OBJECTIVE)).toBe(false);
    });
  });

  describe('text in the heading font has no accented letters', () => {
    it('headings, tags and terms of the game screen are ASCII', async () => {
      const t = await setup();
      await t.start();
      const texts = [...t.el.querySelectorAll('h1, h2, h3, dt, .btn, .tag, [data-heading]')].map((n) => n.textContent ?? '');
      expect(texts.length).toBeGreaterThan(3);
      for (const text of texts) expect(text, text).toMatch(/^[\x00-\x7F]*$/);
    });
  });
});
