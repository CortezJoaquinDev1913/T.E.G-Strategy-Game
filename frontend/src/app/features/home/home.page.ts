import { Component } from '@angular/core';
import { RouterLink } from '@angular/router';

/** Placeholder home: title and menu stub. The real menu (new game / resume) arrives in phase 14. */
@Component({
  selector: 'app-home-page',
  imports: [RouterLink],
  template: `
    <section class="panel hero">
      <h1>T.E.G. Arcade</h1>
      <p>
        Juego de estrategia por turnos para 2 a 4 jugadores, en la misma pantalla. Es un juego original
        inspirado en un clásico juego de mesa.
      </p>
      <nav aria-label="Menú principal" class="menu">
        <button type="button" class="btn btn-primary" disabled>Nueva partida</button>
        <button type="button" class="btn" disabled>Continuar</button>
        <a class="btn btn-secondary" routerLink="/styleguide">Estilos</a>
      </nav>
      <p class="muted">Próximamente: las partidas se podrán jugar desde aquí.</p>
    </section>
  `,
  styles: `
    .hero {
      max-width: 40rem;
      margin: var(--space-6) auto;
    }
    .menu {
      display: flex;
      flex-wrap: wrap;
      gap: var(--space-4);
      margin: var(--space-5) 0;
    }
    .muted {
      color: var(--color-muted);
    }
  `,
})
export class HomePage {}
