import { Component, inject } from '@angular/core';
import { RouterLink, RouterOutlet } from '@angular/router';
import { ThemeService } from './shared/theme/theme.service';
import { ThemeToggleComponent } from './shared/ui/theme-toggle.component';

@Component({
  selector: 'app-root',
  imports: [RouterOutlet, RouterLink, ThemeToggleComponent],
  template: `
    <header class="shell-header">
      <a class="brand" routerLink="/">T.E.G. Arcade</a>
      <app-theme-toggle />
    </header>
    <main class="shell-main">
      <router-outlet />
    </main>
  `,
  styleUrl: './app.css',
})
export class App {
  // Instantiated at startup so the saved CRT preference and the reduced-motion query apply immediately.
  protected readonly theme = inject(ThemeService);
}
