import { afterNextRender, ChangeDetectionStrategy, Component, computed, ElementRef, input, output, viewChildren } from '@angular/core';

/**
 * The description of an objective as the end of the sentence "Cumpliste con tu objetivo de ...": the label of the objective is a
 * sentence of its own ("Conquistar Asia y ...."), so its capital and its final period go.
 */
export function missionClause(description: string): string {
  const text = description.trim().replace(/\.+$/, '');
  return text.charAt(0).toLowerCase() + text.slice(1);
}

let nextMissionUid = 0;

/**
 * "¡¡¡HAS GANADO!!!": the question asked to the human who just fulfilled their secret mission. PRIVATE (the page renders it only for
 * the active human after "Empezar turno", so the mission is never in the DOM before). It is an alert dialog: the focus lands on
 * "Sí, quiero" (the safe answer: the game goes on) and cannot leave, and Escape does nothing, because the board stays blocked until
 * the engine has the answer. PRESENTATIONAL: it emits the answer; it closes when the page no longer says a decision is pending, so
 * a refusal (an error) leaves it open.
 */
@Component({
  selector: 'app-mission-decision-modal',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div
      class="backdrop"
      role="alertdialog"
      aria-modal="true"
      [attr.aria-labelledby]="titleId"
      [attr.aria-describedby]="textId"
      [attr.aria-busy]="busy()"
      data-testid="mission-decision"
      (keydown)="onKeydown($event)"
    >
      <div class="card panel">
        <h2 [id]="titleId" data-heading>¡¡¡HAS GANADO!!!</h2>
        <p [id]="textId" class="text">
          Cumpliste con tu objetivo de {{ clause() }}. ¿Querés continuar? ¿Podrás conquistar todos los países?
        </p>
        <div class="actions">
          <button #answer type="button" class="btn btn-primary" [disabled]="busy()" (click)="decided.emit(true)">Sí, quiero</button>
          <button #answer type="button" class="btn btn-secondary" [disabled]="busy()" (click)="decided.emit(false)">No, paso</button>
        </div>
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
      width: min(100%, 36rem);
      min-width: 0;
      text-align: center;
      border-color: var(--color-primary);
    }
    .card > * {
      margin: 0;
      min-width: 0;
    }
    h2 {
      color: var(--color-primary);
      font-size: var(--text-h1);
      overflow-wrap: anywhere;
    }
    .text {
      font-size: var(--text-body-lg);
      overflow-wrap: anywhere;
    }
    .actions {
      display: flex;
      flex-wrap: wrap;
      justify-content: center;
      gap: var(--space-3);
    }
    .btn {
      min-width: 2.75rem;
      min-height: 2.75rem;
    }
  `,
})
export class MissionDecisionModalComponent {
  /** The text of the mission (game-labels.objectiveText). */
  readonly description = input.required<string>();
  /** An answer is on its way: both buttons wait. */
  readonly busy = input(false);
  /** The player answered: true = "Sí, quiero" (keep playing), false = "No, paso" (close the game). */
  readonly decided = output<boolean>();

  protected readonly clause = computed(() => missionClause(this.description()));
  protected readonly titleId = `mission-title-${nextMissionUid}`;
  protected readonly textId = `mission-text-${nextMissionUid++}`;

  private readonly answers = viewChildren<ElementRef<HTMLButtonElement>>('answer');

  constructor() {
    afterNextRender(() => this.answers()[0]?.nativeElement.focus());
  }

  protected onKeydown(event: KeyboardEvent): void {
    if (event.key === 'Escape') {
      event.preventDefault();
      return;
    }
    if (event.key !== 'Tab') return;
    // The focus cycles between the two answers: from the last forward to the first, from the first backward to the last.
    const buttons = this.answers().map((a) => a.nativeElement);
    const first = buttons[0];
    const last = buttons[buttons.length - 1];
    const here = document.activeElement;
    if (buttons.length === 0 || !buttons.includes(here as HTMLButtonElement)) {
      event.preventDefault();
      first?.focus();
    } else if (!event.shiftKey && here === last) {
      event.preventDefault();
      first.focus();
    } else if (event.shiftKey && here === first) {
      event.preventDefault();
      last.focus();
    }
  }
}
