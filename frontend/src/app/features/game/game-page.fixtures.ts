// Test support only (excluded from the app compilation, like every *.fixtures.ts): a game page over a FAKE server and a FAKE bot clock,
// for the bot and finished-game specs. The server is shared by the pages of a test, so a "reload" meets the state the server holds.
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { Observable, Subject, of, throwError } from 'rxjs';
import type { ApiError } from '../../core/api/api-error';
import type { ApiEvent, GameView, HistoryEntry, LegalMovesView } from '../../core/api/api-types';
import { GAME_ID, MAP, makeGame, makeLegalMoves, participant } from '../../core/api/game.fixtures';
import { GamesApiService } from '../../core/api/games-api.service';
import { GAME_SESSION_STORAGE, SessionStorageLike } from '../../core/state/game-session';
import { GameStore } from '../../core/state/game.store';
import { BOT_CLOCK, BOT_SPEED_STORAGE, BotClock, SpeedStorage } from './bots/bot-pacing';
import { GamePage } from './game.page';

export class FakeClock implements BotClock {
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
  fire(): void {
    const timer = this.timers.shift();
    if (!timer) throw new Error('no pending timer');
    timer.fn();
  }
}

export class MemoryStorage implements SessionStorageLike, SpeedStorage {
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

export const apiError = (status: number, code: string, over: Partial<ApiError> = {}): ApiError => ({ status, code, kind: 'K', message: 'English detail', ...over });

type Step = { readonly game: GameView; readonly events: readonly ApiEvent[] } | { readonly error: ApiError; readonly thenHolds?: GameView };

/** What the backend holds: the game, the events log and the answers the next bot-turn calls will give, in order. */
export class FakeServer {
  game: GameView;
  readonly log: HistoryEntry[] = [];
  readonly queue: Step[] = [];
  constructor(game: GameView) {
    this.game = game;
  }
  /** The next bot-turn call applies this step. */
  step(game: GameView, events: ApiEvent[] = []): this {
    this.queue.push({ game, events });
    return this;
  }
  /** The next bot-turn call fails (and the server then holds `thenHolds`, if given). */
  fail(error: ApiError, thenHolds?: GameView): this {
    this.queue.push({ error, thenHolds });
    return this;
  }
  /** The game and its events become the state of the server. */
  apply(game: GameView, events: readonly ApiEvent[]): void {
    this.game = game;
    for (const event of events) this.log.push({ seq: this.log.length + 1, version: game.version, commandId: `c${this.log.length + 1}`, actorSeat: game.activeSeat, event });
  }
}

// ---- fixtures ------------------------------------------------------------------------------------------------------------------

/** Cora (seat 2, bot) is active in the 3-participant fixture (Ana and Bruno are humans). */
export const withBot = (version: number, over: Partial<GameView> = {}): GameView => makeGame({ version, activeSeat: 2, activePrivate: null, ...over });
export const withAna = (version: number, over: Partial<GameView> = {}): GameView => makeGame({ version, activeSeat: 0, ...over });
export const withBruno = (version: number, over: Partial<GameView> = {}): GameView =>
  makeGame({
    version,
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

/** One human (Ana, seat 0) and one bot (Cora, seat 1). */
export const anaVsCora = (version: number, activeSeat: 0 | 1, over: Partial<GameView> = {}): GameView =>
  makeGame({
    version,
    activeSeat,
    participants: [participant(0), participant(2, { seat: 1 })],
    territories: [
      { id: 'argentina', owner: 0, armies: 4 },
      { id: 'brasil', owner: 0, armies: 3 },
      { id: 'alaska', owner: 1, armies: 5 },
      { id: 'egipto', owner: 1, armies: 6 },
    ],
    ranking: [0, 1],
    activePrivate: activeSeat === 0 ? makeGame().activePrivate : null,
    ...over,
  });

/** Two bots only (the form forbids it; the engine and the runner do not): Ana (seat 0) and Bruno (seat 1). */
export const botsOnly = (version: number, activeSeat: 0 | 1, over: Partial<GameView> = {}): GameView =>
  makeGame({
    version,
    activeSeat,
    participants: [participant(0, { kind: 'Bot' }), participant(1, { kind: 'Bot' })],
    territories: [
      { id: 'argentina', owner: 0, armies: 4 },
      { id: 'brasil', owner: 0, armies: 3 },
      { id: 'alaska', owner: 1, armies: 5 },
      { id: 'japon', owner: 1, armies: 2 },
    ],
    ranking: [0, 1],
    activePrivate: null,
    ...over,
  });

export const FINISHED_BY_BRUNO: Partial<GameView> = { status: 'Finished', phase: 'Finished', winner: 1, winReason: 'Elimination', activePrivate: null };

export const ev = {
  roll: (seat: number): ApiEvent => ({ type: 'AttackResolved', seat, from: 'egipto', to: 'alaska', attackerDice: [6, 4], defenderDice: [3], attackerLosses: 0, defenderLosses: 1 }),
  conquest: (seat: number, previousOwner = 1): ApiEvent => ({ type: 'TerritoryConquered', seat, from: 'egipto', to: 'alaska', previousOwner }),
  reinforce: (seat: number): ApiEvent => ({ type: 'ReinforcementsPlaced', seat, placements: [{ territoryId: 'egipto', armies: 2 }] }),
  endTurn: (seat: number): ApiEvent => ({ type: 'TurnEnded', seat }),
  won: (seat: number): ApiEvent => ({ type: 'GameWon', seat, reason: 'Elimination', closedBy: seat, byScore: false }),
};

// ---- the page --------------------------------------------------------------------------------------------------------------------

export interface HarnessOptions {
  /** The server the page talks to (shared between pages for a reload); by default one holding `game`. */
  server?: FakeServer;
  game?: GameView;
  legal?: LegalMovesView;
  storage?: MemoryStorage;
  speedStorage?: SpeedStorage | null;
  clock?: FakeClock;
  /** The FIRST events request waits for this subject (an answer that is slow, to overlap with the runner). */
  holdFirstHistory?: Subject<HistoryEntry[]>;
}

export async function openGamePage(options: HarnessOptions = {}) {
  const server = options.server ?? new FakeServer(options.game ?? withAna(7));
  const clock = options.clock ?? new FakeClock();
  const storage = options.storage ?? new MemoryStorage();
  let heldHistory = options.holdFirstHistory;

  const api = {
    createGame: vi.fn<GamesApiService['createGame']>(),
    getGame: vi.fn<GamesApiService['getGame']>((): Observable<GameView> => of(server.game)),
    submitAction: vi.fn<GamesApiService['submitAction']>(),
    getMap: vi.fn<GamesApiService['getMap']>(() => of(MAP)),
    getLegalMoves: vi.fn<GamesApiService['getLegalMoves']>(() => of(options.legal ?? makeLegalMoves())),
    getEvents: vi.fn<GamesApiService['getEvents']>((): Observable<HistoryEntry[]> => {
      if (heldHistory) {
        const held = heldHistory;
        heldHistory = undefined;
        return held;
      }
      return of([...server.log]);
    }),
    botTurn: vi.fn<GamesApiService['botTurn']>(() => {
      const next = server.queue.shift();
      if (!next) return throwError(() => apiError(0, 'UNSCRIPTED', { message: 'the test did not script this bot-turn call' }));
      if ('error' in next) {
        if (next.thenHolds) server.game = next.thenHolds;
        return throwError(() => next.error);
      }
      server.apply(next.game, next.events);
      return of({ game: next.game, events: next.events, command: { type: 'EndTurn' as const, seat: 0 } });
    }),
  };
  TestBed.configureTestingModule({
    imports: [GamePage],
    providers: [
      provideRouter([]),
      { provide: GamesApiService, useValue: api },
      { provide: GAME_SESSION_STORAGE, useValue: storage },
      { provide: BOT_CLOCK, useValue: clock },
      { provide: BOT_SPEED_STORAGE, useValue: options.speedStorage === undefined ? null : options.speedStorage },
    ],
  });
  const store = TestBed.inject(GameStore);
  const fixture: ComponentFixture<GamePage> = TestBed.createComponent(GamePage);
  fixture.componentRef.setInput('id', GAME_ID);
  fixture.detectChanges();
  const el = fixture.nativeElement as HTMLElement;

  /** Effects, the fake API (synchronous observables) and the runner's promise chains: settle until all of it ran. */
  const settle = async () => {
    for (let i = 0; i < 3; i++) {
      await fixture.whenStable();
      await new Promise<void>((resolve) => setTimeout(resolve, 0));
      fixture.detectChanges();
    }
  };
  await settle();

  const q = <T extends Element = HTMLElement>(selector: string) => el.querySelector<T>(selector);
  const qa = <T extends Element = HTMLElement>(selector: string) => [...el.querySelectorAll<T>(selector)];
  const startButton = () => qa<HTMLButtonElement>('button').find((b) => b.textContent?.trim() === 'Empezar turno');
  const start = async () => {
    startButton()!.click();
    await settle();
  };
  const press = async (text: string, scope: Element | null = el) => {
    const button = [...(scope?.querySelectorAll<HTMLButtonElement>('button') ?? [])].find((b) => b.textContent?.trim() === text);
    if (!button) throw new Error(`no button "${text}"`);
    button.click();
    await settle();
  };
  const tick = async () => {
    clock.fire();
    await settle();
  };
  /** An action of the human is accepted by the server: this is the game after it. */
  const accept = (game: GameView, events: ApiEvent[] = []) => {
    server.apply(game, events);
    api.submitAction.mockReturnValueOnce(of({ game, events }));
  };
  const botBanner = () => q('[data-testid="bot-banner"]');
  const live = () => q('[data-testid="bot-live"]');
  const overlay = () => q('app-handoff-overlay');
  const historyTexts = () => qa('app-history-panel li').map((li) => li.textContent!.trim());
  const territory = (id: string) => q<SVGPathElement>(`app-board #territories path[data-id="${id}"]`)!;
  const alerts = () => qa('[role="alert"]').map((a) => a.textContent ?? '');
  const versionsSent = () => api.botTurn.mock.calls.map((c) => c[1]?.expectedVersion);

  return { api, server, store, fixture, el, clock, storage, settle, q, qa, start, startButton, press, tick, accept, botBanner, live, overlay, historyTexts, territory, alerts, versionsSent };
}

export type GamePageHarness = Awaited<ReturnType<typeof openGamePage>>;
