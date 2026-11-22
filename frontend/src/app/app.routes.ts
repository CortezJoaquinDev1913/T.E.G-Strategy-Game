import { Routes } from '@angular/router';
import { GamePage } from './features/game/game.page';
import { HomePage } from './features/home/home.page';
import { NewGamePage } from './features/new-game/new-game.page';
import { StyleguidePage } from './features/styleguide/styleguide.page';

export const routes: Routes = [
  { path: '', component: HomePage, title: 'T.E.G. Arcade' },
  { path: 'new', component: NewGamePage, title: 'Nueva partida · T.E.G. Arcade' },
  { path: 'games/:id', component: GamePage, title: 'Partida · T.E.G. Arcade' },
  { path: 'styleguide', component: StyleguidePage, title: 'Guía de estilo · T.E.G. Arcade' },
  { path: '**', redirectTo: '' },
];
