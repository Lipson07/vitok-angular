import { Component, DestroyRef, ElementRef, afterNextRender, inject, signal, viewChild } from '@angular/core';
import { PlayerService } from '../../core/player';

interface Position {
  x: number;
  y: number;
}

@Component({
  selector: 'vitok-player',
  templateUrl: './player-dock.html',
  styleUrl: './player-dock.css',
  host: {
    '(window:resize)': 'reposition()',
    '(window:pagehide)': 'player.save()',
    '(document:keydown.escape)': 'escape()',
  },
})
export class PlayerDock {
  protected readonly player = inject(PlayerService);
  protected readonly queueOpen = signal(false);
  protected readonly videoPosition = signal<Position | null>(null);
  protected readonly fullscreenSupported = document.fullscreenEnabled;
  protected readonly pictureInPictureSupported = document.pictureInPictureEnabled;

  private readonly audio = viewChild.required<ElementRef<HTMLAudioElement>>('audio');
  private readonly video = viewChild.required<ElementRef<HTMLVideoElement>>('video');
  private readonly stage = viewChild.required<ElementRef<HTMLElement>>('stage');
  private readonly dock = viewChild.required<ElementRef<HTMLElement>>('dock');
  private readonly queueToggle = viewChild.required<ElementRef<HTMLButtonElement>>('queueToggle');
  private readonly queueClose = viewChild.required<ElementRef<HTMLButtonElement>>('queueClose');
  private readonly videoOpen = viewChild<ElementRef<HTMLButtonElement>>('videoOpen');
  private readonly modeToggle = viewChild.required<ElementRef<HTMLButtonElement>>('modeToggle');
  private drag?: { pointer: number; pointerStart: Position; windowStart: Position };

  constructor() {
    const destroy = inject(DestroyRef);
    afterNextRender(() => {
      const disconnect = this.player.connect(this.audio().nativeElement, this.video().nativeElement);
      destroy.onDestroy(disconnect);
    });
  }

  protected toggleQueue(): void {
    if (this.queueOpen()) {
      this.closeQueue();
      return;
    }
    if (this.player.videoMode() === 'theater') this.player.setVideoMode('mini');
    this.queueOpen.set(true);
    requestAnimationFrame(() => this.queueClose().nativeElement.focus());
  }

  protected closeQueue(): void {
    this.queueOpen.set(false);
    this.queueToggle().nativeElement.focus();
    requestAnimationFrame(() => this.reposition());
  }

  protected toggleVideoMode(): void {
    if (this.player.videoMode() === 'mini') this.openVideo();
    else {
      this.player.setVideoMode('mini');
      this.modeToggle().nativeElement.focus();
    }
  }

  protected openVideo(): void {
    this.queueOpen.set(false);
    this.player.setVideoMode('theater');
    requestAnimationFrame(() => this.modeToggle().nativeElement.focus());
  }

  protected closeVideo(): void {
    this.player.setVideoMode('closed');
    this.videoOpen()?.nativeElement.focus();
  }

  protected escape(): void {
    if (document.fullscreenElement) return;
    if (this.queueOpen()) this.closeQueue();
    else if (this.player.videoMode() !== 'closed') this.closeVideo();
  }

  protected async fullscreen(): Promise<void> {
    try {
      if (document.fullscreenElement) await document.exitFullscreen();
      else await this.stage().nativeElement.requestFullscreen();
    } catch {
      this.player.showMessage('Браузер не разрешил полноэкранный режим.');
    }
  }

  protected async pictureInPicture(): Promise<void> {
    try {
      if (document.pictureInPictureElement) await document.exitPictureInPicture();
      else await this.video().nativeElement.requestPictureInPicture();
    } catch {
      this.player.showMessage('Браузер не разрешил открытие видео в системном окне.');
    }
  }

  protected startDrag(event: PointerEvent): void {
    if (event.button !== 0 || !this.canMove()) return;
    const rect = this.stage().nativeElement.getBoundingClientRect();
    this.drag = {
      pointer: event.pointerId,
      pointerStart: { x: event.clientX, y: event.clientY },
      windowStart: { x: rect.left, y: rect.top },
    };
    (event.currentTarget as HTMLElement).setPointerCapture(event.pointerId);
  }

  protected dragTo(event: PointerEvent): void {
    const drag = this.drag;
    if (drag?.pointer !== event.pointerId || !this.canMove()) return;
    this.place({
      x: drag.windowStart.x + event.clientX - drag.pointerStart.x,
      y: drag.windowStart.y + event.clientY - drag.pointerStart.y,
    });
  }

  protected stopDrag(event: PointerEvent): void {
    if (this.drag?.pointer === event.pointerId) this.drag = undefined;
  }

  protected moveWithKey(event: KeyboardEvent): void {
    const directions: Record<string, Position> = {
      ArrowLeft: { x: -1, y: 0 },
      ArrowRight: { x: 1, y: 0 },
      ArrowUp: { x: 0, y: -1 },
      ArrowDown: { x: 0, y: 1 },
    };
    const direction = directions[event.key];
    if (!direction || !this.canMove()) return;
    event.preventDefault();
    const rect = this.stage().nativeElement.getBoundingClientRect();
    const step = event.shiftKey ? 48 : 16;
    this.place({ x: rect.left + direction.x * step, y: rect.top + direction.y * step });
  }

  protected reposition(): void {
    const position = this.videoPosition();
    if (position && this.canMove()) this.place(position);
  }

  protected formatTime(seconds: number): string {
    const whole = Math.max(0, Math.floor(seconds || 0));
    return `${Math.floor(whole / 60)}:${String(whole % 60).padStart(2, '0')}`;
  }

  private canMove(): boolean {
    return this.player.videoMode() === 'mini' && !this.queueOpen() && window.innerWidth > 700 && !document.fullscreenElement;
  }

  private place(position: Position): void {
    const rect = this.stage().nativeElement.getBoundingClientRect();
    const top = this.dock().nativeElement.getBoundingClientRect().top;
    this.videoPosition.set({
      x: Math.max(8, Math.min(position.x, window.innerWidth - rect.width - 8)),
      y: Math.max(8, Math.min(position.y, top - rect.height - 8)),
    });
  }
}
