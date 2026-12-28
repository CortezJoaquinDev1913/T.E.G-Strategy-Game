import type { ApiEvent, GameView } from '../../core/api/api-types';
import { makeFinishedGame, makeGame, participant, standing, WEIGHTS } from '../../core/api/game.fixtures';
import { CURRENT_GAME_KEY } from '../../core/state/game-session';
import { FakeServer, GamePageHarness, MemoryStorage, anaVsCora, botsOnly, ev, openGamePage, withAna } from './game-page.fixtures';

// The end of the game on the page, driven by what the bots (and the server) do: first the ANNOUNCEMENT (a modal screen), then the
// STATS (a panel in the page). Cora (seat 1) is the bot of `anaVsCora`.

// A page that opens a game and fills the DOM is slow when the whole suite runs in parallel.
vi.setConfig({ testTimeout: 20_000 });

/** Standings of the 2-participant table: Cora (seat 1) won, Ana (seat 0) is behind. */
const duel = (winner: 0 | 1, byScore = false) => ({
  byScore,
  weights: WEIGHTS,
  rows: [
    standing(winner, 1, { status: 'Winner' as const, candidate: true, countriesAtEnd: 2, commonObjectiveMet: true }),
    standing(winner === 0 ? 1 : 0, 2, { countriesAtEnd: 2 }),
  ],
});
const CORA_WINS: Partial<GameView> = { status: 'Finished', phase: 'Finished', winner: 1, winReason: 'CommonObjective', closedBy: 1, activePrivate: null, standings: duel(1) };

const announcement = (t: GamePageHarness) => t.q('[data-testid="game-over"]');
const stats = (t: GamePageHarness) => t.q('[data-testid="finished"]');
/** The player reads the announcement and presses "Ver estadísticas". */
const toStats = (t: GamePageHarness) => t.press('Ver estadísticas', announcement(t));

describe('the finished game screens', () => {
  describe('the bot wins in the middle of the loop', () => {
    const play = async () => {
      const storage = new MemoryStorage();
      const server = new FakeServer(anaVsCora(7, 1)).step(anaVsCora(8, 1, CORA_WINS), [
        ev.roll(1),
        ev.conquest(1, 0),
        { type: 'GameWon', seat: 1, reason: 'CommonObjective', closedBy: 1, byScore: false },
      ]);
      const t = await openGamePage({ server, storage });
      return { t, storage };
    };

    it('the ANNOUNCEMENT comes first: "Se terminó la partida", the winner and how, over a content nobody can reach; no stats yet', async () => {
      const { t } = await play();
      const dialog = announcement(t)!;
      expect(dialog.querySelector('h2')!.textContent!.trim()).toBe('Se terminó la partida');
      expect(dialog.querySelector('[data-testid="game-over-winner"]')!.textContent).toContain('Cora ha ganado');
      expect(dialog.querySelector('[data-testid="game-over-reason"]')!.textContent!.trim()).toBe('Objetivo común cumplido');
      expect(t.q('[data-testid="game-content"]')!.hasAttribute('inert')).toBe(true);
      expect(stats(t)).toBeNull();
      expect(document.activeElement!.textContent!.trim()).toBe('Ver estadísticas');
    });

    it('"Ver estadísticas" replaces it with the STATS in the page: the table of both players, the focus on its title, nothing inert', async () => {
      const { t } = await play();
      await toStats(t);
      expect(announcement(t)).toBeNull();
      const panel = stats(t)!;
      expect(panel.querySelector('h2')!.textContent!.trim()).toBe('Fin de la partida');
      expect(panel.querySelector('[data-testid="finished-winner"] app-player-badge')!.textContent).toContain('Cora');
      expect([...panel.querySelectorAll('thead th[scope="col"]')].slice(1).map((h) => h.textContent)).toEqual([expect.stringContaining('Cora'), expect.stringContaining('Ana')]);
      expect(t.q('[data-testid="game-content"]')!.hasAttribute('inert')).toBe(false);
      expect(document.activeElement).toBe(panel.querySelector('h2'));
    });

    it('the runner stops: no more calls, no timer, no bot banner', async () => {
      const { t } = await play();
      expect(t.api.botTurn).toHaveBeenCalledTimes(1);
      expect(t.clock.pending).toBe(0);
      expect(t.botBanner()).toBeNull();
    });

    it('no handoff and no turn controls ever appear', async () => {
      const { t } = await play();
      await toStats(t);
      expect(t.overlay()).toBeNull();
      expect(t.startButton()).toBeUndefined();
      expect(t.q('app-action-panel')).toBeNull();
      expect(t.q('app-private-panel')).toBeNull();
      expect(t.api.getLegalMoves).not.toHaveBeenCalled();
    });

    it('the board is disabled for the territories, but pan and zoom still work (once the announcement is read)', async () => {
      const { t } = await play();
      await toStats(t);
      expect(t.territory('brasil').getAttribute('aria-disabled')).toBe('true');
      const zoomIn = t.q<HTMLButtonElement>('app-board button[data-action="zoom-in"]')!;
      const zoomOut = t.q<HTMLButtonElement>('app-board button[data-action="zoom-out"]')!;
      expect(zoomIn.hasAttribute('disabled')).toBe(false);
      expect(zoomOut.getAttribute('aria-disabled')).toBe('true'); // showing the whole map: nothing to zoom out of
      zoomIn.click();
      await t.settle();
      expect(zoomOut.hasAttribute('aria-disabled')).toBe(false); // it zoomed in
    });

    it('the saved game id is forgotten: "Continuar" will not offer a finished game', async () => {
      const { t, storage } = await play();
      expect(storage.data.has(CURRENT_GAME_KEY)).toBe(false);
      expect(t.store.resumableId()).toBeNull();
    });

    it('Escape does not dismiss the announcement, and it does nothing special on the stats', async () => {
      const { t } = await play();
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
      await t.settle();
      expect(announcement(t)).toBeTruthy();
      await toStats(t);
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
      await t.settle();
      expect(stats(t)).toBeTruthy();
    });

    it('the ways out on the stats: Nueva partida (/new), Ver historial and Volver al menu (/)', async () => {
      const { t } = await play();
      await toStats(t);
      const actions = t.qa('[data-testid="finished-actions"] > *').map((a) => [a.textContent!.trim(), a.getAttribute('href')]);
      expect(actions).toEqual([
        ['Nueva partida', '/new'],
        ['Ver historial', null],
        ['Volver al menu', '/'],
      ]);
    });

    it('"Ver historial" takes the keyboard to the history, and the stats stay', async () => {
      const { t } = await play();
      await toStats(t);
      await t.press('Ver historial', stats(t));
      expect(document.activeElement).toBe(t.q('app-history-panel [aria-label="Eventos recientes"]'));
      expect(stats(t)).toBeTruthy();
    });

    it('the end is announced once to a screen reader and written in the history in the bot\'s name', async () => {
      const { t } = await play();
      expect(t.live()!.textContent).toContain('Cora conquistó Alaska a Ana');
      expect(t.live()!.textContent).toContain('Cora ganó la partida con el objetivo común.');
      expect(t.historyTexts().some((line) => line.includes('ganó la partida'))).toBe(true);
    });

    it('the players panel gives way to the final stats (no table twice)', async () => {
      const { t } = await play();
      await toStats(t);
      expect(t.q('app-players-panel')).toBeNull();
    });

    it('text in the heading font is ASCII, on both screens', async () => {
      const { t } = await play();
      const ascii = () => {
        for (const n of t.qa('h1, h2, h3, .btn, [data-heading]').filter((x) => !x.closest('[data-testid="game-over"]'))) expect(n.textContent ?? '', n.textContent ?? '').toMatch(/^[\x00-\x7F]*$/);
      };
      ascii();
      await toStats(t);
      ascii();
    });
  });

  describe('the game closed by a mission and won by score', () => {
    it('the history says who won, who closed it and how', async () => {
      const server = new FakeServer(anaVsCora(7, 1)).step(
        anaVsCora(8, 1, { ...CORA_WINS, winner: 0, winReason: 'SecretObjective', standings: duel(0, true) }),
        [{ type: 'GameWon', seat: 0, reason: 'SecretObjective', closedBy: 1, byScore: true }],
      );
      const t = await openGamePage({ server });
      expect(announcement(t)!.querySelector('[data-testid="game-over-winner"]')!.textContent).toContain('Ana ha ganado');
      expect(announcement(t)!.querySelector('[data-testid="game-over-reason"]')!.textContent!.trim()).toBe('Mayor puntaje entre los candidatos');
      expect(announcement(t)!.querySelector('[data-testid="game-over-closer"]')!.textContent!.trim()).toBe('Cora cerró la partida.');
      expect(t.historyTexts()).toContain('Ganó Ana por puntaje: Cora cerró la partida con su objetivo secreto.');
    });
  });

  describe('private events', () => {
    it('if one ever reached the history it would not be a line (no empty row, no trace)', async () => {
      const server = new FakeServer(anaVsCora(9, 0, { ...CORA_WINS, winner: 0, closedBy: 0, standings: duel(0) }));
      server.apply(server.game, [
        { type: 'MissionFulfilled', seat: 0, round: 3 },
        { type: 'MissionDecisionMade', seat: 0, keepPlaying: true },
        ev.won(0),
      ] as unknown as ApiEvent[]);
      const t = await openGamePage({ server });
      expect(t.historyTexts()).toEqual(['Ana ganó la partida por eliminación de todos los demás.']);
    });
  });

  describe('a finished game opened by its URL (or reloaded): the announcement comes first, as always', () => {
    it('even when the active seat is a human: no "Empezar turno", no private panel, nothing to play', async () => {
      const server = new FakeServer(anaVsCora(9, 0, { status: 'Finished', phase: 'Finished', winner: 0, winReason: 'Elimination', closedBy: 0, activePrivate: null, standings: duel(0) }));
      const t = await openGamePage({ server });
      expect(t.overlay()).toBeNull();
      expect(t.startButton()).toBeUndefined();
      expect(announcement(t)).toBeTruthy();
      expect(announcement(t)!.querySelector('[data-testid="game-over-reason"]')!.textContent!.trim()).toBe('Último jugador en pie');
      await toStats(t);
      expect(stats(t)).toBeTruthy();
      expect(t.api.botTurn).not.toHaveBeenCalled();
      expect(t.api.getLegalMoves).not.toHaveBeenCalled();
    });

    it('a finished bots-only game starts nothing', async () => {
      const t = await openGamePage({ server: new FakeServer(botsOnly(9, 1, { status: 'Finished', phase: 'Finished', winner: 1, winReason: 'SecretObjective', closedBy: 1, standings: duel(1) })) });
      expect(t.api.botTurn).not.toHaveBeenCalled();
      expect(announcement(t)!.querySelector('[data-testid="game-over-reason"]')!.textContent!.trim()).toBe('Misión cumplida');
    });

    it('with 4 participants the common objective of the stats asks 30 countries', async () => {
      const base = makeGame();
      const game = makeFinishedGame({
        version: 9,
        winner: 3,
        winReason: 'CommonObjective',
        closedBy: 3,
        participants: [...base.participants, participant(2, { seat: 3, name: 'Dani', color: 'Magenta', kind: 'Human' })],
        standings: { byScore: false, weights: WEIGHTS, rows: [standing(3, 1, { status: 'Winner', candidate: true, commonObjectiveMet: true }), standing(0, 2), standing(1, 3), standing(2, 4)] },
      });
      const t = await openGamePage({ server: new FakeServer(game) });
      expect(announcement(t)!.querySelector('[data-testid="game-over-winner"]')!.textContent).toContain('Dani ha ganado');
      await toStats(t);
      expect(t.q('tr[data-stat="common"] th')!.textContent).toContain('30 países');
    });

    it('the saved id of that game is not kept', async () => {
      const storage = new MemoryStorage();
      storage.setItem(CURRENT_GAME_KEY, 'whatever');
      const t = await openGamePage({ server: new FakeServer(withAna(9, { status: 'Finished', phase: 'Finished', winner: 0, winReason: 'Elimination', closedBy: 0, activePrivate: null, standings: duel(0) })), storage });
      expect(t.store.resumableId()).toBeNull();
      expect(storage.data.get(CURRENT_GAME_KEY)).toBe('whatever'); // a different saved game is not ours to touch
    });

    it('a LEGACY finished game (zero stats, no missions, no standings rows with data) goes through both screens without errors', async () => {
      const legacy = makeGame({
        version: 9,
        status: 'Finished',
        phase: 'Finished',
        winner: 0,
        winReason: 'CommonObjective',
        closedBy: 0,
        activePrivate: null,
        standings: {
          byScore: false,
          weights: WEIGHTS,
          rows: [standing(0, 1, { status: 'Winner', candidate: true, countriesAtEnd: 50 }), standing(1, 2), standing(2, 3, { status: 'Eliminated' })],
        },
      });
      const t = await openGamePage({ server: new FakeServer(legacy) });
      expect(announcement(t)!.textContent).toContain('Ana ha ganado');
      await toStats(t);
      expect(t.q('tr[data-stat="mission"]')!.textContent).toContain('Sin misión');
      expect(t.alerts()).toEqual([]);
    });

    it('a finished view without standings still shows both screens', async () => {
      const t = await openGamePage({ server: new FakeServer(withAna(9, { status: 'Finished', phase: 'Finished', winner: 0, winReason: 'Elimination', activePrivate: null, standings: null })) });
      expect(announcement(t)).toBeTruthy();
      await toStats(t);
      expect(t.q('[data-testid="finished-winner"]')!.textContent).toContain('Ana ha ganado');
      expect(t.q('table')).toBeNull();
    });
  });

  describe('a human ends the game', () => {
    it('the same screens, with no bot involved', async () => {
      const server = new FakeServer(withAna(7, { phase: 'Attack' }));
      const t = await openGamePage({ server });
      await t.start();
      expect(announcement(t)).toBeNull(); // nobody announced anything while the game is on
      t.accept(withAna(8, { status: 'Finished', phase: 'Finished', winner: 0, winReason: 'Elimination', closedBy: 0, activePrivate: null, standings: duel(0) }), [ev.conquest(0), ev.won(0)]);
      await t.store.submit({ type: 'EndTurn', seat: 0 });
      await t.settle();
      expect(announcement(t)).toBeTruthy();
      expect(t.q('app-action-panel')).toBeNull();
      expect(t.overlay()).toBeNull();
      await toStats(t);
      expect(stats(t)).toBeTruthy();
    });
  });

  describe('while the game is on', () => {
    it('neither screen is there', async () => {
      const t = await openGamePage({ game: withAna(7) });
      expect(announcement(t)).toBeNull();
      expect(stats(t)).toBeNull();
    });
  });
});
