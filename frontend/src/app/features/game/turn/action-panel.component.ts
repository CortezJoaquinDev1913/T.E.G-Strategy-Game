import { ChangeDetectionStrategy, Component, input, output } from '@angular/core';
import type { PanelAction, TradeRowView, TurnPanelView } from './turn-types';

let nextPanelUid = 0;

/** "A, B y C". */
function listNames(names: readonly string[]): string {
  return names.length <= 1 ? names.join('') : `${names.slice(0, -1).join(', ')} y ${names[names.length - 1]}`;
}

/**
 * The controls of the human turn: the phase title, what to do next, what is left to place, the draft, the trades, the stepper and
 * the buttons. PRESENTATIONAL: it draws a `TurnPanelView` and emits `PanelAction`s; it decides nothing. `compact` is the version
 * shown inside the fullscreen board (no title, no draft rows, no trade list: just what is needed to finish the move).
 */
@Component({
  selector: 'app-action-panel',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @let v = view();
    @if (v.mode !== 'off') {
      <section class="turn panel" [class.compact]="compact()" [attr.aria-labelledby]="compact() ? null : headingId" [attr.aria-label]="compact() ? 'Acciones del turno' : null">
        @if (!compact()) {
          <h2 [id]="headingId" data-heading>{{ v.title }}</h2>
        }
        <p class="instruction">{{ v.instruction }}</p>
        @for (hint of v.hints; track hint) {
          <p class="hint">{{ hint }}</p>
        }

        @if (v.remaining) {
          <p class="counters">
            <strong class="remaining" data-testid="remaining">{{ v.remaining }}</strong>
            @for (pool of v.pools; track pool) {
              <span class="pool">{{ pool }}</span>
            }
          </p>
        }

        @if (!compact() && v.draft.length > 0) {
          <ul class="draft-list" aria-label="Tu reparto">
            @for (row of v.draft; track row.id) {
              <li class="row" data-draft-row>
                <span class="name">{{ row.name }}</span>
                <span class="armies">+{{ row.armies }}</span>
                @if (row.detail) {
                  <span class="detail">{{ row.detail }}</span>
                }
                <span class="row-buttons">
                  <button type="button" class="btn step" [attr.aria-label]="'Quitar un ejército de ' + row.name" [disabled]="v.busy" (click)="emit({ type: 'draftRemove', id: row.id })">-</button>
                  <button type="button" class="btn step" [attr.aria-label]="'Sumar un ejército a ' + row.name" [disabled]="v.busy || !row.canAdd" (click)="emit({ type: 'draftAdd', id: row.id })">+</button>
                </span>
              </li>
            }
          </ul>
        }

        @if (v.trades.length > 0) {
          @if (compact()) {
            <p class="hint" data-testid="trade-note">Para canjear tarjetas, cerrá la pantalla completa.</p>
          } @else {
            <section class="trades" aria-labelledby="trades-title-{{ uid }}">
              <h3 [id]="'trades-title-' + uid">Canjear tarjetas</h3>
              @if (v.tradeMandatory) {
                <p class="hint" data-testid="trade-mandatory">Canje obligatorio: tenés 5 o más tarjetas.</p>
              }
              <ul class="trade-list">
                @for (trade of v.trades; track trade.index) {
                  <li class="row" data-trade-row>
                    <span class="cards">
                      @for (card of trade.cards; track card.id) {
                        <span class="card">{{ card.name }}@if (card.symbol) { · {{ card.symbol }}}</span>
                      }
                    </span>
                    <span class="gives">{{ trade.armies }} ejércitos</span>
                    <button type="button" class="btn btn-secondary" [attr.aria-label]="tradeLabel(trade)" [disabled]="!trade.enabled" (click)="emit({ type: 'trade', index: trade.index })">Canjear</button>
                  </li>
                }
              </ul>
            </section>
          }
        }

        @if (v.bar) {
          <p class="bar" data-testid="bar-text">{{ v.bar }}</p>
        }

        @if (v.stepper; as stepper) {
          <div class="stepper" role="group" [attr.aria-label]="stepper.label">
            <span class="stepper-label">{{ stepper.label }}</span>
            <button type="button" class="btn step" aria-label="Menos ejércitos" [disabled]="v.busy || stepper.value <= stepper.min" (click)="emit({ type: 'setArmies', value: stepper.value - 1 })">-</button>
            <output class="stepper-value">{{ stepper.value }}</output>
            <button type="button" class="btn step" aria-label="Más ejércitos" [disabled]="v.busy || stepper.value >= stepper.max" (click)="emit({ type: 'setArmies', value: stepper.value + 1 })">+</button>
          </div>
        }

        @if (v.buttons.length > 0) {
          <div class="buttons">
            @for (b of v.buttons; track b.label; let i = $index) {
              <button
                type="button"
                class="btn"
                [class.btn-primary]="b.kind === 'primary'"
                [class.btn-secondary]="b.kind === 'secondary'"
                [disabled]="!b.enabled"
                [attr.aria-describedby]="!b.enabled && b.reason ? reasonId(i) : null"
                (click)="emit(b.action)"
              >{{ b.label }}</button>
            }
          </div>
          @for (b of v.buttons; track b.label; let i = $index) {
            @if (!b.enabled && b.reason) {
              <p class="reason" [id]="reasonId(i)">{{ b.reason }}</p>
            }
          }
        }

        <p class="busy" data-testid="busy" aria-live="polite">{{ v.busy ? 'Enviando...' : '' }}</p>
        <p class="feedback" data-testid="feedback" aria-live="polite">{{ v.feedback ?? '' }}</p>
      </section>
    }
  `,
  styles: `
    :host {
      display: block;
      min-width: 0;
    }
    .turn {
      display: grid;
      gap: var(--space-3);
      min-width: 0;
    }
    .turn > * {
      margin: 0;
      min-width: 0;
    }
    .compact {
      padding: var(--space-2) var(--space-3);
      gap: var(--space-2);
      max-height: 45dvh;
      overflow-y: auto;
    }
    h2 {
      margin: 0;
    }
    h3 {
      margin: 0 0 var(--space-2);
    }
    .instruction,
    .bar {
      font-size: var(--text-body-lg);
    }
    .bar {
      color: var(--color-primary);
    }
    .hint,
    .reason,
    .detail {
      color: var(--color-muted);
    }
    .feedback {
      color: var(--color-danger);
    }
    .busy,
    .feedback {
      min-height: 1.3em;
    }
    .counters {
      display: flex;
      flex-wrap: wrap;
      align-items: baseline;
      gap: var(--space-2) var(--space-4);
      font-size: var(--text-body-lg);
    }
    .remaining {
      font-weight: 400;
      color: var(--color-primary);
    }
    .draft-list,
    .trade-list {
      display: grid;
      gap: var(--space-2);
      margin: 0;
      padding: 0;
      list-style: none;
    }
    .trade-list {
      max-height: 14rem;
      overflow-y: auto;
    }
    .row {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: var(--space-2) var(--space-3);
      min-width: 0;
      padding: var(--space-2);
      border: var(--border-thin) solid var(--color-border);
      background: var(--color-surface-raised);
    }
    .cards {
      display: flex;
      flex-wrap: wrap;
      gap: var(--space-1) var(--space-3);
      min-width: 0;
    }
    .card {
      overflow-wrap: anywhere;
    }
    .name,
    .armies {
      font-size: var(--text-body-lg);
    }
    .armies {
      color: var(--color-primary);
    }
    .row-buttons {
      display: flex;
      gap: var(--space-2);
      margin-left: auto;
    }
    .buttons {
      display: flex;
      flex-wrap: wrap;
      gap: var(--space-3);
      min-width: 0;
    }
    .stepper {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: var(--space-2) var(--space-3);
      min-width: 0;
      font-size: var(--text-body-lg);
    }
    .stepper-value {
      min-width: 2.75rem;
      text-align: center;
      font-size: var(--text-h1);
      font-family: var(--font-heading);
    }
    .btn {
      min-height: 2.75rem;
      max-width: 100%;
      overflow-wrap: anywhere;
    }
    .btn.step {
      min-width: 2.75rem;
      padding-inline: var(--space-3);
    }
  `,
})
export class ActionPanelComponent {
  readonly view = input.required<TurnPanelView>();
  /** The short version for the fullscreen board. */
  readonly compact = input(false);
  /** What the player pressed; the page hands it to the turn controller. */
  readonly action = output<PanelAction>();

  protected readonly uid = nextPanelUid++;
  protected readonly headingId = `turn-title-${this.uid}`;

  protected reasonId(index: number): string {
    return `turn-reason-${this.uid}-${index}`;
  }

  protected tradeLabel(trade: TradeRowView): string {
    return `Canjear ${listNames(trade.cards.map((c) => c.name))} por ${trade.armies} ejércitos`;
  }

  protected emit(action: PanelAction): void {
    this.action.emit(action);
  }
}
