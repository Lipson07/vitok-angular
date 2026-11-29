import { Component, inject } from '@angular/core';
import { Router, RouterLink, RouterLinkActive, RouterOutlet } from '@angular/router';
import { ApiService } from './core/api';
import { PlayerDock } from './features/player/player-dock';

@Component({
  selector: 'vitok-app',
  imports: [RouterLink, RouterLinkActive, RouterOutlet, PlayerDock],
  templateUrl: './app.html',
})
export class App {
  readonly api = inject(ApiService);
  readonly router = inject(Router);
}
