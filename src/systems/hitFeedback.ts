/**
 * Combat feedback, kept minimal (it only appears for a moment and fades fast):
 * - a hit marker on the crosshair when your shot hits someone (bolder and red for a
 *   kill, with a small ring for a head shot);
 * - a damage-direction arc at the edge of the screen pointing at whoever hurt you;
 * - a short red vignette pulse scaled by the damage;
 * - below ~25% health the picture drains of colour (the heartbeat is in audio.ts).
 * One canvas over the game, cleared and left alone when there's nothing to show.
 */
import type { Simulation } from '../game/simulation';
import { PLAYER_MAX_HEALTH, WEAPONS } from '../player/player';
import { screenAngle } from './audioMix';

interface Arc {
  x: number;
  z: number;
  t: number;
  k: number;
}

const MARK_T = 0.22;
const KILL_T = 0.45;
const ARC_T = 1.3;

export class HitFeedback {
  private canvas: HTMLCanvasElement;
  private g: CanvasRenderingContext2D;
  private mark = 0;
  private markKind: 'hit' | 'kill' | 'head' | 'headkill' = 'hit';
  private arcs: Arc[] = [];
  private pulse = 0;
  private drawn = false;
  private desat = -1;
  private game: HTMLElement | null;

  constructor(private readonly sim: Simulation, parent: HTMLElement) {
    this.canvas = document.createElement('canvas');
    this.canvas.className = 'hitfx';
    this.canvas.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;pointer-events:none;';
    parent.prepend(this.canvas); // under the rest of the HUD
    this.g = this.canvas.getContext('2d')!;
    this.game = document.getElementById('game');
    sim.bus.on('pedHit', ({ part, health }) => {
      if (WEAPONS[sim.player.weapon].melee) return;
      const kill = health <= 0;
      const head = part === 'head';
      const kind = kill ? (head ? 'headkill' : 'kill') : head ? 'head' : 'hit';
      // A kill marker isn't replaced by a later plain hit while it's still showing.
      if (this.mark > 0 && (this.markKind === 'kill' || this.markKind === 'headkill') && !kill) return;
      this.markKind = kind;
      this.mark = kill ? KILL_T : MARK_T;
    });
    sim.bus.on('playerHurt', ({ amount, x, z }) => {
      this.pulse = Math.min(1, this.pulse + amount / 35);
      if (x === undefined || z === undefined) return;
      // Same source again (within a few metres): refresh its arc rather than stacking another.
      const same = this.arcs.find((a) => Math.hypot(a.x - x, a.z - z) < 4);
      const k = Math.min(1, 0.45 + amount / 30);
      if (same) {
        same.x = x;
        same.z = z;
        same.t = ARC_T;
        same.k = Math.max(same.k, k);
      } else {
        this.arcs.push({ x, z, t: ARC_T, k });
        if (this.arcs.length > 4) this.arcs.shift();
      }
    });
  }

  update(cameraYaw: number, dt: number): void {
    const sim = this.sim;
    this.mark = Math.max(0, this.mark - dt);
    this.pulse = Math.max(0, this.pulse - dt * 2.2);
    for (const a of this.arcs) a.t -= dt;
    while (this.arcs.length && this.arcs[0].t <= 0) this.arcs.shift();
    if (sim.death) {
      this.arcs.length = 0;
      this.mark = 0;
    }
    // Low health: colour drains away (CSS on the game canvas, only changed when it changes).
    const hp = sim.player.health / PLAYER_MAX_HEALTH;
    const sat = sim.death || hp >= 0.25 ? 1 : 0.35 + (hp / 0.25) * 0.5;
    const satQ = Math.round(sat * 20) / 20;
    if (satQ !== this.desat && this.game) {
      this.desat = satQ;
      this.game.style.filter = satQ >= 1 ? '' : `saturate(${satQ})`;
    }

    const active = this.mark > 0 || this.pulse > 0.01 || this.arcs.length > 0;
    if (!active) {
      if (this.drawn) {
        this.g.clearRect(0, 0, this.canvas.width, this.canvas.height);
        this.drawn = false;
      }
      return;
    }
    const dpr = Math.min(1.5, window.devicePixelRatio || 1);
    const w = Math.round(this.canvas.clientWidth * dpr);
    const h = Math.round(this.canvas.clientHeight * dpr);
    if (this.canvas.width !== w || this.canvas.height !== h) {
      this.canvas.width = w;
      this.canvas.height = h;
    }
    const g = this.g;
    g.clearRect(0, 0, w, h);
    this.drawn = true;
    const cx = w / 2;
    const cy = h / 2;
    // Red vignette pulse.
    if (this.pulse > 0.01) {
      const r = Math.hypot(cx, cy);
      const grd = g.createRadialGradient(cx, cy, r * 0.45, cx, cy, r);
      grd.addColorStop(0, 'rgba(190,0,20,0)');
      grd.addColorStop(1, `rgba(190,0,20,${(0.5 * this.pulse).toFixed(3)})`);
      g.fillStyle = grd;
      g.fillRect(0, 0, w, h);
    }
    // Damage-direction arcs round the middle of the screen.
    if (this.arcs.length) {
      const listener = { x: sim.px, z: sim.pz, yaw: cameraYaw };
      const R = Math.min(w, h) * 0.36;
      g.lineCap = 'round';
      for (const a of this.arcs) {
        const ang = screenAngle(listener, a.x, a.z) - Math.PI / 2; // canvas: 0 = right, so ahead = up
        const f = Math.min(1, a.t / 0.5);
        g.strokeStyle = `rgba(255,40,50,${(0.85 * f * a.k).toFixed(3)})`;
        g.lineWidth = 7 * dpr;
        g.beginPath();
        g.arc(cx, cy, R, ang - 0.28, ang + 0.28);
        g.stroke();
        g.strokeStyle = `rgba(255,200,200,${(0.5 * f * a.k).toFixed(3)})`;
        g.lineWidth = 2 * dpr;
        g.beginPath();
        g.arc(cx, cy, R - 5 * dpr, ang - 0.16, ang + 0.16);
        g.stroke();
      }
    }
    // Hit marker: four short ticks round the crosshair.
    if (this.mark > 0) {
      const kill = this.markKind === 'kill' || this.markKind === 'headkill';
      const head = this.markKind === 'head' || this.markKind === 'headkill';
      const f = this.mark / (kill ? KILL_T : MARK_T);
      const a = Math.min(1, f * 2);
      const r0 = (kill ? 9 : 8) * dpr + (1 - f) * 3 * dpr;
      const r1 = r0 + (kill ? 9 : 6) * dpr;
      g.lineCap = 'round';
      g.lineWidth = (kill ? 3 : 2) * dpr;
      g.strokeStyle = kill ? `rgba(255,60,70,${a.toFixed(3)})` : `rgba(255,255,255,${a.toFixed(3)})`;
      g.shadowColor = 'rgba(0,0,0,0.8)';
      g.shadowBlur = 3 * dpr;
      g.beginPath();
      for (const [sx, sy] of [[1, 1], [1, -1], [-1, 1], [-1, -1]]) {
        g.moveTo(cx + sx * r0 * 0.7071, cy + sy * r0 * 0.7071);
        g.lineTo(cx + sx * r1 * 0.7071, cy + sy * r1 * 0.7071);
      }
      g.stroke();
      if (head) {
        g.lineWidth = 1.5 * dpr;
        g.beginPath();
        g.arc(cx, cy, r1 + 3 * dpr, 0, Math.PI * 2);
        g.stroke();
      }
      g.shadowBlur = 0;
    }
  }
}
