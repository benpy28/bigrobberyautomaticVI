/**
 * Top-down rotating minimap. The static city is pre-rendered once to an
 * offscreen canvas; each frame we blit it rotated around the player and draw
 * live blips: police with vision cones, the helicopter spotlight, witnesses,
 * the search area, shops and your last car.
 */
import { CABLE_CAR_ROAD } from '../world/terrainConstants';
import { metroStations } from '../world/metro';
import { GANGS, turfOf } from '../world/gangs';
import type { Simulation } from '../game/simulation';
import { CORE, CORE_Z, DISTRICTS } from '../world/city';
import { CAR_FOV, CAR_SIGHT, FOOT_FOV, FOOT_SIGHT, HELI_LIGHT_RADIUS } from '../ai/police';

const SCALE = 2; // offscreen pixels per metre
const LOC_ICON: Record<string, [string, string]> = {
  store: ['$', '#ff5fb8'], bank: ['B', '#ffd166'], gunstore: ['G', '#ff4b2b'], dealership: ['C', '#ffa200'], hospital: ['+', '#ff3355'], police: ['P', '#37b6ff'],
};

export class Minimap {
  readonly canvas: HTMLCanvasElement;
  private g: CanvasRenderingContext2D;
  private base: HTMLCanvasElement;
  private ox: number;
  private oz: number;
  /** Metres from centre to edge. */
  range = 120;

  constructor(private readonly sim: Simulation, size = 220) {
    this.canvas = document.createElement('canvas');
    this.canvas.width = size;
    this.canvas.height = size;
    this.canvas.className = 'minimap';
    this.g = this.canvas.getContext('2d')!;
    const c = sim.city;
    const b = c.bounds;
    this.ox = b.minX - 40;
    this.oz = b.minZ - 40;
    this.base = document.createElement('canvas');
    this.base.width = Math.ceil((b.maxX - b.minX + 280) * SCALE);
    this.base.height = Math.ceil((b.maxZ - b.minZ + 80) * SCALE);
    const g = this.base.getContext('2d')!;
    const X = (x: number) => (x - this.ox) * SCALE;
    const Z = (z: number) => this.base.height - (z - this.oz) * SCALE; // north up
    g.fillStyle = '#1a6f86';
    g.fillRect(0, 0, this.base.width, this.base.height);
    g.fillStyle = '#2a2833';
    g.fillRect(X(b.minX), Z(b.maxZ), (c.beach.minX - b.minX) * SCALE, (b.maxZ - b.minZ) * SCALE);
    g.fillStyle = '#e9d29c';
    g.fillRect(X(c.beach.minX), Z(c.beach.maxZ), (c.beach.maxX - c.beach.minX) * SCALE, (c.beach.maxZ - c.beach.minZ) * SCALE);
    for (const k of c.blocks) {
      const col = DISTRICTS[k.district].mapColor;
      g.fillStyle = k.park ? '#3d8a48' : `rgb(${(col >> 16) & 255},${(col >> 8) & 255},${col & 255})`;
      g.globalAlpha = k.park ? 0.9 : 0.35;
      g.fillRect(X(k.box.minX), Z(k.box.maxZ), (k.box.maxX - k.box.minX) * SCALE, (k.box.maxZ - k.box.minZ) * SCALE);
    }
    // Crew turf: a tint in their colours.
    for (const t of turfOf(c)) {
      const col = GANGS[t.gang].color;
      g.fillStyle = `rgb(${(col >> 16) & 255},${(col >> 8) & 255},${col & 255})`;
      g.globalAlpha = 0.45;
      const k = t.block;
      g.fillRect(X(k.box.minX), Z(k.box.maxZ), (k.box.maxX - k.box.minX) * SCALE, (k.box.maxZ - k.box.minZ) * SCALE);
    }
    g.globalAlpha = 1;
    // Canals, the river and lakes.
    g.fillStyle = '#1a6f86';
    for (const w of c.water) g.fillRect(X(w.box.minX), Z(w.box.maxZ), (w.box.maxX - w.box.minX) * SCALE, (w.box.maxZ - w.box.minZ) * SCALE);
    // Fort Bayview.
    if (c.base) {
      const y = c.base.yard;
      g.fillStyle = '#4b5320';
      g.globalAlpha = 0.85;
      g.fillRect(X(y.minX), Z(y.maxZ), (y.maxX - y.minX) * SCALE, (y.maxZ - y.minZ) * SCALE);
      g.globalAlpha = 1;
    }
    // Metro stations.
    for (const st of metroStations(c)) {
      g.fillStyle = '#18f0ff';
      g.beginPath();
      g.arc(X(st.x), Z(st.z), 5, 0, Math.PI * 2);
      g.fill();
      g.fillStyle = '#0b0618';
      g.font = 'bold 7px sans-serif';
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      g.fillText('M', X(st.x), Z(st.z) + 0.5);
    }
    g.fillStyle = '#4a4458';
    for (const bd of c.buildings) g.fillRect(X(bd.box.minX), Z(bd.box.maxZ), (bd.box.maxX - bd.box.minX) * SCALE, (bd.box.maxZ - bd.box.minZ) * SCALE);
    // Doors as bright notches.
    g.fillStyle = '#c9b8ff';
    for (const bd of c.buildings) g.fillRect(X(bd.door.x) - 2, Z(bd.door.z) - 2, 4, 4);
    g.strokeStyle = 'rgba(255,255,255,0.25)';
    g.lineWidth = 1;
    for (const r of c.roadsX) {
      g.beginPath();
      g.moveTo(X(r.c), Z(b.minZ));
      g.lineTo(X(r.c), Z(b.maxZ));
      g.stroke();
    }
    for (const r of c.roadsZ) {
      g.beginPath();
      g.moveTo(X(b.minX), Z(r.c));
      g.lineTo(X(c.roadsX[c.roadsX.length - 1].c), Z(r.c));
      g.stroke();
    }
    // Hill shading: light from the north-west, so the hills read at a glance.
    for (let x = b.minX; x < c.beach.minX; x += 4) {
      for (let z = b.minZ; z < b.maxZ; z += 4) {
        const gr = c.gradient(x, z);
        const shade = (-gr.gx + gr.gz) * 2.2;
        if (Math.abs(shade) < 0.04) continue;
        g.fillStyle = shade > 0 ? `rgba(255,255,255,${Math.min(0.28, shade)})` : `rgba(0,0,0,${Math.min(0.3, -shade)})`;
        g.fillRect(X(x), Z(z + 4), 4 * SCALE, 4 * SCALE);
      }
    }
    // Cable car line.
    g.strokeStyle = '#a4161a';
    g.lineWidth = 2;
    const cr = c.roadsX[CABLE_CAR_ROAD];
    g.beginPath();
    g.moveTo(X(cr.c), Z(c.roadsZ[CORE_Z].c));
    g.lineTo(X(cr.c), Z(c.roadsZ[CORE_Z + CORE].c));
    g.stroke();
    g.fillStyle = '#ffa200';
  }

  draw(cameraYaw: number): void {
    const { sim, g } = this;
    const S = this.canvas.width;
    const R = S / 2;
    const k = R / this.range; // px per metre on the minimap
    g.save();
    g.clearRect(0, 0, S, S);
    g.beginPath();
    g.arc(R, R, R - 2, 0, Math.PI * 2);
    g.clip();
    g.fillStyle = '#123';
    g.fillRect(0, 0, S, S);
    // World -> minimap: translate to player, rotate so the camera forward is up.
    g.translate(R, R);
    // The 3D view has world -X on screen-right when looking north, so mirror X to match it.
    g.rotate(cameraYaw);
    g.scale(-k, k);
    const px = sim.px;
    const pz = sim.pz;
    // Base image: offscreen uses (x - ox)*SCALE and flipped z.
    g.save();
    g.scale(1 / SCALE, 1 / SCALE);
    g.translate(-(px - this.ox) * SCALE, -(this.base.height - (pz - this.oz) * SCALE));
    g.drawImage(this.base, 0, 0);
    g.restore();
    // From here: world metres relative to player, with +Z up => y = -(z - pz).
    const P = (x: number, z: number): [number, number] => [x - px, -(z - pz)];

    // Search area.
    if (sim.wanted.stars > 0 && sim.wanted.stars < 5 && !sim.liveFix) {
      const sc = sim.searchCentre();
      const [sx, sy] = P(sc.x, sc.z);
      g.fillStyle = 'rgba(255,40,80,0.18)';
      g.strokeStyle = 'rgba(255,60,100,0.7)';
      g.lineWidth = 2 / k;
      g.beginPath();
      g.arc(sx, sy, sim.searchRadius(), 0, Math.PI * 2);
      g.fill();
      g.stroke();
    }
    const flash = Math.floor(performance.now() / 200) % 2 === 0;
    // Vision cones: police cars + foot cops (always shown - fair warning), CCTV with the scanner.
    const cone = (x: number, z: number, heading: number, fov: number, range: number, color: string) => {
      const [cx, cy] = P(x, z);
      // Heading h faces (sin h, cos h) in world; on the map that's (sin h, -cos h).
      const a = Math.atan2(-Math.cos(heading), Math.sin(heading));
      g.fillStyle = color;
      g.beginPath();
      g.moveTo(cx, cy);
      g.arc(cx, cy, range, a - fov / 2, a + fov / 2);
      g.closePath();
      g.fill();
    };
    for (const [id, u] of sim.police) {
      const v = sim.vehicleById(id);
      if (!v || !v.alive || u.crewOut) continue;
      cone(v.x, v.z, v.heading, CAR_FOV, CAR_SIGHT * 0.6, u.seesPlayer ? 'rgba(255,40,60,0.28)' : 'rgba(80,140,255,0.16)');
    }
    for (const q of sim.peds) if (q.role === 'cop' && q.alive) cone(q.x, q.z, q.heading, FOOT_FOV, FOOT_SIGHT * 0.5, 'rgba(80,140,255,0.14)');
    if (sim.player.scanner) for (const c of sim.cameras) if (c.alive) cone(c.x, c.z, c.heading, c.fov, c.range, 'rgba(255,60,90,0.25)');
    if (sim.heli?.alive) {
      const [hx, hy] = P(sim.heli.lightX, sim.heli.lightZ);
      g.fillStyle = sim.heli.seesPlayer ? 'rgba(255,60,80,0.4)' : 'rgba(220,240,255,0.3)';
      g.beginPath();
      g.arc(hx, hy, HELI_LIGHT_RADIUS, 0, Math.PI * 2);
      g.fill();
    }

    const dot = (x: number, z: number, r: number, color: string) => {
      const [dx, dy] = P(x, z);
      g.fillStyle = color;
      g.beginPath();
      g.arc(dx, dy, r / k, 0, Math.PI * 2);
      g.fill();
    };
    for (const v of sim.vehicles) {
      if (v.driver === 'player') continue;
      const pol = sim.police.has(v.id);
      if (pol) dot(v.x, v.z, 4.5, v.alive ? (flash ? '#ff2a4a' : '#3a6bff') : '#555');
      else if (v.spec.kind === 'armored') dot(v.x, v.z, 4, '#2ef2a0');
      else dot(v.x, v.z, 2.2, v.alive ? 'rgba(230,230,240,0.75)' : '#444');
    }
    const last = sim.vehicleById(sim.lastVehicleId);
    if (last && last.driver !== 'player') {
      dot(last.x, last.z, 4.5, '#18f0ff');
    }
    for (const q of sim.peds) {
      if (!q.alive) continue;
      if (q.role === 'cop') dot(q.x, q.z, 2.6, '#5a8cff');
      const w = sim.detection.witnesses.get(q.id);
      if (w) dot(q.x, q.z, 3.5, w.state === 'calling' ? (flash ? '#ff3355' : '#ffffff') : '#ffd23f');
    }
    if (sim.heli?.alive) dot(sim.heli.x, sim.heli.z, 5, flash ? '#ff2a4a' : '#3a6bff');
    g.restore();

    // Job marker.
    const jm = sim.jobMarker();
    if (jm) {
      g.save();
      const rot2 = cameraYaw;
      const dx = -(jm.x - px) * k;
      const dy = -(jm.z - pz) * k;
      let sx = dx * Math.cos(rot2) - dy * Math.sin(rot2);
      let sy = dx * Math.sin(rot2) + dy * Math.cos(rot2);
      const dd = Math.hypot(sx, sy);
      if (dd > R - 12) {
        sx *= (R - 12) / dd;
        sy *= (R - 12) / dd;
      }
      g.translate(R + sx, R + sy);
      g.rotate(Math.PI / 4);
      g.fillStyle = '#ffd23f';
      g.strokeStyle = '#0b0618';
      g.lineWidth = 2;
      g.fillRect(-6, -6, 12, 12);
      g.strokeRect(-6, -6, 12, 12);
      g.restore();
    }
    // Location icons (clamped to the rim), drawn unrotated so letters stay upright.
    g.save();
    g.font = 'bold 11px system-ui, sans-serif';
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    const rot = cameraYaw;
    const toScreen = (x: number, z: number): [number, number] => {
      const dx = -(x - px) * k;
      const dy = -(z - pz) * k;
      const c = Math.cos(rot);
      const s = Math.sin(rot);
      let sx = dx * c - dy * s;
      let sy = dx * s + dy * c;
      const d = Math.hypot(sx, sy);
      if (d > R - 12) {
        sx *= (R - 12) / d;
        sy *= (R - 12) / d;
      }
      return [R + sx, R + sy];
    };
    for (const l of sim.locations) {
      const [ix, iy] = toScreen(l.x, l.z);
      const [ch, col] = LOC_ICON[l.kind];
      g.fillStyle = l.cooldown > 0 ? '#555' : col;
      g.beginPath();
      g.arc(ix, iy, 8, 0, Math.PI * 2);
      g.fill();
      g.fillStyle = '#0b0618';
      g.fillText(ch, ix, iy + 0.5);
    }
    g.restore();

    // Player arrow (always centre, pointing along the player's facing relative to camera).
    const v = sim.playerVehicle;
    const heading = v ? v.heading : sim.player.heading;
    g.save();
    g.translate(R, R);
    g.rotate(cameraYaw - heading);
    g.fillStyle = '#ffffff';
    g.strokeStyle = '#ff2fa8';
    g.lineWidth = 2;
    g.beginPath();
    g.moveTo(0, -9);
    g.lineTo(6, 7);
    g.lineTo(0, 3);
    g.lineTo(-6, 7);
    g.closePath();
    g.fill();
    g.stroke();
    g.restore();
    // Rim + north marker.
    g.strokeStyle = sim.wanted.stars > 0 ? (flash ? '#ff2a4a' : '#3a6bff') : 'rgba(255,255,255,0.6)';
    g.lineWidth = 3;
    g.beginPath();
    g.arc(R, R, R - 2, 0, Math.PI * 2);
    g.stroke();
    const nx = R + Math.sin(cameraYaw) * (R - 12);
    const ny = R - Math.cos(cameraYaw) * (R - 12);
    g.fillStyle = '#fff';
    g.font = 'bold 12px system-ui';
    g.fillText('N', nx, ny);
  }
}
