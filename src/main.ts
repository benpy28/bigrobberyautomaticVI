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
import { applyPhonePreset, applyUltraTouch, ULTRA_PHONE_WARNING, detectTouch, loadPreset, nextPreset, PRESET_LABEL, presetQuality, savePreset } from './render/mobilePreset';
import { TouchControls } from './systems/touchUi';
import { DebugScreen } from './render/perfOverlay';
import { prof } from './render/frameProfiler';

const params = new URLSearchParams(location.search);
function showLoading(text: string): void {
  const l = document.getElementById('loading');
  const t = document.getElementById('loading-text');
  if (t) t.textContent = text;
  if (l) l.hidden = false;
}
const seed = Number(params.get('seed') ?? 1337) || 1337;

const canvas = document.getElementById('game') as HTMLCanvasElement;
const ui = document.getElementById('ui')!;
const overlay = document.getElementById('overlay')!;
const playBtn = document.getElementById('play')!;
const statsEl = document.getElementById('stats')!;

const sim = new Simulation(seed);
const touchDevice = detectTouch();
// Crash guard: an Ultra start that never got going (the tab or the GPU died while building or
// compiling) would otherwise crash again on every reload, with no way to reach the menu. Mark the
// attempt; if the mark is still there next time, fall back to High and say why.
const BOOT_KEY = 'bra6-ultra-boot';
let preset = loadPreset(touchDevice);
let ultraFellBack = false;
try {
  if (preset === 'ultra' && !params.has('ultra')) {
    if (localStorage.getItem(BOOT_KEY) === 'pending') {
      localStorage.removeItem(BOOT_KEY);
      preset = touchDevice ? 'phone' : 'high';
      savePreset(preset);
      ultraFellBack = true;
    } else localStorage.setItem(BOOT_KEY, 'pending');
  }
} catch {
  /* storage blocked: no guard */
}
const quality = presetQuality(preset);
const view = new GameRenderer(sim, canvas, quality);
// Matches the renderer's car draw distance: nothing ambient pops in or out in view closer than this.
sim.drawDistance = quality === 'low' ? 180 : quality === 'ultra' ? 700 : 420;
const dynRes = preset === 'phone' ? applyPhonePreset(view) : preset === 'ultra' && touchDevice ? applyUltraTouch(view) : null;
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
  // Touch devices: Ultra only past a warning (tap once to read it, again to switch), and the note stays while it's on.
  const onTouch = touchDevice || touch.enabled;
  const warn = document.createElement('p');
  warn.className = 'gfx-warn';
  warn.textContent = ULTRA_PHONE_WARNING;
  warn.hidden = !(onTouch && preset === 'ultra');
  gfxBtn.parentElement?.after(warn);
  let confirmUltra = false;
  gfxBtn.addEventListener('click', () => {
    const next = nextPreset(preset, onTouch);
    if (onTouch && next === 'ultra' && !confirmUltra) {
      confirmUltra = true;
      warn.hidden = false;
      gfxBtn.textContent = 'Ultra: tap again to switch';
      return;
    }
    savePreset(next);
    showLoading(`Switching to ${PRESET_LABEL[next]} graphics…`);
    save();
    const url = new URL(location.href);
    url.searchParams.delete('low');
    url.searchParams.delete('high');
    url.searchParams.delete('ultra');
    url.searchParams.delete('phone');
    requestAnimationFrame(() => requestAnimationFrame(() => location.replace(url.toString())));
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
// F3 debug screen (any setting; remembered; ?perf opens it): where the frame time goes, sim breakdown,
// renderer stats, a frame-time graph, player/world state and damage numbers. Costs nothing while closed.
const debug = new DebugScreen(ui, view, sim);
window.addEventListener('keydown', (e) => {
  if (e.code !== 'F3' || e.repeat) return;
  e.preventDefault();
  debug.toggle();
});
const stepper = new FixedStepper((dt) => {
  const frame = input.sample(view.yaw, view.pitch, view.aimYaw, view.aimPitch);
  // Render interpolation: the view keeps where things were before this step.
  view.capturePrev();
  debug.steps++;
  try {
    sim.step(frame, dt);
    audio.afterStep();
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

// FPS counter: on by default on Ultra (?fps shows it on any setting). Small, top-centre, updated twice a second.
const fpsEl = quality === 'ultra' || params.has('fps') ? document.createElement('div') : null;
if (fpsEl) {
  fpsEl.id = 'fps';
  ui.appendChild(fpsEl);
}
let fpsAcc = 0;
let fpsFrames = 0;
let fpsWorst = 0;
let loaderHidden = false;
let alpha = 1;
// Ultra compiles every shader first (behind the loading screen), so nothing freezes in play.
const begin = () => startLoop(stepper, (_alpha, frameDt) => {
  debug.begin();
  if (!loaderHidden) {
    loaderHidden = true;
    // Ran for a few seconds: this setting works here.
    setTimeout(() => {
      try {
        localStorage.removeItem(BOOT_KEY);
      } catch {
        /* storage blocked */
      }
    }, 6000);
    if (ultraFellBack) sim.notify('Ultra crashed last time on this device, so the game switched back. You can pick Ultra again under Graphics.');
    // The first frame has been drawn (shaders compiled): drop the loading screen.
    requestAnimationFrame(() => {
      const l = document.getElementById('loading');
      if (l) l.hidden = true;
    });
  }
  if (fpsEl && frameDt > 0 && frameDt < 1) {
    fpsAcc += frameDt;
    fpsFrames++;
    fpsWorst = Math.max(fpsWorst, frameDt);
    if (fpsAcc >= 0.5) {
      const fps = fpsFrames / fpsAcc;
      fpsEl.textContent = `${fps.toFixed(0)} FPS · ${((fpsAcc / fpsFrames) * 1000).toFixed(1)} ms · worst ${(fpsWorst * 1000).toFixed(0)} ms · ${view.renderer.getPixelRatio().toFixed(2)}x`;
      fpsEl.className = fps >= 50 ? 'good' : fps >= 30 ? 'ok' : 'bad';
      fpsAcc = 0;
      fpsFrames = 0;
      fpsWorst = 0;
    }
  }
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
    if (input.consumePressed('KeyR') && sim.playerVehicle) hud.notice(audio.cycleStation(), 'radio');
    input.phoneOpen = phone.open;
    prof.mark('sim');
    alpha = stepper.advance(frameDt);
  }
  const aiming = input.isDown('KeyK') || input.rightDown;
  prof.mark('view');
  view.render(paused || hud.fullMap.open ? 0 : frameDt, aiming, paused || hud.fullMap.open ? 1 : alpha);
  prof.mark('hud');
  hud.update(view.yaw, frameDt);
  touch.update();
  dynRes?.frame(frameDt);
  phone.update(frameDt, view.timeOfDay);
  const cam = view.camera.position;
  audio.setListener(cam.x, cam.y, cam.z, view.yaw, frameDt);
  audio.update(Math.min(0.1, frameDt));
  debug.end(frameDt);
}, reportError);
// Shaders not needed for the first view compile in the background: a small note while they do.
let shaderNote: HTMLDivElement | null = null;
const showShaderNote = (text: string | null) => {
  if (text === null) {
    shaderNote?.remove();
    shaderNote = null;
    return;
  }
  if (!shaderNote) {
    shaderNote = document.createElement('div');
    shaderNote.id = 'shadernote';
    ui.appendChild(shaderNote);
  }
  shaderNote.textContent = text;
};
view.precompile(showLoading, showShaderNote).catch((err) => console.warn(err)).finally(begin);
(window as unknown as { perf?: Record<string, number | string> }).perf = debug.stats;

// If the GPU drops the WebGL context, say so instead of showing a silent black screen.
canvas.addEventListener('webglcontextlost', (e) => {
  e.preventDefault();
  // Ultra lost the GPU: next load starts on a lighter setting.
  if (preset === 'ultra') savePreset(touchDevice ? 'phone' : 'high');
  sim.notify('Graphics driver reset - reload the page if the city does not come back');
});

// Exposed for debugging in the browser console.
(window as unknown as { game: unknown }).game = { sim, view, phone, input };
