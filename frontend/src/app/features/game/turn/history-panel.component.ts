import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';

export interface HistoryLine {
  readonly id: string;
  readonly text: string;
}

/** How many of the most recent lines are shown. */
const VISIBLE = 40;

let nextHistoryUid = 0;

/** The most recent events as Spanish sentences, newest first. PRESENTATIONAL: it only shows the lines it is given. */
@Component({
  selector: 'app-history-panel',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <section class="panel history" [attr.aria-labelledby]="headingId">
      <h2 [id]="headingId" data-heading>Historial</h2>
      @if (recent().length === 0) {
        <p class="empty">Todavía no pasó nada.</p>
      } @else {
        <ol class="log" tabindex="0" aria-label="Eventos recientes">
          @for (line of recent(); track line.id) {
            <li>{{ line.text }}</li>
          }
        </ol>
      }
    </section>
  `,
  styles: `
    :host {
      display: block;
      min-width: 0;
    }
    .history {
      min-width: 0;
    }
    h2 {
      margin-bottom: var(--space-3);
    }
    .log {
      display: grid;
      gap: var(--space-2);
      max-height: 16rem;
      margin: 0;
      padding: 0 var(--space-2) 0 0;
      overflow-y: auto;
      list-style: none;
    }
    .log li {
      padding-bottom: var(--space-2);
      border-bottom: var(--border-thin) solid var(--color-border);
      overflow-wrap: anywhere;
    }
    .empty {
      margin: 0;
      color: var(--color-muted);
    }
  `,
})
export class HistoryPanelComponent {
  /** Oldest first, as they happened. */
  readonly lines = input.required<readonly HistoryLine[]>();

  protected readonly headingId = `history-title-${nextHistoryUid++}`;
  protected readonly recent = computed(() => this.lines().slice(-VISIBLE).reverse());
}
