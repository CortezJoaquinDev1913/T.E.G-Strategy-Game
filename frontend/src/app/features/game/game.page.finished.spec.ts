import { makeGame, participant } from '../../core/api/game.fixtures';
import { CURRENT_GAME_KEY } from '../../core/state/game-session';
import { FakeServer, MemoryStorage, anaVsCora, botsOnly, ev, openGamePage, withAna } from './game-page.fixtures';

// The finished-game screen on the page, driven by what the bots (and the server) do. Cora (seat 1) is the bot of `anaVsCora`.

// A page that opens a game and fills the DOM is slow when the whole suite runs in parallel.
vi.setConfig({ testTimeout: 20_000 });

const CORA_WINS ={ status: 'Finished', phase: 'Finished', winner: 1, winReason: 'CommonObjective', activePrivate: null } as const;

describe('the finished game screen', () => {
  describe('the bot wins in the middle of the loop', () => {
    const play = async () => {
      const storage = new MemoryStorage();
      const server = new FakeServer(anaVsCora(7, 1)).step(anaVsCora(8, 1, CORA_WINS), [
        ev.roll(1),
        ev.conquest(1, 0),
        { type: 'GameWon', seat: 1, reason: 'CommonObjective' },
      ]);
      const t = await openGamePage({ server, storage });
      return { t, storage };
    };

    it('shows "Fin de la partida" with the winner (badge + name), the reason in Spanish and a final scoreboard', async () => {
      const { t } = await play();
      const panel = t.q('[data-testid="finished"]')!;
      expect(panel.querySelector('h2')!.textContent!.trim()).toBe('Fin de la partida');
      expect(panel.querySelector('[data-testid="winner"] app-player-badge')!.textContent).toContain('Cora');
      expect(panel.querySelector('[data-testid="finished-reason"]')!.textContent!.trim()).toBe('Cora alcanzó el objetivo común de 50 países.');
      const rows = [...panel.querySelectorAll('[data-final-row]')];
      expect(rows.map((r) => r.querySelector('[data-stat="territories"]')!.textContent!.trim())).toEqual(['2', '1']);
      expect(rows[1].textContent).toContain('GANADOR');
    });

    it('the runner stops: no more calls, no timer, no bot banner', async () => {
      const { t } = await play();
      expect(t.api.botTurn).toHaveBeenCalledTimes(1);
      expect(t.clock.pending).toBe(0);
      expect(t.botBanner()).toBeNull();
    });

    it('no handoff and no turn controls ever appear', async () => {
      const { t } = await play();
      expect(t.overlay()).toBeNull();
      expect(t.startButton()).toBeUndefined();
      expect(t.q('app-action-panel')).toBeNull();
      expect(t.q('app-private-panel')).toBeNull();
      expect(t.api.getLegalMoves).not.toHaveBeenCalled();
    });

    it('the board is disabled for the territories, but pan and zoom still work', async () => {
      const { t } = await play();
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

    it('the focus moves to the first button of the panel, and Escape does nothing special', async () => {
      const { t } = await play();
      const first = t.q('[data-testid="finished-actions"] a')!;
      expect(first.textContent!.trim()).toBe('Nueva partida');
      expect(document.activeElement).toBe(first);
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
      await t.settle();
      expect(t.q('[data-testid="finished"]')).toBeTruthy();
      expect(document.activeElement).toBe(first);
    });

    it('the two ways out: Nueva partida (/new) and Volver al menu (/)', async () => {
      const { t } = await play();
      const links = t.qa('[data-testid="finished-actions"] a').map((a) => [a.textContent!.trim(), a.getAttribute('href')]);
      expect(links).toEqual([
        ['Nueva partida', '/new'],
        ['Volver al menu', '/'],
      ]);
    });

    it('the end is announced once to a screen reader and written in the history in the bot\'s name', async () => {
      const { t } = await play();
      expect(t.live()!.textContent).toContain('Cora conquistó Alaska a Ana');
      expect(t.live()!.textContent).toContain('Cora ganó la partida con el objetivo común.');
      expect(t.historyTexts().some((line) => line.includes('ganó la partida'))).toBe(true);
    });

    it('the players panel gives way to the final scoreboard (no table twice)', async () => {
      const { t } = await play();
      expect(t.q('app-players-panel')).toBeNull();
    });

    it('text in the heading font is ASCII', async () => {
      const { t } = await play();
      for (const n of t.qa('h1, h2, h3, .btn, [data-heading]')) expect(n.textContent ?? '', n.textContent ?? '').toMatch(/^[\x00-\x7F]*$/);
    });
  });

  describe('a finished game opened by its URL', () => {
    it('even when the active seat is a human: no "Empezar turno", no private panel, nothing to play', async () => {
      const server = new FakeServer(anaVsCora(9, 0, { status: 'Finished', phase: 'Finished', winner: 0, winReason: 'Elimination', activePrivate: null }));
      const t = await openGamePage({ server });
      expect(t.overlay()).toBeNull();
      expect(t.startButton()).toBeUndefined();
      expect(t.q('[data-testid="finished"]')).toBeTruthy();
      expect(t.q('[data-testid="finished-reason"]')!.textContent!.trim()).toBe('Ana eliminó a todos los rivales.');
      expect(t.api.botTurn).not.toHaveBeenCalled();
      expect(t.api.getLegalMoves).not.toHaveBeenCalled();
    });

    it('a finished bots-only game starts nothing', async () => {
      const t = await openGamePage({ server: new FakeServer(botsOnly(9, 1, { status: 'Finished', phase: 'Finished', winner: 1, winReason: 'SecretObjective' })) });
      expect(t.api.botTurn).not.toHaveBeenCalled();
      expect(t.q('[data-testid="finished-reason"]')!.textContent!.trim()).toBe('Bruno cumplió su objetivo secreto.');
    });

    it('with 4 participants the common objective is 30 countries', async () => {
      const base = makeGame();
      const game = makeGame({
        version: 9,
        status: 'Finished',
        phase: 'Finished',
        winner: 3,
        winReason: 'CommonObjective',
        activePrivate: null,
        participants: [...base.participants, participant(2, { seat: 3, name: 'Dani', color: 'Magenta', kind: 'Human' })],
      });
      const t = await openGamePage({ server: new FakeServer(game) });
      expect(t.q('[data-testid="finished-reason"]')!.textContent!.trim()).toBe('Dani alcanzó el objetivo común de 30 países.');
    });

    it('the saved id of that game is not kept', async () => {
      const storage = new MemoryStorage();
      storage.setItem(CURRENT_GAME_KEY, 'whatever');
      const t = await openGamePage({ server: new FakeServer(withAna(9, { status: 'Finished', phase: 'Finished', winner: 0, winReason: 'Elimination', activePrivate: null })), storage });
      expect(t.store.resumableId()).toBeNull();
      expect(storage.data.get(CURRENT_GAME_KEY)).toBe('whatever'); // a different saved game is not ours to touch
    });
  });

  describe('a human ends the game', () => {
    it('the same screen, with no bot involved', async () => {
      const server = new FakeServer(withAna(7, { phase: 'Attack' }));
      const t = await openGamePage({ server });
      await t.start();
      t.accept(withAna(8, { status: 'Finished', phase: 'Finished', winner: 0, winReason: 'Elimination', activePrivate: null }), [ev.conquest(0), ev.won(0)]);
      await t.store.submit({ type: 'EndTurn', seat: 0 });
      await t.settle();
      expect(t.q('[data-testid="finished"]')).toBeTruthy();
      expect(t.q('app-action-panel')).toBeNull();
      expect(t.overlay()).toBeNull();
    });
  });
});
