import { Location } from '@angular/common';
import { Component, inject } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { NavigationEnd, PRIMARY_OUTLET, Router, RouterLink, RouterLinkActive, RouterOutlet } from '@angular/router';
import { filter, map } from 'rxjs';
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
  private readonly location = inject(Location);
  readonly accountScreen = toSignal(
    this.router.events.pipe(
      filter((event): event is NavigationEnd => event instanceof NavigationEnd),
      map((event) => this.isAccountScreen(event.urlAfterRedirects)),
    ),
    { initialValue: this.isAccountScreen(this.location.path()) },
  );

  private isAccountScreen(url: string): boolean {
    const path = this.router.parseUrl(url).root.children[PRIMARY_OUTLET]?.segments[0]?.path;
    return path === 'login' || path === 'register';
  }
}
