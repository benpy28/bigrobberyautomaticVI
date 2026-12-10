/**
 * Top-down rotating minimap. The static city is pre-rendered once to an
 * offscreen canvas; each frame we blit it rotated around the player and draw
 * live blips: police with vision cones, the helicopter spotlight, witnesses,
 * the search area, shops and your last car.
 */
import { hasItem } from './inventory';
import { CABLE_CAR_ROAD } from '../world/terrainConstants';
import { metroStations } from '../world/metro';
import { GANGS, turfOf } from '../world/gangs';
import type { Simulation } from '../game/simulation';
import { CORE, CORE_Z, DISTRICTS } from '../world/city';
import { CAR_FOV, CAR_SIGHT, FOOT_FOV, FOOT_SIGHT, HELI_LIGHT_RADIUS } from '../ai/police';

import { iconFor, MapPlace, nearbyPlaces } from './mapIcons';
import { drawMapIcon, drawWaypointPin } from './mapDraw';
import { GpsRoute, routeWanted } from './gps';
import { mapTarget } from './tracking';

import { detectTouch } from '../render/mobilePreset';
/**
 * Offscreen pixels per metre for the whole-city base image. Phones get 1 (the minimap shows ~0.9 px
 * per metre anyway; the full map is a little softer zoomed right in): at 2 the image is ~4800x4000,
 * 74 MB of canvas memory that iOS counts against the tab.
 */
export const SCALE = detectTouch() ? 1 : 2;

/**
 * Every place with a map symbol: shops (each counter kind its own), the bank, hospital, police, your
 * homes, metro stations, the fort, and the activity places (contract dens, chop shops, race meets,
 * heist targets).
 */
export function mapPlaces(sim: Simulation): MapPlace[] {
  const out: MapPlace[] = sim.locations.map((l) => ({ kind: iconFor(l.kind), x: l.x, z: l.z, dim: l.cooldown > 0, name: l.name }));
  for (const h of sim.homes) {
    const b = sim.city.buildings[h];
    if (b) out.push({ kind: 'home', x: b.door.x, z: b.door.z, name: 'Home' });
  }
  for (const st of metroStations(sim.city)) out.push({ kind: 'metro', x: st.x, z: st.z, name: `${st.name} station` });
  const fort = sim.city.base;
  if (fort) out.push({ kind: 'military', x: (fort.yard.minX + fort.yard.maxX) / 2, z: (fort.yard.minZ + fort.yard.maxZ) / 2, name: 'Fort Bayview' });
  sim.contracts.dens.forEach((d, i) => out.push({ kind: 'den', x: d.x, z: d.z, name: d.name, ref: `den:${i}` }));
  sim.chop.shops.forEach((c, i) => out.push({ kind: 'chop', x: c.x, z: c.z, name: c.name, ref: `chop:${i}` }));
  sim.races.meets.forEach((m, i) => out.push({ kind: 'race', x: m.x, z: m.z, name: m.name, ref: `race:${i}` }));
  sim.heists.targets.forEach((t, i) => out.push({ kind: 'heist', x: t.doorX, z: t.doorZ, name: t.name, ref: `heist:${i}` }));
  return out;
}

export class Minimap {
  readonly canvas: HTMLCanvasElement;
  private g: CanvasRenderingContext2D;
  /** The whole city pre-rendered, north up (shared with the full map). */
  readonly base: HTMLCanvasElement;
  readonly ox: number;
  readonly oz: number;
  /** Metres from centre to edge. */
  range = 120;
  /** The GPS route to what the maps point at (the full map draws it too). */
  readonly gps = new GpsRoute();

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
    // Countryside round the city (the land runs on past the edge roads).
    g.fillStyle = '#4a5a3c';
    g.fillRect(0, 0, X(c.beach.minX), this.base.height);
    g.fillStyle = '#2a2833';
    g.fillRect(X(b.minX), Z(b.maxZ), (c.beach.minX - b.minX) * SCALE, (b.maxZ - b.minZ) * SCALE);
    // The beach, out to the curved coast (headland, point and coves), past both ends of the city.
    g.fillStyle = '#e9d29c';
    const coast = c.coastline(8);
    g.beginPath();
    g.moveTo(X(c.beach.minX), Z(coast[0].z));
    for (const p of coast) g.lineTo(X(p.x), Z(p.z));
    g.lineTo(X(c.beach.minX), Z(coast[coast.length - 1].z));
    g.closePath();
    g.fill();
    // Woods past the edge of the city.
    g.fillStyle = 'rgba(48,96,44,0.85)';
    for (const p of c.props) if (p.kind === 'palm' && (p.x < b.minX || p.z < b.minZ || p.z > b.maxZ)) g.fillRect(X(p.x) - 2, Z(p.z) - 2, 4, 4);
    // Scrub on the coastal hills.
    g.fillStyle = 'rgba(110,130,70,0.55)';
    for (let z = b.minZ - 200; z < b.maxZ + 200; z += 6)
      for (let x = c.beach.maxX - 6; x < c.coastX(z) - 3; x += 6) if (c.terrain(x, z) > 1.5) g.fillRect(X(x), Z(z + 6), 6 * SCALE + 1, 6 * SCALE + 1);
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
    // Closed streets: lawns in parks and round lakes, paving on pedestrian streets.
    for (const a of c.closedAreas()) {
      const k = a.box;
      g.fillStyle = a.kind === 'plaza' ? '#8d8270' : '#3d8a48';
      g.globalAlpha = a.kind === 'plaza' ? 0.8 : 0.9;
      g.fillRect(X(k.minX), Z(k.maxZ), (k.maxX - k.minX) * SCALE, (k.maxZ - k.minZ) * SCALE);
    }
    g.globalAlpha = 1;
    // Canals, the river and lakes.
    const ring = (pts: { x: number; z: number }[]) => {
      pts.forEach((p, i) => (i ? g.lineTo(X(p.x), Z(p.z)) : g.moveTo(X(p.x), Z(p.z))));
      g.closePath();
    };
    for (const w of c.water) {
      g.fillStyle = '#1a6f86';
      g.beginPath();
      ring(w.shape.outer);
      for (const h of w.shape.holes ?? []) ring(h);
      g.fill('evenodd');
    }
    // Shore paths round the lakes.
    g.strokeStyle = 'rgba(214,200,160,0.7)';
    g.lineWidth = 1.5 * (SCALE / 2);
    for (const p of c.lakePaths) {
      g.beginPath();
      ring(p);
      g.stroke();
    }
    // Fort Bayview.
    if (c.base) {
      const y = c.base.yard;
      const x0 = X(y.minX);
      const y0 = Z(y.maxZ);
      const w = (y.maxX - y.minX) * SCALE;
      const h = (y.maxZ - y.minZ) * SCALE;
      g.fillStyle = '#4b5320';
      g.globalAlpha = 0.85;
      g.fillRect(x0, y0, w, h);
      // Restricted: diagonal warning hatching over the yard, and the fence drawn as a bold dashed line.
      g.save();
      g.beginPath();
      g.rect(x0, y0, w, h);
      g.clip();
      g.strokeStyle = 'rgba(214,190,70,0.35)';
      g.lineWidth = 3 * (SCALE / 2);
      const step = 14 * SCALE;
      for (let d = -h; d < w + h; d += step) {
        g.beginPath();
        g.moveTo(x0 + d, y0);
        g.lineTo(x0 + d - h, y0 + h);
        g.stroke();
      }
      g.restore();
      g.globalAlpha = 1;
      g.strokeStyle = '#e3d06a';
      g.lineWidth = 2.5 * (SCALE / 2);
      g.setLineDash([6 * SCALE, 3 * SCALE]);
      g.strokeRect(x0, y0, w, h);
      g.setLineDash([]);
    }
    // The road plan: landmark squares (pale stone), the boulevard with its pavements, cul-de-sacs,
    // roundabouts with their islands.
    g.globalAlpha = 1;
    for (const l of c.landmarks) {
      g.fillStyle = '#8a8170';
      g.fillRect(X(l.site.minX), Z(l.site.maxZ), (l.site.maxX - l.site.minX) * SCALE, (l.site.maxZ - l.site.minZ) * SCALE);
      if (l.lot) {
        g.fillStyle = '#2a2833';
        g.fillRect(X(l.lot.minX), Z(l.lot.maxZ), (l.lot.maxX - l.lot.minX) * SCALE, (l.lot.maxZ - l.lot.minZ) * SCALE);
      }
    }
    const poly = (pts: { x: number; z: number }[], w: number, color: string) => {
      g.strokeStyle = color;
      g.lineWidth = w * SCALE;
      g.lineCap = 'butt';
      g.beginPath();
      pts.forEach((p, i) => (i ? g.lineTo(X(p.x), Z(p.z)) : g.moveTo(X(p.x), Z(p.z))));
      g.stroke();
    };
    const disc = (x: number, z: number, r: number, color: string) => {
      g.fillStyle = color;
      g.beginPath();
      g.arc(X(x), Z(z), r * SCALE, 0, Math.PI * 2);
      g.fill();
    };
    for (const bv of c.boulevards) {
      poly(bv.pts, bv.width + 10, '#6f6a62');
      poly(bv.pts, bv.width, '#2a2833');
    }
    for (const cd of c.culdesacs) {
      g.fillStyle = '#2a2833';
      g.fillRect(X(cd.stub.minX), Z(cd.stub.maxZ), (cd.stub.maxX - cd.stub.minX) * SCALE, (cd.stub.maxZ - cd.stub.minZ) * SCALE);
      disc(cd.bulb.x, cd.bulb.z, cd.bulb.r, '#2a2833');
    }
    for (const r of c.roundabouts) {
      disc(r.x, r.z, r.outer, '#2a2833');
      disc(r.x, r.z, r.island, '#3d8a48');
    }
    g.fillStyle = '#4a4458';
    for (const bd of c.buildings) g.fillRect(X(bd.box.minX), Z(bd.box.maxZ), (bd.box.maxX - bd.box.minX) * SCALE, (bd.box.maxZ - bd.box.minZ) * SCALE);
    // Doors as bright notches.
    g.fillStyle = '#c9b8ff';
    for (const bd of c.buildings) g.fillRect(X(bd.door.x) - SCALE, Z(bd.door.z) - SCALE, 2 * SCALE, 2 * SCALE);
    g.strokeStyle = 'rgba(255,255,255,0.25)';
    g.lineWidth = 1 * (SCALE / 2);
    // Centre lines of every stretch of road that's open to traffic.
    c.roadsX.forEach((r, i) => {
      for (let j = 0; j + 1 < c.roadsZ.length; j++) {
        if (!c.segmentOpen('x', i, j)) continue;
        g.beginPath();
        g.moveTo(X(r.c), Z(c.roadsZ[j].c));
        g.lineTo(X(r.c), Z(c.roadsZ[j + 1].c));
        g.stroke();
      }
    });
    c.roadsZ.forEach((r, j) => {
      for (let i = 0; i + 1 < c.roadsX.length; i++) {
        if (!c.segmentOpen('z', j, i)) continue;
        g.beginPath();
        g.moveTo(X(c.roadsX[i].c), Z(r.c));
        g.lineTo(X(c.roadsX[i + 1].c), Z(r.c));
        g.stroke();
      }
    });
    // ...the boulevard's and the rings' too.
    for (const bv of c.boulevards) poly(bv.pts, 1, 'rgba(255,255,255,0.25)');
    for (const r of c.roundabouts) {
      g.strokeStyle = 'rgba(255,255,255,0.25)';
      g.lineWidth = 1 * (SCALE / 2);
      g.beginPath();
      g.arc(X(r.x), Z(r.z), r.ring * SCALE, 0, Math.PI * 2);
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
    g.lineWidth = 2 * (SCALE / 2);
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
    const cx = (px - this.ox) * SCALE;
    const cy = this.base.height - (pz - this.oz) * SCALE;
    g.translate(-cx, -cy);
    // Only the part of the city image under the (rotated) circle: drawing the whole multi-megapixel
    // image every frame was a large per-frame main-thread / compositor cost.
    const half = Math.ceil(this.range * SCALE * 1.45) + 4;
    const sx = Math.max(0, Math.floor(cx - half));
    const sy = Math.max(0, Math.floor(cy - half));
    const sw = Math.min(this.base.width, Math.ceil(cx + half)) - sx;
    const sh = Math.min(this.base.height, Math.ceil(cy + half)) - sy;
    if (sw > 0 && sh > 0) g.drawImage(this.base, sx, sy, sw, sh, sx, sy, sw, sh);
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
    // What the maps point at (tracking.ts): its zone, and the road route there (recomputed every REROUTE s).
    const target = mapTarget(sim);
    if (target?.area) {
      const [tx, ty] = P(target.x, target.z);
      g.fillStyle = 'rgba(255,210,63,0.14)';
      g.strokeStyle = 'rgba(255,210,63,0.75)';
      g.lineWidth = 2 / k;
      g.beginPath();
      g.arc(tx, ty, target.area, 0, Math.PI * 2);
      g.fill();
      g.stroke();
    }
    const route = this.gps.update(sim.city.traffic, sim.time, px, pz, routeWanted(px, pz, target) ? target : null);
    if (route.length >= 2) {
      g.lineJoin = 'round';
      g.lineCap = 'round';
      for (const [w, col] of [[7, 'rgba(11,6,24,0.7)'], [4, '#ffd23f']] as const) {
        g.strokeStyle = col;
        g.lineWidth = w / k;
        g.beginPath();
        route.forEach((q, i) => {
          const [rx, ry] = P(q.x, q.z);
          if (i) g.lineTo(rx, ry);
          else g.moveTo(rx, ry);
        });
        g.stroke();
      }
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
    if (hasItem(sim.player, 'scanner')) for (const c of sim.cameras) if (c.alive) cone(c.x, c.z, c.heading, c.fov, c.range, 'rgba(255,60,90,0.25)');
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

    const wp = sim.waypoint;
    // Nearby places as symbols; ones just past the edge sit small on the rim.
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
    for (const p of nearbyPlaces(mapPlaces(sim), px, pz, this.range)) {
      const [ix, iy] = toScreen(p.x, p.z);
      g.globalAlpha = p.onRim ? 0.8 : 1;
      drawMapIcon(g, p.kind, ix, iy, p.onRim ? 6.5 : 9, p.dim);
    }
    g.globalAlpha = 1;
    // The target: a pin, held on the rim when it's off the circle (a phone job can outrank your
    // waypoint for a while: that keeps a faint pin).
    if (wp && (!target || Math.hypot(wp.x - target.x, wp.z - target.z) > 5)) {
      const [wx, wy] = toScreen(wp.x, wp.z);
      g.globalAlpha = 0.55;
      drawWaypointPin(g, wx, wy + 4, 15);
      g.globalAlpha = 1;
    }
    if (target) {
      const [tx, ty] = toScreen(target.x, target.z);
      drawWaypointPin(g, tx, ty + 4, 20);
    }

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
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillText('N', nx, ny);
  }
}
