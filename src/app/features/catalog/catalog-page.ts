import { Component, computed, DestroyRef, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { ApiService, CatalogQuery, errorMessage, MediaItem } from '../../core/api';
import { PlayerService } from '../../core/player';

type View = 'grid' | 'list';

@Component({
  imports: [RouterLink],
  templateUrl: './catalog-page.html',
  styleUrl: './catalog-page.css',
})
export class CatalogPage {
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly api = inject(ApiService);
  private readonly player = inject(PlayerService);
  private readonly destroyRef = inject(DestroyRef);
  private request = 0;
  private readonly pageSize = 12;
  readonly section: CatalogQuery['kind'] = this.route.snapshot.data['kind'] ?? 'all';
  readonly q = signal('');
  readonly kind = signal<CatalogQuery['kind']>(this.section);
  readonly sort = signal<CatalogQuery['sort']>('library');
  readonly page = signal(1);
  readonly view = signal<View>(this.savedView());
  readonly items = signal<MediaItem[]>([]);
  readonly total = signal(0);
  readonly lastPage = computed(() => Math.max(1, Math.ceil(this.total() / this.pageSize)));
  readonly pending = signal(true);
  readonly error = signal('');
  readonly queueMessage = signal('');
  readonly title = this.section === 'audio' ? 'Музыка' : this.section === 'video' ? 'Видео' : 'Медиатека';

  constructor() {
    this.route.queryParamMap.pipe(takeUntilDestroyed(this.destroyRef)).subscribe((params) => {
      const sort = params.get('sort');
      const kind = params.get('kind');
      const page = Number(params.get('page'));
      this.q.set((params.get('q') ?? '').trim().slice(0, 100));
      this.sort.set(sort === 'title' || sort === 'duration' ? sort : 'library');
      this.kind.set(this.section !== 'all' ? this.section : kind === 'audio' || kind === 'video' ? kind : 'all');
      this.page.set(Number.isInteger(page) && page >= 1 && page <= 1000 ? page : 1);
      void this.load();
    });
  }

  async load(): Promise<void> {
    const request = ++this.request;
    this.error.set('');
    this.pending.set(true);
    try {
      const result = await this.api.catalog({ q: this.q(), kind: this.kind(), sort: this.sort(), page: this.page(), pageSize: this.pageSize });
      if (request !== this.request || this.destroyRef.destroyed) return;
      this.total.set(result.total);
      if (this.page() > this.lastPage()) {
        await this.navigate({ page: this.lastPage() }, true);
        return;
      }
      this.items.set(result.items);
    } catch (error) {
      if (request === this.request) this.error.set(errorMessage(error));
    } finally {
      if (request === this.request) this.pending.set(false);
    }
  }

  search(event: Event, value: string): void {
    event.preventDefault();
    void this.navigate({ q: value.trim().slice(0, 100), page: 1 });
  }

  filter(kind: CatalogQuery['kind']): void {
    void this.navigate({ kind, page: 1 });
  }

  changeSort(sort: string): void {
    if (sort === 'duration' || sort === 'title' || sort === 'library') void this.navigate({ sort, page: 1 });
  }

  changePage(page: number): void {
    void this.navigate({ page });
  }

  reset(): void {
    void this.navigate({ q: '', kind: this.section, sort: 'library', page: 1 });
  }

  changeView(view: View): void {
    this.view.set(view);
    try { sessionStorage.setItem('vitok-angular:catalog-view', view); } catch { /* Optional preference. */ }
  }

  play(index: number): void {
    this.player.play(this.items(), index);
  }

  enqueue(item: MediaItem): void {
    const added = this.player.enqueue(item);
    this.queueMessage.set(added ? `«${item.title}» добавлено в очередь` : `«${item.title}» уже в очереди`);
  }

  formatTime(seconds: number | null): string {
    if (seconds === null) return '';
    return `${Math.floor(seconds / 60)}:${String(Math.floor(seconds % 60)).padStart(2, '0')}`;
  }

  private navigate(changes: Partial<CatalogQuery>, replaceUrl = false): Promise<boolean> {
    const { q = this.q(), kind = this.kind(), sort = this.sort(), page = this.page() } = changes;
    return this.router.navigate([], {
      relativeTo: this.route,
      queryParams: {
        q: q || null,
        kind: this.section === 'all' && kind !== 'all' ? kind : null,
        sort: sort === 'library' ? null : sort,
        page: page === 1 ? null : page,
      },
      replaceUrl,
    });
  }

  private savedView(): View {
    try { return sessionStorage.getItem('vitok-angular:catalog-view') === 'list' ? 'list' : 'grid'; }
    catch { return 'grid'; }
  }
}
