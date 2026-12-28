import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { NEVER, Observable, Subject, of, throwError } from 'rxjs';
import type { ApiError } from '../../core/api/api-error';
import type { GameView, MapView } from '../../core/api/api-types';
import { GAME_ID, MAP, makeGame, makeLegalMoves } from '../../core/api/game.fixtures';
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

// A page that opens a game and fills the DOM is slow when the whole suite runs in parallel.
vi.setConfig({ testTimeout: 20_000 });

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
      missionFulfilled: false,
      missionDecisionPending: false,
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
    // the turn controls (phase 16): the legal moves of the human who started the turn, and the events of the game
    getLegalMoves: vi.fn<GamesApiService['getLegalMoves']>(() => of(makeLegalMoves())),
    getEvents: vi.fn<GamesApiService['getEvents']>(() => of([])),
    // the bots (phase 16B): a step that never answers, so that a bot turn on screen stays as it is while these tests look at it
    botTurn: vi.fn<GamesApiService['botTurn']>(() => NEVER),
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

  // Effects fire during change detection and the answers of the fake API arrive a microtask later: settle until both are done.
  const settle = async () => {
    for (let i = 0; i < 3; i++) {
      await fixture.whenStable();
      await Promise.resolve();
      fixture.detectChanges();
    }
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
  // The board draws ALL 50 country names (public data), so the secrecy checks look at the page WITHOUT the board;
  // the board's own contents are checked in 'the board on the game screen'.
  const withoutBoard = () => {
    const clone = el.cloneNode(true) as HTMLElement;
    clone.querySelectorAll('app-board').forEach((board) => board.remove());
    return clone;
  };
  const hasText = (text: string) => (withoutBoard().textContent ?? '').includes(text);
  const hasMarkup = (text: string) => withoutBoard().innerHTML.includes(text);
  const board = () => el.querySelector('app-board');
  const territory = (id: string) => el.querySelector<SVGPathElement>(`app-board #territories path[data-id="${id}"]`);
  const counter = (id: string) => el.querySelector(`app-board #counters [data-counter-for="${id}"]`)?.textContent?.trim();
  await settle();
  return { api, store, fixture, el, settle, dialog, startButton, start, receive, act, alerts, hasText, hasMarkup, storage, board, territory, counter };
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
        activePrivate: {
          seat: 0,
          objective: { kind: 'None', number: null, target: null },
          cards: [{ territoryId: 'atlantida', bonusClaimed: false }],
          missionFulfilled: false,
          missionDecisionPending: false,
        },
      });
      const t = await setup({ getGame: () => of(game), getMap: () => throwError(() => apiError(0, 'NETWORK_ERROR')) });
      await t.start();
      expect(t.hasText('atlantida')).toBe(true);
    });

    it('the objective of 2-3 player games (none) and an empty hand', async () => {
      const game = makeGame({
        activePrivate: { seat: 0, objective: { kind: 'None', number: null, target: null }, cards: [], missionFulfilled: false, missionDecisionPending: false },
      });
      const t = await setup({ getGame: () => of(game) });
      await t.start();
      expect(t.hasText('Conquistar los 50 países.')).toBe(true);
      expect(t.hasText('No tenés tarjetas')).toBe(true);
    });

    it('a fallen-back common objective', async () => {
      const game = makeGame({
        activePrivate: { seat: 0, objective: { kind: 'Common', number: null, target: null }, cards: [], missionFulfilled: false, missionDecisionPending: false },
      });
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
        activePrivate: {
          seat: 2,
          objective: { kind: 'Occupation', number: 5, target: null },
          cards: [{ territoryId: 'egipto', bonusClaimed: false }],
          missionFulfilled: false,
          missionDecisionPending: false,
        },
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

    it('the bot plays through its own endpoint (one step, the version on screen), never through the human action path', async () => {
      const t = await setup({ getGame: () => of(botGame()) });
      expect(t.api.submitAction).not.toHaveBeenCalled();
      expect(t.api.botTurn).toHaveBeenCalledTimes(1);
      expect(t.api.botTurn).toHaveBeenCalledWith(GAME_ID, { expectedVersion: 7 });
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

    it('before the handoff there are no controls at all outside the board; after it the action panel is the only other thing with buttons', async () => {
      const t = await setup();
      const outside = () => [...t.el.querySelectorAll('button')].filter((b) => !b.closest('app-board') && !b.closest('app-handoff-overlay'));
      expect(outside().length).toBe(0);
      await t.start();
      expect(t.el.querySelectorAll('app-board button').length).toBe(4); // zoom, center, fullscreen
      expect(outside().length).toBeGreaterThan(0);
      for (const b of outside()) expect(b.closest('app-action-panel, app-feedback-banner'), b.textContent!).toBeTruthy();
    });

    it('a rule error keeps the game on screen and shows a Spanish banner', async () => {
      const t = await setup();
      await t.start();
      t.api.submitAction.mockReturnValue(throwError(() => apiError(422, 'WRONG_PHASE')));
      await t.store.submit({ type: 'EndTurn', seat: 0 });
      await t.settle();
      expect(t.alerts().join(' ')).toContain('Esa jugada no se puede hacer en esta fase.');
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

  describe('the board on the game screen', () => {
    it('replaces the placeholder: the SVG board with its 50 territories is on the page', async () => {
      const t = await setup();
      await t.start();
      expect(t.hasText('próximamente')).toBe(false);
      expect(t.board()).toBeTruthy();
      expect(t.el.querySelectorAll('app-board #territories path[data-id]').length).toBe(50);
      expect(t.el.querySelector('section[aria-label="Tablero"] app-board')).toBeTruthy();
    });

    it('shows the owners and army counts of the game in the store', async () => {
      const t = await setup();
      await t.start();
      expect(t.territory('argentina')!.getAttribute('aria-label')).toBe('Argentina, dueño Ana (azul), 4 ejércitos');
      expect(t.territory('alaska')!.getAttribute('aria-label')).toBe('Alaska, dueño Bruno (rojo), 5 ejércitos');
      expect(t.territory('egipto')!.getAttribute('aria-label')).toBe('Egipto, dueño Cora (verde), 6 ejércitos');
      expect(t.territory('argentina')!.dataset['owner']).toBe('azul');
      expect(t.territory('alaska')!.dataset['owner']).toBe('rojo');
      expect(t.territory('egipto')!.dataset['owner']).toBe('verde');
      expect(t.territory('peru')!.getAttribute('aria-label')).toBe('Perú, sin dueño'); // not in the fixture's 5 territories
      expect(t.counter('argentina')).toBe('4');
      expect(t.counter('japon')).toBe('2');
      expect(t.counter('peru')).toBeUndefined();
    });

    it('follows the game: a conquest changes the owner and the armies on the board', async () => {
      const t = await setup();
      await t.start();
      await t.act(makeGame({ version: 8, territories: [{ id: 'brasil', owner: 2, armies: 9 }] }));
      expect(t.territory('brasil')!.getAttribute('aria-label')).toBe('Brasil, dueño Cora (verde), 9 ejércitos');
      expect(t.counter('brasil')).toBe('9');
      expect(t.territory('argentina')!.getAttribute('aria-label')).toBe('Argentina, sin dueño');
    });

    it('a click means something only if the legal moves say so: in the attack phase it selects an origin, and clicking it again clears it', async () => {
      const attack = makeLegalMoves({
        phase: 'Attack',
        canPlace: false,
        pools: [],
        attacks: [
          { from: 'argentina', to: 'alaska' },
          { from: 'brasil', to: 'egipto' },
        ],
      });
      const t = await setup({ getGame: () => of(makeGame({ phase: 'Attack' })) });
      t.api.getLegalMoves.mockReturnValue(of(attack));
      await t.start();
      const click = async (id: string) => {
        t.territory(id)!.dispatchEvent(new MouseEvent('click', { bubbles: true }));
        await t.settle();
      };
      const pressed = () => [...t.el.querySelectorAll('app-board path[aria-pressed="true"]')].map((p) => p.id);
      expect(pressed()).toEqual([]);
      await click('brasil');
      expect(pressed()).toEqual(['brasil']);
      await click('brasil');
      expect(pressed()).toEqual([]);
      await click('brasil');
      await click('argentina');
      expect(pressed()).toEqual(['argentina']);
      expect(t.el.querySelectorAll('app-board [data-ring="selected"]').length).toBe(1);
      await click('alaska'); // a target of argentina
      expect(pressed()).toEqual(['argentina']);
      await click('japon'); // neither an origin nor a target: clears
      expect(pressed()).toEqual([]);
    });

    it('in the reinforcement phase a click puts an army in the draft (it selects nothing) and sends nothing', async () => {
      const t = await setup();
      await t.start();
      t.territory('brasil')!.dispatchEvent(new MouseEvent('click', { bubbles: true }));
      await t.settle();
      expect(t.el.querySelectorAll('app-board path[aria-pressed="true"]').length).toBe(0);
      expect(t.el.querySelector('app-board #drafts [data-draft-for="brasil"]')!.textContent!.trim()).toBe('+1');
      expect(t.api.submitAction).not.toHaveBeenCalled();
    });

    it('is inside the inert content while the handoff overlay is up (nobody can use it), and live after "Empezar turno"', async () => {
      const t = await setup();
      const content = t.el.querySelector('[data-testid="game-content"]')!;
      expect(content.hasAttribute('inert')).toBe(true);
      expect(content.contains(t.board())).toBe(true);
      expect(t.el.querySelector('[role="dialog"]')!.contains(t.board())).toBe(false);
      await t.start();
      expect(content.hasAttribute('inert')).toBe(false);
    });

    it('carries no private data: same markup with or without the active participant\'s secrets, and before/after the handoff', async () => {
      // (the pattern and help ids carry a per-board counter: "board-0-pat-azul" and "board-1-pat-azul" are the same drawing;
      // the board is disabled behind the handoff and live after it: that is the only attribute allowed to differ)
      const html = (t: { board: () => Element | null }) =>
        t
          .board()!
          .innerHTML.replace(/board-(?:help-)?\d+/g, 'board-N')
          .replace(/ aria-disabled="true"/g, '')
          .replace(/tabindex="-1"/g, 'tabindex="0"');
      const withSecrets = await setup();
      const before = html(withSecrets);
      await withSecrets.start();
      expect(html(withSecrets)).toBe(before);
      expect(before).not.toContain(ANA_OBJECTIVE);

      TestBed.resetTestingModule();
      const withoutSecrets = await setup({ getGame: () => of(makeGame({ activePrivate: null })) });
      expect(html(withoutSecrets)).toBe(before);
    });

    it('is also on screen while a bot plays, and when the game is finished', async () => {
      const bot = await setup({ getGame: () => of(makeGame({ activeSeat: 2, activePrivate: null })) });
      expect(bot.dialog()).toBeNull();
      expect(bot.board()).toBeTruthy();
      TestBed.resetTestingModule();
      const done = await setup({
        getGame: () => of(makeGame({ status: 'Finished', phase: 'Finished', winner: 1, winReason: 'CommonObjective', activePrivate: null })),
      });
      expect(done.board()).toBeTruthy();
    });

    it('is not drawn while the game is loading, nor when it could not be loaded', async () => {
      const pending = new Subject<GameView>();
      const loading = await setup({ getGame: () => pending });
      expect(loading.board()).toBeNull();
      TestBed.resetTestingModule();
      const failed = await setup({ getGame: () => throwError(() => apiError(404, 'NOT_FOUND')) });
      expect(failed.board()).toBeNull();
    });
  });

  describe('the board in fullscreen and the turn handoff', () => {
    const overlay = (t: { el: HTMLElement }) => t.el.querySelector('app-handoff-overlay');
    const layer = (t: { el: HTMLElement }) => t.el.querySelector<HTMLElement>('app-board .board');
    const isOpen = (t: { el: HTMLElement }) => layer(t)?.classList.contains('is-fullscreen') ?? false;
    const opener = (t: { el: HTMLElement }) => t.el.querySelector<HTMLButtonElement>('app-board button[data-action="fullscreen"]')!;
    const open = async (t: { el: HTMLElement; settle: () => Promise<void> }) => {
      opener(t).click();
      await t.settle();
    };
    afterEach(() => {
      document.documentElement.removeAttribute('style');
      document.body.removeAttribute('style');
    });

    it('the page can open it: the layer is the board container, inside the content, and the rest of the page is inert but not the layer', async () => {
      const t = await setup();
      await t.start();
      expect(isOpen(t)).toBe(false);
      await open(t);
      expect(isOpen(t)).toBe(true);
      const content = t.el.querySelector('[data-testid="game-content"]')!;
      expect(content.contains(layer(t))).toBe(true);
      expect(content.hasAttribute('inert')).toBe(false);
      expect(t.el.querySelector('app-players-panel')!.hasAttribute('inert')).toBe(true);
      expect(t.el.querySelector('[data-testid="game-header"]')!.hasAttribute('inert')).toBe(true);
      expect(layer(t)!.hasAttribute('inert')).toBe(false);
      expect(document.documentElement.style.overflow).toBe('hidden');
    });

    it('closing it releases the page (scroll and inert) and leaves the page state closed, so it can be opened again', async () => {
      const t = await setup();
      await t.start();
      await open(t);
      await open(t); // the same button: "Cerrar"
      expect(isOpen(t)).toBe(false);
      expect(document.documentElement.style.overflow).toBe('');
      expect(t.el.querySelector('app-players-panel')!.hasAttribute('inert')).toBe(false);
      await open(t);
      expect(isOpen(t)).toBe(true);
    });

    it('Escape closes it and the page state follows (two-way): the next click opens again', async () => {
      const t = await setup();
      await t.start();
      await open(t);
      document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
      await t.settle();
      expect(isOpen(t)).toBe(false);
      await open(t);
      expect(isOpen(t)).toBe(true);
    });

    it('when the turn passes to ANOTHER human the layer closes by itself: the handoff overlay is on screen with the focus, and the board is not above it', async () => {
      const t = await setup();
      await t.start();
      await open(t);
      expect(isOpen(t)).toBe(true);
      await t.act(bruno({ version: 9 }));
      expect(isOpen(t)).toBe(false);
      expect(overlay(t)).toBeTruthy();
      expect(document.activeElement).toBe(t.startButton());
      expect(document.documentElement.style.overflow).toBe('');
      expect(document.body.style.overflow).toBe('');
      // the only inert thing left is the content, by the handoff (nothing the layer added)
      expect(t.el.querySelector('[data-testid="game-content"]')!.hasAttribute('inert')).toBe(true);
      expect(t.el.querySelector('app-players-panel')!.hasAttribute('inert')).toBe(false);
    });

    it('after that handoff the board stays closed (it does not reopen by itself) and can be opened again', async () => {
      const t = await setup();
      await t.start();
      await open(t);
      await t.act(bruno({ version: 9 }));
      await t.start();
      expect(overlay(t)).toBeNull();
      expect(isOpen(t)).toBe(false);
      await open(t);
      expect(isOpen(t)).toBe(true);
    });

    it('the same human acting again in the same turn does not close it', async () => {
      const t = await setup();
      await t.start();
      await open(t);
      await t.act(makeGame({ version: 8, phase: 'Attack' }));
      expect(isOpen(t)).toBe(true);
      expect(overlay(t)).toBeNull();
    });

    it('a bot turn needs no handoff: the layer stays open', async () => {
      const t = await setup();
      await t.start();
      await open(t);
      await t.act(makeGame({ version: 8, activeSeat: 2, activePrivate: null }));
      expect(overlay(t)).toBeNull();
      expect(isOpen(t)).toBe(true);
    });

    it('a new round for the same human (after a bot) asks the handoff again and closes it', async () => {
      const t = await setup();
      await t.start();
      await t.act(makeGame({ version: 8, activeSeat: 2, activePrivate: null }));
      await open(t);
      await t.act(makeGame({ version: 9, activeSeat: 0, round: 4 }));
      expect(isOpen(t)).toBe(false);
      expect(overlay(t)).toBeTruthy();
    });

    it('leaving the game (another route id) closes it and releases the page; a different game does not come back open', async () => {
      const t = await setup();
      await t.start();
      await open(t);
      expect(document.documentElement.style.overflow).toBe('hidden');
      const pending = new Subject<GameView>();
      t.api.getGame.mockReturnValue(pending);
      t.fixture.componentRef.setInput('id', 'game-b');
      await t.settle();
      expect(t.board()).toBeNull();
      expect(document.documentElement.style.overflow).toBe('');
      pending.next(makeGame({ id: 'game-b', activeSeat: 2, activePrivate: null }));
      pending.complete();
      await t.settle();
      expect(t.board()).toBeTruthy();
      expect(isOpen(t)).toBe(false);
    });

    it('the page is destroyed while the layer is open: the scroll lock and the inert page are released', async () => {
      const t = await setup();
      await t.start();
      await open(t);
      t.fixture.destroy();
      expect(document.documentElement.style.overflow).toBe('');
      expect(document.querySelectorAll('[inert]').length).toBe(0);
    });

    it('the fullscreen layer carries no private data (objective and cards are not in the board)', async () => {
      const t = await setup();
      await t.start();
      expect(t.board()!.innerHTML).not.toContain(ANA_OBJECTIVE);
      await open(t);
      expect(t.board()!.innerHTML).not.toContain(ANA_OBJECTIVE);
      expect(t.board()!.textContent).not.toContain('objetivo');
    });
  });

  describe('a finished game', () => {
    it('no handoff, no private panel: the announcement says who won and how, and the stats come after it', async () => {
      const game = makeGame({ status: 'Finished', phase: 'Finished', winner: 1, winReason: 'CommonObjective', closedBy: 1, activePrivate: null });
      const t = await setup({ getGame: () => of(game) });
      expect(t.dialog()!.getAttribute('data-testid')).toBe('game-over'); // the only dialog is the announcement, never "Empezar turno"
      expect(t.el.querySelector('app-handoff-overlay')).toBeNull();
      expect(t.hasText('Se terminó la partida')).toBe(true);
      expect(t.hasText('Bruno ha ganado')).toBe(true);
      expect(t.hasText('Objetivo común cumplido')).toBe(true);
      expect(t.hasText(ANA_OBJECTIVE)).toBe(false);
      [...t.el.querySelectorAll('button')].find((b) => b.textContent?.trim() === 'Ver estadísticas')!.click();
      await t.settle();
      expect(t.dialog()).toBeNull();
      expect(t.hasText('Fin de la partida')).toBe(true);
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
