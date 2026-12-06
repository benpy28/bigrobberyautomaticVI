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
import { Phone } from './systems/phone';
import type { SaveData } from './game/simulation';
// Mobile: phone graphics preset + touch controls (feed the same InputFrame as keys and mouse).
import { applyPhonePreset, detectTouch, loadPreset, nextPreset, PRESET_LABEL, presetQuality, savePreset } from './render/mobilePreset';
import { TouchControls } from './systems/touchUi';

const params = new URLSearchParams(location.search);
const seed = Number(params.get('seed') ?? 1337) || 1337;

const canvas = document.getElementById('game') as HTMLCanvasElement;
const ui = document.getElementById('ui')!;
const overlay = document.getElementById('overlay')!;
const playBtn = document.getElementById('play')!;
const statsEl = document.getElementById('stats')!;

const sim = new Simulation(seed);
const touchDevice = detectTouch();
const preset = loadPreset(touchDevice);
const quality = presetQuality(preset);
const view = new GameRenderer(sim, canvas, quality);
const dynRes = preset === 'phone' ? applyPhonePreset(view) : null;
const input = new InputManager(canvas);
const hud = new Hud(sim, ui, view);
const audio = new AudioFx(sim);
const phone = new Phone(sim, ui, (a) => input.queueAction(a));
const touch = new TouchControls({
  sim, input,
  mapEl: () => hud.fullMap.el,
  mapOpen: () => hud.fullMap.open,
  pause: () => showOverlay(true),
  unlockAudio: () => audio.start(),
});
if (touch.enabled) hud.fullMap.hint = 'Drag: move · Pinch: zoom · ✕: close';

// ---- Saves: autosaved in this browser; only "New save" wipes the record.
const SAVE_KEY = 'bra6-save-v1';
const storage = (() => {
  try {
    return window.localStorage;
  } catch {
    return null;
  }
})();
try {
  const raw = storage?.getItem(SAVE_KEY);
  if (raw) sim.importSave(JSON.parse(raw) as SaveData);
} catch {
  /* corrupt or blocked storage: start fresh */
}
const save = () => {
  try {
    storage?.setItem(SAVE_KEY, JSON.stringify(sim.exportSave()));
  } catch {
    /* storage unavailable */
  }
};
setInterval(save, 20000);
window.addEventListener('pagehide', save);
// Graphics detail (needs a reload: antialiasing is fixed when the renderer is made).
// Ultra only: C toggles cinematic mode (letterbox, HUD hidden, longer lens, shallow focus). View-only.
if (quality === 'ultra') {
  window.addEventListener('keydown', (e) => {
    if (e.code !== 'KeyC' || e.repeat || (e.target as HTMLElement | null)?.tagName === 'INPUT') return;
    view.cinematic = !view.cinematic;
    const ui = document.getElementById('ui');
    if (ui) ui.style.visibility = view.cinematic ? 'hidden' : '';
  });
}
const gfxBtn = document.getElementById('gfx');
if (gfxBtn) {
  gfxBtn.textContent = `Graphics: ${PRESET_LABEL[preset]}`;
  gfxBtn.addEventListener('click', () => {
    savePreset(nextPreset(preset, touchDevice || touch.enabled));
    save();
    const url = new URL(location.href);
    url.searchParams.delete('low');
    url.searchParams.delete('high');
    url.searchParams.delete('ultra');
    url.searchParams.delete('phone');
    location.replace(url.toString());
  });
}
const newSaveBtn = document.getElementById('newsave');
let confirmNew = false;
newSaveBtn?.addEventListener('click', () => {
  if (!confirmNew) {
    confirmNew = true;
    newSaveBtn.textContent = 'Click again to wipe everything';
    return;
  }
  try {
    storage?.removeItem(SAVE_KEY);
  } catch {
    /* ignore */
  }
  location.reload();
});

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
        ? `Cash $${sim.cash.toLocaleString()} · Robberies ${s.robberies} · Mugged ${s.mugged} · Safes ${s.safes} · Cars jacked ${s.carsJacked} · Kills ${s.kills} · Max ★${s.maxStars}`
        : '';
    playBtn.textContent = sim.time > 1 ? 'RESUME' : touch.enabled ? 'TAP TO PLAY' : 'CLICK TO PLAY';
    save();
  }
};

playBtn.addEventListener('click', () => {
  audio.start();
  if (!touch.enabled) canvas.requestPointerLock?.(); // touch screens have no pointer lock: the pause button stops play
  showOverlay(false);
});
document.addEventListener('pointerlockchange', () => {
  if (document.pointerLockElement !== canvas) showOverlay(true);
});

// ?autoplay skips the menu (screenshots / quick testing); ?time=0.5 sets the time of day.
if (params.has('autoplay')) showOverlay(false);
if (params.has('time')) sim.clock = Number(params.get('time')) % 1;
const wq = params.get('weather');
if (wq === 'rain' || wq === 'fog' || wq === 'clear') {
  sim.weather.kind = wq;
  sim.weather.intensity = wq === 'clear' ? 0 : 1;
  sim.weather.wetness = wq === 'rain' ? 1 : 0;
  sim.weather.timer = 600;
}
sim.bus.on('slept', () => save());
sim.bus.on('arcade', () => phone.openApp('rail'));

startLoop(stepper, (_alpha, frameDt) => {
  const m = input.consumeMouse();
  // Full map (M): the game waits while you read it; the mouse moves the map instead of the camera.
  if (!paused && input.consumePressed('KeyM')) hud.fullMap.toggle();
  if (hud.fullMap.open && (paused || input.consumePressed('Escape'))) hud.fullMap.toggle();
  if (hud.fullMap.open) {
    hud.fullMap.control(m.dx, m.dy, m.wheel);
    input.consumePressed('KeyP');
  } else if (!paused) {
    view.look(m.dx, m.dy);
    if (input.consumePressed('KeyN')) audio.toggleMute();
    if (input.consumePressed('KeyP')) phone.toggle();
    if (input.consumePressed('KeyR') && sim.playerVehicle) sim.bus.emit('notify', { text: `📻 ${audio.cycleStation()}` });
    input.phoneOpen = phone.open;
    stepper.advance(frameDt);
  }
  const aiming = input.isDown('KeyK') || input.rightDown;
  view.render(paused || hud.fullMap.open ? 0 : frameDt, aiming);
  hud.update(view.yaw, frameDt);
  touch.update();
  dynRes?.frame(frameDt);
  phone.update(frameDt, view.timeOfDay);
  audio.update();
}, reportError);

// If the GPU drops the WebGL context, say so instead of showing a silent black screen.
canvas.addEventListener('webglcontextlost', (e) => {
  e.preventDefault();
  sim.notify('Graphics driver reset - reload the page if the city does not come back');
});

// Exposed for debugging in the browser console.
(window as unknown as { game: unknown }).game = { sim, view, phone };
