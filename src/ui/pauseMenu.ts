/**
 * The pause menu (Esc / the pause button on touch) on the shared screen frame, registered in the screen
 * stack ('pause': the game waits, the mouse is free). Resume first; then Map, Phone, Inventory, Settings and
 * Controls; a one-line summary (cash, stars or record, time, district: menuText.ts `pauseSummary`); and
 * Title screen. New save lives in Settings > Game. What the buttons do is main.ts's (`PauseActions`):
 * this file only draws and reads; nothing here touches the simulation.
 */
import { Screen } from './screen';
import { button, escapeHtml, focusStep } from './components';
import { icon, type IconName } from './icons';
import { pauseSummary, type SummaryInput } from './menuText';
import { activeKeys, physicalOf } from '../core/keymap';
import type { HostedScreen } from './screenHost';

export type PauseAction = 'resume' | 'map' | 'phone' | 'inventory' | 'settings' | 'help' | 'title';

export class PauseMenu implements HostedScreen {
  readonly frame: Screen;
  private readonly summaryEl: HTMLElement;
  private readonly resumeBtn: HTMLButtonElement;

  constructor(parent: HTMLElement, private readonly summary: () => SummaryInput, private readonly act: (a: PauseAction) => void) {
    this.frame = new Screen(parent, {
      id: 'pause',
      title: 'Paused',
      hints: () => [
        { keys: ['Escape'], label: 'Resume', run: () => act('resume'), touch: false },
        { keys: ['ArrowUp', 'ArrowDown'], label: 'Choose', touch: false },
        { keys: ['Enter'], label: 'Select', touch: false },
      ],
    });
    this.frame.root.classList.add('pm');
    const b = this.frame.body;
    this.resumeBtn = button('Resume', 'primary', () => act('resume'), 'play');
    this.resumeBtn.classList.add('pm-resume');
    const grid = document.createElement('div');
    grid.className = 'pm-grid';
    const tiles: [PauseAction, string, IconName][] = [
      ['map', 'Map', 'map'],
      ['phone', 'Phone', 'phone'],
      ['inventory', 'Inventory', 'bag'],
      ['settings', 'Settings', 'settings'],
      ['help', 'Controls', 'keyboard'],
    ];
    for (const [id, label, ico] of tiles) {
      const t = button(label, 'secondary', () => act(id), ico);
      t.classList.add('pm-tile');
      t.dataset.act = id;
      grid.appendChild(t);
    }
    this.summaryEl = document.createElement('div');
    this.summaryEl.className = 'pm-summary';
    const title = button('Title screen', 'ghost', () => act('title'), 'exit');
    title.classList.add('pm-title');
    title.dataset.act = 'title';
    b.append(this.resumeBtn, grid, this.summaryEl, title);
  }

  get open(): boolean {
    return this.frame.open;
  }

  show(): void {
    const s = pauseSummary(this.summary());
    const stars = s.stars ? `<span class="pm-stars" aria-label="${s.stars} stars">${icon('star', 14).repeat(s.stars)}</span>` : '';
    this.summaryEl.innerHTML = [
      `<span class="pm-cash">${escapeHtml(s.cash)}</span>`,
      `<span class="${s.stars ? 'pm-wanted' : 'pm-record'}">${stars}${escapeHtml(s.status)}</span>`,
      `<span>${escapeHtml(s.time)}</span>`,
      `<span>${escapeHtml(s.district)}</span>`,
    ].join('<i class="pm-dot" aria-hidden="true"></i>');
    this.frame.show();
    this.resumeBtn.focus({ preventScroll: true });
  }

  hide(): void {
    this.frame.hide();
  }

  key(code: string): boolean | void {
    if (code === 'ArrowDown' || code === 'ArrowRight') return focusStep(this.frame.body, 1);
    if (code === 'ArrowUp' || code === 'ArrowLeft') return focusStep(this.frame.body, -1);
    // The phone key from here: back to the game with the phone up (it is live); the inventory opens over the menu.
    if (code === physicalOf(activeKeys.b, 'phone')) return this.act('phone');
    if (code === physicalOf(activeKeys.b, 'bag')) return this.act('inventory');
    return false;
  }
}
