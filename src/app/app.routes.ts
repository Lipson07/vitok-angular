import { Routes } from '@angular/router';

const catalog = () => import('./features/catalog/catalog-page').then((module) => module.CatalogPage);
const account = () => import('./features/account/account.page').then((module) => module.AccountPage);
const playlists = () => import('./features/playlists/playlists.page').then((module) => module.PlaylistsPage);

export const routes: Routes = [
  { path: '', pathMatch: 'full', title: 'Виток — медиатека', loadComponent: catalog },
  { path: 'music', title: 'Музыка — Виток', data: { kind: 'audio' }, loadComponent: catalog },
  { path: 'video', title: 'Видео — Виток', data: { kind: 'video' }, loadComponent: catalog },
  { path: 'playlists', title: 'Моя коллекция — Виток', loadComponent: playlists },
  { path: 'playlists/:id', title: 'Плейлист — Виток', loadComponent: playlists },
  { path: 'login', title: 'Вход — Виток', data: { mode: 'login' }, loadComponent: account },
  { path: 'register', title: 'Регистрация — Виток', data: { mode: 'register' }, loadComponent: account },
  { path: 'account', redirectTo: 'playlists' },
  { path: 'credits', title: 'Авторы и лицензии — Виток', loadComponent: () => import('./features/credits/credits-page').then((module) => module.CreditsPage) },
  { path: '**', redirectTo: '' },
];
