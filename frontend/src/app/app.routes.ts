import { Routes } from '@angular/router';
import { HomePage } from './features/home/home.page';
import { StyleguidePage } from './features/styleguide/styleguide.page';

export const routes: Routes = [
  { path: '', component: HomePage, title: 'T.E.G. Arcade' },
  { path: 'styleguide', component: StyleguidePage, title: 'Guía de estilo · T.E.G. Arcade' },
  { path: '**', redirectTo: '' },
];
