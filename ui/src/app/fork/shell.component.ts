// Fork-only root component. It shows the simple page by default and the
// original MeTube UI (App, untouched) as "advanced mode", remembered per
// browser. Keeping upstream's App as-is is what lets the fork merge upstream
// changes without conflicts; see FORK.md.

import { ChangeDetectionStrategy, Component, signal } from '@angular/core';
import { FontAwesomeModule } from '@fortawesome/angular-fontawesome';
import { faWandMagicSparkles } from '@fortawesome/free-solid-svg-icons';
import { App } from '../app';
import { SimpleComponent } from './simple.component';

type Mode = 'simple' | 'advanced';
const MODE_KEY = 'metube_fork_mode';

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
  readonly mode = signal<Mode>(this.readMode());

  setMode(mode: Mode) {
    this.mode.set(mode);
    try {
      localStorage.setItem(MODE_KEY, mode);
    } catch {
      // Private mode or storage disabled: the choice just isn't remembered.
    }
    window.scrollTo(0, 0);
  }

  private readMode(): Mode {
    try {
      return localStorage.getItem(MODE_KEY) === 'advanced' ? 'advanced' : 'simple';
    } catch {
      return 'simple';
    }
  }
}
