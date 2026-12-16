/**
 * Full city map (M). North up, the whole city on screen, every place with its
 * symbol, a legend, you, your last car, the job marker, the waypoint and police you can see.
 * Drag (or, pointer-locked, move the mouse) to pan, the wheel zooms, M or Esc closes. The game is
 * paused while it's open. Click / tap a symbol or a spot: waypoint there (again on it: cleared).
 * Click / tap a legend row: hide or show that kind (remembered in this browser).
 */
import { COAST_BUMPS } from '../world/coast';
import type { Simulation } from '../game/simulation';
import { clampMapZoom, ICON_KINDS, ICON_LABEL, legendColumns, MapIconKind, pickPlace } from './mapIcons';
import { drawMapIcon, drawWaypointPin } from './mapDraw';
import { mapPlaces, Minimap, SCALE } from './minimap';
import { mapTarget } from './tracking';
import { canvasFont, COLOR, MAP, RADIUS, SPACE, TAP, WEIGHT } from '../ui/tokens';

const FILTER_KEY = 'bra6-map-hidden';

export class FullMap {
  readonly el: HTMLCanvasElement;
  private g: CanvasRenderingContext2D;
  open = false;
  /** The legend is shown (L / the footer's Legend button; starts hidden on a small touch screen). */
  legend = true;
  /** CSS px kept clear at the top and bottom (the screen frame's header and footer bars). */
  insetTop = 0;
  insetBottom = 0;
  /** Pixels per metre, and the world point at the centre of the screen. */
  private zoom = 0;
  private cx = 0;
  private cz = 0;
  /** Kinds switched off in the legend. */
  readonly hidden = new Set<MapIconKind>();
  /** Last frame's legend rows and drawn places, in canvas pixels (for clicks). */
  private legendRows: { kind: MapIconKind; x0: number; y0: number; x1: number; y1: number }[] = [];
  private drawn: { x: number; y: number; wx: number; wz: number; name: string; ref?: string }[] = [];

  constructor(private readonly sim: Simulation, private readonly mini: Minimap, parent: HTMLElement) {
    this.el = document.createElement('canvas');
    this.el.className = 'fullmap';
    this.el.style.display = 'none';
    parent.appendChild(this.el);
    this.g = this.el.getContext('2d')!;
    try {
      const saved = JSON.parse(localStorage.getItem(FILTER_KEY) ?? '[]') as unknown;
      if (Array.isArray(saved)) for (const k of saved) if (ICON_KINDS.includes(k as MapIconKind)) this.hidden.add(k as MapIconKind);
    } catch {
      // no storage: every kind shown
    }
    // Mouse: drag pans, a click (no drag) sets / clears the waypoint. Touch: a tap does (touchUi pans).
    let down: { x: number; y: number; moved: number; t: number } | null = null;
    this.el.addEventListener('pointerdown', (e) => {
      down = { x: e.clientX, y: e.clientY, moved: 0, t: performance.now() };
    });
    this.el.addEventListener('pointermove', (e) => {
      if (!down || e.pointerType !== 'mouse' || !(e.buttons & 1)) return;
      down.moved += Math.abs(e.movementX) + Math.abs(e.movementY);
      this.control(e.movementX, e.movementY, 0);
    });
    // Right-click pings too (no browser menu).
    this.el.addEventListener('contextmenu', (e) => {
      e.preventDefault();
      this.clickAt(e.clientX, e.clientY);
    });
    this.el.addEventListener('pointerup', (e) => {
      if (e.button === 2) return;
      const d = down;
      down = null;
      if (!d || !this.open) return;
      const moved = Math.max(d.moved, Math.hypot(e.clientX - d.x, e.clientY - d.y));
      if (moved < 8 && performance.now() - d.t < 600) this.clickAt(e.clientX, e.clientY);
    });
  }

  /** Pointer-locked mouse (no cursor): a click acts on the middle of the screen, where the cross is. */
  clickCentre(): void {
    this.clickAt(window.innerWidth / 2, window.innerHeight / 2);
  }

  /** A click or tap at (clientX, clientY): a legend row toggles its kind, else waypoint on a place / spot. */
  clickAt(clientX: number, clientY: number): void {
    if (!this.open) return;
    const dpr = this.el.width / Math.max(1, window.innerWidth);
    const x = clientX * dpr;
    const y = clientY * dpr;
    const row = this.legendRows.find((r) => x >= r.x0 && x <= r.x1 && y >= r.y0 && y <= r.y1);
    if (row) {
      if (this.hidden.has(row.kind)) this.hidden.delete(row.kind);
      else this.hidden.add(row.kind);
      try {
        localStorage.setItem(FILTER_KEY, JSON.stringify([...this.hidden]));
      } catch {
        // not remembered
      }
      return;
    }
    const { sim } = this;
    const W = this.el.width;
    const H = this.el.height;
    const wx = this.cx - (x - W / 2) / this.zoom;
    const wz = this.cz - (y - H / 2) / this.zoom;
    const near = 16 * dpr;
    const w = sim.waypoint;
    if (w && Math.hypot((W / 2 - (w.x - this.cx) * this.zoom) - x, (H / 2 - (w.z - this.cz) * this.zoom) - y) <= near) {
      sim.clearWaypoint();
      return;
    }
    const p = pickPlace(this.drawn, x, y, near);
    if (p?.ref) {
      // A den, chop shop, race meet or heist target: track it (its next step on the objective line).
      sim.clearWaypoint();
      sim.track(p.ref, p.wx, p.wz, p.name);
    } else if (p) sim.setWaypoint(p.wx, p.wz, p.name);
    else sim.setWaypoint(wx, wz, `Your ping, ${sim.city.districtAt(wx, wz).name}`);
  }

  /** Back to where you are. */
  centre(): void {
    this.cx = this.sim.px;
    this.cz = this.sim.pz;
  }

  private fit(): number {
    const b = this.sim.city.bounds;
    return Math.min(this.el.width / (b.maxX - b.minX + 120), this.el.height / (b.maxZ - b.minZ + 120));
  }

  toggle(): void {
    this.open = !this.open;
    this.el.style.display = this.open ? 'block' : 'none';
    if (this.open) {
      this.resize();
      // Open centred on you, zoomed in enough to read the streets around you.
      this.zoom = clampMapZoom(this.fit() * 2.5, this.fit());
      this.cx = this.sim.px;
      this.cz = this.sim.pz;
    }
  }

  private resize(): void {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    this.el.width = Math.round(window.innerWidth * dpr);
    this.el.height = Math.round(window.innerHeight * dpr);
  }

  /** Mouse movement pans (dx, dy in screen pixels), the wheel zooms. */
  control(dx: number, dy: number, wheel: number): void {
    if (!this.open) return;
    if (wheel) this.zoom = clampMapZoom(this.zoom * Math.pow(0.8, wheel), this.fit());
    const dpr = this.el.width / Math.max(1, window.innerWidth);
    // The view follows the mouse; world +X is screen-left (matches the 3D view and the minimap).
    this.cx -= (dx * dpr) / this.zoom;
    this.cz -= (dy * dpr) / this.zoom;
    const b = this.sim.city.bounds;
    this.cx = Math.max(b.minX, Math.min(b.maxX, this.cx));
    this.cz = Math.max(b.minZ, Math.min(b.maxZ, this.cz));
  }

  draw(): void {
    if (!this.open) return;
    const { g, sim, mini } = this;
    const W = this.el.width;
    const H = this.el.height;
    const dpr = W / Math.max(1, window.innerWidth);
    const z = this.zoom;
    // World -> screen: X mirrored so it matches the game view looking north.
    const sx = (x: number) => W / 2 - (x - this.cx) * z;
    const sy = (wz: number) => H / 2 - (wz - this.cz) * z;
    g.fillStyle = COLOR['bg-0'];
    g.fillRect(0, 0, W, H);
    g.save();
    g.translate(sx(mini.ox), sy(mini.oz) - mini.base.height * (z / SCALE));
    g.scale(-z / SCALE, z / SCALE);
    g.drawImage(mini.base, 0, 0);
    g.restore();

    // Search area.
    if (sim.wanted.stars > 0 && sim.wanted.stars < 5 && !sim.liveFix) {
      const c = sim.searchCentre();
      g.fillStyle = MAP.search;
      g.strokeStyle = MAP.searchEdge;
      g.lineWidth = 2 * dpr;
      g.beginPath();
      g.arc(sx(c.x), sy(c.z), sim.searchRadius() * z, 0, Math.PI * 2);
      g.fill();
      g.stroke();
    }
    const dot = (x: number, wz: number, r: number, col: string) => {
      g.fillStyle = col;
      g.beginPath();
      g.arc(sx(x), sy(wz), r * dpr, 0, Math.PI * 2);
      g.fill();
    };
    const flash = Math.floor(performance.now() / 250) % 2 === 0;
    for (const [id] of sim.police) {
      const v = sim.vehicleById(id);
      if (v?.alive) dot(v.x, v.z, 4, flash ? MAP.policeRed : MAP.policeBlue);
    }
    if (sim.heli?.alive) dot(sim.heli.x, sim.heli.z, 5, flash ? MAP.policeRed : MAP.policeBlue);
    const last = sim.vehicleById(sim.lastVehicleId);
    if (last && last.driver !== 'player') {
      dot(last.x, last.z, 5, COLOR['accent-2']);
      g.strokeStyle = MAP.ink;
      g.lineWidth = 1.5 * dpr;
      g.stroke();
    }
    // What you're after (tracking.ts): its zone, and the GPS route the minimap keeps (gps.ts).
    const target = mapTarget(sim);
    if (target?.area) {
      g.fillStyle = MAP.target;
      g.strokeStyle = MAP.targetEdge;
      g.lineWidth = 2 * dpr;
      g.beginPath();
      g.arc(sx(target.x), sy(target.z), target.area * z, 0, Math.PI * 2);
      g.fill();
      g.stroke();
    }
    const route = mini.gps.pts;
    if (target && route.length >= 2) {
      g.lineJoin = 'round';
      g.lineCap = 'round';
      for (const [w, col] of [[7, MAP.casing], [3.5, MAP.route]] as const) {
        g.strokeStyle = col;
        g.lineWidth = w * dpr;
        g.beginPath();
        route.forEach((q, i) => (i ? g.lineTo(sx(q.x), sy(q.z)) : g.moveTo(sx(q.x), sy(q.z))));
        g.stroke();
      }
    }
    // Places: bigger as you zoom in.
    const r = Math.max(7, Math.min(13, z * 3)) * dpr;
    this.drawn = [];
    for (const p of mapPlaces(sim)) {
      if (this.hidden.has(p.kind)) continue;
      const px = sx(p.x);
      const py = sy(p.z);
      if (px < -r || py < -r || px > W + r || py > H + r) continue;
      drawMapIcon(g, p.kind, px, py, r, p.dim);
      this.drawn.push({ x: px, y: py, wx: p.x, wz: p.z, name: p.name ?? ICON_LABEL[p.kind], ref: p.ref });
    }
    // The target's pin with its line; your waypoint (if a phone job outranks it for now) faint.
    const wp = sim.waypoint;
    if (wp && (!target || Math.hypot(wp.x - target.x, wp.z - target.z) > 5)) {
      g.globalAlpha = 0.55;
      drawWaypointPin(g, sx(wp.x), sy(wp.z), 24 * dpr);
      g.globalAlpha = 1;
    }
    if (target) {
      const tx = sx(target.x);
      const ty = sy(target.z);
      drawWaypointPin(g, tx, ty, 30 * dpr);
      g.font = canvasFont(12 * dpr, WEIGHT.head);
      g.textAlign = 'center';
      g.textBaseline = 'bottom';
      const text = target.label.length > 60 ? `${target.label.slice(0, 58)}…` : target.label;
      g.lineWidth = 4 * dpr;
      g.strokeStyle = MAP.casing;
      g.strokeText(text, tx, ty - 32 * dpr);
      g.fillStyle = MAP.route;
      g.fillText(text, tx, ty - 32 * dpr);
    }
    // You: an arrow pointing where you face (heading 0 = north = up).
    const v = sim.playerVehicle;
    const heading = v ? v.heading : sim.player.heading;
    g.save();
    g.translate(sx(sim.px), sy(sim.pz));
    g.rotate(-heading);
    g.scale(dpr * 1.4, dpr * 1.4);
    g.fillStyle = MAP.you;
    g.strokeStyle = COLOR.accent;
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

    // District names.
    g.font = canvasFont(13 * dpr, WEIGHT.head);
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    const seen = new Map<string, { x: number; z: number; n: number }>();
    for (const k of sim.city.blocks) {
      const name = sim.city.districtAt((k.box.minX + k.box.maxX) / 2, (k.box.minZ + k.box.maxZ) / 2).name;
      const s = seen.get(name) ?? { x: 0, z: 0, n: 0 };
      s.x += (k.box.minX + k.box.maxX) / 2;
      s.z += (k.box.minZ + k.box.maxZ) / 2;
      s.n++;
      seen.set(name, s);
    }
    // Biggest districts first; skip a name that would overlap one already drawn.
    const placed: { x0: number; x1: number; y0: number; y1: number }[] = [];
    // Fort Bayview first, at every zoom: it's a no-go area, so it must never lose its name.
    const fort = sim.city.base;
    if (fort) {
      const fx = sx((fort.yard.minX + fort.yard.maxX) / 2);
      // Just outside the fence (south), so the name never covers the yard or its symbol.
      const fy = sy(fort.yard.minZ) + 14 * dpr;
      for (const [text, dy, color] of [['FORT BAYVIEW', 0, MAP.fortLabel], ['ARMY - NO ENTRY', 15 * dpr, MAP.fortLabelSub]] as const) {
        const w = g.measureText(text).width / 2 + 6 * dpr;
        placed.push({ x0: fx - w, x1: fx + w, y0: fy + dy - 10 * dpr, y1: fy + dy + 10 * dpr });
        g.lineWidth = 4 * dpr;
        g.strokeStyle = MAP.casing;
        g.strokeText(text, fx, fy + dy);
        g.fillStyle = color;
        g.fillText(text, fx, fy + dy);
      }
    }
    for (const [name, s] of [...seen].sort((a, b) => b[1].n - a[1].n)) {
      const x = sx(s.x / s.n);
      const y = sy(s.z / s.n);
      const w = g.measureText(name.toUpperCase()).width / 2 + 6 * dpr;
      const box = { x0: x - w, x1: x + w, y0: y - 10 * dpr, y1: y + 10 * dpr };
      if (placed.some((q) => q.x0 < box.x1 && box.x0 < q.x1 && q.y0 < box.y1 && box.y0 < q.y1)) continue;
      placed.push(box);
      g.lineWidth = 4 * dpr;
      g.strokeStyle = MAP.casing;
      g.strokeText(name.toUpperCase(), x, y);
      g.fillStyle = MAP.district;
      g.fillText(name.toUpperCase(), x, y);
    }

    // Parks, lakes and the river, in italics (only once zoomed in a little).
    if (z > this.fit() * 1.4) {
      g.font = canvasFont(12 * dpr, WEIGHT.body, true);
      const label = (text: string, x: number, wz: number, color: string) => {
        const px = sx(x);
        const py = sy(wz);
        const w = g.measureText(text).width / 2 + 4 * dpr;
        const box = { x0: px - w, x1: px + w, y0: py - 8 * dpr, y1: py + 8 * dpr };
        if (placed.some((q) => q.x0 < box.x1 && box.x0 < q.x1 && q.y0 < box.y1 && box.y0 < q.y1)) return;
        placed.push(box);
        g.lineWidth = 3 * dpr;
        g.strokeStyle = MAP.casing;
        g.strokeText(text, px, py);
        g.fillStyle = color;
        g.fillText(text, px, py);
      };
      for (const q of sim.city.superblocks) {
        const b = sim.city.superblockInner(q);
        const lake = sim.city.water.find((w) => w.sb && w.name === q.name);
        // Lakes with islands: put the name on open water in the south of the lake, not on an island.
        const at = lake ? { x: (lake.box.minX + lake.box.maxX) / 2, z: lake.box.minZ + (lake.box.maxZ - lake.box.minZ) * (q.island ? 0.22 : 0.5) } : { x: (b.minX + b.maxX) / 2, z: (b.minZ + b.maxZ) / 2 };
        label(q.name, at.x, at.z, q.kind === 'lake' ? MAP.waterLabel : MAP.parkLabel);
      }
      // Headlands on the land side of the coast, coves out on the water.
      for (const k of COAST_BUMPS) {
        if (!k.name) continue;
        const cx = sim.city.coastX(k.z);
        label(k.name, k.amp > 0 ? cx - 30 : cx + 45, k.z, k.amp > 0 ? MAP.headlandLabel : MAP.waterLabel);
      }
      const river = sim.city.water.filter((w) => w.kind === 'river');
      for (const k of [3, 12, 20]) {
        const w = river[k];
        if (w) label('River Wend', (w.box.minX + w.box.maxX) / 2, (w.box.minZ + w.box.maxZ) / 2, MAP.waterLabel);
      }
      // The civic landmarks, the roundabouts and the boulevard.
      for (const l of sim.city.landmarks) label(l.name, (l.site.minX + l.site.maxX) / 2, (l.site.minZ + l.site.maxZ) / 2, MAP.landmarkLabel);
      for (const r of sim.city.roundabouts) label(r.name, r.x, r.z - r.outer - 10, MAP.roadLabel);
      for (const bv of sim.city.boulevards) {
        const a = bv.pts[1] ?? bv.pts[0];
        const b = bv.pts[2] ?? bv.pts[bv.pts.length - 1];
        label(bv.name, (a.x + b.x) / 2, (a.z + b.z) / 2, MAP.roadLabel);
      }
    }

    // Pointer-locked mouse: a cross in the middle marks where a click lands.
    if (document.pointerLockElement) {
      g.strokeStyle = MAP.cross;
      g.lineWidth = 1.5 * dpr;
      g.beginPath();
      g.moveTo(W / 2 - 9 * dpr, H / 2);
      g.lineTo(W / 2 + 9 * dpr, H / 2);
      g.moveTo(W / 2, H / 2 - 9 * dpr);
      g.lineTo(W / 2, H / 2 + 9 * dpr);
      g.stroke();
    }

    // Legend (each row toggles its kind) and the tracked target: cards on the screen frame's look (panel,
    // line, radius), below the header bar; the help is the frame's footer. Rows are 44 px on touch.
    const touch = document.body.classList.contains('touch');
    let row = (touch ? TAP.touch : 26) * dpr;
    const pad = SPACE.s2 * dpr;
    const inner = SPACE.s3 * dpr;
    const head = 26 * dpr;
    const top = this.insetTop * dpr + pad;
    const card = (x: number, y: number, w: number, h: number) => {
      g.beginPath();
      g.roundRect(x, y, w, h, RADIUS.lg * dpr);
      g.fillStyle = COLOR.panel;
      g.fill();
      g.lineWidth = 1 * dpr;
      g.strokeStyle = COLOR.line;
      g.stroke();
    };
    this.legendRows = [];
    let y = top;
    if (this.legend) {
      // On a small touch screen the legend takes the room the target card would (the pin is labelled on the map).
      const room = H - top - this.insetBottom * dpr - pad - head - (target && !touch ? 52 * dpr : 0);
      g.font = canvasFont(13 * dpr);
      const colW = Math.max(...ICON_KINDS.map((k) => g.measureText(ICON_LABEL[k]).width)) + 44 * dpr;
      // As many columns as fit across; rows shrink (not under 30 px) before the card runs off the screen.
      const maxCols = Math.max(1, Math.floor((W - 2 * pad - inner) / colW));
      let { perCol, cols } = legendColumns(ICON_KINDS.length, room - inner, row);
      if (cols > maxCols) {
        row = Math.max(30 * dpr, (room - inner) / Math.ceil(ICON_KINDS.length / maxCols));
        ({ perCol, cols } = legendColumns(ICON_KINDS.length, room - inner, row));
      }
      const boxW = colW * cols + inner;
      const boxH = head + row * perCol + inner / 2;
      card(pad, y, boxW, boxH);
      g.textAlign = 'left';
      g.textBaseline = 'middle';
      g.font = canvasFont(12 * dpr, WEIGHT.head);
      g.fillStyle = COLOR['text-2'];
      g.fillText('SHOW ON MAP', pad + inner, y + head / 2 + 3 * dpr);
      g.font = canvasFont(13 * dpr);
      ICON_KINDS.forEach((k, i) => {
        const lx = pad + inner / 2 + Math.floor(i / perCol) * colW;
        const ly = y + head + (i % perCol) * row;
        const off = this.hidden.has(k);
        g.globalAlpha = off ? 0.4 : 1;
        drawMapIcon(g, k, lx + 14 * dpr, ly + row / 2, 9 * dpr);
        g.fillStyle = off ? COLOR['text-3'] : COLOR.text;
        g.fillText(ICON_LABEL[k], lx + 30 * dpr, ly + row / 2);
        if (off) {
          g.strokeStyle = COLOR['text-3'];
          g.lineWidth = 1.5 * dpr;
          g.beginPath();
          g.moveTo(lx + 30 * dpr, ly + row / 2);
          g.lineTo(lx + 30 * dpr + g.measureText(ICON_LABEL[k]).width, ly + row / 2);
          g.stroke();
        }
        g.globalAlpha = 1;
        this.legendRows.push({ kind: k, x0: lx, y0: ly, x1: lx + colW - 4 * dpr, y1: ly + row });
      });
      y += boxH + pad;
    }
    if (target && !(touch && this.legend)) {
      const d = Math.hypot(target.x - sim.px, target.z - sim.pz);
      g.font = canvasFont(13 * dpr, WEIGHT.head);
      const max = 46;
      const text = `${target.label.length > max ? `${target.label.slice(0, max - 2)}…` : target.label} · ${d < 1000 ? `${Math.round(d)} m` : `${(d / 1000).toFixed(1)} km`}`;
      const h = 40 * dpr;
      card(pad, y, Math.min(W - 2 * pad, g.measureText(text).width + 52 * dpr), h);
      drawWaypointPin(g, pad + 20 * dpr, y + h / 2 + 9 * dpr, 20 * dpr);
      g.textAlign = 'left';
      g.textBaseline = 'middle';
      g.fillStyle = COLOR.warn;
      g.fillText(text, pad + 36 * dpr, y + h / 2);
    }
  }
}
