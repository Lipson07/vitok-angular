import { HttpClient, HttpErrorResponse, HttpParams } from '@angular/common/http';
import { inject, Injectable, signal } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { environment } from './environment';

export interface User {
  id: number;
  email: string;
}

export interface MediaItem {
  id: number;
  title: string;
  artist: string;
  kind: 'audio' | 'video';
  url: string;
  durationSeconds: number | null;
  cover: string;
}

export interface PlaylistSummary {
  id: number;
  name: string;
  count: number;
}

export interface Playlist extends Omit<PlaylistSummary, 'count'> {
  tracks: MediaItem[];
  revision: string;
}

export interface CatalogQuery {
  q: string;
  kind: 'all' | MediaItem['kind'];
  sort: 'library' | 'title' | 'duration';
  page: number;
  pageSize: number;
}

export interface CatalogPage {
  items: MediaItem[];
  total: number;
  page: number;
  pageSize: number;
}

type MediaRow = Omit<MediaItem, 'cover'>;
type SavedPlaylist = Omit<Playlist, 'tracks'> & { mediaIds: number[] };

const demoKey = 'vitok-angular:playlists';
const covers: Record<number, string> = { 1: 'signal.svg', 2: 'wave.svg', 3: 'bunny.jpg' };
const mediaItem = (item: MediaRow): MediaItem => ({
  ...item,
  url: item.url.replace(/^\//, ''),
  artist: item.artist === 'Volna Lab' ? 'Студия Виток' : item.artist,
  cover: `art/${covers[item.id] ?? 'vitok.svg'}`,
});

const fold = (value: string) => value.normalize('NFC').toLowerCase().replaceAll('ё', 'е');

export function errorMessage(error: unknown): string {
  if (error instanceof HttpErrorResponse) {
    return typeof error.error?.error === 'string'
      ? error.error.error
      : 'Не удалось связаться с сервером. Попробуйте ещё раз.';
  }
  return error instanceof Error ? error.message : 'Не удалось выполнить действие.';
}

@Injectable({ providedIn: 'root' })
export class ApiService {
  private readonly http = inject(HttpClient);
  private readonly currentUser = signal<User | null>(null);
  private readonly sessionReady = signal(false);
  readonly user = this.currentUser.asReadonly();
  readonly ready = this.sessionReady.asReadonly();
  readonly demo = environment.demo;
  private demoCatalog?: Promise<MediaItem[]>;

  constructor() {
    if (this.demo) {
      this.sessionReady.set(true);
      return;
    }
    firstValueFrom(this.http.get<{ user: User | null }>('/api/me'))
      .then(({ user }) => this.currentUser.set(user))
      .catch(() => this.currentUser.set(null))
      .finally(() => this.sessionReady.set(true));
  }

  async authenticate(mode: 'login' | 'register', email: string, password: string): Promise<void> {
    if (this.demo) throw new Error('Вход доступен при запуске с сервером.');
    const { user } = await firstValueFrom(this.http.post<{ user: User }>(`/api/${mode}`, { email, password }));
    this.currentUser.set(user);
  }

  async logout(): Promise<void> {
    await firstValueFrom(this.http.post('/api/logout', {}));
    this.currentUser.set(null);
  }

  async catalog(query: CatalogQuery): Promise<CatalogPage> {
    if (!this.demo) {
      const params = new HttpParams({ fromObject: { ...query } });
      const result = await firstValueFrom(this.http.get<Omit<CatalogPage, 'items'> & { items: MediaRow[] }>('/api/media', { params }));
      return { ...result, items: result.items.map(mediaItem) };
    }
    const text = fold(query.q.trim());
    const items = (await this.getDemoCatalog()).filter((item) =>
      (query.kind === 'all' || item.kind === query.kind) && fold(`${item.title} ${item.artist}`).includes(text),
    );
    if (query.sort === 'title') items.sort((a, b) => fold(a.title).localeCompare(fold(b.title), 'ru') || a.id - b.id);
    if (query.sort === 'duration') items.sort((a, b) =>
      (a.durationSeconds ?? Infinity) - (b.durationSeconds ?? Infinity) || a.id - b.id,
    );
    const start = (query.page - 1) * query.pageSize;
    return { ...query, total: items.length, items: items.slice(start, start + query.pageSize) };
  }

  async allMedia(): Promise<MediaItem[]> {
    if (this.demo) return this.getDemoCatalog();
    const query: CatalogQuery = { q: '', kind: 'all', sort: 'library', page: 1, pageSize: 50 };
    const first = await this.catalog(query);
    const items = [...first.items];
    for (let page = 2; page <= Math.ceil(first.total / query.pageSize); page++) {
      items.push(...(await this.catalog({ ...query, page })).items);
    }
    return items;
  }

  async playlists(): Promise<PlaylistSummary[]> {
    if (this.demo) return this.readPlaylists().map(({ id, name, mediaIds }) => ({ id, name, count: mediaIds.length }));
    return (await firstValueFrom(this.http.get<{ items: PlaylistSummary[] }>('/api/playlists'))).items;
  }

  async playlist(id: number): Promise<Playlist> {
    if (this.demo) return this.expandPlaylist(this.findPlaylist(this.readPlaylists(), id), await this.getDemoCatalog());
    return this.fetchPlaylist(firstValueFrom(this.http.get<Playlist>(`/api/playlists/${id}`)));
  }

  async createPlaylist(name: string): Promise<Playlist> {
    if (!this.demo) return this.fetchPlaylist(firstValueFrom(this.http.post<Playlist>('/api/playlists', { name })));
    const playlists = this.readPlaylists();
    const id = Math.max(Date.now(), ...playlists.map((item) => item.id + 1));
    const item = { id, name: this.playlistName(name), revision: crypto.randomUUID(), mediaIds: [] };
    this.writePlaylists([item, ...playlists]);
    return this.expandPlaylist(item, []);
  }

  async updatePlaylist(id: number, name: string, mediaIds: number[], revision: string): Promise<Playlist> {
    if (!this.demo) return this.fetchPlaylist(firstValueFrom(this.http.put<Playlist>(`/api/playlists/${id}`, { name, mediaIds, revision })));
    const catalog = await this.getDemoCatalog();
    const playlists = this.readPlaylists();
    const previous = this.findPlaylist(playlists, id);
    if (previous.revision !== revision) {
      throw Object.assign(new Error('Плейлист уже изменился. Откройте сохранённую версию.'), { status: 409 });
    }
    if (new Set(mediaIds).size !== mediaIds.length || mediaIds.some((mediaId) => !catalog.some((item) => item.id === mediaId))) {
      throw new Error('Проверьте список записей.');
    }
    const next = { id, name: this.playlistName(name), revision: crypto.randomUUID(), mediaIds };
    this.writePlaylists(playlists.map((item) => item.id === id ? next : item));
    return this.expandPlaylist(next, catalog);
  }

  async deletePlaylist(id: number): Promise<void> {
    if (this.demo) {
      const playlists = this.readPlaylists();
      this.findPlaylist(playlists, id);
      this.writePlaylists(playlists.filter((item) => item.id !== id));
      return;
    }
    await firstValueFrom(this.http.delete(`/api/playlists/${id}`));
  }

  private getDemoCatalog(): Promise<MediaItem[]> {
    this.demoCatalog ??= firstValueFrom(this.http.get<MediaRow[]>('catalog.json'))
      .then((items) => items.map(mediaItem))
      .catch((error: unknown) => {
        this.demoCatalog = undefined;
        throw error;
      });
    return this.demoCatalog;
  }

  private async fetchPlaylist(request: Promise<Playlist>): Promise<Playlist> {
    const playlist = await request;
    return { ...playlist, tracks: playlist.tracks.map(mediaItem) };
  }

  private playlistName(name: string): string {
    const value = name.trim();
    if (!value || value.length > 80) throw new Error('Название должно содержать от 1 до 80 символов.');
    return value;
  }

  private readPlaylists(): SavedPlaylist[] {
    try {
      const items: unknown = JSON.parse(localStorage.getItem(demoKey) ?? '[]');
      if (Array.isArray(items)) return items;
    } catch { /* Report inaccessible storage below. */ }
    throw new Error('Не удалось прочитать плейлисты из хранилища браузера.');
  }

  private writePlaylists(items: SavedPlaylist[]): void {
    try {
      localStorage.setItem(demoKey, JSON.stringify(items));
    } catch {
      throw new Error('Не удалось сохранить плейлист в хранилище браузера.');
    }
  }

  private findPlaylist(items: SavedPlaylist[], id: number): SavedPlaylist {
    const item = items.find((playlist) => playlist.id === id);
    if (!item) throw new Error('Плейлист не найден.');
    return item;
  }

  private expandPlaylist(item: SavedPlaylist, catalog: MediaItem[]): Playlist {
    const byId = new Map(catalog.map((row) => [row.id, row]));
    return { id: item.id, name: item.name, revision: item.revision, tracks: item.mediaIds.flatMap((id) => byId.get(id) ?? []) };
  }
}
