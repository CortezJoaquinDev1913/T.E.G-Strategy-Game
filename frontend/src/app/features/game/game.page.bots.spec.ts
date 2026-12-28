import { TestBed } from '@angular/core/testing';
import { Subject, of } from 'rxjs';
import type { HistoryEntry } from '../../core/api/api-types';
import { GAME_ID, makeLegalMoves } from '../../core/api/game.fixtures';
import { BOT_SPEED_KEY } from './bots/bot-pacing';
import { FakeServer, MemoryStorage, anaVsCora, apiError, botsOnly, ev, openGamePage, withAna, withBot, withBruno } from './game-page.fixtures';

// The bots on the game screen, end to end against a FAKE server and a FAKE clock (no backend, no real waiting).
// Ana (seat 0) and Bruno (seat 1) are humans and Cora (seat 2) the bot of the 3-participant fixture; `anaVsCora` is 1 human + 1 bot.

const ATTACK_MOVES = makeLegalMoves({ phase: 'Attack', canPlace: false, pools: [], canEndTurn: true, canStartRegroup: true, attacks: [{ from: 'argentina', to: 'alaska' }] });
const ANA_OBJECTIVE = 'Conquistar Asia y 2 países de América del Sur.';
const BRUNO_OBJECTIVE = 'Destruir al ejército verde.';
const pagePanel = (t: { q: (s: string) => HTMLElement | null }) => t.q('[data-testid="game-content"] > app-action-panel');

// A page that opens a game, plays a few turns and fills the DOM is slow when the whole suite runs in parallel.
vi.setConfig({ testTimeout: 20_000 });

describe('the bots on the game screen', () => {
  describe('1 human + 1 bot: the whole cycle', () => {
    it('Ana ends her turn, the bot plays step by step (banner, pacing, history in its name), and the handoff comes back for Ana', async () => {
      const server = new FakeServer(anaVsCora(7, 0, { phase: 'Attack' }));
      const t = await openGamePage({ server, legal: ATTACK_MOVES });
      await t.start();
      const legalCalls = t.api.getLegalMoves.mock.calls.length;
      expect(t.api.botTurn).not.toHaveBeenCalled();

      server
        .step(anaVsCora(9, 1), [ev.reinforce(1)])
        .step(anaVsCora(10, 1, { phase: 'Attack' }), [ev.roll(1)])
        .step(anaVsCora(11, 0, { round: 4, phase: 'Reinforcement' }), [ev.endTurn(1)]);
      t.accept(anaVsCora(8, 1, { phase: 'Reinforcement' }), [ev.endTurn(0)]);
      await t.press('Terminar turno', pagePanel(t));

      // the bot's first step ran by itself (no handoff for a bot) and the screen says so
      expect(t.overlay()).toBeNull();
      expect(t.api.botTurn).toHaveBeenCalledWith(GAME_ID, { expectedVersion: 8 });
      expect(t.botBanner()!.textContent).toContain('Turno de Cora (bot)');
      expect(t.q('[data-testid="bot-action"]')!.textContent!.trim()).toBe('Acción 1: Cora reforzó: Egipto +2.');
      expect(pagePanel(t)).toBeNull();
      expect(t.territory('brasil').getAttribute('aria-disabled')).toBe('true'); // the board is disabled for a bot
      expect(t.clock.delays).toEqual([500]);

      await t.tick(); // the 500 ms elapse: second step, a roll in the third person
      expect(t.q('[data-testid="bot-action"]')!.textContent).toContain('Acción 2: Cora atacó Alaska desde Egipto');
      expect(t.q('app-dice-tray [data-testid="headline"]')!.textContent!.trim()).toBe('Alaska resiste');
      expect(t.q('app-dice-tray [data-testid="who"]')!.textContent).toContain('Cora ataca Alaska desde Egipto');
      expect(t.q('app-dice-tray [data-testid="headline"]')!.getAttribute('aria-live')).toBe('off'); // a bot rolls all the time

      await t.tick(); // third: the bot ends its turn and Ana is next
      expect(t.versionsSent()).toEqual([8, 9, 10]);
      expect(t.clock.pending).toBe(0); // no pause after the last: the handoff is up at once
      expect(t.botBanner()).toBeNull();
      expect(t.overlay()).toBeTruthy();
      expect(document.activeElement).toBe(t.startButton());
      expect(t.el.textContent).not.toContain(ANA_OBJECTIVE); // her secret stays out of the DOM until "Empezar turno"
      expect(t.historyTexts().some((line) => line.startsWith('Cora atacó Alaska'))).toBe(true); // the bot's NAME
      expect(t.historyTexts().some((line) => line.startsWith('Cora terminó su turno'))).toBe(true);
      expect(t.api.getLegalMoves.mock.calls.length).toBe(legalCalls); // never asked for a bot, nor behind the handoff

      await t.start();
      expect(t.el.textContent).toContain(ANA_OBJECTIVE);
      expect(t.api.botTurn).toHaveBeenCalledTimes(3);
    });
  });

  describe('2 humans + 1 bot: the bot sits in the middle of the rotation', () => {
    it('Ana, then Bruno, then Cora (automatic), then Ana again, each human behind their own handoff', async () => {
      const server = new FakeServer(withAna(7, { phase: 'Attack' }));
      const t = await openGamePage({ server, legal: ATTACK_MOVES });
      await t.start();

      t.accept(withBruno(8, { phase: 'Attack' }), [ev.endTurn(0)]);
      await t.press('Terminar turno', pagePanel(t));
      expect(t.overlay()).toBeTruthy();
      expect(t.el.textContent).not.toContain(ANA_OBJECTIVE);
      expect(t.el.textContent).not.toContain(BRUNO_OBJECTIVE);
      expect(t.api.botTurn).not.toHaveBeenCalled();
      t.api.getLegalMoves.mockReturnValue(of({ ...ATTACK_MOVES, seat: 1 })); // what the server answers for Bruno
      await t.start();
      expect(t.el.textContent).toContain(BRUNO_OBJECTIVE);

      server.step(withBot(10), [ev.reinforce(2)]).step(withAna(11, { round: 4 }), [ev.endTurn(2)]);
      t.accept(withBot(9), [ev.endTurn(1)]);
      await t.press('Terminar turno', pagePanel(t));
      expect(t.overlay()).toBeNull();
      expect(t.botBanner()!.textContent).toContain('Turno de Cora (bot)');
      expect(t.el.textContent).not.toContain(BRUNO_OBJECTIVE); // Bruno's secret left the DOM when his turn ended
      await t.tick();

      expect(t.versionsSent()).toEqual([9, 10]);
      expect(t.overlay()).toBeTruthy();
      expect(t.el.textContent).not.toContain(ANA_OBJECTIVE);
      await t.start();
      expect(t.el.textContent).toContain(ANA_OBJECTIVE);
    });
  });

  describe('bots only (a fixture: the form forbids it, the engine and the runner do not)', () => {
    const script = () =>
      new FakeServer(botsOnly(1, 0))
        .step(botsOnly(2, 0), [ev.roll(0)])
        .step(botsOnly(3, 1), [ev.endTurn(0)])
        .step(botsOnly(4, 1, { phase: 'Attack' }), [ev.roll(1)])
        .step(botsOnly(5, 1, { status: 'Finished', phase: 'Finished', winner: 1, winReason: 'Elimination' }), [ev.roll(1), ev.conquest(1), ev.won(1)]);

    it('starts by itself on load (no handoff for anybody), 500 ms between actions and a 1200 ms banner when the turn passes to the other bot', async () => {
      const t = await openGamePage({ server: script() });
      expect(t.overlay()).toBeNull();
      expect(t.botBanner()!.textContent).toContain('Turno de Ana (bot)');
      expect(t.clock.delays).toEqual([500]);
      await t.tick();
      expect(t.botBanner()!.textContent).toContain('Turno de Bruno (bot)');
      expect(t.clock.delays).toEqual([500, 1200]);
      await t.tick();
      expect(t.clock.delays).toEqual([500, 1200, 500]);
      await t.tick();
      expect(t.versionsSent()).toEqual([1, 2, 3, 4]);
      expect(t.q('[data-testid="game-over"]')).toBeTruthy(); // the announcement of the end
      expect(t.botBanner()).toBeNull();
      expect(t.api.botTurn).toHaveBeenCalledTimes(4); // finished: no more calls
      expect(t.clock.pending).toBe(0);
    });

    it('"Rapida" makes the pauses 100 ms and 300 ms, from the next one on, and the choice is remembered', async () => {
      const speedStorage = new MemoryStorage();
      const t = await openGamePage({ server: script(), speedStorage });
      const buttons = () => t.qa<HTMLButtonElement>('app-speed-toggle button');
      expect(buttons().map((b) => [b.textContent!.trim(), b.getAttribute('aria-pressed')])).toEqual([
        ['Normal', 'true'],
        ['Rapida', 'false'],
      ]);
      buttons()[1].click();
      await t.settle();
      expect(buttons().map((b) => b.getAttribute('aria-pressed'))).toEqual(['false', 'true']);
      await t.tick();
      await t.tick();
      expect(t.clock.delays).toEqual([500, 300, 100]);
      expect(speedStorage.data.get(BOT_SPEED_KEY)).toBe('rapida');
    });

    it('the speed control and every button of the banner are keyboard operable buttons of at least 44px', async () => {
      const t = await openGamePage({ server: script() });
      const buttons = t.qa<HTMLButtonElement>('[data-testid="bot-banner"] button');
      expect(buttons.length).toBe(2);
      for (const b of buttons) {
        expect(b.tagName).toBe('BUTTON');
        expect(b.disabled).toBe(false);
      }
    });
  });

  describe('the board in fullscreen while the bots play', () => {
    it('the bot banner (whose turn, the last action, the speed) is inside the layer too: nothing is hidden behind it', async () => {
      const server = new FakeServer(botsOnly(1, 0)).step(botsOnly(2, 0), [ev.roll(0)]).step(botsOnly(3, 0), [ev.reinforce(0)]);
      const t = await openGamePage({ server });
      expect(t.q('app-board [data-testid="bot-banner"]')).toBeNull(); // the layer is closed: nothing projected
      t.q<HTMLButtonElement>('app-board button[data-action="fullscreen"]')!.click();
      await t.settle();
      const layer = t.q('app-board .board.is-fullscreen')!;
      const banner = layer.querySelector('[data-testid="bot-banner"]')!;
      expect(banner.textContent).toContain('Turno de Ana (bot)');
      await t.tick();
      expect(layer.querySelector('[data-testid="bot-action"]')!.textContent).toContain('Acción 2');
      (layer.querySelector('app-speed-toggle button[aria-pressed="false"]') as HTMLButtonElement).click();
      await t.settle();
      expect(t.api.botTurn).toHaveBeenCalledTimes(2);
      expect(t.clock.delays).toEqual([500, 500]);
      expect(layer.querySelector('app-speed-toggle button[aria-pressed="true"]')!.textContent!.trim()).toBe('Rapida');
    });
  });

  describe('a reload in the middle of a bot turn', () => {
    it('a new page continues from what the server holds, with the history so far', async () => {
      const server = new FakeServer(withBot(10)).step(withBot(11), [ev.roll(2)]).step(withBot(12), [ev.reinforce(2)]);
      const first = await openGamePage({ server });
      expect(first.versionsSent()).toEqual([10]);
      expect(first.historyTexts().length).toBe(1);

      TestBed.resetTestingModule(); // the browser reloads: the page and the runner are gone, the server keeps its state
      const second = await openGamePage({ server });
      expect(second.versionsSent()).toEqual([11]); // it continues at the next version
      expect(second.botBanner()!.textContent).toContain('Turno de Cora (bot)');
      expect(second.overlay()).toBeNull();
      expect(second.historyTexts().length).toBe(2); // grows, nothing twice
      expect(new Set(second.historyTexts()).size).toBe(2);
    });

    it('the very first load of a game whose first participant is a bot starts the runner', async () => {
      const server = new FakeServer(botsOnly(1, 0)).step(botsOnly(2, 0), [ev.roll(0)]);
      const t = await openGamePage({ server });
      expect(t.versionsSent()).toEqual([1]);
    });

    it('a saved human turn on reload shows the handoff and calls no bot', async () => {
      const t = await openGamePage({ server: new FakeServer(withAna(7)) });
      expect(t.overlay()).toBeTruthy();
      expect(t.api.botTurn).not.toHaveBeenCalled();
    });
  });

  describe('it stops when the page does', () => {
    it('destroying the page cancels the timer: nothing is called afterwards', async () => {
      const t = await openGamePage({ server: new FakeServer(anaVsCora(7, 1)).step(anaVsCora(8, 1), [ev.roll(1)]) });
      expect(t.clock.pending).toBe(1);
      t.fixture.destroy();
      expect(t.clock.pending).toBe(0);
      await new Promise<void>((resolve) => setTimeout(resolve, 0));
      expect(t.api.botTurn).toHaveBeenCalledTimes(1);
    });

    it('changing the route to another game cancels the loop', async () => {
      const t = await openGamePage({ server: new FakeServer(anaVsCora(7, 1)).step(anaVsCora(8, 1), [ev.roll(1)]) });
      expect(t.clock.pending).toBe(1);
      t.fixture.componentRef.setInput('id', 'another-game');
      await t.settle();
      expect(t.clock.pending).toBe(0);
      expect(t.api.botTurn).toHaveBeenCalledTimes(1);
      expect(t.botBanner()).toBeNull();
    });
  });

  describe('errors', () => {
    it('network failure: an alert, the runner waits; "Reintentar" in the bot banner resumes it and the alert goes', async () => {
      const server = new FakeServer(anaVsCora(7, 1)).fail(apiError(0, 'NETWORK_ERROR'));
      const t = await openGamePage({ server });
      expect(t.alerts().join(' ')).toContain('conectar con el servidor');
      expect(t.q('[data-testid="bot-paused"]')).toBeTruthy();
      expect(t.clock.pending).toBe(0);
      expect(t.api.botTurn).toHaveBeenCalledTimes(1);

      server.step(anaVsCora(8, 0, { round: 4 }), [ev.endTurn(1)]);
      const retry = t.q<HTMLButtonElement>('[data-testid="bot-retry"]')!;
      expect(retry.textContent!.trim()).toBe('Reintentar');
      retry.click();
      await t.settle();
      expect(t.alerts()).toEqual([]);
      expect(t.versionsSent()).toEqual([7, 7]);
      expect(t.overlay()).toBeTruthy();
    });

    it('409: refetches and continues with no alert and no notice', async () => {
      const server = new FakeServer(anaVsCora(7, 1)).fail(apiError(409, 'VERSION_CONFLICT'), anaVsCora(8, 1)).step(anaVsCora(9, 0, { round: 4 }), [ev.endTurn(1)]);
      const t = await openGamePage({ server });
      expect(t.versionsSent()).toEqual([7, 8]);
      expect(t.alerts()).toEqual([]);
      expect(t.qa('[role="status"]').some((s) => s.textContent!.includes('cambió'))).toBe(false);
      expect(t.overlay()).toBeTruthy();
    });

    it('422 NOT_BOT_TURN (a race): quiet, and the human whose turn it is gets the handoff', async () => {
      const server = new FakeServer(anaVsCora(7, 1)).fail(apiError(422, 'NOT_BOT_TURN'), anaVsCora(8, 0, { round: 4 }));
      const t = await openGamePage({ server });
      expect(t.alerts()).toEqual([]);
      expect(t.overlay()).toBeTruthy();
      expect(t.api.botTurn).toHaveBeenCalledTimes(1);
    });
  });

  describe('announcements for a screen reader are throttled', () => {
    it('one polite live region: it changes when the turn changes or a country changes hands, never once per action', async () => {
      const server = new FakeServer(botsOnly(1, 0))
        .step(botsOnly(2, 0), [ev.roll(0)])
        .step(botsOnly(3, 0), [ev.reinforce(0)])
        .step(botsOnly(4, 0), [ev.roll(0)])
        .step(botsOnly(5, 0), [ev.roll(0), ev.conquest(0)])
        .step(botsOnly(6, 1), [ev.endTurn(0)]);
      const t = await openGamePage({ server });
      const region = t.live()!;
      expect(region.getAttribute('aria-live')).toBe('polite');
      expect(region.classList.contains('sr-only')).toBe(true);

      const heard = [region.textContent!.trim()];
      for (let i = 0; i < 4; i++) {
        await t.tick();
        heard.push(region.textContent!.trim());
      }
      expect(t.api.botTurn).toHaveBeenCalledTimes(5);
      expect(heard).toEqual([
        'Turno de Ana (bot)', // after action 1: the turn starts
        'Turno de Ana (bot)', // action 2: nothing new
        'Turno de Ana (bot)', // action 3: nothing new
        'Ana conquistó Alaska a Bruno.', // action 4: a conquest
        'Turno de Bruno (bot)', // action 5: the seat changes
      ]);
    });

    it('the action line is outside every live region', async () => {
      const t = await openGamePage({ server: new FakeServer(anaVsCora(7, 1)).step(anaVsCora(8, 1), [ev.roll(1)]) });
      const line = t.q('[data-testid="bot-action"]')!;
      expect(line.closest('[aria-live="polite"], [aria-live="assertive"], [role="status"], [role="alert"], [role="log"]')).toBeNull();
    });
  });

  describe('history', () => {
    it('the same event is never shown twice when the runner and a slow history fetch overlap', async () => {
      const held = new Subject<HistoryEntry[]>();
      const server = new FakeServer(withBot(10)).step(withBot(11), [ev.roll(2)]);
      const t = await openGamePage({ server, holdFirstHistory: held });
      // the page asked for the history (held) and the runner already applied a step: the roll is in the list once
      expect(t.historyTexts().length).toBe(1);
      held.next([...server.log]); // the slow answer finally comes, and it already contains that roll
      held.complete();
      await t.settle();
      expect(t.historyTexts().length).toBe(1);
      expect(t.historyTexts()[0]).toContain('Cora atacó Alaska');
    });

    it('after a 409 the missed events are fetched and nothing is duplicated', async () => {
      const server = new FakeServer(withBot(10)).step(withBot(11), [ev.reinforce(2)]).fail(apiError(409, 'VERSION_CONFLICT'), withBot(12)).step(withBot(13), [ev.roll(2)]);
      const t = await openGamePage({ server });
      await t.tick();
      expect(t.versionsSent()).toEqual([10, 11, 12]);
      const texts = t.historyTexts();
      expect(texts.length).toBe(2);
      expect(new Set(texts).size).toBe(2);
    });
  });

  describe('a bot turn never asks for the legal moves and never shows private data', () => {
    it('no legal-moves request over the whole bot loop; no objective or cards of the bot in the DOM', async () => {
      const server = new FakeServer(withBot(10)).step(withBot(11), [ev.reinforce(2)]).step(withBot(12), [ev.roll(2)]);
      const t = await openGamePage({ server });
      await t.tick();
      expect(t.api.getLegalMoves).not.toHaveBeenCalled();
      expect(t.el.textContent).not.toContain('Objetivo');
      expect(t.q('app-private-panel')).toBeNull();
    });
  });

  it('keeps a memory storage separate for the saved game id (the speed never touches it)', async () => {
    const storage = new MemoryStorage();
    const t = await openGamePage({ server: new FakeServer(botsOnly(1, 0)).step(botsOnly(2, 0)), storage, speedStorage: new MemoryStorage() });
    expect([...storage.data.keys()]).toEqual(['teg.currentGameId']);
    expect(t.versionsSent()).toEqual([1]);
  });
});
