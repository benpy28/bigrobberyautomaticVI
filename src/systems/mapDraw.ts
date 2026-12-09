/**
 * Map symbols, drawn as little vector pictures (no letters, no images):
 * a shopping bag, a bank with columns, a crosshair, a car, a red cross,
 * a police shield, a house and a train.
 */
import { ICON_COLOR, MapIconKind } from './mapIcons';

/** Draw the symbol for `kind` centred on (x, y) in a disc of radius r (pixels). */
export function drawMapIcon(g: CanvasRenderingContext2D, kind: MapIconKind, x: number, y: number, r: number, dim = false): void {
  g.save();
  g.translate(x, y);
  // Disc.
  g.beginPath();
  g.arc(0, 0, r, 0, Math.PI * 2);
  g.fillStyle = dim ? '#555' : kind === 'hospital' ? '#e8213b' : ICON_COLOR[kind];
  g.fill();
  g.lineWidth = Math.max(1, r * 0.16);
  g.strokeStyle = 'rgba(11,6,24,0.85)';
  g.stroke();
  const s = r / 8; // symbol unit: the symbol is drawn on a 16x16 grid
  g.scale(s, s);
  g.fillStyle = '#0b0618';
  g.strokeStyle = '#0b0618';
  g.lineJoin = 'round';
  g.lineCap = 'round';
  switch (kind) {
    case 'store': {
      // Shopping bag with handle.
      g.fillRect(-4, -2, 8, 7);
      g.lineWidth = 1.4;
      g.beginPath();
      g.arc(0, -2, 2.4, Math.PI, 0);
      g.stroke();
      break;
    }
    case 'bank': {
      // Roof, three columns, base.
      g.beginPath();
      g.moveTo(-5, -2);
      g.lineTo(0, -5.5);
      g.lineTo(5, -2);
      g.closePath();
      g.fill();
      for (const cx of [-3.6, -0.7, 2.2]) g.fillRect(cx, -1.2, 1.4, 4.6);
      g.fillRect(-5, 3.8, 10, 1.6);
      break;
    }
    case 'gunstore': {
      // Crosshair.
      g.lineWidth = 1.4;
      g.beginPath();
      g.arc(0, 0, 3.6, 0, Math.PI * 2);
      g.moveTo(0, -6);
      g.lineTo(0, -1.5);
      g.moveTo(0, 1.5);
      g.lineTo(0, 6);
      g.moveTo(-6, 0);
      g.lineTo(-1.5, 0);
      g.moveTo(1.5, 0);
      g.lineTo(6, 0);
      g.stroke();
      break;
    }
    case 'dealership': {
      // Car from the side: body, cabin, two wheels.
      g.beginPath();
      g.moveTo(-6, 2);
      g.lineTo(-6, -0.2);
      g.lineTo(-3.2, -0.8);
      g.lineTo(-1.6, -3.4);
      g.lineTo(2.2, -3.4);
      g.lineTo(3.8, -0.8);
      g.lineTo(6, -0.2);
      g.lineTo(6, 2);
      g.closePath();
      g.fill();
      g.fillStyle = ICON_COLOR.dealership;
      g.beginPath();
      g.arc(-3.3, 2.4, 1.9, 0, Math.PI * 2);
      g.arc(3.3, 2.4, 1.9, 0, Math.PI * 2);
      g.fill();
      g.fillStyle = '#0b0618';
      g.beginPath();
      g.arc(-3.3, 2.4, 1.3, 0, Math.PI * 2);
      g.arc(3.3, 2.4, 1.3, 0, Math.PI * 2);
      g.fill();
      break;
    }
    case 'hospital': {
      g.fillStyle = '#ffffff';
      g.fillRect(-1.6, -5, 3.2, 10);
      g.fillRect(-5, -1.6, 10, 3.2);
      break;
    }
    case 'police': {
      // Shield.
      g.beginPath();
      g.moveTo(0, -5.5);
      g.lineTo(4.6, -3.8);
      g.lineTo(4.2, 1);
      g.quadraticCurveTo(3, 4.2, 0, 5.8);
      g.quadraticCurveTo(-3, 4.2, -4.2, 1);
      g.lineTo(-4.6, -3.8);
      g.closePath();
      g.fill();
      g.fillStyle = ICON_COLOR.police;
      g.beginPath();
      g.arc(0, -0.3, 1.7, 0, Math.PI * 2);
      g.fill();
      break;
    }
    case 'home': {
      // House: roof and walls with a door gap.
      g.beginPath();
      g.moveTo(-5.5, -0.5);
      g.lineTo(0, -5.5);
      g.lineTo(5.5, -0.5);
      g.closePath();
      g.fill();
      g.fillRect(-3.8, -0.8, 7.6, 5.6);
      g.fillStyle = ICON_COLOR.home;
      g.fillRect(-1.1, 1.6, 2.2, 3.2);
      break;
    }
    case 'metro': {
      // Train front: rounded body, window, two lights, rails.
      g.beginPath();
      g.moveTo(-4, 3);
      g.lineTo(-4, -3);
      g.quadraticCurveTo(-4, -5.5, 0, -5.5);
      g.quadraticCurveTo(4, -5.5, 4, -3);
      g.lineTo(4, 3);
      g.closePath();
      g.fill();
      g.fillStyle = ICON_COLOR.metro;
      g.fillRect(-2.8, -3.8, 5.6, 2.6);
      g.beginPath();
      g.arc(-2.1, 1.2, 0.9, 0, Math.PI * 2);
      g.arc(2.1, 1.2, 0.9, 0, Math.PI * 2);
      g.fill();
      g.lineWidth = 1.2;
      g.beginPath();
      g.moveTo(-3, 3.4);
      g.lineTo(-4.6, 5.6);
      g.moveTo(3, 3.4);
      g.lineTo(4.6, 5.6);
      g.stroke();
      break;
    }
    case 'military': {
      // A five-point star on a shield: the army base.
      g.beginPath();
      g.moveTo(-4.6, -5);
      g.lineTo(4.6, -5);
      g.lineTo(4.6, 0.5);
      g.quadraticCurveTo(4.6, 4.2, 0, 6);
      g.quadraticCurveTo(-4.6, 4.2, -4.6, 0.5);
      g.closePath();
      g.fill();
      g.fillStyle = ICON_COLOR.military;
      g.beginPath();
      for (let i = 0; i < 10; i++) {
        const a = -Math.PI / 2 + (i * Math.PI) / 5;
        const rr = i % 2 ? 1.3 : 3.2;
        const px = Math.cos(a) * rr;
        const py = Math.sin(a) * rr + 0.2;
        if (i) g.lineTo(px, py);
        else g.moveTo(px, py);
      }
      g.closePath();
      g.fill();
      break;
    }
  }
  g.restore();
}
