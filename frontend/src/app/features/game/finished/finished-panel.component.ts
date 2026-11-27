import { afterNextRender, ChangeDetectionStrategy, Component, computed, ElementRef, input, viewChild } from '@angular/core';
import { RouterLink } from '@angular/router';
import type { GameView } from '../../../core/api/api-types';
import { PlayerBadgeComponent } from '../../../shared/ui/player-badge.component';
import type { PlayerState } from '../../../shared/ui/player-shapes';
import { winnerSentence } from '../game-labels';

let nextFinishedUid = 0;

/**
 * "Fin de la partida": who won and how, the final scoreboard and the two ways out. A panel above the board, not a dialog: the board
 * and the history stay readable under it, so Escape means nothing here. The focus goes to its first button when it appears (the
 * turn controls and the handoff are gone, so the keyboard would otherwise be left on nothing). PRESENTATIONAL; public data only.
 */
@Component({
  selector: 'app-finished-panel',
  imports: [RouterLink, PlayerBadgeComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <section class="panel finished" data-testid="finished" [attr.aria-labelledby]="titleId">
      <h2 [id]="titleId" data-heading>Fin de la partida</h2>

      @if (winner(); as won) {
        <div class="winner" data-testid="winner">
          <app-player-badge [color]="won.color" [name]="won.name" />
          <p class="reason" data-testid="finished-reason">{{ won.name }} {{ won.sentence }}.</p>
        </div>
      } @else {
        <p>La partida terminó.</p>
      }

      <ul class="scoreboard" aria-label="Resultado final">
        @for (row of rows(); track row.seat) {
          <li class="row" data-final-row [class.is-winner]="row.isWinner">
            <div class="who">
              <app-player-badge [color]="row.color" [name]="row.name" [state]="row.state" />
              @if (row.isBot) {
                <span class="kind">(bot)</span>
              }
              @if (row.isWinner) {
                <span class="mark">GANADOR</span>
              }
            </div>
            <p class="stats">
              <span class="stat"><span class="chip" data-stat="territories">{{ row.territories }}</span> países</span>
              <span class="stat"><span class="chip" data-stat="armies">{{ row.armies }}</span> ejércitos</span>
            </p>
          </li>
        }
      </ul>

      <div class="actions" data-testid="finished-actions">
        <a #first class="btn btn-primary" routerLink="/new">Nueva partida</a>
        <a class="btn" routerLink="/">Volver al menu</a>
      </div>
    </section>
  `,
  styles: `
    :host {
      display: block;
      min-width: 0;
    }
    .finished {
      display: grid;
      gap: var(--space-4);
      min-width: 0;
      border-color: var(--color-primary);
    }
    .finished > * {
      margin: 0;
      min-width: 0;
    }
    .winner {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: var(--space-2) var(--space-4);
    }
    .reason {
      margin: 0;
      font-size: var(--text-body-lg);
      overflow-wrap: anywhere;
    }
    .scoreboard {
      display: grid;
      gap: var(--space-3);
      margin: 0;
      padding: 0;
      list-style: none;
    }
    .row {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      justify-content: space-between;
      gap: var(--space-2) var(--space-4);
      min-width: 0;
      padding: var(--space-3);
      border: var(--border-thin) solid var(--color-border);
      background: var(--color-surface);
    }
    .row.is-winner {
      border-color: var(--color-primary);
    }
    .who {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: var(--space-2);
      min-width: 0;
    }
    .kind {
      color: var(--color-muted);
    }
    .mark {
      font-family: var(--font-heading);
      font-size: var(--text-tag);
      color: var(--color-primary);
    }
    .stats {
      display: flex;
      flex-wrap: wrap;
      gap: var(--space-2) var(--space-4);
      margin: 0;
    }
    .stat {
      white-space: nowrap;
    }
    .actions {
      display: flex;
      flex-wrap: wrap;
      gap: var(--space-3);
    }
    .btn {
      min-width: 2.75rem;
      min-height: 2.75rem;
    }
  `,
})
export class FinishedPanelComponent {
  readonly game = input.required<GameView>();

  protected readonly titleId = `finished-title-${nextFinishedUid++}`;
  private readonly firstButton = viewChild.required<ElementRef<HTMLElement>>('first');

  protected readonly winner = computed(() => {
    const game = this.game();
    const won = game.winner === null ? undefined : game.participants.find((p) => p.seat === game.winner);
    if (!won) return null;
    const sentence = game.winReason ? winnerSentence(game.winReason, game.participants.length) : 'ganó la partida';
    return { name: won.name, color: won.color, sentence };
  });

  protected readonly rows = computed(() => {
    const game = this.game();
    return game.participants.map((p) => ({
      seat: p.seat,
      name: p.name,
      color: p.color,
      isBot: p.kind === 'Bot',
      isWinner: p.seat === game.winner,
      state: (p.eliminated ? 'eliminated' : 'normal') as PlayerState,
      territories: p.territoryCount,
      armies: game.territories.filter((t) => t.owner === p.seat).reduce((sum, t) => sum + t.armies, 0),
    }));
  });

  constructor() {
    afterNextRender(() => this.firstButton().nativeElement.focus());
  }
}
