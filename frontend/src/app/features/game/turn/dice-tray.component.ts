import { ChangeDetectionStrategy, Component, computed, inject, input } from '@angular/core';
import { ThemeService } from '../../../shared/theme/theme.service';
import type { DicePair, DiceView } from './dice-view';

let nextTrayUid = 0;

/**
 * The result of a roll: both sides' dice in the order the server compared them, who won each duel (said in WORDS and drawn with a
 * different border, never by colour alone), the losses and what happened to the country. PRESENTATIONAL.
 * The dice tumble with the arcade steps animation (600 ms, base.css) only when the OS allows motion; a new roll is drawn as new
 * elements so the animation plays once per roll and not on unrelated updates.
 */
@Component({
  selector: 'app-dice-tray',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @for (r of rolls(); track r.key) {
      <section class="tray panel" [attr.aria-labelledby]="headingId">
        <h2 [id]="headingId" data-heading>Dados</h2>
        <p class="who" data-testid="who">{{ r.attackerName }} ataca {{ r.toName }} desde {{ r.fromName }}</p>
        <ul class="pairs">
          @for (pair of r.pairs; track $index) {
            <li class="pair" data-pair>
              @if (pair.attacker !== null) {
                <span class="die attacker" [class.is-winner]="pair.winner === 'attacker'" [class.is-loser]="pair.winner === 'defender'" [class.is-rolling]="animate()" [attr.aria-label]="dieLabel('Atacante', pair.attacker, pair.winner === 'attacker', pair.winner)">{{ pair.attacker }}</span>
              } @else {
                <span class="slot attacker is-empty" aria-label="Atacante: sin dado">–</span>
              }
              <span class="versus" aria-hidden="true">vs</span>
              @if (pair.defender !== null) {
                <span class="die defender" [class.is-winner]="pair.winner === 'defender'" [class.is-loser]="pair.winner === 'attacker'" [class.is-rolling]="animate()" [attr.aria-label]="dieLabel('Defensor', pair.defender, pair.winner === 'defender', pair.winner)">{{ pair.defender }}</span>
              } @else {
                <span class="slot defender is-empty" aria-label="Defensor: sin dado">–</span>
              }
              <span class="verdict">{{ verdict(pair) }}</span>
            </li>
          }
        </ul>
        <p class="losses" data-testid="losses">{{ r.lossesText }}</p>
        <p class="headline" data-testid="headline" [attr.aria-live]="announce() ? 'polite' : 'off'">{{ r.headline }}</p>
        @for (note of r.notes; track note) {
          <p class="note" data-testid="note">{{ note }}</p>
        }
      </section>
    }
  `,
  styles: `
    :host {
      display: block;
      min-width: 0;
    }
    .tray {
      display: grid;
      gap: var(--space-3);
      min-width: 0;
    }
    .tray > * {
      margin: 0;
      min-width: 0;
    }
    h2 {
      margin: 0;
    }
    .pairs {
      display: grid;
      gap: var(--space-2);
      margin: 0;
      padding: 0;
      list-style: none;
    }
    .pair {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: var(--space-2) var(--space-3);
      min-width: 0;
    }
    .die,
    .slot {
      flex: none;
      min-width: 2.75rem;
      min-height: 2.75rem;
    }
    .slot {
      display: inline-grid;
      place-items: center;
      width: 3.5rem;
      height: 3.5rem;
      border: var(--border-chunky) dotted var(--color-border);
      color: var(--color-muted);
      font-size: var(--text-h1);
    }
    /* Winner: solid, thick border; loser: dashed. Together with the words "Gana..." the result never depends on colour. */
    .die.is-winner {
      border-style: solid;
      box-shadow: var(--shadow-pixel), var(--glow-primary);
    }
    .die.is-loser {
      border-style: dashed;
      box-shadow: none;
    }
    .versus,
    .verdict {
      color: var(--color-muted);
    }
    .verdict {
      min-width: 0;
      overflow-wrap: anywhere;
    }
    .headline {
      font-size: var(--text-body-lg);
      color: var(--color-primary);
    }
  `,
})
export class DiceTrayComponent {
  readonly result = input<DiceView | null>(null);
  /**
   * Whether a screen reader hears the headline of every new roll. Off while a bot plays: it rolls all the time, and what matters
   * (a conquest, a win) is announced once by the bot runner.
   */
  readonly announce = input(true);

  private readonly theme = inject(ThemeService);
  protected readonly headingId = `dice-title-${nextTrayUid++}`;
  /** One entry at most; keyed by the roll so a new roll is a new set of elements. */
  protected readonly rolls = computed(() => {
    const result = this.result();
    return result ? [result] : [];
  });
  /** Tumble only when the OS allows motion (the css also switches every animation off under reduced motion). */
  protected readonly animate = computed(() => !this.theme.reducedMotion());

  protected dieLabel(side: string, value: number, won: boolean, winner: DicePair['winner']): string {
    return `${side}: ${value}, ${winner === null ? 'sin rival' : won ? 'gana' : 'pierde'}`;
  }

  protected verdict(pair: DicePair): string {
    if (pair.winner === null) return 'Sin rival';
    if (pair.winner === 'attacker') return 'Gana el atacante';
    return pair.attacker === pair.defender ? 'Gana el defensor (empate)' : 'Gana el defensor';
  }
}
