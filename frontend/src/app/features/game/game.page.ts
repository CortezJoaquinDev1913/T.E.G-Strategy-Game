import { Component, computed, effect, inject, input, signal, untracked } from '@angular/core';
import { RouterLink } from '@angular/router';
import { apiErrorMessage } from '../../core/api/api-error';
import { GameStore } from '../../core/state/game.store';
import { PlayerBadgeComponent } from '../../shared/ui/player-badge.component';
import { toBoardState } from '../board/board-state';
import { BoardComponent } from '../board/board.component';
import { phaseLabel, winReasonLabel } from './game-labels';
import { HandoffOverlayComponent } from './handoff-overlay.component';
import { PlayersPanelComponent } from './players-panel.component';
import { PrivatePanelComponent } from './private-panel.component';

/**
 * Container of `/games/:id`. It loads the game through the store and decides what is on screen:
 *  - the HANDOFF overlay whenever the active participant is a human who has not pressed "Empezar turno" for THIS turn;
 *  - the private panel (objective + cards) only after that, and never for a bot.
 * "Started" lives in a signal of this page, keyed by game + seat + round: never in storage, so a reload asks again.
 * The SVG board shows only public data (owner and armies); it lives inside the same inert content as everything else.
 */
@Component({
  selector: 'app-game-page',
  imports: [RouterLink, PlayerBadgeComponent, HandoffOverlayComponent, PlayersPanelComponent, PrivatePanelComponent, BoardComponent],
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

  /** Owners and armies for the board (public data only). */
  protected readonly boardState = computed(() => toBoardState(this.game()));
  /** The territory the player picked on the board (phase 16 will give it meaning: attack origin, placement...). */
  protected readonly selectedId = signal<string | null>(null);
  /** The board fills the viewport. Owned here (two-way with the board) so that a handoff can close it. */
  protected readonly boardFullscreen = signal(false);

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
    // The handoff overlay (turn passing to another human) must never find the board above it, and another game never opens enlarged.
    effect(() => {
      if (this.needsHandoff() || this.game() === null) untracked(() => this.boardFullscreen.set(false));
    });
  }

  /** A click on a territory selects it; a click on the selected one clears the selection. */
  protected toggleSelection(id: string): void {
    this.selectedId.update((current) => (current === id ? null : id));
  }

  protected startTurn(): void {
    this.startedTurn.set(this.turnKey());
  }
}
