// Fork-only page: paste a link, get the best-quality MP4. Talks to the same
// backend and socket as upstream's UI, through DownloadsService.

import { ChangeDetectionStrategy, Component, ElementRef, inject, output, signal, viewChild, afterNextRender } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { merge } from 'rxjs';
import { FormsModule } from '@angular/forms';
import { FontAwesomeModule } from '@fortawesome/angular-fontawesome';
import { IconDefinition } from '@fortawesome/fontawesome-svg-core';
import {
  faArrowDown, faCircleNotch, faLink, faRotateRight, faXmark, faSliders, faCheck, faTriangleExclamation, faPaste,
} from '@fortawesome/free-solid-svg-icons';
import { faYoutube, faXTwitter, faInstagram, faTiktok, faRedditAlien, faVimeoV, faFacebookF, faTwitch } from '@fortawesome/free-brands-svg-icons';
import { DownloadsService } from '../services/downloads.service';
import { Download } from '../interfaces/download';
import { Status } from '../interfaces/status';

interface Item {
  key: string;
  where: 'queue' | 'done';
  dl: Download;
}

const PLATFORMS: { test: RegExp; icon: IconDefinition; name: string }[] = [
  { test: /(^|\.)(youtube\.com|youtu\.be)$/, icon: faYoutube, name: 'youtube' },
  { test: /(^|\.)(x\.com|twitter\.com)$/, icon: faXTwitter, name: 'x' },
  { test: /(^|\.)instagram\.com$/, icon: faInstagram, name: 'instagram' },
  { test: /(^|\.)tiktok\.com$/, icon: faTiktok, name: 'tiktok' },
  { test: /(^|\.)(reddit\.com|redd\.it)$/, icon: faRedditAlien, name: 'reddit' },
  { test: /(^|\.)vimeo\.com$/, icon: faVimeoV, name: 'vimeo' },
  { test: /(^|\.)(facebook\.com|fb\.watch)$/, icon: faFacebookF, name: 'facebook' },
  { test: /(^|\.)twitch\.tv$/, icon: faTwitch, name: 'twitch' },
];

const ACTIVE_LABELS: Record<string, string> = {
  preparing: 'Préparation…',
  queued: 'En attente',
  pending: 'En attente',
  scheduled: 'Programmé',
  postprocessing: 'Finalisation…',
  is_live: 'Direct en attente',
};

// After an add returns, entries that enter the queue within this window still
// count as "ours" (the socket event can trail the HTTP response) and are saved
// to this device automatically once finished. The server normalises URLs
// (youtu.be -> youtube.com/watch), so "ours" is tracked by queue key, not by
// the URL that was typed.
const AUTO_SAVE_GRACE_MS = 20_000;
const MAX_ITEMS = 15;

@Component({
  selector: 'app-simple',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [FormsModule, FontAwesomeModule],
  templateUrl: './simple.component.html',
  styleUrl: './simple.component.sass',
})
export class SimpleComponent {
  private downloads = inject(DownloadsService);
  private http = inject(HttpClient);

  readonly advanced = output<void>();
  readonly input = viewChild<ElementRef<HTMLInputElement>>('urlInput');

  readonly icons = {
    arrow: faArrowDown, spin: faCircleNotch, link: faLink, retry: faRotateRight, close: faXmark,
    sliders: faSliders, check: faCheck, warn: faTriangleExclamation, paste: faPaste,
  };

  url = signal('');
  submitting = signal(false);
  error = signal<string | null>(null);
  items = signal<Item[]>([]);
  loaded = signal(false);

  private autoSave = new Set<string>();
  private armedUntil = 0;
  private prevQueueKeys = new Set<string>();

  constructor() {
    // Upstream's UI sets the theme on <html>; this page is always dark.
    document.documentElement.setAttribute('data-bs-theme', 'dark');

    merge(this.downloads.queueChanged, this.downloads.doneChanged, this.downloads.updated)
      .pipe(takeUntilDestroyed())
      .subscribe(() => this.refresh());
    this.refresh();

    afterNextRender(() => this.input()?.nativeElement.focus());
  }

  canPaste(): boolean {
    return typeof navigator !== 'undefined' && !!navigator.clipboard?.readText;
  }

  async pasteAndGo() {
    try {
      const text = (await navigator.clipboard.readText()).trim();
      if (!text) {
        this.error.set('Le presse-papiers est vide.');
        return;
      }
      this.url.set(text);
      this.submit();
    } catch {
      this.error.set('Accès au presse-papiers refusé : colle le lien dans le champ.');
      this.input()?.nativeElement.focus();
    }
  }

  clear() {
    this.url.set('');
    this.error.set(null);
    this.input()?.nativeElement.focus();
  }

  submit() {
    const url = this.url().trim();
    if (!url || this.submitting()) {
      return;
    }
    if (!/^https?:\/\//i.test(url)) {
      this.error.set('Ça ne ressemble pas à un lien (il doit commencer par https://).');
      return;
    }
    this.error.set(null);
    this.submitting.set(true);
    // Armed until the server answers (extraction can take a while), then
    // for a grace period.
    this.armedUntil = Infinity;
    const disarm = () => this.armedUntil = Date.now() + AUTO_SAVE_GRACE_MS;

    this.http.post<Status>('add', {
      url,
      download_type: 'video',
      codec: 'auto',
      format: 'mp4',
      quality: 'best',
      auto_start: true,
    }).subscribe({
      next: (res) => {
        this.submitting.set(false);
        disarm();
        if (res.status === 'error') {
          this.error.set(res.msg || 'Impossible d’ajouter ce lien.');
          return;
        }
        this.url.set('');
        this.input()?.nativeElement.focus();
      },
      error: (err) => {
        this.submitting.set(false);
        disarm();
        this.error.set(err?.error?.msg || err?.statusText || 'Le serveur ne répond pas.');
      },
    });
  }

  remove(item: Item) {
    this.autoSave.delete(item.key);
    // Finished entries take their file with them (honoured when the server
    // runs with DELETE_FILE_ON_TRASHCAN=true or ask).
    this.downloads.delById(item.where, [item.key], item.where === 'done' ? true : undefined).subscribe();
  }

  retry(item: Item) {
    this.armedUntil = Infinity;
    this.downloads.retry(item.key).subscribe({
      complete: () => this.armedUntil = Date.now() + AUTO_SAVE_GRACE_MS,
      error: () => this.armedUntil = Date.now() + AUTO_SAVE_GRACE_MS,
    });
  }

  link(dl: Download): string {
    const cfg = this.downloads.configuration;
    let base = String((dl.download_type === 'audio' ? cfg['PUBLIC_HOST_AUDIO_URL'] : cfg['PUBLIC_HOST_URL']) ?? 'download/');
    if (dl.folder) {
      base += dl.folder.split('/').filter(Boolean).map(encodeURIComponent).join('/') + '/';
    }
    return base + encodeURIComponent(dl.filename);
  }

  basename(path: string): string {
    return path.split('/').pop() || path;
  }

  platform(url: string): { icon: IconDefinition; name: string } {
    let host = '';
    try {
      host = new URL(url.trim()).hostname.toLowerCase();
    } catch {
      return { icon: faLink, name: 'link' };
    }
    return PLATFORMS.find(p => p.test.test(host)) ?? { icon: faLink, name: 'link' };
  }

  thumbnail(url: string): string | null {
    const m = url.match(/(?:youtube\.com\/(?:watch\?(?:.*&)?v=|shorts\/|live\/|embed\/)|youtu\.be\/)([\w-]{11})/);
    return m ? `https://i.ytimg.com/vi/${m[1]}/mqdefault.jpg` : null;
  }

  isActive(item: Item): boolean {
    return item.where === 'queue';
  }

  statusText(item: Item): string {
    const dl = item.dl;
    if (item.where === 'done') {
      if (dl.status === 'finished') {
        const ext = (dl.filename?.split('.').pop() || dl.format || 'mp4').toUpperCase();
        return dl.size ? `${ext} · ${this.bytes(dl.size)}` : ext;
      }
      return this.cleanError(dl.error || dl.msg) || 'Échec du téléchargement';
    }
    if (dl.status === 'downloading') {
      const parts = [`${Math.floor(dl.percent || 0)} %`];
      if (dl.speed) parts.push(`${this.bytes(dl.speed)}/s`);
      if (dl.eta) parts.push(this.duration(dl.eta));
      return parts.join(' · ');
    }
    return ACTIVE_LABELS[dl.status] ?? 'En cours…';
  }

  progress(item: Item): number | null {
    const dl = item.dl;
    if (dl.status === 'downloading') return Math.max(2, Math.min(100, dl.percent || 0));
    if (dl.status === 'postprocessing') return 100;
    return null;
  }

  private refresh() {
    this.loaded.set(!this.downloads.loading);
    const now = Date.now();
    const queue: Item[] = [...this.downloads.queue.entries()].map(([key, dl]) => ({ key, where: 'queue', dl }));
    const done: Item[] = [...this.downloads.done.entries()]
      .map(([key, dl]) => ({ key, where: 'done' as const, dl }))
      .sort((a, b) => (b.dl.timestamp ?? 0) - (a.dl.timestamp ?? 0));

    // Anything entering the queue while armed came from our add (or retry):
    // a new URL, a playlist entry, or a re-download of a finished one.
    const queueKeys = new Set(queue.map(item => item.key));
    if (now < this.armedUntil && !this.downloads.loading) {
      for (const key of queueKeys) {
        if (!this.prevQueueKeys.has(key)) {
          this.autoSave.add(key);
        }
      }
    }
    this.prevQueueKeys = queueKeys;

    for (const item of done) {
      if (queueKeys.has(item.key)) {
        continue;
      }
      if (this.autoSave.has(item.key) && item.dl.status === 'finished' && item.dl.filename) {
        this.autoSave.delete(item.key);
        this.save(item.dl);
      } else if (this.autoSave.has(item.key) && item.dl.status === 'error') {
        this.autoSave.delete(item.key);
      }
    }

    // A re-download keeps the same key; show it once, as the active entry.
    this.items.set([...queue, ...done.filter(item => !queueKeys.has(item.key))].slice(0, MAX_ITEMS));
  }

  private save(dl: Download) {
    const a = document.createElement('a');
    a.href = this.link(dl);
    a.download = this.basename(dl.filename);
    a.rel = 'noopener';
    document.body.appendChild(a);
    a.click();
    a.remove();
  }

  private cleanError(msg?: string): string {
    return (msg || '').replace(/^ERROR:\s*/i, '').replace(/\[[\w:]+\]\s*[\w-]+:\s*/, '').trim();
  }

  private bytes(n: number): string {
    const units = ['o', 'Ko', 'Mo', 'Go'];
    let i = 0;
    while (n >= 1024 && i < units.length - 1) {
      n /= 1024;
      i++;
    }
    return `${n >= 100 || i === 0 ? Math.round(n) : n.toFixed(1)} ${units[i]}`;
  }

  private duration(s: number): string {
    s = Math.round(s);
    if (s < 60) return `${s} s`;
    const m = Math.floor(s / 60);
    if (m < 60) return `${m} min ${String(s % 60).padStart(2, '0')}`;
    return `${Math.floor(m / 60)} h ${String(m % 60).padStart(2, '0')}`;
  }
}
