import { ChangeDetectionStrategy, Component, computed, input, output } from '@angular/core';
import type { PlayerColor } from '../../../core/api/api-types';
import { PlayerBadgeComponent } from '../../../shared/ui/player-badge.component';
import type { BotSpeed } from './bot-pacing';
import type { BotRunnerState } from './bot-runner';
import { SpeedToggleComponent } from './speed-toggle.component';

/**
 * What the screen says while a bot plays: whose turn it is, "Accion N: <what it just did>", the speed control and, if an error
 * paused the runner, "Reintentar". PRESENTATIONAL. None of it is a live region: the action line changes with EVERY action, and
 * what a screen reader should hear (a new bot's turn, a conquest, the end) is announced by the page, once.
 */
@Component({
  selector: 'app-bot-banner',
  imports: [PlayerBadgeComponent, SpeedToggleComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <section class="panel banner" data-testid="bot-banner" aria-label="Turno de un bot">
      <div class="who">
        <p class="title" data-testid="bot-title">Turno de {{ name() }} (bot)</p>
        <app-player-badge [color]="color()" [name]="name()" state="active" />
      </div>
      @if (showAction()) {
        <p class="action" data-testid="bot-action">Acción {{ stepCount() }}: {{ lastActionText() }}</p>
      }
      @if (state() === 'paused-error') {
        <p class="paused" data-testid="bot-paused">El bot está en pausa por un error.</p>
      }
      <div class="controls">
        <app-speed-toggle [speed]="speed()" (speedChange)="speedChange.emit($event)" />
        @if (state() === 'paused-error') {
          <button type="button" class="btn btn-primary retry" data-testid="bot-retry" (click)="retry.emit()">Reintentar</button>
        }
      </div>
    </section>
  `,
  styles: `
    :host {
      display: block;
      min-width: 0;
    }
    .banner {
      display: grid;
      gap: var(--space-3);
      min-width: 0;
      border-color: var(--color-primary);
    }
    .banner > * {
      margin: 0;
      min-width: 0;
    }
    .who {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: var(--space-2) var(--space-4);
    }
    .title {
      margin: 0;
      font-size: var(--text-body-lg);
    }
    .action {
      overflow-wrap: anywhere;
    }
    .paused {
      color: var(--color-danger);
    }
    .controls {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: var(--space-2) var(--space-4);
    }
    .retry {
      min-width: 2.75rem;
      min-height: 2.75rem;
    }
  `,
})
export class BotBannerComponent {
  readonly name = input.required<string>();
  readonly color = input.required<PlayerColor>();
  readonly state = input<BotRunnerState>('idle');
  readonly stepCount = input(0);
  readonly lastActionText = input<string | null>(null);
  readonly speed = input<BotSpeed>('normal');

  readonly retry = output<void>();
  readonly speedChange = output<BotSpeed>();

  protected readonly showAction = computed(() => this.lastActionText() !== null && this.lastActionText() !== '');
}
