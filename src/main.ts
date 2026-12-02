/**
 * Browser entry point: wires the pure Simulation to input, the Three.js
 * renderer, the HUD and audio, using a fixed-timestep loop.
 */
import './style.css';
import { Simulation } from './game/simulation';
import { InputManager } from './core/input';
import { FixedStepper, startLoop, STEP } from './core/loop';
import { GameRenderer } from './render/renderer';
import { Hud } from './systems/hud';
import { AudioFx } from './systems/audio';

const params = new URLSearchParams(location.search);
const seed = Number(params.get('seed') ?? 1337) || 1337;

const canvas = document.getElementById('game') as HTMLCanvasElement;
const ui = document.getElementById('ui')!;
const overlay = document.getElementById('overlay')!;
const playBtn = document.getElementById('play')!;
const statsEl = document.getElementById('stats')!;

const sim = new Simulation(seed);
const view = new GameRenderer(sim, canvas);
const input = new InputManager(canvas);
const hud = new Hud(sim, ui, view);
const audio = new AudioFx(sim);

let paused = true;
let errorShown = false;
const reportError = (err: unknown) => {
  console.error(err);
  if (errorShown) return;
  errorShown = true;
  sim.notify(`Something glitched (${err instanceof Error ? err.message : String(err)}). The game kept running - please report it.`);
};
const stepper = new FixedStepper((dt) => {
  const frame = input.sample(view.yaw, view.pitch, view.aimYaw, view.aimPitch);
  try {
    sim.step(frame, dt);
  } catch (err) {
    reportError(err);
  }
}, STEP);

const showOverlay = (show: boolean) => {
  overlay.style.display = show ? 'flex' : 'none';
  paused = show;
  if (show) {
    const s = sim.stats;
    statsEl.innerHTML =
      sim.time > 1
        ? `Cash $${sim.cash.toLocaleString()} · Robberies ${s.robberies} · Mugged ${s.mugged} · Safes ${s.safes} · Cars jacked ${s.carsJacked} · Kills ${s.kills} · Max ★${s.maxStars} · Flamingos ${s.collectibles}`
        : '';
    playBtn.textContent = sim.time > 1 ? 'RESUME' : 'CLICK TO PLAY';
  }
};

playBtn.addEventListener('click', () => {
  audio.start();
  canvas.requestPointerLock?.();
  showOverlay(false);
});
document.addEventListener('pointerlockchange', () => {
  if (document.pointerLockElement !== canvas) showOverlay(true);
});

// ?autoplay skips the menu (screenshots / quick testing); ?time=0.5 sets the time of day.
if (params.has('autoplay')) showOverlay(false);
if (params.has('time')) view.timeOfDay = Number(params.get('time')) % 1;

startLoop(stepper, (_alpha, frameDt) => {
  const m = input.consumeMouse();
  if (!paused) {
    view.look(m.dx, m.dy);
    if (input.consumePressed('KeyM')) audio.toggleMute();
    stepper.advance(frameDt);
  }
  const aiming = input.isDown('KeyK') || input.rightDown;
  view.render(paused ? 0 : frameDt, aiming);
  hud.update(view.yaw, frameDt);
  audio.update();
}, reportError);

// If the GPU drops the WebGL context, say so instead of showing a silent black screen.
canvas.addEventListener('webglcontextlost', (e) => {
  e.preventDefault();
  sim.notify('Graphics driver reset - reload the page if the city does not come back');
});

// Exposed for debugging in the browser console.
(window as unknown as { game: unknown }).game = { sim, view };
