import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { ThemeService } from '../theme/theme.service';

let nextId = 0;

@Component({
  selector: 'app-theme-toggle',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <span class="toggle">
      <input
        type="checkbox"
        role="switch"
        [id]="id"
        [checked]="theme.crtEnabled()"
        [disabled]="!theme.crtAvailable()"
        (change)="theme.toggleCrt()"
      />
      <label [for]="id">Efecto CRT</label>
      @if (!theme.crtAvailable()) {
        <small class="note">Desactivado: movimiento reducido</small>
      }
    </span>
  `,
  styles: `
    .toggle {
      display: inline-flex;
      align-items: center;
      gap: var(--space-2);
    }
    input {
      width: 1.5rem;
      height: 1.5rem;
      accent-color: var(--color-primary);
      cursor: pointer;
    }
    input:disabled {
      cursor: not-allowed;
    }
    label {
      font-family: var(--font-heading);
      font-size: var(--text-tag);
      text-transform: uppercase;
      cursor: pointer;
    }
    .note {
      color: var(--color-muted);
      font-size: var(--text-body);
    }
  `,
})
export class ThemeToggleComponent {
  protected readonly theme = inject(ThemeService);
  protected readonly id = `crt-toggle-${nextId++}`;
}
