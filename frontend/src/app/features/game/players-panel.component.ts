import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import type { GameView } from '../../core/api/api-types';
import { PlayerBadgeComponent } from '../../shared/ui/player-badge.component';
import type { PlayerState } from '../../shared/ui/player-shapes';

/** The table at a glance: one row per participant, with counts derived from the public view. Presentational. */
@Component({
  selector: 'app-players-panel',
  imports: [PlayerBadgeComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <ul class="players" aria-label="Jugadores">
      @for (p of rows(); track p.seat) {
        <li class="player" data-participant [class.is-active]="p.state === 'active'">
          <div class="who">
            <app-player-badge [color]="p.color" [name]="p.name" [state]="p.state" />
            @if (p.isBot) {
              <span class="kind">(bot)</span>
            }
          </div>
          <p class="stats">
            <span class="stat"><span class="chip" data-stat="territories">{{ p.territories }}</span> países</span>
            <span class="stat"><span class="chip" data-stat="armies">{{ p.armies }}</span> ejércitos</span>
            <span class="stat"><span class="chip" data-stat="cards">{{ p.cards }}</span> tarjetas</span>
          </p>
        </li>
      }
    </ul>
  `,
  styles: `
    .players {
      display: grid;
      gap: var(--space-3);
      margin: 0;
      padding: 0;
      list-style: none;
    }
    .player {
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
    .player.is-active {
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
    .stats {
      display: flex;
      flex-wrap: wrap;
      gap: var(--space-2) var(--space-4);
      margin: 0;
    }
    .stat {
      white-space: nowrap;
    }
  `,
})
export class PlayersPanelComponent {
  readonly game = input.required<GameView>();

  protected readonly rows = computed(() => {
    const game = this.game();
    const finished = game.status === 'Finished' || game.phase === 'Finished';
    return game.participants.map((p) => {
      const state: PlayerState = p.eliminated ? 'eliminated' : !finished && p.seat === game.activeSeat ? 'active' : 'normal';
      return {
        seat: p.seat,
        name: p.name,
        color: p.color,
        state,
        isBot: p.kind === 'Bot',
        territories: p.territoryCount,
        armies: game.territories.filter((t) => t.owner === p.seat).reduce((sum, t) => sum + t.armies, 0),
        cards: p.cardCount,
      };
    });
  });
}
