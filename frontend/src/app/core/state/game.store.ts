import { computed, inject, Injectable, signal } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { ApiError, apiErrorMessage, toApiError } from '../api/api-error';
import type { ApiCommand, ApiEvent, AttackResolvedEvent, CreateGameRequest, GameView, LegalMovesView, MapView, ParticipantView } from '../api/api-types';
import { GamesApiService } from '../api/games-api.service';
import { COMMAND_ID_FACTORY, CURRENT_GAME_KEY, GAME_SESSION_STORAGE } from './game-session';

export type StoreStatus = 'idle' | 'loading' | 'ready' | 'error';

/** An action whose outcome is unknown (the answer never arrived): repeating it must reuse its commandId. */
interface Unconfirmed {
  readonly key: string;
  readonly commandId: string;
  readonly command: ApiCommand;
}

/** One line of the history: an event of the game as the whole table may read it (public data only). */
export interface HistoryItem {
  readonly id: string;
  readonly event: ApiEvent;
}

/** The last dice roll made by anybody, with everything that the same answer said (a conquest, an elimination...). */
export interface AttackOutcome {
  readonly gameId: string;
  readonly seat: number;
  readonly round: number;
  readonly event: AttackResolvedEvent;
  readonly events: readonly ApiEvent[];
}

/** A human who has just been eliminated, and who did it: what the "has perdido" modal says (public data only). */
export interface PendingLoss {
  readonly seat: number;
  readonly name: string;
  readonly color: ParticipantView['color'];
  readonly byName: string;
  readonly byColor: ParticipantView['color'];
}

/** The history keeps the most recent events only. */
const HISTORY_LIMIT = 200;
/** A history fetch that keeps racing with new events is repeated at most this many times. */
const HISTORY_ATTEMPTS = 3;

/**
 * The state of the ONE game this browser is playing, in Signals. Rules:
 *  - `status` is 'error' only when there is NO game to show (a failed load/create); a failure while a game is on screen
 *    (422, network...) keeps that game and is exposed in `error` (a banner), `status` stays 'ready'.
 *  - 409 VERSION_CONFLICT refetches and sets a non-blocking `notice` (no `error`).
 *  - The id of the current game (and nothing else) is kept in localStorage; storage may be unavailable: every access is guarded.
 */
@Injectable({ providedIn: 'root' })
export class GameStore {
  private readonly api = inject(GamesApiService);
  private readonly storage = inject(GAME_SESSION_STORAGE);
  private readonly newCommandId = inject(COMMAND_ID_FACTORY);

  private readonly gameSignal = signal<GameView | null>(null);
  private readonly statusSignal = signal<StoreStatus>('idle');
  private readonly errorSignal = signal<ApiError | null>(null);
  private readonly noticeSignal = signal<string | null>(null);
  private readonly mapSignal = signal<MapView | null>(null);
  private readonly submittingSignal = signal(false);
  private readonly resumableSignal = signal<string | null>(null);
  private readonly resumingSignal = signal(false);

  private readonly legalSignal = signal<{ readonly id: string; readonly version: number; readonly moves: LegalMovesView } | null>(null);
  private readonly legalLoadingSignal = signal(false);
  private readonly historySignal = signal<readonly HistoryItem[]>([]);
  private readonly attackSignal = signal<AttackOutcome | null>(null);
  private readonly canRetrySignal = signal(false);
  private readonly lossesSignal = signal<readonly PendingLoss[]>([]);

  private loadToken = 0;
  private legalToken = 0;
  /** The error a failed legal-moves request put on the banner (a later success removes exactly that one). */
  private legalError: ApiError | null = null;
  /** Counts every change of the history made by events arriving or by dropping the game: a fetch that raced with one is repeated. */
  private historyChanges = 0;
  private localEventSeq = 0;
  private unconfirmed: Unconfirmed | null = null;

  readonly game = this.gameSignal.asReadonly();
  readonly status = this.statusSignal.asReadonly();
  /** A banner: the last failure. Never hides the last good game. */
  readonly error = this.errorSignal.asReadonly();
  /** A non-blocking message (e.g. the game had moved on and was refreshed). */
  readonly notice = this.noticeSignal.asReadonly();
  readonly map = this.mapSignal.asReadonly();
  readonly submitting = this.submittingSignal.asReadonly();
  /** The id "Continuar" may offer: saved, existing and not finished. */
  readonly resumableId = this.resumableSignal.asReadonly();
  readonly resuming = this.resumingSignal.asReadonly();
  /** What the active human may do now (see LegalMovesView). Only ever the moves of the version on screen: stale ones read as null. */
  readonly legalMoves = computed(() => {
    const legal = this.legalSignal();
    const game = this.gameSignal();
    return legal && game && legal.id === game.id && legal.version === game.version ? legal.moves : null;
  });
  readonly legalMovesLoading = this.legalLoadingSignal.asReadonly();
  /** The most recent events of the game, oldest first. */
  readonly history = this.historySignal.asReadonly();
  readonly lastAttack = this.attackSignal.asReadonly();
  /** True while an action whose outcome is unknown can be repeated with `retry()`. */
  readonly canRetry = this.canRetrySignal.asReadonly();
  /**
   * The humans that fell while this game was on screen and have not been told yet ("<Nombre>, has perdido"), oldest first. They
   * come ONLY from live events (an answer to an action or to a bot step): a load, a reload or the history never fill it.
   */
  readonly pendingLosses = this.lossesSignal.asReadonly();

  readonly activeParticipant = computed(() => {
    const game = this.gameSignal();
    return game?.participants.find((p) => p.seat === game.activeSeat) ?? null;
  });
  readonly isFinished = computed(() => {
    const game = this.gameSignal();
    return game !== null && (game.status === 'Finished' || game.phase === 'Finished');
  });
  readonly isHumanTurn = computed(() => !this.isFinished() && this.activeParticipant()?.kind === 'Human');
  readonly isBotTurn = computed(() => !this.isFinished() && this.activeParticipant()?.kind === 'Bot');

  // ---- actions ------------------------------------------------------------------------------------------------------------------

  /** Creates a game. Resolves with the view, or null (see `error`). */
  async create(request: CreateGameRequest): Promise<GameView | null> {
    this.errorSignal.set(null);
    this.noticeSignal.set(null);
    this.statusSignal.set('loading');
    try {
      const game = await firstValueFrom(this.api.createGame(request));
      this.dropGameData();
      this.accept(game);
      void this.loadMap();
      return game;
    } catch (e) {
      this.errorSignal.set(toApiError(e));
      this.statusSignal.set(this.gameSignal() ? 'ready' : 'error');
      return null;
    }
  }

  /** Loads a game by id. Another game's data is dropped at once; the SAME game stays on screen while it refreshes. */
  async load(id: string): Promise<boolean> {
    const token = ++this.loadToken;
    if (this.gameSignal()?.id !== id) {
      this.gameSignal.set(null);
      this.dropGameData();
    }
    this.errorSignal.set(null);
    this.noticeSignal.set(null);
    if (!this.gameSignal()) this.statusSignal.set('loading');
    try {
      const game = await firstValueFrom(this.api.getGame(id));
      if (token !== this.loadToken) return false;
      this.accept(game);
      void this.loadMap();
      return true;
    } catch (e) {
      if (token !== this.loadToken) return false;
      const error = toApiError(e);
      if (error.status === 404) this.forget(id);
      this.errorSignal.set(error);
      this.statusSignal.set(this.gameSignal() ? 'ready' : 'error');
      return false;
    }
  }

  /** On startup: loads the saved game. Resolves with the id to offer, or null (nothing saved, gone, or finished). */
  async resume(): Promise<string | null> {
    const id = this.readSaved();
    if (!id) {
      this.resumableSignal.set(null);
      return null;
    }
    this.resumingSignal.set(true);
    try {
      const loaded = await this.load(id);
      if (loaded) return this.resumableSignal();
      // A failed load: the game is gone (404, already forgotten) or we just could not reach the server (keep offering it).
      if (this.errorSignal()?.status === 404) {
        this.resumableSignal.set(null);
        return null;
      }
      this.resumableSignal.set(id);
      return id;
    } finally {
      this.resumingSignal.set(false);
    }
  }

  /** Makes one action on the current game. Resolves true when the action is part of the game (200 or already applied). */
  async submit(command: ApiCommand): Promise<boolean> {
    const game = this.gameSignal();
    if (!game || this.submittingSignal()) return false;

    const expectedVersion = game.version;
    const key = JSON.stringify([game.id, expectedVersion, command]);
    const commandId = this.unconfirmed?.key === key ? this.unconfirmed.commandId : this.newCommandId();

    this.submittingSignal.set(true);
    this.errorSignal.set(null);
    this.noticeSignal.set(null);
    try {
      const response = await firstValueFrom(this.api.submitAction(game.id, { expectedVersion, commandId, command }));
      this.setUnconfirmed(null);
      this.accept(response.game);
      this.record(response.game, response.events);
      return true;
    } catch (e) {
      return await this.failed(toApiError(e), game.id, { key, commandId, command });
    } finally {
      this.submittingSignal.set(false);
    }
  }

  /** Repeats the action whose outcome is unknown (same commandId: if it had been applied, the server says so). */
  async retry(): Promise<boolean> {
    return this.unconfirmed ? this.submit(this.unconfirmed.command) : false;
  }

  dismissError(): void {
    this.errorSignal.set(null);
  }

  dismissNotice(): void {
    this.noticeSignal.set(null);
  }

  /** The player read the "has perdido" on screen: the next one (if any) comes up. */
  acknowledgeLoss(): void {
    this.lossesSignal.update((losses) => losses.slice(1));
  }

  /** Puts a failure of somebody else (the bot runner) on the banner. The game on screen stays. */
  reportError(error: ApiError): void {
    this.errorSignal.set(error);
  }

  /** Takes a game (and the events that led to it) that did not come from `submit`: e.g. the step of a bot. */
  applyGame(game: GameView, events: readonly ApiEvent[] = []): void {
    this.accept(game);
    this.record(game, events);
  }

  /**
   * Asks what the active human may do. Only for a human who is playing (never for a bot or a finished game) and, unless forced,
   * only once per version of the game. The page calls it after the handoff: these moves list the player's own cards.
   */
  async loadLegalMoves(options: { readonly force?: boolean } = {}): Promise<boolean> {
    const game = this.gameSignal();
    if (!game || !this.isHumanTurn()) return false;
    if (!options.force && this.legalMoves() !== null) return true;

    const token = ++this.legalToken;
    this.legalLoadingSignal.set(true);
    try {
      const moves = await firstValueFrom(this.api.getLegalMoves(game.id));
      if (token !== this.legalToken) return false;
      this.legalSignal.set({ id: game.id, version: game.version, moves });
      if (this.legalError !== null && this.errorSignal() === this.legalError) this.errorSignal.set(null);
      this.legalError = null;
      return true;
    } catch (e) {
      if (token !== this.legalToken) return false;
      const error = toApiError(e);
      this.legalError = error;
      this.errorSignal.set(error);
      return false;
    } finally {
      if (token === this.legalToken) this.legalLoadingSignal.set(false);
    }
  }

  /** Forgets the legal moves and ignores any answer still on its way. */
  clearLegalMoves(): void {
    this.legalToken++;
    this.legalSignal.set(null);
    this.legalLoadingSignal.set(false);
  }

  /**
   * Loads the events of the game from the server (after a reload). Not essential: a failure is silent and keeps what is shown.
   * Events that arrive while it is on its way would be lost, so in that case the list is fetched again.
   */
  async loadHistory(): Promise<void> {
    const game = this.gameSignal();
    if (!game) return;
    for (let attempt = 0; attempt < HISTORY_ATTEMPTS; attempt++) {
      const changes = this.historyChanges;
      try {
        const entries = await firstValueFrom(this.api.getEvents(game.id));
        if (this.gameSignal()?.id !== game.id) return;
        if (changes !== this.historyChanges) continue;
        this.historySignal.set(entries.slice(-HISTORY_LIMIT).map((entry) => ({ id: `s${entry.seq}`, event: entry.event })));
        return;
      } catch {
        return;
      }
    }
  }

  /** Forgets the game in memory (the saved id stays: it is how "Continuar" finds it). */
  reset(): void {
    this.loadToken++;
    this.gameSignal.set(null);
    this.statusSignal.set('idle');
    this.errorSignal.set(null);
    this.noticeSignal.set(null);
    this.dropGameData();
  }

  /** The board never changes: loaded once, a failure is not fatal (cards then show the country id). */
  async loadMap(): Promise<void> {
    if (this.mapSignal()) return;
    try {
      this.mapSignal.set(await firstValueFrom(this.api.getMap()));
    } catch {
      /* the next load tries again */
    }
  }

  // ---- internals ----------------------------------------------------------------------------------------------------------------

  private async failed(error: ApiError, id: string, attempt: Unconfirmed): Promise<boolean> {
    if (error.status === 0 || error.status >= 500) {
      this.setUnconfirmed(attempt); // outcome unknown: a retry reuses the commandId
      this.errorSignal.set(error);
      return false;
    }
    this.setUnconfirmed(null);

    if (error.code === 'ALREADY_APPLIED') {
      let applied = true;
      if (error.game) this.accept(error.game);
      else applied = await this.refetch(id);
      await this.loadHistory(); // the events of that action came with an answer we never saw
      return applied;
    }
    if (error.code === 'VERSION_CONFLICT') {
      await this.refetch(id);
      if (!this.errorSignal()) this.noticeSignal.set(apiErrorMessage(error));
      await this.loadHistory();
      return false;
    }
    this.errorSignal.set(error);
    return false;
  }

  private async refetch(id: string): Promise<boolean> {
    try {
      this.accept(await firstValueFrom(this.api.getGame(id)));
      return true;
    } catch (e) {
      this.errorSignal.set(toApiError(e));
      return false;
    }
  }

  private setUnconfirmed(attempt: Unconfirmed | null): void {
    this.unconfirmed = attempt;
    this.canRetrySignal.set(attempt !== null);
  }

  /** Everything that belongs to the game on screen and to no other: dropped when the game changes. */
  private dropGameData(): void {
    this.setUnconfirmed(null);
    this.clearLegalMoves();
    this.legalError = null;
    this.historyChanges++;
    this.historySignal.set([]);
    this.attackSignal.set(null);
    this.lossesSignal.set([]);
  }

  /** The events of an accepted answer: appended to the history; a dice roll is remembered for the tray. */
  private record(game: GameView, events: readonly ApiEvent[]): void {
    if (events.length === 0) return;
    this.historyChanges++;
    this.noteLosses(game, events);
    const items = events.map((event) => ({ id: `l${++this.localEventSeq}`, event }));
    this.historySignal.update((current) => [...current, ...items].slice(-HISTORY_LIMIT));
    const attack = events.filter((e): e is AttackResolvedEvent => e.type === 'AttackResolved').at(-1);
    if (attack) this.attackSignal.set({ gameId: game.id, seat: attack.seat, round: game.round, event: attack, events });
  }

  /** A human eliminated by a LIVE event is told once; a bot that falls is only a line of the history. */
  private noteLosses(game: GameView, events: readonly ApiEvent[]): void {
    const losses: PendingLoss[] = [];
    for (const event of events) {
      if (event.type !== 'ParticipantEliminated') continue;
      const lost = game.participants.find((p) => p.seat === event.eliminated);
      const by = game.participants.find((p) => p.seat === event.by);
      if (lost?.kind !== 'Human' || !by) continue;
      losses.push({ seat: lost.seat, name: lost.name, color: lost.color, byName: by.name, byColor: by.color });
    }
    if (losses.length > 0) this.lossesSignal.update((current) => [...current, ...losses]);
  }

  private accept(game: GameView): void {
    this.gameSignal.set(game);
    this.statusSignal.set('ready');
    if (game.status === 'Finished' || game.phase === 'Finished') {
      this.forget(game.id);
    } else {
      this.remember(game.id);
    }
  }

  private remember(id: string): void {
    try {
      this.storage?.setItem(CURRENT_GAME_KEY, id);
    } catch {
      /* storage unavailable: the game works for this session, it just cannot be resumed */
    }
    this.resumableSignal.set(id);
  }

  /** Clears the saved id when it is this game's (a different saved game is not ours to touch). */
  private forget(id: string): void {
    try {
      if (this.storage?.getItem(CURRENT_GAME_KEY) === id) this.storage.removeItem(CURRENT_GAME_KEY);
    } catch {
      /* storage unavailable */
    }
    if (this.resumableSignal() === id) this.resumableSignal.set(null);
  }

  private readSaved(): string | null {
    try {
      const id = this.storage?.getItem(CURRENT_GAME_KEY);
      return id ? id : null;
    } catch {
      return null;
    }
  }
}
