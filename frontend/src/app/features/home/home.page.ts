import { Component, inject } from '@angular/core';
import { RouterLink } from '@angular/router';
import { GameStore } from '../../core/state/game.store';

/** Home: new game, resume the saved game (only when there is one to resume), styleguide. */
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
        <a class="btn btn-primary" routerLink="/new">Nueva partida</a>
        @if (store.resumableId(); as id) {
          <a class="btn" [routerLink]="['/games', id]">Continuar</a>
        } @else {
          <button type="button" class="btn" disabled aria-describedby="resume-hint">Continuar</button>
        }
        <a class="btn btn-secondary" routerLink="/styleguide">Estilos</a>
      </nav>
      @if (store.resuming()) {
        <p class="muted" id="resume-hint" role="status">Buscando partida guardada...</p>
      } @else if (!store.resumableId()) {
        <p class="muted" id="resume-hint">No hay partida guardada.</p>
      }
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
    .menu .btn {
      min-height: 2.75rem;
    }
    .muted {
      color: var(--color-muted);
    }
  `,
})
export class HomePage {
  protected readonly store = inject(GameStore);

  constructor() {
    // Is there a saved game to offer? (loads it; forgets it when it is gone or finished)
    void this.store.resume();
  }
}
