/**
 * The Controls (help) screen on the shared frame, in the screen stack ('help'): from the pause menu and the
 * title screen. The sheet is built from the live key bindings every time it opens (menuText.ts `helpSheet`),
 * so a key rebound in Settings > Controls shows as the key you press now; on touch it says what the thumbs
 * and buttons do. Under it, how the police find out (`POLICE_TIPS`).
 */
import { Screen } from './screen';
import { escapeHtml, section } from './components';
import { helpSheet, POLICE_TIPS } from './menuText';
import { activeKeys } from '../core/keymap';
import type { HostedScreen } from './screenHost';

export class HelpScreen implements HostedScreen {
  readonly frame: Screen;

  constructor(parent: HTMLElement, private readonly opts: { touch: boolean; ultra: boolean; openSettings?: () => void }) {
    this.frame = new Screen(parent, {
      id: 'help',
      title: 'Controls',
      hints: () => [
        ...(opts.openSettings && !opts.touch ? [{ label: 'Change keys', run: opts.openSettings, icon: 'settings' as const }] : []),
        { keys: ['Escape'], label: 'Close', run: () => this.frame.requestClose(), touch: false },
      ],
    });
    this.frame.root.classList.add('hp');
  }

  show(): void {
    const body = this.frame.body;
    body.replaceChildren();
    const grid = document.createElement('div');
    grid.className = 'hp-grid';
    for (const g of helpSheet(activeKeys.b, { touch: this.opts.touch, ultra: this.opts.ultra })) {
      const { el, body: list } = section(g.title, 'hp-group');
      for (const r of g.rows) {
        const row = document.createElement('div');
        row.className = 'hp-row';
        const keys = r.keys.length ? `<span class="hp-keys">${r.keys.map((k) => `<kbd class="ui-kbd">${escapeHtml(k)}</kbd>`).join('')}</span>` : '';
        row.innerHTML = `${keys}<span class="hp-label">${escapeHtml(r.label)}</span>`;
        list.appendChild(row);
      }
      grid.appendChild(el);
    }
    const tips = section('How the police find out', 'hp-group hp-tips');
    const ul = document.createElement('ul');
    for (const t of POLICE_TIPS) {
      const li = document.createElement('li');
      li.textContent = t;
      ul.appendChild(li);
    }
    tips.body.appendChild(ul);
    grid.appendChild(tips.el);
    body.appendChild(grid);
    this.frame.show();
    body.scrollTop = 0;
  }

  hide(): void {
    this.frame.hide();
  }

  key(code: string): boolean | void {
    const b = this.frame.body;
    if (code === 'ArrowDown' || code === 'ArrowUp') {
      b.scrollTop += code === 'ArrowDown' ? 60 : -60;
      return;
    }
    return false;
  }
}
