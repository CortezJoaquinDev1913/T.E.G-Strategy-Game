import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import type { ActivePrivateView, MapView } from '../../core/api/api-types';
import { objectiveText, symbolLabel } from './game-labels';

/**
 * What only the active human may see: their secret objective and their cards. Presentational: the page decides WHEN to render it
 * (never behind the handoff overlay, never for a bot). Country names come from the map; without it the card shows its id.
 */
@Component({
  selector: 'app-private-panel',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <section class="panel" aria-labelledby="private-title">
      <h2 id="private-title">Tus secretos</h2>
      <h3>Objetivo secreto</h3>
      <p class="objective">{{ objective() }}</p>
      <h3>Tarjetas</h3>
      @if (cards().length > 0) {
        <ul class="cards">
          @for (card of cards(); track card.id) {
            <li data-card>
              <span class="country">{{ card.name }}</span>
              @if (card.symbol) {
                <span class="symbol">· {{ card.symbol }}</span>
              }
              @if (card.bonusClaimed) {
                <span class="claimed">(premio cobrado)</span>
              }
            </li>
          }
        </ul>
      } @else {
        <p>No tenés tarjetas.</p>
      }
    </section>
  `,
  styles: `
    .objective {
      font-size: var(--text-body-lg);
    }
    .cards {
      display: grid;
      gap: var(--space-2);
      margin: 0;
      padding: 0;
      list-style: none;
    }
    .symbol,
    .claimed {
      color: var(--color-muted);
    }
  `,
})
export class PrivatePanelComponent {
  readonly data = input.required<ActivePrivateView>();
  readonly map = input<MapView | null>(null);

  protected readonly objective = computed(() => objectiveText(this.data().objective));
  protected readonly cards = computed(() => {
    const territories = this.map()?.territories ?? [];
    return this.data().cards.map((card) => {
      const known = territories.find((t) => t.id === card.territoryId);
      return {
        id: card.territoryId,
        name: known?.name ?? card.territoryId,
        symbol: known ? symbolLabel(known.symbol) : null,
        bonusClaimed: card.bonusClaimed,
      };
    });
  });
}
