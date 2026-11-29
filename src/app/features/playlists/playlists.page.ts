import { ChangeDetectionStrategy, Component, computed, DestroyRef, effect, inject, signal } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { ApiService, errorMessage, MediaItem, Playlist, PlaylistSummary } from '../../core/api';
import { PlayerService } from '../../core/player';

type PlaylistDraft = { name: string; mediaIds: number[]; revision: string };

function mediaId(value: string | null): number | null {
  if (!value || !/^[1-9]\d*$/.test(value)) return null;

  const parsed = Number(value);
  return Number.isSafeInteger(parsed) ? parsed : null;
}

function draftKey(id: number, owner: string): string {
  return `vitok-angular:playlist-draft:${owner}:${id}`;
}

function newPlaylistKey(owner: string): string {
  return `vitok-angular:playlist-new:${owner}`;
}

function readSession(key: string): string {
  try {
    return sessionStorage.getItem(key) ?? '';
  } catch {
    return '';
  }
}

function writeSession(key: string, value: string): void {
  try {
    if (value) sessionStorage.setItem(key, value);
    else sessionStorage.removeItem(key);
  } catch {
    // The current editor remains usable when session storage is disabled.
  }
}

function readDraft(id: number, owner: string): PlaylistDraft | null {
  try {
    const data = JSON.parse(readSession(draftKey(id, owner)) || 'null');
    if (
      typeof data?.name === 'string' &&
      typeof data.revision === 'string' &&
      Array.isArray(data.mediaIds) &&
      data.mediaIds.every((value: unknown) => Number.isSafeInteger(value))
    ) {
      return data;
    }
  } catch {
    return null;
  }
  return null;
}

@Component({
  selector: 'vitok-playlists-page',
  standalone: true,
  imports: [FormsModule, RouterLink],
  templateUrl: './playlists.page.html',
  styleUrl: './playlists.page.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class PlaylistsPage {
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly destroyRef = inject(DestroyRef);
  protected readonly api = inject(ApiService);
  protected readonly player = inject(PlayerService);
  private readonly params = toSignal(this.route.paramMap, { initialValue: this.route.snapshot.paramMap });
  private readonly query = toSignal(this.route.queryParamMap, { initialValue: this.route.snapshot.queryParamMap });
  private readonly refresh = signal(0);
  private request = 0;
  private readonly owner = computed(() => this.api.demo ? 'local' : this.api.user()?.email ?? '');
  protected readonly canEdit = computed(() => this.api.demo || this.api.user() !== null);
  protected readonly id = computed(() => this.params().get('id'));
  protected readonly pendingMedia = computed(() => mediaId(this.query().get('add')));
  protected readonly signInParams = computed(() => ({
    return: this.router.serializeUrl(
      this.router.createUrlTree(this.id() ? ['/playlists', this.id()] : ['/playlists'], {
        queryParams: this.pendingMedia() ? { add: this.pendingMedia() } : {},
      }),
    ),
  }));
  protected readonly items = signal<PlaylistSummary[]>([]);
  protected readonly playlist = signal<Playlist | null>(null);
  protected readonly name = signal('');
  protected readonly newName = signal('');
  protected readonly tracks = signal<MediaItem[]>([]);
  protected readonly library = signal<MediaItem[]>([]);
  protected readonly available = computed(() => {
    const used = new Set(this.tracks().map((item) => item.id));
    return this.library().filter((item) => !used.has(item.id));
  });
  protected readonly changed = computed(() => {
    const saved = this.playlist();
    return saved !== null && (
      this.name() !== saved.name ||
      this.tracks().length !== saved.tracks.length ||
      this.tracks().some((track, index) => track.id !== saved.tracks[index]?.id)
    );
  });
  protected readonly revision = signal('');
  protected readonly conflict = computed(() => this.playlist() !== null && this.revision() !== this.playlist()?.revision);
  protected readonly loading = signal(true);
  protected readonly busy = signal(false);
  protected readonly loadFailure = signal('');
  protected readonly failure = signal('');
  protected readonly status = signal('');
  protected readonly confirmingDelete = signal(false);

  constructor() {
    effect(() => {
      const request = ++this.request;
      const id = this.id();
      const owner = this.owner();
      this.refresh();
      this.resetView();
      if (this.api.ready()) {
        if (owner) {
          this.newName.set(readSession(newPlaylistKey(owner)));
          void this.load(id, owner, request);
        } else {
          this.loading.set(false);
        }
      }
    });
  }

  private resetView(): void {
    this.items.set([]);
    this.playlist.set(null);
    this.name.set('');
    this.tracks.set([]);
    this.library.set([]);
    this.revision.set('');
    this.loading.set(true);
    this.busy.set(false);
    this.loadFailure.set('');
    this.failure.set('');
    this.status.set('');
    this.confirmingDelete.set(false);
  }

  private current(request: number): boolean {
    return request === this.request && !this.destroyRef.destroyed;
  }

  private async load(rawId: string | null, owner: string, request: number): Promise<void> {
    try {
      if (rawId === null) {
        const playlists = await this.api.playlists();
        if (this.current(request)) this.items.set(playlists);
        return;
      }

      const id = mediaId(rawId);
      if (id === null) {
        this.loadFailure.set('Плейлист не найден.');
        return;
      }

      const [playlist, library] = await Promise.all([this.api.playlist(id), this.api.allMedia()]);
      if (!this.current(request)) return;

      this.library.set(library);
      this.setPlaylist(playlist);
      const draft = readDraft(id, owner);
      if (draft) {
        const byId = new Map([...library, ...playlist.tracks].map((track) => [track.id, track]));
        this.name.set(draft.name);
        this.tracks.set(draft.mediaIds.flatMap((id) => {
          const track = byId.get(id);
          return track ? [track] : [];
        }));
        this.revision.set(draft.revision);
      }

      const addId = this.pendingMedia();
      if (addId !== null) {
        const selected = this.available().find((item) => item.id === addId);
        if (selected) {
          this.addTrack(selected);
          this.status.set('Запись добавлена в черновик. Сохраните плейлист.');
        }
        void this.router.navigate([], {
          relativeTo: this.route,
          queryParams: { add: null },
          queryParamsHandling: 'merge',
          replaceUrl: true,
        });
      }
    } catch (error) {
      if (this.current(request)) this.loadFailure.set(errorMessage(error));
    } finally {
      if (this.current(request)) this.loading.set(false);
    }
  }

  private setPlaylist(playlist: Playlist): void {
    this.playlist.set(playlist);
    this.name.set(playlist.name);
    this.tracks.set(playlist.tracks);
    this.revision.set(playlist.revision);
  }

  protected reload(): void {
    this.refresh.update((count) => count + 1);
  }

  protected setNewName(name: string): void {
    this.newName.set(name);
    this.failure.set('');
    writeSession(newPlaylistKey(this.owner()), name);
  }

  protected async create(): Promise<void> {
    const name = this.newName().trim();
    if (!name || this.busy()) return;

    const request = this.request;
    const add = this.pendingMedia();
    await this.perform(async () => {
      const playlist = await this.api.createPlaylist(name);
      if (this.current(request)) {
        this.setNewName('');
        await this.router.navigate(['/playlists', playlist.id], { queryParams: add ? { add } : {} });
      }
    });
  }

  protected rename(name: string): void {
    this.name.set(name);
    this.rememberDraft();
  }

  protected addTrack(track: MediaItem): void {
    if (this.tracks().length >= 100 || this.tracks().some((item) => item.id === track.id)) return;

    this.tracks.update((tracks) => [...tracks, track]);
    this.rememberDraft();
  }

  protected removeTrack(id: number): void {
    this.tracks.update((tracks) => tracks.filter((item) => item.id !== id));
    this.rememberDraft();
  }

  protected moveTrack(index: number, delta: number): void {
    const tracks = [...this.tracks()];
    const target = index + delta;
    if (target < 0 || target >= tracks.length) return;

    [tracks[index], tracks[target]] = [tracks[target], tracks[index]];
    this.tracks.set(tracks);
    this.rememberDraft();
  }

  private rememberDraft(): void {
    const playlist = this.playlist();
    if (!playlist) return;

    this.status.set('');
    this.failure.set('');
    const key = draftKey(playlist.id, this.owner());
    if (!this.changed()) {
      writeSession(key, '');
      return;
    }
    const draft: PlaylistDraft = {
      name: this.name(),
      mediaIds: this.tracks().map((track) => track.id),
      revision: this.revision(),
    };
    writeSession(key, JSON.stringify(draft));
  }

  protected async save(): Promise<void> {
    const playlist = this.playlist();
    const name = this.name().trim();
    if (!playlist || !name || this.busy() || this.conflict() || !this.changed()) return;

    const request = this.request;
    const owner = this.owner();
    await this.perform(async () => {
      try {
        const saved = await this.api.updatePlaylist(
          playlist.id,
          name,
          this.tracks().map((track) => track.id),
          this.revision(),
        );
        writeSession(draftKey(playlist.id, owner), '');
        if (!this.current(request)) return;

        this.setPlaylist(saved);
        this.status.set('Плейлист сохранён.');
      } catch (error) {
        if ((error as { status?: number } | null)?.status === 409 && this.current(request)) {
          const latest = await this.api.playlist(playlist.id);
          if (this.current(request)) this.playlist.set(latest);
        }
        throw error;
      }
    });
  }

  protected restoreSaved(): void {
    const saved = this.playlist();
    if (!saved) return;

    this.setPlaylist(saved);
    this.rememberDraft();
    this.status.set('Открыта сохранённая версия.');
  }

  protected keepDraft(): void {
    const saved = this.playlist();
    if (!saved) return;

    this.revision.set(saved.revision);
    this.rememberDraft();
    this.status.set('Черновик готов к сохранению.');
  }

  protected async delete(): Promise<void> {
    const playlist = this.playlist();
    if (!playlist || !this.confirmingDelete() || this.busy()) return;

    const request = this.request;
    const owner = this.owner();
    await this.perform(async () => {
      await this.api.deletePlaylist(playlist.id);
      writeSession(draftKey(playlist.id, owner), '');
      if (this.current(request)) await this.router.navigate(['/playlists']);
    });
  }

  private async perform(action: () => Promise<void>): Promise<void> {
    const request = this.request;
    this.busy.set(true);
    this.failure.set('');
    this.status.set('');
    try {
      await action();
    } catch (error) {
      if (this.current(request)) this.failure.set(errorMessage(error));
    } finally {
      if (this.current(request)) this.busy.set(false);
    }
  }
}
