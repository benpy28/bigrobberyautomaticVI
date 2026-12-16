/**
 * News: Headlines (the local news feed, sim.news, newest first; yours stand out) and Loopr (a short-video
 * feed: ↑↓ scroll, L likes; witnesses post your crimes). The feed is UI only: its own little seeded
 * generator, never the simulation's Rng.
 */
import type { Simulation } from '../../game/simulation';
import { CRIME_LABEL } from '../../game/simulation';
import { icon } from '../../ui/icons';
import { empty, esc, type PhoneApp, type PhoneCtx, type PhoneNav } from './app';
import type { Hint } from '../../ui/components';

interface Post {
  handle: string;
  caption: string;
  likes: number;
  liked: boolean;
  hue: number;
  shape: number;
  you: boolean;
}

const HANDLES = ['@karl.the.fog', '@sourdough_sam', '@hillbomber', '@cablecar_kate', '@missionburrito', '@techbro_tyler', '@wharf_rat', '@lanternrow_eats', '@nob_hill_nana', '@bay_bridge_bro'];
const CAPTIONS = [
  'the fog really said not today', 'third coffee and it is 9am', 'this hill is a leg day fr', 'rate my burrito 1-10',
  'someone parked ON the cable car tracks again', 'sunset from the pier hits different', 'my rent went up again lol',
  'POV: you tried to parallel park on a 22% grade', 'sea lions are LOUD today',
  'tech interview went great (it did not)', 'who keeps smashing car windows on my street', 'night market in lantern row tonight',
];

export class NewsApp implements PhoneApp {
  private posts: Post[] = [];
  private feedIdx = 0;
  private seed = 7;

  constructor(private readonly ctx: PhoneCtx) {
    for (let i = 0; i < 12; i++) this.posts.push(this.randomPost());
    const sim: Simulation = ctx.sim;
    // Your crimes go viral: witnesses post about what they saw.
    sim.bus.on('crime', ({ crime }) => {
      if (crime === 'gunfire' || crime === 'brandishing' || this.rand() < 0.5) return;
      const where = sim.city.districtAt(sim.px, sim.pz).name;
      this.posts.splice(this.feedIdx + 1 + Math.floor(this.rand() * 3), 0, {
        handle: HANDLES[Math.floor(this.rand() * HANDLES.length)],
        caption: `just saw ${CRIME_LABEL[crime]} in ${where}?!?! #${where.replace(/\s/g, '')} #sf`,
        likes: Math.floor(this.rand() * 40),
        liked: false,
        hue: 0,
        shape: 3,
        you: true,
      });
    });
  }

  private rand(): number {
    this.seed = (this.seed * 16807) % 2147483647;
    return this.seed / 2147483647;
  }

  private randomPost(): Post {
    return {
      handle: HANDLES[Math.floor(this.rand() * HANDLES.length)],
      caption: CAPTIONS[Math.floor(this.rand() * CAPTIONS.length)],
      likes: Math.floor(this.rand() * 9000),
      liked: false,
      hue: Math.floor(this.rand() * 360),
      shape: Math.floor(this.rand() * 3),
      you: false,
    };
  }

  rows(nav: PhoneNav): number {
    return nav.tab === 'headlines' ? this.ctx.sim.news.length : 0;
  }

  key(nav: PhoneNav, k: string): boolean {
    if (nav.tab !== 'loopr') return false;
    if (k === 'ArrowDown') {
      this.feedIdx++;
      if (this.feedIdx >= this.posts.length - 3) for (let i = 0; i < 6; i++) this.posts.push(this.randomPost());
    } else if (k === 'ArrowUp') this.feedIdx = Math.max(0, this.feedIdx - 1);
    else if (k === 'KeyL') {
      const p = this.posts[this.feedIdx];
      p.liked = !p.liked;
      p.likes += p.liked ? 1 : -1;
    } else return false;
    return true;
  }

  render(nav: PhoneNav, t: number): string {
    if (nav.tab === 'headlines') {
      const fmt = (h: number) => `${String(Math.floor(h)).padStart(2, '0')}:${String(Math.floor((h % 1) * 60)).padStart(2, '0')}`;
      const items = this.ctx.sim.news;
      return `<div class="ph-h">Bay City News</div><div class="ph-news">${items.length
        ? items.map((n, i) => `<div class="ph-headline${n.you ? ' you' : ''}${i === nav.sel ? ' is-selected' : ''}" data-i="${i}"><time>${fmt(n.hour)}</time>${esc(n.text)}</div>`).join('')
        : empty('Quiet day in the city.')}</div>`;
    }
    const p = this.posts[this.feedIdx];
    // A "video": animated abstract shapes, or a shaky street clip for posts about you (whole degrees and
    // pixels, so the body only changes when the picture does).
    const shapes = p.you
      ? `<div class="lp-clip"><div class="lp-shake" style="transform:translate(${Math.round(Math.sin(t * 13) * 4)}px,${Math.round(Math.cos(t * 11) * 3)}px)"><div class="lp-siren"></div></div><div class="lp-rec"><i></i>REC</div></div>`
      : `<div class="lp-art" style="background:linear-gradient(${Math.round((t * 40) % 360)}deg,hsl(${p.hue},80%,55%),hsl(${(p.hue + 80) % 360},80%,35%))"><div class="lp-blob s${p.shape}" style="transform:rotate(${Math.round(t * 60)}deg) scale(${(1 + Math.sin(t * 2) * 0.15).toFixed(2)})"></div></div>`;
    return `<div class="lp-post">${shapes}
      <div class="lp-side${p.liked ? ' on' : ''}" data-k="KeyL">${icon('heart', 32)}<small>${p.likes.toLocaleString()}</small></div>
      <div class="lp-cap"><b>${esc(p.handle)}</b> ${esc(p.caption)}</div></div>`;
  }

  hints(nav: PhoneNav): Hint[] {
    const tabs: Hint = { keys: ['←→'], label: 'Tabs' };
    return nav.tab === 'loopr'
      ? [{ keys: ['↑↓'], label: 'Scroll' }, { keys: ['KeyL'], label: 'Like' }, tabs, { keys: ['⌫'], label: 'Home' }]
      : [{ keys: ['↑↓'], label: 'Scroll' }, tabs, { keys: ['⌫'], label: 'Home' }];
  }
}
