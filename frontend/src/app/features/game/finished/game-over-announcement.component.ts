import { afterNextRender, ChangeDetectionStrategy, Component, computed, ElementRef, input, output, viewChild } from '@angular/core';
import type { GameView } from '../../../core/api/api-types';
import { PlayerBadgeComponent } from '../../../shared/ui/player-badge.component';
import { closeReasonLabel } from '../game-labels';

let nextAnnouncementUid = 0;

/**
 * "Se terminó la partida": the first thing everybody sees when the game is over, before the numbers (like the end of an Age of Empires
 * match): who won and how the game closed. PUBLIC (the mission of nobody is shown here). A modal screen: the focus lands on "Ver
 * estadísticas" and cannot leave, Escape does nothing. PRESENTATIONAL; the page decides when it is shown.
 */
@Component({
  selector: 'app-game-over-announcement',
  imports: [PlayerBadgeComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="backdrop" role="dialog" aria-modal="true" [attr.aria-labelledby]="titleId" data-testid="game-over" (keydown)="onKeydown($event)">
      <div class="card panel">
        <h2 [id]="titleId" class="title">Se terminó la partida</h2>
        @if (winner(); as won) {
          <div class="winner" data-testid="game-over-winner">
            <app-player-badge [color]="won.color" [name]="won.name" />
            <p class="who">{{ won.name }} ha ganado</p>
          </div>
        }
        @if (reason(); as text) {
          <p class="reason" data-testid="game-over-reason">{{ text }}</p>
        }
        @if (closer(); as name) {
          <p class="closer" data-testid="game-over-closer">{{ name }} cerró la partida.</p>
        }
        <button #next type="button" class="btn btn-primary keep-case" (click)="showStats.emit()">Ver estadísticas</button>
      </div>
    </div>
  `,
  styles: `
    .backdrop {
      position: fixed;
      inset: 0;
      z-index: var(--z-modal);
      display: grid;
      place-items: center;
      padding: var(--space-4);
      overflow: auto;
      background: var(--color-bg);
    }
    .card {
      display: grid;
      justify-items: center;
      gap: var(--space-4);
      width: min(100%, 38rem);
      min-width: 0;
      text-align: center;
      border-color: var(--color-primary);
      animation: arrive 400ms steps(4, end) 1;
    }
    .card > *,
    .winner > * {
      margin: 0;
      min-width: 0;
    }
    /* Names and sentences keep the case they were written in: forcing capitals would put accented ones in the pixel face. */
    .title {
      color: var(--color-primary);
      font-size: var(--text-h1);
      text-transform: none;
      overflow-wrap: anywhere;
    }
    .winner {
      display: grid;
      justify-items: center;
      gap: var(--space-3);
    }
    .who {
      font-size: 2.25rem;
      line-height: 1;
      color: var(--color-text);
      overflow-wrap: anywhere;
    }
    .reason {
      font-size: var(--text-body-lg);
      color: var(--color-secondary);
    }
    .closer {
      color: var(--color-muted);
    }
    .btn {
      min-width: 2.75rem;
      min-height: 2.75rem;
    }
    .keep-case {
      text-transform: none;
    }
    @keyframes arrive {
      from {
        transform: translateY(1rem);
        opacity: 0;
      }
    }
  `,
})
export class GameOverAnnouncementComponent {
  readonly game = input.required<GameView>();
  /** The player pressed "Ver estadísticas". */
  readonly showStats = output<void>();

  protected readonly titleId = `game-over-title-${nextAnnouncementUid++}`;
  private readonly button = viewChild.required<ElementRef<HTMLButtonElement>>('next');

  protected readonly winner = computed(() => {
    const game = this.game();
    return game.winner === null ? null : (game.participants.find((p) => p.seat === game.winner) ?? null);
  });
  protected readonly reason = computed(() => closeReasonLabel(this.game().winReason, this.game().standings?.byScore ?? false));
  /** Who closed the game, only when it is somebody other than the winner (the score decided). */
  protected readonly closer = computed(() => {
    const game = this.game();
    if (game.closedBy === null || game.winner === null || game.closedBy === game.winner) return null;
    return game.participants.find((p) => p.seat === game.closedBy)?.name ?? null;
  });

  constructor() {
    afterNextRender(() => this.button().nativeElement.focus());
  }

  protected onKeydown(event: KeyboardEvent): void {
    // Escape does nothing and Tab cannot leave: the only way on is the button.
    if (event.key === 'Escape' || event.key === 'Tab') event.preventDefault();
  }
}
