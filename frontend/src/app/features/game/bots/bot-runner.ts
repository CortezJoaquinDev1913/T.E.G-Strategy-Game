import { inject, Injectable, signal } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { ApiError, toApiError } from '../../../core/api/api-error';
import type { BotTurnResponse, GameView } from '../../../core/api/api-types';
import { GamesApiService } from '../../../core/api/games-api.service';
import { GameStore } from '../../../core/state/game.store';
import { makeEventContext } from '../turn/event-text';
import { announcementsOf, describeStep, turnAnnouncement } from './bot-announce';
import { BOT_CLOCK, BOT_PACING, BOT_SPEED_KEY, BOT_SPEED_STORAGE, BotSpeed, MAX_AUTO_RECOVERIES, parseSpeed } from './bot-pacing';

export type BotRunnerState = 'idle' | 'running' | 'paused-error';

/** What a screen reader hears. `seq` counts the announcements, so that the same words twice still read as a new one. */
export interface BotAnnouncement {
  readonly seq: number;
  readonly text: string;
}

/** What to do after a failed bot-turn call. */
type Recovery = 'continue' | 'stop' | 'paused';

/** The errors that only say "somebody got there first": the answer is to look at the game again. */
const RACES: ReadonlySet<string> = new Set(['VERSION_CONFLICT', 'ALREADY_APPLIED', 'NOT_BOT_TURN', 'GAME_FINISHED']);

/**
 * Plays the turns of the bots, one STEP at a time (the server applies one bot action per call), while the game on screen is not
 * finished and the active participant is a bot:
 *
 *   bot-turn {expectedVersion} -> store.applyGame -> pause -> look again -> ...
 *
 * Rules:
 *  - ONE loop at most. Starting while it runs is a no-op, so any number of components may ask.
 *  - Before EVERY call the state of the store is read again: a human turn, a finished game or another game ends the loop. A call is
 *    never made on a human turn.
 *  - It runs only while enabled (the game page is alive). `disable()` cancels the timer and the loop; an answer that arrives later
 *    is thrown away (the next load asks the server again).
 *  - Pauses: `BOT_PACING` (500 ms between the actions of a bot, 1200 ms when the turn passes to another bot; "rapida" 100 / 300).
 *    When a human is next it stops AT ONCE: the page shows the handoff.
 *  - A reload in the middle of a bot turn needs nothing special: the page starts the runner for the game it just loaded and the
 *    server continues from its last commit.
 *  - Errors: see `recover`.
 */
@Injectable({ providedIn: 'root' })
export class BotRunner {
  private readonly store = inject(GameStore);
  private readonly api = inject(GamesApiService);
  private readonly clock = inject(BOT_CLOCK);
  private readonly pacing = inject(BOT_PACING);
  private readonly storage = inject(BOT_SPEED_STORAGE);

  private readonly stateSignal = signal<BotRunnerState>('idle');
  private readonly stepCountSignal = signal(0);
  private readonly lastActionSignal = signal<string | null>(null);
  private readonly speedSignal = signal<BotSpeed>(this.readSpeed());
  private readonly announcementSignal = signal<BotAnnouncement | null>(null);

  readonly state = this.stateSignal.asReadonly();
  /** Actions made so far in the CURRENT bot turn (it starts from what the server already counted). */
  readonly stepCount = this.stepCountSignal.asReadonly();
  /** What the last action was, in Spanish; null until the current turn has one. */
  readonly lastActionText = this.lastActionSignal.asReadonly();
  readonly speed = this.speedSignal.asReadonly();
  /** For an `aria-live` region: set only when the seat changes, a country changes hands, somebody falls or the game ends. */
  readonly announcement = this.announcementSignal.asReadonly();

  private enabled = false;
  /** Bumped by everything that must stop the running loop: the loop that finds its own number outdated leaves without a trace. */
  private generation = 0;
  /** The game of the loop that exists (also while it is paused by an error); null when there is none. */
  private loopId: string | null = null;
  private cancelWait: (() => void) | null = null;
  private recoveries = 0;
  private turnKey: string | null = null;
  private announcedSeat: number | null = null;
  private announcementSeq = 0;

  /** The page is alive: the runner may run. */
  enable(): void {
    this.enabled = true;
    this.announcementSignal.set(null); // what was announced for another page is not news here
  }

  /** The page is gone: nothing runs and nothing is waited for. */
  disable(): void {
    this.enabled = false;
    this.cancel();
  }

  /** Plays the bot turns of this game. A no-op when it already runs for it (or waits for "Reintentar"), and when it is not a bot's turn. */
  start(gameId: string): void {
    if (!this.enabled) return;
    if (this.loopId === gameId) return;
    if (this.loopId !== null) this.cancel(); // another game: the old loop must not outlive it
    const game = this.store.game();
    if (!game || game.id !== gameId || !this.store.isBotTurn()) return;
    void this.run(gameId, this.begin(gameId));
  }

  /** Stops whatever it is doing (a route change, a game that is gone). */
  stop(): void {
    this.cancel();
  }

  /** After an error that paused it: the alert goes away and the loop continues from the state it has. */
  retry(): void {
    const id = this.loopId;
    if (this.stateSignal() !== 'paused-error' || id === null || !this.enabled) return;
    this.store.dismissError();
    this.recoveries = 0;
    void this.run(id, this.begin(id));
  }

  setSpeed(speed: BotSpeed): void {
    this.speedSignal.set(speed);
    try {
      this.storage?.setItem(BOT_SPEED_KEY, speed);
    } catch {
      /* storage unavailable: the speed holds for this session */
    }
  }

  // ---- the loop -----------------------------------------------------------------------------------------------------------------

  private begin(id: string): number {
    this.loopId = id;
    this.stateSignal.set('running');
    return ++this.generation;
  }

  private live(generation: number): boolean {
    return this.enabled && generation === this.generation;
  }

  private async run(id: string, generation: number): Promise<void> {
    this.recoveries = 0;
    while (this.live(generation)) {
      const game = this.playable(id);
      if (!game) break; // a human turn, a finished game or another game: never a call
      const turnNote = this.enterTurn(game);
      if (turnNote) this.say(turnNote);

      let answer: BotTurnResponse;
      try {
        answer = await firstValueFrom(this.api.botTurn(id, { expectedVersion: game.version }));
      } catch (e) {
        if (!this.live(generation)) return;
        const next = await this.recover(toApiError(e), id);
        if (!this.live(generation)) return;
        if (next === 'continue') continue;
        if (next === 'paused') {
          this.stateSignal.set('paused-error');
          return;
        }
        break;
      }
      if (!this.live(generation)) return; // the page left while it was on its way: the answer belongs to nobody

      this.recoveries = 0;
      this.apply(answer);
      const after = this.playable(id);
      if (!after) break; // the bot's turn is over and a human is next (or the game ended): no pause

      const turnChanged = after.activeSeat !== game.activeSeat;
      const pause = this.pacing[this.speedSignal()];
      if (!(await this.sleep(turnChanged ? pause.banner : pause.action))) return;
    }
    if (this.live(generation)) this.cancel();
  }

  /** The game of the store when a bot may act on it now; otherwise null. */
  private playable(id: string): GameView | null {
    const game = this.store.game();
    return game && game.id === id && this.store.isBotTurn() ? game : null;
  }

  /** Resolves true when the pause elapsed, false when it was cancelled. */
  private sleep(ms: number): Promise<boolean> {
    return new Promise<boolean>((resolve) => {
      const cancel = this.clock.after(ms, () => {
        this.cancelWait = null;
        resolve(true);
      });
      this.cancelWait = () => {
        cancel();
        this.cancelWait = null;
        resolve(false);
      };
    });
  }

  private cancel(): void {
    this.generation++;
    this.cancelWait?.();
    this.loopId = null;
    this.stateSignal.set('idle');
    this.stepCountSignal.set(0);
    this.lastActionSignal.set(null);
    this.turnKey = null;
    this.announcedSeat = null;
  }

  // ---- one step -----------------------------------------------------------------------------------------------------------------

  /** The answer goes through the store (board, history, dice), then what the player is told is worked out. */
  private apply(answer: BotTurnResponse): void {
    this.store.applyGame(answer.game, answer.events);
    const ctx = makeEventContext(answer.game, this.store.map());

    this.stepCountSignal.update((n) => n + 1);
    this.lastActionSignal.set(describeStep(answer.events, ctx));

    const notes = announcementsOf(answer.events, ctx);
    const next = this.enterTurn(answer.game);
    if (next) notes.push(next);
    if (notes.length > 0) this.say(notes.join(' '));
  }

  /**
   * A different turn (another seat, round or placement round) starts counting again, and the new bot is announced if the SEAT is
   * another one. Returns what to announce, or null.
   */
  private enterTurn(game: GameView): string | null {
    if (this.store.isFinished()) return null;
    const key = `${game.id}|${game.activeSeat}|${game.round}|${game.placementRound}`;
    if (key !== this.turnKey) {
      this.turnKey = key;
      this.stepCountSignal.set(game.turn.botActions); // what the server already counted (a reload in the middle of the turn)
      this.lastActionSignal.set(null);
    }
    if (game.activeSeat === this.announcedSeat) return null;
    this.announcedSeat = game.activeSeat;
    const active = game.participants.find((p) => p.seat === game.activeSeat);
    return active?.kind === 'Bot' ? turnAnnouncement(active.name) : null;
  }

  private say(text: string): void {
    this.announcementSignal.set({ seq: ++this.announcementSeq, text });
  }

  // ---- errors -------------------------------------------------------------------------------------------------------------------

  /**
   * What to do after a bot-turn call failed:
   *  - 409 VERSION_CONFLICT / 409 ALREADY_APPLIED / 422 NOT_BOT_TURN / 422 GAME_FINISHED: somebody got there first. Quietly take
   *    the state of the server (the game of the error for ALREADY_APPLIED) and look again; after MAX_AUTO_RECOVERIES in a row the
   *    alert is shown and the loop pauses.
   *  - 404: the game is gone. The store's refetch leaves its banner and forgets the saved id; the loop stops.
   *  - network (status 0), 5xx and anything unknown: the alert is shown and the loop PAUSES until "Reintentar" (bot steps are
   *    idempotent on the server, so repeating is safe).
   */
  private async recover(error: ApiError, id: string): Promise<Recovery> {
    if (error.status === 0 || error.status >= 500) return this.pause(error);
    if (!RACES.has(error.code) && error.status !== 404) return this.pause(error);
    if (this.recoveries >= MAX_AUTO_RECOVERIES) return this.pause(error);

    this.recoveries++;
    if (error.code === 'ALREADY_APPLIED' && error.game) {
      this.store.applyGame(error.game);
    } else if (!(await this.store.load(id))) {
      const failure = this.store.error();
      return failure && (failure.status === 0 || failure.status >= 500) ? 'paused' : 'stop';
    }
    void this.store.loadHistory(); // the events of the steps we never saw
    return 'continue';
  }

  private pause(error: ApiError): Recovery {
    this.store.reportError(error);
    return 'paused';
  }

  private readSpeed(): BotSpeed {
    try {
      return parseSpeed(this.storage?.getItem(BOT_SPEED_KEY));
    } catch {
      return 'normal';
    }
  }
}
