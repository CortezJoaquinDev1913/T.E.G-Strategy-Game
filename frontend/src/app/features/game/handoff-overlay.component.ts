import { afterNextRender, ChangeDetectionStrategy, Component, ElementRef, input, output, viewChild } from '@angular/core';
import { PlayerBadgeComponent } from '../../shared/ui/player-badge.component';
import type { PlayerColor } from '../../shared/ui/player-shapes';

/**
 * "Empezar turno": the screen between two human turns. Presentational: it only knows WHOSE turn it is (name + colour), so there
 * is nothing secret in it. It is a modal dialog: the focus lands on the button and cannot leave, and Escape does nothing.
 */
@Component({
  selector: 'app-handoff-overlay',
  imports: [PlayerBadgeComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div
      class="backdrop"
      role="dialog"
      aria-modal="true"
      aria-labelledby="handoff-title"
      aria-describedby="handoff-text"
      (keydown)="onKeydown($event)"
    >
      <div class="card panel">
        <h2 id="handoff-title">Cambio de turno</h2>
        <app-player-badge [color]="color()" [name]="name()" state="active" />
        <p id="handoff-text">Es el turno de {{ name() }}. Pasale la pantalla y tocá el botón cuando esté lista.</p>
        <button #start type="button" class="btn btn-primary" (click)="started.emit()">Empezar turno</button>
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
      width: min(100%, 28rem);
      min-width: 0;
      text-align: center;
    }
    .card > * {
      margin: 0;
    }
    .btn {
      min-height: 2.75rem;
    }
  `,
})
export class HandoffOverlayComponent {
  readonly name = input.required<string>();
  readonly color = input.required<PlayerColor>();
  /** The player pressed "Empezar turno". */
  readonly started = output<void>();

  private readonly button = viewChild.required<ElementRef<HTMLButtonElement>>('start');

  constructor() {
    afterNextRender(() => this.button().nativeElement.focus());
  }

  protected onKeydown(event: KeyboardEvent): void {
    // Escape does nothing and Tab cannot leave: the only way out is the button.
    if (event.key === 'Escape' || event.key === 'Tab') event.preventDefault();
  }
}
