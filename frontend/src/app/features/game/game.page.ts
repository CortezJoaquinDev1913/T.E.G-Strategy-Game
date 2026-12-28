import { NgTemplateOutlet } from '@angular/common';
import { Component, computed, DestroyRef, effect, ElementRef, inject, input, signal, untracked, viewChild } from '@angular/core';
import { RouterLink } from '@angular/router';
import { apiErrorMessage } from '../../core/api/api-error';
import { GameStore } from '../../core/state/game.store';
import { PlayerBadgeComponent } from '../../shared/ui/player-badge.component';
import { toBoardState } from '../board/board-state';
import { BoardComponent } from '../board/board.component';
import { BotBannerComponent } from './bots/bot-banner.component';
import { BotRunner } from './bots/bot-runner';
import { FinalStatsComponent } from './finished/final-stats.component';
import { GameOverAnnouncementComponent } from './finished/game-over-announcement.component';
import { objectiveText, phaseLabel } from './game-labels';
import { HandoffOverlayComponent } from './handoff-overlay.component';
import { LossModalComponent } from './loss/loss-modal.component';
import { MissionDecisionModalComponent } from './mission/mission-decision-modal.component';
import { PlayersPanelComponent } from './players-panel.component';
import { PrivatePanelComponent } from './private-panel.component';
import { ActionPanelComponent } from './turn/action-panel.component';
import { DiceTrayComponent } from './turn/dice-tray.component';
import { diceView } from './turn/dice-view';
import { eventToText, isPrivateEvent, makeEventContext } from './turn/event-text';
import { FeedbackBannerComponent } from './turn/feedback-banner.component';
import { HistoryPanelComponent } from './turn/history-panel.component';
import { TurnController } from './turn/turn-controller';
import type { PanelAction } from './turn/turn-types';

/**
 * Container of `/games/:id`. It loads the game through the store and decides what is on screen:
 *  - the HANDOFF overlay whenever the active participant is a human who has not pressed "Empezar turno" for THIS turn;
 *  - the private panel (objective + cards) only after that, and never for a bot.
 * "Started" lives in a signal of this page, keyed by game + seat + round: never in storage, so a reload asks again.
 * The turn itself (what a click on the board or a press on the action panel means) belongs to the TurnController; the legal moves
 * it works from are requested only once the human has started the turn (they list the player's own cards).
 * The turns of the bots belong to the BotRunner: the page enables it while it is alive and asks it to run whenever the game of
 * THIS route is in a bot's hands (also right after a load or a reload) and no "has perdido" waits to be read; a bot needs no handoff.
 * Two modals sit above the game: the PRIVATE question after a fulfilled mission (only for the human who started their turn, so the
 * mission is never in the DOM before "Empezar turno" nor on anybody else's turn) and the PUBLIC "has perdido" of a human who has
 * just been eliminated (a queue of the store, filled by live events only). While one is open the rest of the page is inert.
 * The end of the game has two steps (`resultsStep`): the ANNOUNCEMENT (a modal screen, after any "has perdido") and then the STATS (a
 * panel in the page, where the players panel was). A finished game opened by its URL, or reloaded, starts on the announcement too.
 */
@Component({
  selector: 'app-game-page',
  imports: [
    NgTemplateOutlet,
    RouterLink,
    PlayerBadgeComponent,
    HandoffOverlayComponent,
    PlayersPanelComponent,
    PrivatePanelComponent,
    BoardComponent,
    ActionPanelComponent,
    DiceTrayComponent,
    HistoryPanelComponent,
    FeedbackBannerComponent,
    BotBannerComponent,
    GameOverAnnouncementComponent,
    FinalStatsComponent,
    MissionDecisionModalComponent,
    LossModalComponent,
  ],
  templateUrl: './game.page.html',
  styleUrl: './game.page.css',
  // On the document so that Escape works whatever has the focus; registered before the board's own (fullscreen) listener, so
  // preventing the default here is what keeps the layer open while a selection is being cancelled.
  host: { '(document:keydown.escape)': 'onEscape($event)' },
})
export class GamePage {
  /** The `:id` of the route (bound by withComponentInputBinding). */
  readonly id = input.required<string>();

  protected readonly store = inject(GameStore);
  protected readonly runner = inject(BotRunner);

  /** The game of THIS route: whatever else the store may still hold is never shown. */
  protected readonly game = computed(() => {
    const game = this.store.game();
    return game && game.id === this.id() ? game : null;
  });

  private readonly startedTurn = signal<string | null>(null);

  /** Identifies a turn: another seat, another round or another placement round is another turn. */
  private readonly turnKey = computed(() => {
    const game = this.game();
    return game ? `${game.id}|${game.activeSeat}|${game.round}|${game.placementRound}` : null;
  });

  protected readonly needsHandoff = computed(() => this.game() !== null && this.store.isHumanTurn() && this.startedTurn() !== this.turnKey());
  protected readonly showPrivate = computed(() => {
    const game = this.game();
    return game !== null && this.store.isHumanTurn() && !this.needsHandoff() && game.activePrivate !== null;
  });
  /** A human is playing and has pressed "Empezar turno": the only moment the controls exist. */
  protected readonly humanActive = computed(() => this.game() !== null && this.store.isHumanTurn() && !this.needsHandoff());

  /** The human who was just eliminated and has not been told yet: the first of the queue. */
  protected readonly loss = computed(() => (this.game() ? (this.store.pendingLosses()[0] ?? null) : null));
  protected readonly lossShown = computed(() => this.loss() !== null);
  /** The secret mission is fulfilled and the engine waits for the answer of the human who is playing (never a bot, never behind the handoff). */
  private readonly decisionPending = computed(() => this.humanActive() && this.game()?.activePrivate?.missionDecisionPending === true);
  /** The question of the mission: after the "has perdido" that may come with it. Its text is computed only while it is on screen. */
  protected readonly decisionShown = computed(() => this.decisionPending() && !this.lossShown());
  protected readonly missionText = computed(() => {
    const secret = this.decisionShown() ? this.game()?.activePrivate : null;
    return secret ? objectiveText(secret.objective) : '';
  });

  /** The game whose stats the player asked to see ("Ver estadísticas"); never remembered across games or reloads. */
  private readonly statsOpenedFor = signal<string | null>(null);
  /** The end of the game, in two steps: the ANNOUNCEMENT (who won and how), then the STATS. A game that is already finished opens on the first. */
  protected readonly resultsStep = computed<'announcement' | 'stats'>(() => {
    const game = this.game();
    return game !== null && this.statsOpenedFor() === game.id ? 'stats' : 'announcement';
  });
  /** The announcement is a modal screen of its own. The template chain puts a pending "has perdido" BEFORE it (one modal at a time). */
  protected readonly announcementShown = computed(() => this.store.isFinished() && this.resultsStep() === 'announcement');

  /** Owners and armies for the board (public data only). */
  protected readonly boardState = computed(() => toBoardState(this.game()));
  /** The board fills the viewport. Owned here (two-way with the board) so that a handoff can close it. */
  protected readonly boardFullscreen = signal(false);

  /** Turns clicks and presses into commands, from the legal moves of the store. */
  protected readonly turn = new TurnController({
    game: this.game,
    legalMoves: this.store.legalMoves,
    movesLoading: this.store.legalMovesLoading,
    movesFailed: computed(() => this.store.error() !== null && this.store.legalMoves() === null && !this.store.legalMovesLoading()),
    active: this.humanActive,
    submitting: this.store.submitting,
    map: this.store.map,
    send: (command) => this.store.submit(command),
    reloadMoves: () => void this.store.loadLegalMoves({ force: true }),
  });

  private readonly eventContext = computed(() => makeEventContext(this.game(), this.store.map()));
  /** The last roll, while its player is still the one playing (a bot's roll too: nobody sits at the screen then). */
  protected readonly dice = computed(() => {
    const game = this.game();
    const attack = this.store.lastAttack();
    if (!game || !attack || attack.gameId !== game.id || attack.round !== game.round || attack.seat !== game.activeSeat) return null;
    if (game.phase !== 'Attack') return null;
    return diceView(attack, this.eventContext(), this.store.isHumanTurn() ? game.activeSeat : null);
  });
  protected readonly historyLines = computed(() => {
    const context = this.eventContext();
    // A private event (never sent by the API) has no sentence and no line.
    return this.store
      .history()
      .filter((item) => !isPrivateEvent(item.event))
      .map((item) => ({ id: item.id, text: eventToText(item.event, context) }));
  });
  private readonly historyPanel = viewChild('historyPanel', { read: ElementRef });

  protected readonly phase = computed(() => {
    const game = this.game();
    return game ? phaseLabel(game.phase) : '';
  });
  protected readonly errorMessage = computed(() => {
    const error = this.store.error();
    return error ? apiErrorMessage(error) : null;
  });
  private readonly gameId = computed(() => this.game()?.id ?? null);

  constructor() {
    // The bots may play only while this page is alive; leaving it cancels the timer and the loop.
    this.runner.enable();
    inject(DestroyRef).onDestroy(() => this.runner.disable());
    // The game of this route is in a bot's hands (on load, on reload, after a human ends the turn): run. Otherwise (a human is next,
    // the game is finished, or a "has perdido" is open and must be read first): stop. Dismissing the modal runs it again.
    effect(() => {
      const game = this.game();
      const bot = this.store.isBotTurn();
      const waiting = this.lossShown();
      untracked(() => (game && bot && !waiting ? this.runner.start(game.id) : this.runner.stop()));
    });
    effect(() => {
      const id = this.id();
      untracked(() => void this.store.load(id));
    });
    // The handoff overlay (turn passing to another human) must never find the board above it, and another game never opens enlarged.
    effect(() => {
      if (this.needsHandoff() || this.game() === null) untracked(() => this.boardFullscreen.set(false));
    });
    // The legal moves follow the game, but only for a human who started the turn; otherwise none are kept (nor asked for).
    effect(() => {
      const wanted = this.humanActive();
      this.game(); // a new version of the game: ask again (the store skips versions it already has)
      untracked(() => (wanted ? void this.store.loadLegalMoves() : this.store.clearLegalMoves()));
    });
    // After a reload the history comes from the server; from then on every answer appends its events.
    effect(() => {
      if (this.gameId() !== null) untracked(() => void this.store.loadHistory());
    });
  }

  /** "Sí, quiero" (true) or "No, paso" (false). The modal closes by itself when the game says no decision is pending any more. */
  protected onDecide(keepPlaying: boolean): void {
    void this.turn.decideMission(keepPlaying);
  }

  /** "Ver estadísticas": the announcement gives way to the stats of THIS game. */
  protected onShowStats(): void {
    this.statsOpenedFor.set(this.game()?.id ?? null);
  }

  /** "Ver historial": the keyboard and the eyes go to the log (the stats stay where they are). */
  protected onShowHistory(): void {
    const panel: HTMLElement | undefined = this.historyPanel()?.nativeElement;
    if (!panel) return;
    panel.scrollIntoView?.({ block: 'start' });
    panel.querySelector<HTMLElement>('[tabindex]')?.focus();
  }

  protected onAction(action: PanelAction): void {
    void this.turn.dispatch(action);
  }

  /** Escape drops the origin and target of an attack or regroup; with nothing selected it is left alone (it may close the fullscreen). */
  protected onEscape(event: Event): void {
    if (this.turn.cancel()) event.preventDefault();
  }

  protected startTurn(): void {
    this.startedTurn.set(this.turnKey());
  }
}
