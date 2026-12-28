import { TestBed } from '@angular/core/testing';
import { Observable, Subject, of, throwError } from 'rxjs';
import type { ApiError } from '../../../core/api/api-error';
import type { ApiEvent, BotTurnResponse, GameView } from '../../../core/api/api-types';
import { GAME_ID, MAP, makeGame, makeLegalMoves, participant } from '../../../core/api/game.fixtures';
import { GamesApiService } from '../../../core/api/games-api.service';
import { GAME_SESSION_STORAGE } from '../../../core/state/game-session';
import { GameStore } from '../../../core/state/game.store';
import { REDUCED_MOTION_QUERY } from '../../../shared/theme/theme.service';
import { BOT_CLOCK, BOT_SPEED_KEY, BOT_SPEED_STORAGE, BotClock, SpeedStorage } from './bot-pacing';
import { BotRunner } from './bot-runner';

// The bot runner against a FAKE API and a FAKE clock: every delay it asks for is recorded, and a test decides when each one elapses.
// Cora (seat 2) is the bot of the 3-participant fixture; `duel` is a table of two bots (Ana seat 0, Bruno seat 1).

class FakeClock implements BotClock {
  readonly delays: number[] = [];
  private timers: { ms: number; fn: () => void }[] = [];
  get pending(): number {
    return this.timers.length;
  }
  after(ms: number, fn: () => void): () => void {
    const timer = { ms, fn };
    this.timers.push(timer);
    this.delays.push(ms);
    return () => {
      this.timers = this.timers.filter((t) => t !== timer);
    };
  }
  /** The oldest pending timer elapses. */
  fire(): void {
    const timer = this.timers.shift();
    if (!timer) throw new Error('no pending timer');
    timer.fn();
  }
}

const apiError = (status: number, code: string, over: Partial<ApiError> = {}): ApiError => ({ status, code, kind: 'K', message: `detail ${code}`, ...over });
const bot = (version: number, over: Partial<GameView> = {}): GameView => makeGame({ version, activeSeat: 2, activePrivate: null, ...over });
const human = (version: number, over: Partial<GameView> = {}): GameView => makeGame({ version, activeSeat: 0, ...over });
const duel = (version: number, activeSeat: number, over: Partial<GameView> = {}): GameView =>
  makeGame({
    version,
    activeSeat,
    activePrivate: null,
    participants: [participant(0, { kind: 'Bot' }), participant(1, { kind: 'Bot' })],
    ...over,
  });
const FINISHED: Partial<GameView> = { status: 'Finished', phase: 'Finished', winner: 1, winReason: 'Elimination' };

const reinforce = (seat = 2): ApiEvent => ({ type: 'ReinforcementsPlaced', seat, placements: [{ territoryId: 'egipto', armies: 1 }] });
const roll = (seat = 2): ApiEvent => ({ type: 'AttackResolved', seat, from: 'egipto', to: 'alaska', attackerDice: [6], defenderDice: [2], attackerLosses: 0, defenderLosses: 1 });
const conquest = (seat = 2): ApiEvent => ({ type: 'TerritoryConquered', seat, from: 'egipto', to: 'alaska', previousOwner: 1 });
const endTurn = (seat = 2): ApiEvent => ({ type: 'TurnEnded', seat });

class MemoryStorage implements SpeedStorage {
  readonly data = new Map<string, string>();
  getItem(key: string) {
    return this.data.get(key) ?? null;
  }
  setItem(key: string, value: string) {
    this.data.set(key, value);
  }
}
const throwingStorage: SpeedStorage = {
  getItem: () => {
    throw new Error('blocked');
  },
  setItem: () => {
    throw new Error('blocked');
  },
};

interface Options {
  initial?: GameView;
  storage?: SpeedStorage | null;
  reducedMotion?: boolean;
}

async function setup(options: Options = {}) {
  const clock = new FakeClock();
  let current = options.initial ?? bot(10);
  const api = {
    createGame: vi.fn<GamesApiService['createGame']>(),
    getGame: vi.fn<GamesApiService['getGame']>((): Observable<GameView> => of(current)),
    submitAction: vi.fn<GamesApiService['submitAction']>(),
    getMap: vi.fn<GamesApiService['getMap']>(() => of(MAP)),
    getLegalMoves: vi.fn<GamesApiService['getLegalMoves']>(() => of(makeLegalMoves())),
    getEvents: vi.fn<GamesApiService['getEvents']>(() => of([])),
    botTurn: vi.fn<GamesApiService['botTurn']>(),
  };
  TestBed.configureTestingModule({
    providers: [
      { provide: GamesApiService, useValue: api },
      { provide: GAME_SESSION_STORAGE, useValue: null },
      { provide: BOT_CLOCK, useValue: clock },
      { provide: BOT_SPEED_STORAGE, useValue: options.storage ?? null },
      ...(options.reducedMotion
        ? [{ provide: REDUCED_MOTION_QUERY, useValue: { matches: true, addEventListener: () => undefined, removeEventListener: () => undefined } }]
        : []),
    ],
  });
  const store = TestBed.inject(GameStore);
  const runner = TestBed.inject(BotRunner);
  await store.load(current.id);
  runner.enable();

  /** Real macrotask: every promise chain of the runner (fake API answers are synchronous observables) has run by then. */
  const settle = () => new Promise<void>((resolve) => setTimeout(resolve, 0));
  /** The next bot-turn call answers with this game. */
  const step = (game: GameView, events: ApiEvent[] = []) => {
    const response: BotTurnResponse = { game, events, command: { type: 'EndTurn', seat: 2 } };
    api.botTurn.mockReturnValueOnce(of(response));
  };
  const fail = (error: ApiError) => api.botTurn.mockReturnValueOnce(throwError(() => error));
  /** What the server holds from now on (what a refetch answers). */
  const serverHolds = (game: GameView) => {
    current = game;
  };
  const start = async (id = GAME_ID) => {
    runner.start(id);
    await settle();
  };
  const tick = async () => {
    clock.fire();
    await settle();
  };
  const versionsSent = () => api.botTurn.mock.calls.map((c) => c[1]?.expectedVersion);
  return { api, store, runner, clock, settle, step, fail, serverHolds, start, tick, versionsSent };
}

describe('BotRunner', () => {
  describe('when it runs (and when it never does)', () => {
    it('is idle at first', async () => {
      const t = await setup();
      expect(t.runner.state()).toBe('idle');
      expect(t.runner.stepCount()).toBe(0);
      expect(t.runner.lastActionText()).toBeNull();
    });

    it('does nothing until the page enables it', async () => {
      const t = await setup();
      t.runner.disable();
      await t.start();
      expect(t.api.botTurn).not.toHaveBeenCalled();
      expect(t.runner.state()).toBe('idle');
    });

    it('never calls bot-turn on a human turn', async () => {
      const t = await setup({ initial: human(10) });
      await t.start();
      expect(t.api.botTurn).not.toHaveBeenCalled();
      expect(t.runner.state()).toBe('idle');
    });

    it('never calls bot-turn on a finished game', async () => {
      const t = await setup({ initial: duel(10, 0, FINISHED) });
      await t.start();
      expect(t.api.botTurn).not.toHaveBeenCalled();
    });

    it('does nothing when the game on screen is not the one asked for', async () => {
      const t = await setup();
      await t.start('another-game');
      expect(t.api.botTurn).not.toHaveBeenCalled();
    });
  });

  describe('one human and one bot: the whole cycle', () => {
    it('steps with the expected version each time, a 500 ms pause between actions, and stops AT ONCE when a human is next', async () => {
      const t = await setup();
      t.step(bot(11), [roll()]);
      t.step(bot(12), [reinforce()]);
      t.step(human(13), [endTurn()]);
      await t.start();

      expect(t.api.botTurn).toHaveBeenCalledTimes(1);
      expect(t.api.botTurn).toHaveBeenLastCalledWith(GAME_ID, { expectedVersion: 10 });
      expect(t.runner.state()).toBe('running');
      expect(t.store.game()!.version).toBe(11); // the answer went through the store
      expect(t.clock.delays).toEqual([500]);

      await t.tick();
      expect(t.versionsSent()).toEqual([10, 11]);
      expect(t.clock.delays).toEqual([500, 500]);

      await t.tick();
      expect(t.versionsSent()).toEqual([10, 11, 12]);
      expect(t.store.game()!.version).toBe(13);
      expect(t.store.isHumanTurn()).toBe(true);
      expect(t.runner.state()).toBe('idle');
      expect(t.clock.pending).toBe(0); // no pause at the end: the page shows the handoff now
      expect(t.clock.delays).toEqual([500, 500]);
    });

    it('feeds the events of every step to the store (history and dice)', async () => {
      const t = await setup();
      t.step(bot(11), [roll(), conquest()]);
      await t.start();
      expect(t.store.history().map((h) => h.event.type)).toEqual(['AttackResolved', 'TerritoryConquered']);
      expect(t.store.lastAttack()?.seat).toBe(2);
    });

    it('2 humans + 1 bot: the bot sits in the middle of the rotation and the runner starts again for the next bot turn', async () => {
      const t = await setup({ initial: bot(10, { round: 3 }) });
      t.step(human(11, { activeSeat: 0, round: 4 }), [endTurn()]); // Cora ends: Ana (human) is next
      await t.start();
      expect(t.runner.state()).toBe('idle');
      expect(t.store.activeParticipant()!.name).toBe('Ana');

      // Ana and Bruno play (the page's job); the turn reaches Cora again
      t.serverHolds(bot(20, { round: 4 }));
      await t.store.load(GAME_ID);
      t.step(human(21, { activeSeat: 1 }), [endTurn()]);
      await t.start();
      expect(t.versionsSent()).toEqual([10, 20]);
      expect(t.runner.state()).toBe('idle');
    });
  });

  describe('pacing', () => {
    it('500 ms between actions of the same bot; 1200 ms when the turn passes from one bot to another', async () => {
      const t = await setup({ initial: duel(1, 0) });
      t.step(duel(2, 0), [roll(0)]);
      t.step(duel(3, 1), [endTurn(0)]); // Ana ends, Bruno (bot) is next
      t.step(duel(4, 1), [roll(1)]);
      t.step(duel(5, 1, FINISHED), [roll(1)]);
      await t.start();
      expect(t.clock.delays).toEqual([500]);
      await t.tick();
      expect(t.clock.delays).toEqual([500, 1200]);
      await t.tick();
      expect(t.clock.delays).toEqual([500, 1200, 500]);
      await t.tick();
      expect(t.versionsSent()).toEqual([1, 2, 3, 4]);
      expect(t.clock.delays).toEqual([500, 1200, 500]); // finished: no pause after the last one
      expect(t.runner.state()).toBe('idle');
    });

    it('fast mode ("rapida"): 100 ms and 300 ms', async () => {
      const t = await setup({ initial: duel(1, 0) });
      t.runner.setSpeed('rapida');
      t.step(duel(2, 0), [roll(0)]);
      t.step(duel(3, 1), [endTurn(0)]);
      t.step(duel(4, 1), [roll(1)]);
      await t.start();
      await t.tick();
      await t.tick();
      expect(t.clock.delays).toEqual([100, 300, 100]);
    });

    it('a change of speed in the middle counts from the next pause', async () => {
      const t = await setup({ initial: duel(1, 0) });
      t.step(duel(2, 0));
      t.step(duel(3, 0));
      t.step(duel(4, 0));
      await t.start();
      t.runner.setSpeed('rapida');
      await t.tick();
      expect(t.clock.delays).toEqual([500, 100]);
    });

    it('reduced motion keeps the NORMAL pacing (it removes motion, not time: faster changes would be worse to follow)', async () => {
      const t = await setup({ initial: duel(1, 0), reducedMotion: true });
      t.step(duel(2, 0));
      t.step(duel(3, 1));
      t.step(duel(4, 1));
      await t.start();
      await t.tick();
      expect(t.clock.delays).toEqual([500, 1200]);
    });
  });

  describe('the progress it reports', () => {
    it('counts the actions of the current bot turn and keeps the text of the last one', async () => {
      const t = await setup();
      t.step(bot(11), [{ type: 'PhaseChanged', seat: 2, from: 'Reinforcement', to: 'Attack' }, roll()]);
      t.step(bot(12), [reinforce()]);
      await t.start();
      expect(t.runner.stepCount()).toBe(1);
      expect(t.runner.lastActionText()).toBe('Cora atacó Alaska desde Egipto. Dados 6 contra 2. Bajas: atacante 0, defensor 1.');
      await t.tick();
      expect(t.runner.stepCount()).toBe(2);
      expect(t.runner.lastActionText()).toBe('Cora reforzó: Egipto +1.');
    });

    it('starts from the actions the server already counted (a reload in the middle of a bot turn)', async () => {
      const t = await setup({ initial: bot(10, { turn: { freeArmies: 0, continentPools: [], conquestsThisTurn: 0, pendingConquest: null, botActions: 7 } }) });
      t.step(bot(11, { turn: { freeArmies: 0, continentPools: [], conquestsThisTurn: 0, pendingConquest: null, botActions: 8 } }), [roll()]);
      runnerStartSync(t);
      expect(t.runner.stepCount()).toBe(7);
      expect(t.runner.lastActionText()).toBeNull();
      await t.settle();
      expect(t.runner.stepCount()).toBe(8);
    });

    it('a new bot turn starts again from zero, with no old text under the new name', async () => {
      const t = await setup({ initial: duel(1, 0) });
      t.step(duel(2, 0), [roll(0)]);
      t.step(duel(3, 1), [endTurn(0)]);
      await t.start();
      expect(t.runner.stepCount()).toBe(1);
      await t.tick();
      expect(t.store.game()!.activeSeat).toBe(1);
      expect(t.runner.stepCount()).toBe(0);
      expect(t.runner.lastActionText()).toBeNull();
    });

    it('goes back to zero when the bot turn is over', async () => {
      const t = await setup();
      t.step(human(11), [endTurn()]);
      await t.start();
      expect(t.runner.stepCount()).toBe(0);
      expect(t.runner.lastActionText()).toBeNull();
    });
  });

  describe('a single request in flight', () => {
    it('starting while it runs is a no-op: in flight, while waiting, any number of times', async () => {
      const t = await setup();
      const pending = new Subject<BotTurnResponse>();
      t.api.botTurn.mockReturnValueOnce(pending);
      t.runner.start(GAME_ID);
      t.runner.start(GAME_ID);
      t.runner.start(GAME_ID);
      await t.settle();
      expect(t.api.botTurn).toHaveBeenCalledTimes(1);

      pending.next({ game: bot(11), events: [roll()], command: { type: 'EndTurn', seat: 2 } });
      pending.complete();
      await t.settle();
      expect(t.clock.pending).toBe(1);
      t.runner.start(GAME_ID);
      t.runner.start(GAME_ID);
      await t.settle();
      expect(t.api.botTurn).toHaveBeenCalledTimes(1);
      expect(t.clock.pending).toBe(1); // still exactly one loop
    });

    it('two loops never exist, however many components ask', async () => {
      const t = await setup();
      for (let i = 0; i < 4; i++) t.step(bot(11 + i), [roll()]);
      await t.start();
      t.runner.start(GAME_ID);
      await t.tick();
      t.runner.start(GAME_ID);
      await t.tick();
      expect(t.versionsSent()).toEqual([10, 11, 12]); // never two requests for the same version
      expect(t.clock.pending).toBe(1);
    });
  });

  describe('it stops cleanly', () => {
    it('disable() while waiting cancels the timer; nothing is called afterwards', async () => {
      const t = await setup();
      t.step(bot(11), [roll()]);
      await t.start();
      expect(t.clock.pending).toBe(1);
      t.runner.disable();
      expect(t.clock.pending).toBe(0);
      expect(t.runner.state()).toBe('idle');
      expect(t.api.botTurn).toHaveBeenCalledTimes(1);
      await t.settle();
      expect(t.api.botTurn).toHaveBeenCalledTimes(1);
    });

    it('disable() while a request is in flight: its answer is discarded and nothing else happens', async () => {
      const t = await setup();
      const pending = new Subject<BotTurnResponse>();
      t.api.botTurn.mockReturnValueOnce(pending);
      await t.start();
      t.runner.disable();
      pending.next({ game: bot(11), events: [roll()], command: { type: 'EndTurn', seat: 2 } });
      pending.complete();
      await t.settle();
      expect(t.store.game()!.version).toBe(10);
      expect(t.store.history()).toEqual([]);
      expect(t.clock.pending).toBe(0);
      expect(t.api.botTurn).toHaveBeenCalledTimes(1);
    });

    it('can be enabled and started again afterwards (another page instance)', async () => {
      const t = await setup();
      t.step(bot(11));
      await t.start();
      t.runner.disable();
      t.runner.enable();
      t.step(human(11));
      await t.start();
      expect(t.api.botTurn).toHaveBeenCalledTimes(2);
    });

    it('when the game on screen changes, the timer that fires does nothing for the old one', async () => {
      const t = await setup();
      t.step(bot(11), [roll()]);
      await t.start();
      t.serverHolds(bot(3, { id: 'other-game' }));
      await t.store.load('other-game');
      await t.tick();
      expect(t.api.botTurn).toHaveBeenCalledTimes(1);
      expect(t.runner.state()).toBe('idle');
    });

    it('starting for another game cancels the first loop and runs the new one', async () => {
      const t = await setup();
      t.step(bot(11), [roll()]);
      await t.start();
      t.serverHolds(bot(3, { id: 'other-game' }));
      await t.store.load('other-game');
      t.step(human(4, { id: 'other-game' }), [endTurn()]);
      await t.start('other-game');
      expect(t.api.botTurn).toHaveBeenLastCalledWith('other-game', { expectedVersion: 3 });
      expect(t.clock.pending).toBe(0); // the old timer is gone
    });

    it('if a human is on screen when the timer fires (a refetch changed the game), no bot-turn is called', async () => {
      const t = await setup();
      t.step(bot(11), [roll()]);
      await t.start();
      t.serverHolds(human(12));
      await t.store.load(GAME_ID);
      await t.tick();
      expect(t.api.botTurn).toHaveBeenCalledTimes(1);
      expect(t.runner.state()).toBe('idle');
    });

    it('the game finishes in the middle of the loop: no more calls', async () => {
      const t = await setup({ initial: duel(1, 0) });
      t.step(duel(2, 0, FINISHED), [roll(0), conquest(0), { type: 'GameWon', seat: 0, reason: 'Elimination', closedBy: 0, byScore: false }]);
      await t.start();
      expect(t.store.isFinished()).toBe(true);
      expect(t.runner.state()).toBe('idle');
      expect(t.clock.pending).toBe(0);
      expect(t.api.botTurn).toHaveBeenCalledTimes(1);
    });
  });

  describe('errors', () => {
    it('409 VERSION_CONFLICT: refetches through the store and continues from the fresh state, quietly', async () => {
      const t = await setup();
      t.fail(apiError(409, 'VERSION_CONFLICT'));
      t.serverHolds(bot(14));
      t.step(human(15), [endTurn()]);
      await t.start();
      expect(t.versionsSent()).toEqual([10, 14]);
      expect(t.store.game()!.version).toBe(15);
      expect(t.store.error()).toBeNull();
      expect(t.store.notice()).toBeNull();
      expect(t.api.getEvents).toHaveBeenCalled(); // the history catches up with what we missed
      expect(t.runner.state()).toBe('idle');
    });

    it('409 ALREADY_APPLIED: takes the game of the error as the current one and continues', async () => {
      const t = await setup();
      t.fail(apiError(409, 'ALREADY_APPLIED', { game: bot(11) }));
      t.step(human(12), [endTurn()]);
      const loads = t.api.getGame.mock.calls.length;
      await t.start();
      expect(t.versionsSent()).toEqual([10, 11]);
      expect(t.api.getGame.mock.calls.length).toBe(loads); // no refetch needed
      expect(t.store.error()).toBeNull();
    });

    it('409 ALREADY_APPLIED without the game: refetches', async () => {
      const t = await setup();
      t.fail(apiError(409, 'ALREADY_APPLIED'));
      t.serverHolds(bot(11));
      t.step(human(12));
      await t.start();
      expect(t.versionsSent()).toEqual([10, 11]);
    });

    it('422 NOT_BOT_TURN (a race): refetches, the human is next, it stops with no alert', async () => {
      const t = await setup();
      t.fail(apiError(422, 'NOT_BOT_TURN'));
      t.serverHolds(human(11));
      await t.start();
      expect(t.api.botTurn).toHaveBeenCalledTimes(1);
      expect(t.store.game()!.version).toBe(11);
      expect(t.store.error()).toBeNull();
      expect(t.runner.state()).toBe('idle');
    });

    it('422 GAME_FINISHED: refetches, shows the finished game, stops with no alert', async () => {
      const t = await setup({ initial: duel(1, 0) });
      t.fail(apiError(422, 'GAME_FINISHED'));
      t.serverHolds(duel(2, 0, FINISHED));
      await t.start();
      expect(t.store.isFinished()).toBe(true);
      expect(t.store.error()).toBeNull();
      expect(t.runner.state()).toBe('idle');
      expect(t.api.botTurn).toHaveBeenCalledTimes(1);
    });

    it('404: stops and leaves the store banner', async () => {
      const t = await setup();
      t.fail(apiError(404, 'NOT_FOUND'));
      t.api.getGame.mockReturnValue(throwError(() => apiError(404, 'NOT_FOUND')));
      await t.start();
      expect(t.store.error()?.code).toBe('NOT_FOUND');
      expect(t.runner.state()).toBe('idle');
      expect(t.api.botTurn).toHaveBeenCalledTimes(1);
      expect(t.clock.pending).toBe(0);
    });

    it('network failure: STOPS, leaves an alert, waits for "Reintentar"; starting again does not resume by itself', async () => {
      const t = await setup();
      t.fail(apiError(0, 'NETWORK_ERROR'));
      await t.start();
      expect(t.runner.state()).toBe('paused-error');
      expect(t.store.error()?.code).toBe('NETWORK_ERROR');
      expect(t.clock.pending).toBe(0);
      t.runner.start(GAME_ID);
      await t.settle();
      expect(t.api.botTurn).toHaveBeenCalledTimes(1);
    });

    it('retry() clears the alert and resumes from where it stopped', async () => {
      const t = await setup();
      t.fail(apiError(0, 'NETWORK_ERROR'));
      await t.start();
      t.step(human(11), [endTurn()]);
      t.runner.retry();
      await t.settle();
      expect(t.store.error()).toBeNull();
      expect(t.versionsSent()).toEqual([10, 10]);
      expect(t.runner.state()).toBe('idle');
      expect(t.store.game()!.version).toBe(11);
    });

    it('a 5xx pauses too', async () => {
      const t = await setup();
      t.fail(apiError(503, 'INTERNAL_ERROR'));
      await t.start();
      expect(t.runner.state()).toBe('paused-error');
    });

    it('retry() with nothing paused does nothing', async () => {
      const t = await setup();
      t.runner.retry();
      await t.settle();
      expect(t.api.botTurn).not.toHaveBeenCalled();
    });

    it('a rule violation the runner does not know (the bot played an illegal move?) pauses with the alert', async () => {
      const t = await setup();
      t.fail(apiError(422, 'WRONG_PHASE'));
      await t.start();
      expect(t.runner.state()).toBe('paused-error');
      expect(t.store.error()?.code).toBe('WRONG_PHASE');
    });

    it('a 400 pauses with the alert', async () => {
      const t = await setup();
      t.fail(apiError(400, 'VALIDATION'));
      await t.start();
      expect(t.runner.state()).toBe('paused-error');
    });

    it('the refetch after a 409 fails (network): pauses, the store already shows why', async () => {
      const t = await setup();
      t.fail(apiError(409, 'VERSION_CONFLICT'));
      t.api.getGame.mockReturnValue(throwError(() => apiError(0, 'NETWORK_ERROR')));
      await t.start();
      expect(t.runner.state()).toBe('paused-error');
      expect(t.store.error()?.code).toBe('NETWORK_ERROR');
    });

    it('at most 3 recoveries in a row: the 4th failure surfaces the alert and pauses', async () => {
      const t = await setup();
      for (let i = 0; i < 4; i++) t.fail(apiError(409, 'VERSION_CONFLICT'));
      await t.start();
      expect(t.api.botTurn).toHaveBeenCalledTimes(4);
      expect(t.runner.state()).toBe('paused-error');
      expect(t.store.error()?.code).toBe('VERSION_CONFLICT');
    });

    it('a step that works resets the count of recoveries', async () => {
      const t = await setup();
      t.fail(apiError(409, 'VERSION_CONFLICT'));
      t.fail(apiError(409, 'VERSION_CONFLICT'));
      t.step(bot(11), [roll()]);
      await t.start();
      t.fail(apiError(409, 'VERSION_CONFLICT'));
      t.fail(apiError(409, 'VERSION_CONFLICT'));
      t.fail(apiError(409, 'VERSION_CONFLICT'));
      t.step(human(12), [endTurn()]);
      t.serverHolds(bot(11));
      await t.tick();
      expect(t.runner.state()).toBe('idle');
      expect(t.store.error()).toBeNull();
      expect(t.store.game()!.version).toBe(12);
    });
  });

  describe('announcements for a screen reader: throttled', () => {
    it('one when the bot starts its turn, none per action', async () => {
      const t = await setup();
      for (let i = 0; i < 4; i++) t.step(bot(11 + i), [roll(), reinforce()]);
      await t.start();
      expect(t.runner.announcement()).toEqual({ seq: 1, text: 'Turno de Cora (bot)' });
      await t.tick();
      await t.tick();
      await t.tick();
      expect(t.api.botTurn).toHaveBeenCalledTimes(4);
      expect(t.runner.announcement()!.seq).toBe(1);
    });

    it('a conquest is announced once, together with the turn change it causes', async () => {
      const t = await setup({ initial: duel(1, 0) });
      t.step(duel(2, 0), [roll(0)]);
      t.step(duel(3, 1), [roll(0), conquest(0), endTurn(0)]);
      await t.start();
      await t.tick();
      expect(t.runner.announcement()).toEqual({ seq: 2, text: 'Ana conquistó Alaska a Bruno. Turno de Bruno (bot)' });
    });

    it('the seat changing between bots is announced; the same seat acting again is not', async () => {
      const t = await setup({ initial: duel(1, 0) });
      t.step(duel(2, 1), [endTurn(0)]);
      t.step(duel(3, 1), [roll(1)]);
      t.step(duel(4, 0), [endTurn(1)]);
      await t.start(); // Ana's turn announced, then her step hands the turn to Bruno
      expect(t.runner.announcement()).toEqual({ seq: 2, text: 'Turno de Bruno (bot)' });
      await t.tick(); // Bruno acts again: nothing new
      expect(t.runner.announcement()).toEqual({ seq: 2, text: 'Turno de Bruno (bot)' });
      await t.tick(); // the turn goes back to Ana
      expect(t.runner.announcement()).toEqual({ seq: 3, text: 'Turno de Ana (bot)' });
    });

    it('a win is announced', async () => {
      const t = await setup({ initial: duel(1, 0) });
      t.step(duel(2, 0, FINISHED), [roll(0), conquest(0), { type: 'GameWon', seat: 0, reason: 'Elimination', closedBy: 0, byScore: false }]);
      await t.start();
      expect(t.runner.announcement()!.text).toBe('Ana conquistó Alaska a Bruno. Ana ganó la partida por eliminación de todos los demás.');
    });

    it('a new bot turn after the human played is announced again', async () => {
      const t = await setup();
      t.step(human(11), [endTurn()]);
      await t.start();
      const first = t.runner.announcement()!.seq;
      t.serverHolds(bot(20, { round: 4 }));
      await t.store.load(GAME_ID);
      t.step(human(21));
      await t.start();
      expect(t.runner.announcement()!.seq).toBe(first + 1);
    });
  });

  describe('the speed setting', () => {
    it('is normal by default and changes with setSpeed', async () => {
      const t = await setup();
      expect(t.runner.speed()).toBe('normal');
      t.runner.setSpeed('rapida');
      expect(t.runner.speed()).toBe('rapida');
    });

    it('is remembered: written to storage and read back by the next runner', async () => {
      const storage = new MemoryStorage();
      const first = await setup({ storage });
      first.runner.setSpeed('rapida');
      expect(storage.data.get(BOT_SPEED_KEY)).toBe('rapida');
      TestBed.resetTestingModule();
      const second = await setup({ storage });
      expect(second.runner.speed()).toBe('rapida');
    });

    it('an unknown saved value is ignored', async () => {
      const storage = new MemoryStorage();
      storage.setItem(BOT_SPEED_KEY, 'turbo');
      const t = await setup({ storage });
      expect(t.runner.speed()).toBe('normal');
    });

    it('works with a storage that throws on EVERY access, and with none', async () => {
      const blocked = await setup({ storage: throwingStorage });
      expect(blocked.runner.speed()).toBe('normal');
      expect(() => blocked.runner.setSpeed('rapida')).not.toThrow();
      expect(blocked.runner.speed()).toBe('rapida');
      TestBed.resetTestingModule();
      const none = await setup({ storage: null });
      none.runner.setSpeed('rapida');
      expect(none.runner.speed()).toBe('rapida');
    });
  });
});

/** Starts the runner and returns before any promise runs (what the page does inside an effect). */
function runnerStartSync(t: { runner: BotRunner }): void {
  t.runner.start(GAME_ID);
}
