import { NgTemplateOutlet } from '@angular/common';
import { Component, computed, DestroyRef, effect, inject, input, signal, untracked } from '@angular/core';
import { RouterLink } from '@angular/router';
import { apiErrorMessage } from '../../core/api/api-error';
import { GameStore } from '../../core/state/game.store';
import { PlayerBadgeComponent } from '../../shared/ui/player-badge.component';
import { toBoardState } from '../board/board-state';
import { BoardComponent } from '../board/board.component';
import { BotBannerComponent } from './bots/bot-banner.component';
import { BotRunner } from './bots/bot-runner';
import { FinishedPanelComponent } from './finished/finished-panel.component';
import { phaseLabel } from './game-labels';
import { HandoffOverlayComponent } from './handoff-overlay.component';
import { PlayersPanelComponent } from './players-panel.component';
import { PrivatePanelComponent } from './private-panel.component';
import { ActionPanelComponent } from './turn/action-panel.component';
import { DiceTrayComponent } from './turn/dice-tray.component';
import { diceView } from './turn/dice-view';
import { eventToText, makeEventContext } from './turn/event-text';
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
 * THIS route is in a bot's hands (also right after a load or a reload); a bot needs no handoff.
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
    FinishedPanelComponent,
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
    return this.store.history().map((item) => ({ id: item.id, text: eventToText(item.event, context) }));
  });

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
    // The game of this route is in a bot's hands (on load, on reload, after a human ends the turn): run. Otherwise: stop.
    effect(() => {
      const game = this.game();
      const bot = this.store.isBotTurn();
      untracked(() => (game && bot ? this.runner.start(game.id) : this.runner.stop()));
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
