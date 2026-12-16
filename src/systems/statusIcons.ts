/**
 * Status icons (buffs, hunger, tiredness, the radio), drawn as little vector pictures
 * in the style of the minimap symbols (mapDraw.ts): a coloured disc with a dark
 * symbol on a 16x16 grid. No emoji, no images, no letters.
 */

export type StatusIconKind = 'speed' | 'jump' | 'disguise' | 'adrenaline' | 'scanner' | 'hunger' | 'tired' | 'radio';

export const STATUS_COLOR: Record<StatusIconKind, string> = {
  speed: '#ffd166',
  jump: '#7cff6b',
  disguise: '#b8a6ff',
  adrenaline: '#ff5f7a',
  scanner: '#18f0ff',
  hunger: '#ffa200',
  tired: '#8fb3ff',
  radio: '#ff5fb8',
};

/** Draw the icon centred on (x, y) in a disc of radius r (pixels). */
export function drawStatusIcon(g: CanvasRenderingContext2D, kind: StatusIconKind, x: number, y: number, r: number): void {
  g.save();
  g.translate(x, y);
  g.beginPath();
  g.arc(0, 0, r, 0, Math.PI * 2);
  g.fillStyle = STATUS_COLOR[kind];
  g.fill();
  g.lineWidth = Math.max(1, r * 0.16);
  g.strokeStyle = 'rgba(11,6,24,0.85)';
  g.stroke();
  const s = r / 8;
  g.scale(s, s);
  const ink = '#0b0618';
  g.fillStyle = ink;
  g.strokeStyle = ink;
  g.lineJoin = 'round';
  g.lineCap = 'round';
  switch (kind) {
    case 'speed': {
      // Lightning bolt.
      g.beginPath();
      g.moveTo(1.2, -6);
      g.lineTo(-3.6, 0.8);
      g.lineTo(-0.2, 0.8);
      g.lineTo(-1.4, 6);
      g.lineTo(3.8, -1.2);
      g.lineTo(0.4, -1.2);
      g.closePath();
      g.fill();
      break;
    }
    case 'jump': {
      // An arrow up off a bar (the ground).
      g.fillRect(-4.5, 3.6, 9, 1.6);
      g.beginPath();
      g.moveTo(0, -5.6);
      g.lineTo(4, -1.4);
      g.lineTo(1.4, -1.4);
      g.lineTo(1.4, 2.2);
      g.lineTo(-1.4, 2.2);
      g.lineTo(-1.4, -1.4);
      g.lineTo(-4, -1.4);
      g.closePath();
      g.fill();
      break;
    }
    case 'disguise': {
      // Sunglasses.
      g.beginPath();
      g.ellipse(-2.7, 0.4, 2.4, 1.9, 0, 0, Math.PI * 2);
      g.ellipse(2.7, 0.4, 2.4, 1.9, 0, 0, Math.PI * 2);
      g.fill();
      g.lineWidth = 1.1;
      g.beginPath();
      g.moveTo(-1, -0.6);
      g.quadraticCurveTo(0, -1.4, 1, -0.6);
      g.moveTo(-5, -0.4);
      g.lineTo(-6.2, -1.6);
      g.moveTo(5, -0.4);
      g.lineTo(6.2, -1.6);
      g.stroke();
      break;
    }
    case 'adrenaline': {
      // Syringe, diagonal: barrel, plunger, needle.
      g.rotate(-Math.PI / 4);
      g.fillRect(-3, -1.6, 6, 3.2);
      g.fillRect(-5.2, -0.5, 2.2, 1);
      g.fillRect(-5.8, -1.8, 0.9, 3.6);
      g.lineWidth = 0.8;
      g.beginPath();
      g.moveTo(3, 0);
      g.lineTo(6.2, 0);
      g.stroke();
      break;
    }
    case 'scanner': {
      // Antenna with radio waves.
      g.fillRect(-0.7, -1, 1.4, 6.2);
      g.beginPath();
      g.arc(0, -1.6, 1.2, 0, Math.PI * 2);
      g.fill();
      g.lineWidth = 1.1;
      for (const rr of [2.8, 4.6]) {
        g.beginPath();
        g.arc(0, -1.6, rr, -Math.PI * 0.8, -Math.PI * 0.2);
        g.stroke();
      }
      break;
    }
    case 'hunger': {
      // Fork and knife.
      g.lineWidth = 1.2;
      g.beginPath();
      g.moveTo(-2.4, -5.5);
      g.lineTo(-2.4, 5.5);
      for (const fx of [-3.8, -1]) {
        g.moveTo(fx, -5.5);
        g.lineTo(fx, -2.2);
      }
      g.moveTo(-3.8, -2.2);
      g.lineTo(-1, -2.2);
      g.stroke();
      g.beginPath();
      g.moveTo(2.4, 5.5);
      g.lineTo(2.4, -5.5);
      g.quadraticCurveTo(4.6, -3, 3.4, 0.6);
      g.lineTo(2.4, 0.6);
      g.closePath();
      g.fill();
      g.stroke();
      break;
    }
    case 'tired': {
      // A crescent moon.
      g.beginPath();
      g.arc(0.4, 0, 5, Math.PI * 0.35, Math.PI * 1.65);
      g.arc(2.6, -1, 4, Math.PI * 1.45, Math.PI * 0.55, true);
      g.closePath();
      g.fill();
      break;
    }
    case 'radio': {
      // A little radio set: body, speaker grille, dial, antenna.
      g.fillRect(-5.5, -1.5, 11, 7);
      g.lineWidth = 1;
      g.beginPath();
      g.moveTo(-4, -1.5);
      g.lineTo(3.5, -6);
      g.stroke();
      g.fillStyle = STATUS_COLOR.radio;
      g.beginPath();
      g.arc(-2.2, 2, 2, 0, Math.PI * 2);
      g.fill();
      g.fillRect(1.4, 0.4, 2.8, 1);
      g.fillRect(1.4, 2.6, 2.8, 1);
      break;
    }
  }
  g.restore();
}

const urls = new Map<StatusIconKind, string>();

/** The icon as a small image (drawn once, cached) for HTML: `<img class="si" src=…>`. */
export function statusIconUrl(kind: StatusIconKind): string {
  let u = urls.get(kind);
  if (!u) {
    const c = document.createElement('canvas');
    c.width = c.height = 40;
    const g = c.getContext('2d');
    if (g) drawStatusIcon(g, kind, 20, 20, 18);
    u = c.toDataURL();
    urls.set(kind, u);
  }
  return u;
}

/**
 * HTML for an icon followed by an optional short label. A `word` label (hungry, tired) is left out on
 * touch (icon only, the HUD's small-screen rule); numbers (12s) always show.
 */
export function statusIconHtml(kind: StatusIconKind, label = '', word = false): string {
  return `<span class="si-row"><img class="si" alt="" src="${statusIconUrl(kind)}">${label ? `<span class="si-l${word ? ' word' : ''}">${label}</span>` : ''}</span>`;
}
