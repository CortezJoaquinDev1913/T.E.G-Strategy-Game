import { Routes } from '@angular/router';
import { HomePage } from './features/home/home.page';

// El menú se carga junto con la app. Las pantallas pesadas se cargan al entrar:
// la partida arrastra el tablero (geometría de 50 territorios) y el resto de su UI.
export const routes: Routes = [
  { path: '', component: HomePage, title: 'T.E.G. Arcade' },
  {
    path: 'new',
    loadComponent: () => import('./features/new-game/new-game.page').then((m) => m.NewGamePage),
    title: 'Nueva partida · T.E.G. Arcade',
  },
  {
    path: 'games/:id',
    loadComponent: () => import('./features/game/game.page').then((m) => m.GamePage),
    title: 'Partida · T.E.G. Arcade',
  },
  {
    path: 'styleguide',
    loadComponent: () => import('./features/styleguide/styleguide.page').then((m) => m.StyleguidePage),
    title: 'Guía de estilo · T.E.G. Arcade',
  },
  { path: '**', redirectTo: '' },
];
