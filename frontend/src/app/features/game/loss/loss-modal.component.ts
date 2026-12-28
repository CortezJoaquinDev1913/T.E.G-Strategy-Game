import { afterNextRender, ChangeDetectionStrategy, Component, ElementRef, input, output, viewChild } from '@angular/core';
import { PlayerBadgeComponent } from '../../../shared/ui/player-badge.component';
import type { PlayerColor } from '../../../shared/ui/player-shapes';

let nextLossUid = 0;

/**
 * "<Nombre>, has perdido": a human was just eliminated, and by whom. PUBLIC (everybody at the table may read it: who falls and who
 * does it is in the history anyway). It is a modal dialog: the focus lands on "Entendido" and cannot leave, and Escape does nothing,
 * so the bot loop that waits behind it is only released by an explicit press. PRESENTATIONAL: the page owns the queue (the store).
 */
@Component({
  selector: 'app-loss-modal',
  imports: [PlayerBadgeComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div
      class="backdrop"
      role="dialog"
      aria-modal="true"
      [attr.aria-labelledby]="titleId"
      [attr.aria-describedby]="textId"
      data-testid="loss-modal"
      (keydown)="onKeydown($event)"
    >
      <div class="card panel">
        <h2 [id]="titleId" data-heading>{{ name() }}, has perdido</h2>
        <app-player-badge [color]="color()" [name]="name()" state="eliminated" />
        <div class="by">
          <app-player-badge [color]="byColor()" [name]="byName()" />
          <p [id]="textId" class="text">{{ byName() }} te eliminó.</p>
        </div>
        <button #ok type="button" class="btn btn-primary" (click)="dismissed.emit()">Entendido</button>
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
      width: min(100%, 32rem);
      min-width: 0;
      text-align: center;
      border-color: var(--color-danger);
    }
    .card > * {
      margin: 0;
      min-width: 0;
    }
    h2 {
      color: var(--color-danger);
      font-size: var(--text-h2);
      /* The name goes as its owner typed it: forcing capitals would make accented ones in the pixel face. */
      text-transform: none;
      overflow-wrap: anywhere;
    }
    .by {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      justify-content: center;
      gap: var(--space-2) var(--space-3);
    }
    .by > .text {
      margin: 0;
      font-size: var(--text-body-lg);
      overflow-wrap: anywhere;
    }
    .btn {
      min-width: 2.75rem;
      min-height: 2.75rem;
    }
  `,
})
export class LossModalComponent {
  /** The human who lost, and the one who eliminated them (a human or a bot). */
  readonly name = input.required<string>();
  readonly color = input.required<PlayerColor>();
  readonly byName = input.required<string>();
  readonly byColor = input.required<PlayerColor>();
  /** The player pressed "Entendido". */
  readonly dismissed = output<void>();

  protected readonly titleId = `loss-title-${nextLossUid}`;
  protected readonly textId = `loss-text-${nextLossUid++}`;

  private readonly button = viewChild.required<ElementRef<HTMLButtonElement>>('ok');

  constructor() {
    afterNextRender(() => this.button().nativeElement.focus());
  }

  protected onKeydown(event: KeyboardEvent): void {
    // Escape does nothing and Tab cannot leave: the only way out is the button.
    if (event.key === 'Escape' || event.key === 'Tab') event.preventDefault();
  }
}
