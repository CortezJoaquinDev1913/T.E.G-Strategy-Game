import { Component, computed, effect, inject, input, signal, untracked } from '@angular/core';
import { RouterLink } from '@angular/router';
import { apiErrorMessage } from '../../core/api/api-error';
import { GameStore } from '../../core/state/game.store';
import { PlayerBadgeComponent } from '../../shared/ui/player-badge.component';
import { phaseLabel, winReasonLabel } from './game-labels';
import { HandoffOverlayComponent } from './handoff-overlay.component';
import { PlayersPanelComponent } from './players-panel.component';
import { PrivatePanelComponent } from './private-panel.component';

/**
 * Container of `/games/:id`. It loads the game through the store and decides what is on screen:
 *  - the HANDOFF overlay whenever the active participant is a human who has not pressed "Empezar turno" for THIS turn;
 *  - the private panel (objective + cards) only after that, and never for a bot.
 * "Started" lives in a signal of this page, keyed by game + seat + round: never in storage, so a reload asks again.
 */
@Component({
  selector: 'app-game-page',
  imports: [RouterLink, PlayerBadgeComponent, HandoffOverlayComponent, PlayersPanelComponent, PrivatePanelComponent],
  templateUrl: './game.page.html',
  styleUrl: './game.page.css',
})
export class GamePage {
  /** The `:id` of the route (bound by withComponentInputBinding). */
  readonly id = input.required<string>();

  protected readonly store = inject(GameStore);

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

  protected readonly phase = computed(() => {
    const game = this.game();
    return game ? phaseLabel(game.phase) : '';
  });
  protected readonly errorMessage = computed(() => {
    const error = this.store.error();
    return error ? apiErrorMessage(error) : null;
  });
  protected readonly winner = computed(() => {
    const game = this.game();
    if (!game || game.winner === null) return null;
    const participant = game.participants.find((p) => p.seat === game.winner);
    return participant ? { name: participant.name, reason: game.winReason ? winReasonLabel(game.winReason) : '' } : null;
  });

  constructor() {
    effect(() => {
      const id = this.id();
      untracked(() => void this.store.load(id));
    });
  }

  protected startTurn(): void {
    this.startedTurn.set(this.turnKey());
  }
}
