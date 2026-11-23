import { ChangeDetectionStrategy, Component, computed, input, output } from '@angular/core';
import { ApiError, apiErrorMessage } from '../../../core/api/api-error';

/**
 * The last failure (role=alert) and the non-blocking notice (role=status). The game stays on screen under them: they only talk.
 * "Reintentar" is offered only when the store has an action of unknown outcome to repeat (a network failure or a 500): repeating it
 * reuses the same commandId, so it is safe. PRESENTATIONAL: the texts come from `apiErrorMessage` (Spanish, by code).
 */
@Component({
  selector: 'app-feedback-banner',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (message(); as text) {
      <div class="banner banner-error" role="alert">
        <p class="text">{{ text }}</p>
        <div class="actions">
          @if (canRetryNow()) {
            <button type="button" class="btn btn-primary" (click)="retry.emit()">Reintentar</button>
          }
          <button type="button" class="btn" aria-label="Descartar el error" (click)="dismissError.emit()">Cerrar</button>
        </div>
      </div>
    }
    @if (notice(); as aviso) {
      <div class="banner" role="status">
        <p class="text">{{ aviso }}</p>
        <div class="actions">
          <button type="button" class="btn" aria-label="Descartar el aviso" (click)="dismissNotice.emit()">Cerrar</button>
        </div>
      </div>
    }
  `,
  styles: `
    :host {
      display: grid;
      gap: var(--space-3);
      min-width: 0;
    }
    :host:empty {
      display: none;
    }
    .banner {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      justify-content: space-between;
      gap: var(--space-2) var(--space-4);
      min-width: 0;
      padding: var(--space-3);
      border: var(--border-thin) solid var(--color-primary);
      background: var(--color-surface);
    }
    .banner-error {
      border-color: var(--color-danger);
      color: var(--color-danger);
    }
    .text {
      flex: 1 1 14rem;
      min-width: 0;
      margin: 0;
      overflow-wrap: anywhere;
    }
    .actions {
      display: flex;
      flex-wrap: wrap;
      gap: var(--space-2);
    }
    .btn {
      min-width: 2.75rem;
      min-height: 2.75rem;
    }
  `,
})
export class FeedbackBannerComponent {
  readonly error = input<ApiError | null>(null);
  readonly notice = input<string | null>(null);
  /** An action of unknown outcome can be repeated (GameStore.canRetry). */
  readonly canRetry = input(false);

  readonly retry = output<void>();
  readonly dismissError = output<void>();
  readonly dismissNotice = output<void>();

  protected readonly message = computed(() => {
    const error = this.error();
    return error ? apiErrorMessage(error) : null;
  });
  protected readonly canRetryNow = computed(() => {
    const error = this.error();
    return this.canRetry() && error !== null && (error.status === 0 || error.status >= 500);
  });
}
