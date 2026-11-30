import { Injectable, computed, signal } from '@angular/core';
import type { MediaItem } from './api';

type VideoMode = 'closed' | 'theater' | 'mini';

interface PlaybackSnapshot {
  queue: MediaItem[];
  index: number;
  position: number;
  volume: number;
  muted: boolean;
}

const storageKey = 'vitok-angular:playback';

@Injectable({ providedIn: 'root' })
export class PlayerService {
  private readonly items = signal<MediaItem[]>([]);
  private readonly pointer = signal(-1);
  private readonly time = signal(0);
  private readonly length = signal(0);
  private readonly isPlaying = signal(false);
  private readonly level = signal(0.8);
  private readonly isMuted = signal(false);
  private readonly mode = signal<VideoMode>('closed');
  private readonly error = signal('');
  private readonly mediaFailed = signal(false);
  private audio?: HTMLAudioElement;
  private video?: HTMLVideoElement;
  private restorePosition = 0;
  private lastSave = 0;

  readonly queue = this.items.asReadonly();
  readonly index = this.pointer.asReadonly();
  readonly current = computed<MediaItem | null>(() => this.items()[this.pointer()] ?? null);
  readonly position = this.time.asReadonly();
  readonly duration = this.length.asReadonly();
  readonly playing = this.isPlaying.asReadonly();
  readonly volume = this.level.asReadonly();
  readonly muted = this.isMuted.asReadonly();
  readonly videoMode = this.mode.asReadonly();
  readonly message = this.error.asReadonly();
  readonly failed = this.mediaFailed.asReadonly();

  private get media(): HTMLMediaElement | undefined {
    const item = this.current();
    return item?.kind === 'video' ? this.video : item ? this.audio : undefined;
  }

  connect(audio: HTMLAudioElement, video: HTMLVideoElement): () => void {
    this.audio = audio;
    this.video = video;
    const events = new AbortController();
    const options = { signal: events.signal };

    for (const element of [audio, video]) {
      const active = () => element === this.media;
      element.addEventListener('loadedmetadata', () => {
        if (!active()) return;
        if (this.restorePosition > 0) {
          this.seek(this.restorePosition);
          this.restorePosition = 0;
        }
        this.sync();
      }, options);
      for (const event of ['timeupdate', 'durationchange', 'play', 'pause']) {
        element.addEventListener(event, () => {
          if (!active()) return;
          this.sync();
          if (event === 'timeupdate' && Date.now() - this.lastSave > 3000) this.save();
          if (event === 'pause') this.save();
        }, options);
      }
      element.addEventListener('ended', () => {
        if (!active()) return;
        this.sync();
        this.next();
      }, options);
      element.addEventListener('volumechange', () => {
        if (!active()) return;
        this.level.set(element.volume);
        this.isMuted.set(element.muted);
        this.save();
      }, options);
      element.addEventListener('error', () => {
        if (!active() || !element.error) return;
        this.mediaFailed.set(true);
        this.error.set('Запись не загрузилась. Попробуйте ещё раз.');
      }, options);
    }

    const current = this.current();
    if (current) {
      this.load(current, false, this.position());
    } else {
      this.restore();
    }

    return () => {
      this.save();
      events.abort();
      audio.pause();
      video.pause();
      this.audio = undefined;
      this.video = undefined;
    };
  }

  play(items: MediaItem[], index = 0): void {
    const item = items[index];
    if (!item) return;
    const same = this.current()?.id === item.id && this.media?.hasAttribute('src');
    const previous = this.media;
    this.items.set([...items]);
    this.pointer.set(index);
    if (same) {
      if (item.kind === 'video') {
        this.mode.set('theater');
        if (this.media?.paused) this.start();
      } else {
        this.toggle();
      }
    } else {
      this.release(previous);
      this.load(item, true);
    }
    this.save();
  }

  select(index: number): void {
    this.play(this.queue(), index);
  }

  enqueue(item: MediaItem): boolean {
    if (this.queue().some((entry) => entry.id === item.id)) return false;
    this.items.update((items) => [...items, item]);
    if (this.index() < 0) {
      this.pointer.set(0);
      this.load(item, false);
    }
    this.save();
    return true;
  }

  next(): void {
    if (this.index() + 1 < this.queue().length) this.select(this.index() + 1);
  }

  previous(): void {
    if (!this.current()) return;
    if (this.position() > 3 || this.index() === 0) this.seek(0);
    else this.select(this.index() - 1);
  }

  move(index: number, step: number): void {
    const queue = [...this.queue()];
    const target = index + step;
    if (!queue[index] || !queue[target]) return;
    const current = queue[this.index()];
    [queue[index], queue[target]] = [queue[target], queue[index]];
    this.items.set(queue);
    this.pointer.set(queue.indexOf(current));
    this.save();
  }

  remove(index: number): void {
    if (!this.queue()[index]) return;
    const queue = this.queue().filter((_, position) => position !== index);
    if (queue.length === 0) {
      this.clear();
      return;
    }

    const current = this.index();
    const oldMedia = this.media;
    const autoplay = this.playing();
    this.items.set(queue);
    if (index === current) {
      const replacement = Math.min(index, queue.length - 1);
      this.pointer.set(replacement);
      this.release(oldMedia);
      this.load(queue[replacement], autoplay);
    } else if (index < current) {
      this.pointer.set(current - 1);
    }
    this.save();
  }

  clear(): void {
    const oldMedia = this.media;
    this.items.set([]);
    this.pointer.set(-1);
    this.mode.set('closed');
    this.error.set('');
    this.mediaFailed.set(false);
    this.restorePosition = 0;
    this.release(oldMedia);
    this.sync();
    this.save();
  }

  toggle(): void {
    const element = this.media;
    if (!element) return;
    if (element.error) {
      this.retry();
    } else if (element.paused || element.ended) {
      if (this.current()?.kind === 'video' && this.videoMode() === 'closed') this.mode.set('theater');
      this.start();
    } else {
      element.pause();
    }
    this.sync();
  }

  seek(time: number): void {
    const element = this.media;
    if (!element || !Number.isFinite(element.duration) || !Number.isFinite(time)) return;
    element.currentTime = Math.max(0, Math.min(time, element.duration));
    this.sync();
    this.save();
  }

  setVolume(volume: number): void {
    if (!Number.isFinite(volume)) return;
    this.level.set(Math.max(0, Math.min(volume, 1)));
    this.isMuted.set(false);
    this.applyVolume();
    this.save();
  }

  toggleMute(): void {
    if (!this.volume()) this.level.set(0.8);
    else this.isMuted.update((muted) => !muted);
    this.applyVolume();
    this.save();
  }

  setVideoMode(mode: VideoMode): void {
    if (this.current()?.kind !== 'video') return;
    this.mode.set(mode);
    if (mode === 'closed') this.media?.pause();
  }

  retry(): void {
    const item = this.current();
    if (!item) return;
    this.load(item, true, this.position());
  }

  showMessage(message: string): void {
    this.mediaFailed.set(false);
    this.error.set(message);
  }

  save(): void {
    this.lastSave = Date.now();
    try {
      const snapshot: PlaybackSnapshot = {
        queue: this.queue(),
        index: this.index(),
        position: this.restorePosition || this.position(),
        volume: this.volume(),
        muted: this.muted(),
      };
      sessionStorage.setItem(storageKey, JSON.stringify(snapshot));
    } catch { /* Playback is available when storage is disabled. */ }
  }

  private restore(): void {
    try {
      const raw = sessionStorage.getItem(storageKey);
      if (!raw) return;
      const saved = JSON.parse(raw) as PlaybackSnapshot;
      if (!Array.isArray(saved.queue) || !Number.isInteger(saved.index)) return;
      if (Number.isFinite(saved.volume)) this.level.set(Math.max(0, Math.min(saved.volume, 1)));
      this.isMuted.set(saved.muted === true);
      const item = saved.queue[saved.index];
      if (!item) return;
      this.items.set(saved.queue);
      this.pointer.set(saved.index);
      this.load(item, false, Number.isFinite(saved.position) ? Math.max(0, saved.position) : 0);
    } catch { /* Ignore damaged session data. */ }
  }

  private load(item: MediaItem, autoplay: boolean, position = 0): void {
    this.time.set(position);
    this.length.set(item.durationSeconds ?? 0);
    this.isPlaying.set(false);
    this.error.set('');
    this.mediaFailed.set(false);
    this.mode.set(item.kind === 'video' && autoplay ? 'theater' : 'closed');
    this.restorePosition = position;
    const element = this.media;
    if (!element) return;
    element.src = item.url;
    this.applyVolume();
    element.load();
    if (autoplay) this.start();
  }

  private start(): void {
    const element = this.media;
    const source = element?.src;
    this.error.set('');
    void element?.play().catch((error: DOMException) => {
      if (this.media !== element || element?.src !== source || error.name === 'AbortError') return;
      if (!element?.error) this.error.set('Нажмите «Воспроизвести», чтобы продолжить.');
    });
  }

  private applyVolume(): void {
    if (!this.media) return;
    this.media.volume = this.volume();
    this.media.muted = this.muted();
  }

  private release(element: HTMLMediaElement | undefined): void {
    if (!element) return;
    element.pause();
    element.removeAttribute('src');
    element.load();
  }

  private sync(): void {
    const element = this.media;
    this.time.set(element?.currentTime || 0);
    this.length.set(element && Number.isFinite(element.duration) ? element.duration : this.current()?.durationSeconds ?? 0);
    this.isPlaying.set(!!element && !element.paused && !element.ended);
  }
}
