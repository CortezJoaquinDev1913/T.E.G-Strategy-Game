import { Component, inject, signal } from '@angular/core';
import { ThemeService } from '../../shared/theme/theme.service';
import { PlayerBadgeComponent } from '../../shared/ui/player-badge.component';
import { PLAYER_COLORS, PlayerState } from '../../shared/ui/player-shapes';
import { ThemeToggleComponent } from '../../shared/ui/theme-toggle.component';

interface Swatch {
  readonly token: string;
  readonly label: string;
}

/** Living style guide at /styleguide: shows every token and primitive of the ARCADE theme. */
@Component({
  selector: 'app-styleguide-page',
  imports: [PlayerBadgeComponent, ThemeToggleComponent],
  templateUrl: './styleguide.page.html',
  styleUrl: './styleguide.page.css',
})
export class StyleguidePage {
  private readonly theme = inject(ThemeService);

  protected readonly swatches: readonly Swatch[] = [
    { token: '--color-bg', label: 'Fondo' },
    { token: '--color-surface', label: 'Panel' },
    { token: '--color-surface-raised', label: 'Panel elevado' },
    { token: '--color-text', label: 'Texto' },
    { token: '--color-muted', label: 'Texto suave' },
    { token: '--color-primary', label: 'Primario' },
    { token: '--color-secondary', label: 'Secundario' },
    { token: '--color-danger', label: 'Peligro' },
    { token: '--color-success', label: 'Éxito' },
    { token: '--color-border', label: 'Borde' },
  ];

  protected readonly colors = PLAYER_COLORS;
  protected readonly players: ReadonlyArray<{ name: string; color: (typeof PLAYER_COLORS)[number]; state: PlayerState; score: number }> = [
    { name: 'Ana', color: 'Azul', state: 'active', score: 12 },
    { name: 'Beto', color: 'Rojo', state: 'normal', score: 9 },
    { name: 'Cami', color: 'Negro', state: 'eliminated', score: 0 },
  ];

  protected readonly dice = signal<readonly number[]>([4, 2, 6]);
  protected readonly rolling = signal(false);

  protected roll(): void {
    const next = Array.from({ length: 3 }, () => 1 + Math.floor(Math.random() * 6));
    const ms = this.theme.animationMs(600); // 0 under prefers-reduced-motion: no tumble, instant result
    if (ms === 0) {
      this.dice.set(next);
      return;
    }
    this.rolling.set(true);
    setTimeout(() => {
      this.dice.set(next);
      this.rolling.set(false);
    }, ms);
  }
}
