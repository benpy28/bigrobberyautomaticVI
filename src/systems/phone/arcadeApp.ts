/**
 * Arcade: Rail Dash, an endless runner on train tracks (also what the arcade cabinets open). ←→ lanes,
 * ↑ jump, ↓ slide, Enter runs again; on touch swipe, tap to run again. Its art is the game's own; the
 * text uses the UI font.
 */
import { canvasFont, WEIGHT } from '../../ui/tokens';
import type { PhoneApp, PhoneNav } from './app';
import type { Hint } from '../../ui/components';

export class ArcadeApp implements PhoneApp {
  game: RailDash | null = null;

  enter(): void {
    this.game = this.game ?? new RailDash();
    if (this.game.over) this.game.reset();
  }

  rows(): number {
    return 0;
  }

  key(_nav: PhoneNav, k: string): boolean {
    const g = this.game;
    if (!g) return false;
    if (k === 'ArrowLeft') g.lane(-1);
    else if (k === 'ArrowRight') g.lane(1);
    else if (k === 'ArrowUp') g.jump();
    else if (k === 'ArrowDown') g.slide();
    else if (k === 'Enter') {
      if (g.over) g.reset();
    } else return false;
    return true;
  }

  render(): string {
    return '';
  }

  canvas(_nav: PhoneNav, dt: number): HTMLCanvasElement | null {
    if (!this.game) return null;
    this.game.step(Math.min(dt, 0.05));
    this.game.draw();
    return this.game.canvas;
  }

  hints(): Hint[] {
    return this.game?.over
      ? [{ keys: ['Enter'], label: 'Run again' }, { keys: ['⌫'], label: 'Home' }]
      : [{ keys: ['←→'], label: 'Lane' }, { keys: ['↑'], label: 'Jump' }, { keys: ['↓'], label: 'Slide' }, { keys: ['⌫'], label: 'Home' }];
  }
}

/** Endless runner on train tracks. */
export class RailDash {
  readonly canvas: HTMLCanvasElement;
  private g: CanvasRenderingContext2D;
  private laneIdx = 1;
  private laneX = 1;
  private y = 0; // jump height
  private vy = 0;
  private sliding = 0;
  private obstacles: { lane: number; z: number; kind: 'train' | 'low' | 'high' | 'coin' }[] = [];
  private speed = 9;
  private dist = 0;
  private coins = 0;
  private spawn = 0;
  over = false;
  best = 0;

  constructor() {
    this.canvas = document.createElement('canvas');
    this.canvas.width = 260;
    this.canvas.height = 420;
    this.canvas.className = 'rd-canvas';
    this.g = this.canvas.getContext('2d')!;
  }

  reset(): void {
    this.laneIdx = 1;
    this.laneX = 1;
    this.y = 0;
    this.vy = 0;
    this.obstacles = [];
    this.speed = 9;
    this.dist = 0;
    this.coins = 0;
    this.over = false;
  }

  lane(d: number): void {
    if (!this.over) this.laneIdx = Math.max(0, Math.min(2, this.laneIdx + d));
  }
  jump(): void {
    if (!this.over && this.y === 0) this.vy = 9;
  }
  slide(): void {
    if (!this.over) {
      this.sliding = 0.6;
      this.vy = Math.min(this.vy, -8);
    }
  }

  step(dt: number): void {
    if (this.over) return;
    this.speed += dt * 0.25;
    this.dist += this.speed * dt;
    this.laneX += (this.laneIdx - this.laneX) * Math.min(1, dt * 14);
    this.vy -= 28 * dt;
    this.y = Math.max(0, this.y + this.vy * dt);
    if (this.y === 0) this.vy = 0;
    this.sliding = Math.max(0, this.sliding - dt);
    this.spawn -= dt * this.speed;
    if (this.spawn <= 0) {
      this.spawn = 9 + Math.random() * 8;
      const r = Math.random();
      const lane = Math.floor(Math.random() * 3);
      this.obstacles.push({ lane, z: 60, kind: r < 0.35 ? 'train' : r < 0.6 ? 'low' : r < 0.8 ? 'high' : 'coin' });
      if (r > 0.5) for (let k = 0; k < 3; k++) this.obstacles.push({ lane: (lane + 1) % 3, z: 60 + k * 2.5, kind: 'coin' });
    }
    for (const o of this.obstacles) o.z -= this.speed * dt;
    for (const o of this.obstacles) {
      if (o.z > 1 || o.z < -1 || Math.round(this.laneX) !== o.lane) continue;
      if (o.kind === 'coin') {
        this.coins++;
        o.z = -99;
      } else if (o.kind === 'train' || (o.kind === 'low' && this.y < 1.2) || (o.kind === 'high' && this.sliding === 0)) {
        this.over = true;
        this.best = Math.max(this.best, Math.floor(this.dist));
      }
    }
    this.obstacles = this.obstacles.filter((o) => o.z > -3);
  }

  draw(): void {
    const g = this.g;
    const W = this.canvas.width;
    const H = this.canvas.height;
    const sky = g.createLinearGradient(0, 0, 0, H);
    sky.addColorStop(0, '#ff9a8b');
    sky.addColorStop(0.45, '#ffcf88');
    sky.addColorStop(0.46, '#5b5f66');
    sky.addColorStop(1, '#2b2d31');
    g.fillStyle = sky;
    g.fillRect(0, 0, W, H);
    const horizon = H * 0.45;
    const proj = (lane: number, z: number) => {
      const p = 1 / (1 + z * 0.12);
      return { x: W / 2 + (lane - 1) * 70 * p, y: horizon + (H - horizon) * p * 0.95, s: p };
    };
    // Rails and sleepers.
    for (let l = 0; l < 3; l++) {
      for (const off of [-0.32, 0.32]) {
        const a = proj(l + off, 60);
        const b = proj(l + off, 0);
        g.strokeStyle = '#a7adb5';
        g.lineWidth = 2;
        g.beginPath();
        g.moveTo(a.x, a.y);
        g.lineTo(b.x, b.y);
        g.stroke();
      }
    }
    for (let z = 60 - (this.dist % 3); z > 0; z -= 3) {
      const a = proj(-0.5, z);
      const b = proj(2.5, z);
      g.strokeStyle = 'rgba(120,90,60,0.6)';
      g.lineWidth = 3 * a.s;
      g.beginPath();
      g.moveTo(a.x, a.y);
      g.lineTo(b.x, b.y);
      g.stroke();
    }
    // Obstacles, far to near.
    for (const o of [...this.obstacles].sort((a, b) => b.z - a.z)) {
      const p = proj(o.lane, Math.max(0, o.z));
      const w = 60 * p.s;
      if (o.kind === 'train') {
        g.fillStyle = '#c1121f';
        g.fillRect(p.x - w / 2, p.y - 90 * p.s, w, 90 * p.s);
        g.fillStyle = '#ffe8a3';
        g.fillRect(p.x - w * 0.35, p.y - 75 * p.s, w * 0.7, 18 * p.s);
      } else if (o.kind === 'low') {
        g.fillStyle = '#f4a261';
        g.fillRect(p.x - w / 2, p.y - 20 * p.s, w, 20 * p.s);
      } else if (o.kind === 'high') {
        g.fillStyle = '#2a9d8f';
        g.fillRect(p.x - w / 2, p.y - 80 * p.s, w, 30 * p.s);
        g.fillRect(p.x - w / 2, p.y - 80 * p.s, 5 * p.s, 80 * p.s);
        g.fillRect(p.x + w / 2 - 5 * p.s, p.y - 80 * p.s, 5 * p.s, 80 * p.s);
      } else {
        g.fillStyle = '#ffd60a';
        g.beginPath();
        g.arc(p.x, p.y - 25 * p.s, 9 * p.s, 0, Math.PI * 2);
        g.fill();
      }
    }
    // Runner.
    const me = proj(this.laneX, 0);
    const h = this.sliding > 0 ? 22 : 48;
    g.fillStyle = '#ff2fa8';
    g.fillRect(me.x - 12, me.y - h - this.y * 14, 24, h);
    g.fillStyle = '#e0ac69';
    g.fillRect(me.x - 9, me.y - h - 16 - this.y * 14, 18, 16);
    g.fillStyle = '#fff';
    g.font = canvasFont(16, WEIGHT.head);
    g.fillText(`${Math.floor(this.dist)} m`, 10, 24);
    g.textAlign = 'right';
    g.fillText(`coins ${this.coins}`, W - 10, 24);
    g.textAlign = 'left';
    if (this.over) {
      g.fillStyle = 'rgba(0,0,0,0.6)';
      g.fillRect(0, H / 2 - 50, W, 100);
      g.fillStyle = '#fff';
      g.font = canvasFont(26, WEIGHT.head);
      g.textAlign = 'center';
      g.fillText('WIPED OUT', W / 2, H / 2 - 8);
      g.font = canvasFont(14);
      g.fillText(`best ${this.best} m · Enter / tap: again`, W / 2, H / 2 + 20);
      g.textAlign = 'left';
    }
  }
}
