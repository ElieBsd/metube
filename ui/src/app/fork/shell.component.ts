// Fork-only root component. It always opens on the simple page; the original
// MeTube UI (App, untouched) is a detour ("advanced mode") that a reload
// leaves. Keeping upstream's App as-is is what lets the fork merge upstream
// changes without conflicts; see FORK.md.

import { ChangeDetectionStrategy, Component, signal } from '@angular/core';
import { FontAwesomeModule } from '@fortawesome/angular-fontawesome';
import { faWandMagicSparkles } from '@fortawesome/free-solid-svg-icons';
import { App } from '../app';
import { SimpleComponent } from './simple.component';

type Mode = 'simple' | 'advanced';

@Component({
  selector: 'app-shell',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [App, SimpleComponent, FontAwesomeModule],
  template: `
    @if (mode() === 'simple') {
      <app-simple (advanced)="setMode('advanced')" />
    } @else {
      <app-root />
      <button type="button" class="back-to-simple" (click)="setMode('simple')" title="Revenir au mode simple">
        <fa-icon [icon]="faWand" />
        <span>Mode simple</span>
      </button>
    }
  `,
  styles: `
    .back-to-simple {
      position: fixed;
      right: 1rem;
      bottom: 1rem;
      z-index: 1050;
      display: inline-flex;
      align-items: center;
      gap: .5rem;
      padding: .6rem 1rem;
      border: 1px solid rgba(255, 255, 255, .12);
      border-radius: 999px;
      background: rgba(20, 18, 30, .85);
      color: #fff;
      font-size: .9rem;
      backdrop-filter: blur(10px);
      box-shadow: 0 8px 30px rgba(0, 0, 0, .35);
      cursor: pointer;
      transition: transform .15s ease;
    }
    .back-to-simple:hover {
      transform: translateY(-2px);
    }
  `,
})
export class ShellComponent {
  readonly faWand = faWandMagicSparkles;
  readonly mode = signal<Mode>('simple');

  constructor() {
    // Clean up the key earlier builds used to remember the mode.
    try {
      localStorage.removeItem('metube_fork_mode');
    } catch {
      // Storage disabled: nothing to clean.
    }
  }

  setMode(mode: Mode) {
    this.mode.set(mode);
    window.scrollTo(0, 0);
  }
}
