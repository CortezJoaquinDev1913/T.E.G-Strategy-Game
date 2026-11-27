import { ChangeDetectionStrategy, Component, input, output } from '@angular/core';
import type { BotSpeed } from './bot-pacing';

/**
 * "Velocidad": how fast the bots play, two buttons (Normal | Rapida). Real buttons, so Tab, Enter and Space work; the one that is on
 * says so with `aria-pressed`, a primary fill and a SOLID border (the other is dashed): never colour alone. PRESENTATIONAL.
 */
@Component({
  selector: 'app-speed-toggle',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="speed" role="group" aria-label="Velocidad">
      <span class="label" aria-hidden="true">Velocidad</span>
      <button type="button" class="btn" [class.is-on]="speed() === 'normal'" [attr.aria-pressed]="speed() === 'normal'" (click)="pick('normal')">Normal</button>
      <button type="button" class="btn" [class.is-on]="speed() === 'rapida'" [attr.aria-pressed]="speed() === 'rapida'" (click)="pick('rapida')">Rapida</button>
    </div>
  `,
  styles: `
    .speed {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: var(--space-2);
      min-width: 0;
    }
    .label {
      color: var(--color-muted);
    }
    .btn {
      min-width: 2.75rem;
      min-height: 2.75rem;
      border-style: dashed;
    }
    .btn.is-on {
      border-style: solid;
      background: var(--color-primary);
      color: var(--color-on-accent);
    }
  `,
})
export class SpeedToggleComponent {
  readonly speed = input.required<BotSpeed>();
  readonly speedChange = output<BotSpeed>();

  protected pick(speed: BotSpeed): void {
    if (speed !== this.speed()) this.speedChange.emit(speed);
  }
}
