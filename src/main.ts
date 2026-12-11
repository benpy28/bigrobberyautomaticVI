/**
 * Browser entry point: wires the pure Simulation to input, the Three.js
 * renderer, the HUD and audio, using a fixed-timestep loop.
 */
import { activeKeys, KEYS_KEY, sanitizeBindings, type Bindings } from './core/keymap';
import './style.css';
import { Simulation } from './game/simulation';
import { InputManager } from './core/input';
import { FixedStepper, startLoop, STEP } from './core/loop';
import { GameRenderer } from './render/renderer';
import { Hud } from './systems/hud';
import { AudioFx } from './systems/audio';
import { Phone } from './systems/phone';
import { GuideHints } from './systems/guideHints';
import { InventoryScreen } from './systems/inventoryUi';
import type { SaveData } from './game/simulation';
// Mobile: phone graphics preset + touch controls (feed the same InputFrame as keys and mouse).
import { applyPhonePreset, applyUltraTouch, ultraBootGuard, ULTRA_BOOT_OK_AFTER, ULTRA_CRASH_NOTICE, ULTRA_PHONE_WARNING, detectTouch, loadPreset, PRESET_LABEL, presetQuality, savePreset } from './render/mobilePreset';
import type { Preset } from './render/mobilePreset';
import { TouchControls } from './systems/touchUi';
import { DebugScreen } from './render/perfOverlay';
import { prof } from './render/frameProfiler';
import { shaderWatch } from './render/shaderWatch';
import { ultraBudget } from './render/budget';
import { crumb, PASS_LABEL, startBootTrail } from './render/bootTrail';
import { gpuTally } from './render/gpuTally';
import { parseSettings, sanitizeSettings, serializeSettings, SETTINGS_KEY } from './systems/settings';
import type { Settings } from './systems/settings';
import { SettingsMenu } from './systems/settingsMenu';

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
// Player settings (systems/settings.ts): view, feel and sound only, never the simulation.
let settings: Settings = (() => {
  try {
    return parseSettings(localStorage.getItem(SETTINGS_KEY));
  } catch {
    return parseSettings(null);
  }
})();
// Crash guard (mobilePreset.ts `ultraBootGuard`): an Ultra start that never got going (iOS killed the
// tab for memory, or the GPU died, while building, compiling or in the first seconds of play) would
// otherwise crash again on every reload, with no way to reach the menu. The mark is set here, before
// the renderer builds anything, and cleared only after ULTRA_BOOT_OK_AFTER s of play (or a normal page
// close); if it is still there next time, start on Phone (touch) / High and say why.
const BOOT_KEY = 'bra6-ultra-boot';
let preset = loadPreset(touchDevice);
let ultraFellBack = false;
try {
  const boot = ultraBootGuard(preset, localStorage.getItem(BOOT_KEY) === 'pending', params.has('ultra'), touchDevice);
  if (boot.mark === 'set') localStorage.setItem(BOOT_KEY, 'pending');
  if (boot.mark === 'clear') localStorage.removeItem(BOOT_KEY);
  if (boot.fellBack) {
    preset = boot.preset;
    savePreset(preset);
    ultraFellBack = true;
  }
} catch {
  /* storage blocked: no guard */
}
// Boot breadcrumbs (render/bootTrail.ts): every startup step is written to localStorage before it runs,
// so after a kill the next start can say where it stopped. If the guard just fired, keep that trail,
// switch off the post pass it died in (if it can go) and say so on the start screen.
const trail = startBootTrail(preset);
trail.gauge = () => {
  const mem = (performance as unknown as { memory?: { usedJSHeapSize: number } }).memory;
  return { heap: mem ? mem.usedJSHeapSize / 1048576 : undefined, gpu: gpuTally.active ? gpuTally.mb : undefined };
};
const crashLine = ultraFellBack ? trail.noteCrash().line : '';
crumb('start', { detail: `${preset}${touchDevice ? ' touch' : ''} ${innerWidth}x${innerHeight}@${devicePixelRatio}` });
const quality = presetQuality(preset);
// Ultra on a phone / tablet gets the phone memory budget (render/budget.ts): same look, models streamed.
const view = new GameRenderer(sim, canvas, quality, ultraBudget(touchDevice), { antialias: settings.antialias, shadows: settings.shadows });
const dynRes = preset === 'phone' ? applyPhonePreset(view) : preset === 'ultra' && touchDevice ? applyUltraTouch(view) : null;
view.dynamicRes = !!dynRes;
view.applySettings(settings);
// Matches the renderer's car draw distance (view distance setting included): nothing ambient pops in
// or out in view closer than this.
sim.drawDistance = view.drawDistance;
const input = new InputManager(canvas);
const hud = new Hud(sim, ui, view);
const audio = new AudioFx(sim);
const phone = new Phone(sim, ui, (a) => input.queueAction(a));
// Inventory (I / Tab, the phone's Bag app, the bag button on touch): the game waits while it's open and the
// mouse is free to click and drag.
const inventory = new InventoryScreen(sim, ui);
const toggleInventory = () => {
  inventory.toggle();
  input.clearPressed();
  if (inventory.open) {
    if (phone.open) phone.toggle();
    if (document.pointerLockElement) document.exitPointerLock?.();
  } else if (!touch.enabled && !paused) canvas.requestPointerLock?.();
};
inventory.onClose = toggleInventory;
// Full map (M): the game waits; the mouse is let go so you can drag the map and click symbols / the legend.
const toggleMap = () => {
  hud.fullMap.toggle();
  if (hud.fullMap.open) {
    if (document.pointerLockElement) document.exitPointerLock?.();
  } else if (!touch.enabled && !paused) canvas.requestPointerLock?.();
};
phone.onInventory = toggleInventory;
const touch = new TouchControls({
  sim, input,
  mapEl: () => hud.fullMap.el,
  mapOpen: () => hud.fullMap.open,
  pause: () => showOverlay(true),
  unlockAudio: () => audio.start(),
});
if (touch.enabled) hud.fullMap.hint = 'Drag: move · Pinch: zoom · Tap: waypoint · ✕: close';
if (touch.enabled) inventory.hint = 'Tap: select · drag onto a key, into the backpack or the stash · ✕: close';
// First-time place hints ("A bait & tackle shop... Guide on your phone"): Settings > HUD switches them off.
const hints = new GuideHints((() => {
  try {
    return window.localStorage;
  } catch {
    return null;
  }
})());
// The settings that aren't the renderer's.
const applySettings = (s: Settings) => {
  view.applySettings(s);
  sim.drawDistance = view.drawDistance;
  audio.setVolumes(s);
  hud.subtitles = s.subtitles;
  hints.enabled = s.hints;
  document.body.style.setProperty('--mm', String(s.minimap));
  touch.setStickScale(s.touchStick);
  if (fpsEl) fpsEl.hidden = !(s.fpsCounter || params.has('fps'));
};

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
  // No saving while wanted (or dead, or holding hot money): the last clean save stands.
  if (!sim.canSave()) return;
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
// The settings menu (start / pause screen, the phone's Settings app). The graphics preset needs a
// reload (antialiasing is fixed when the renderer is made); its crash notices stay on the start panel.
const mainPanel = overlay.querySelector('.panel') as HTMLElement;
const settingsBtn = document.getElementById('settings-btn');
const onTouch = touchDevice || touch.enabled;
const warn = document.createElement('p');
warn.className = 'gfx-warn';
warn.textContent = ULTRA_PHONE_WARNING;
if (ultraFellBack) {
  // Said on the start screen too: the in-game notice can come and go behind the menu.
  warn.textContent = ULTRA_CRASH_NOTICE;
  warn.hidden = false;
}
// Ultra running without a pass the kill switch took out on this device: say which (one line).
if (!ultraFellBack && preset === 'ultra' && trail.skips.length) {
  warn.textContent = `${onTouch ? ULTRA_PHONE_WARNING + ' ' : ''}Left out on this device after a crash: ${trail.skips.map((p) => PASS_LABEL[p]).join(', ')}.`;
}
warn.hidden = !(ultraFellBack || (onTouch && preset === 'ultra') || (preset === 'ultra' && trail.skips.length > 0));
settingsBtn?.parentElement?.after(warn);
if (crashLine) {
  // Where the crashed start stopped (the full trail: game.bootTrail.text(), F3).
  const line = document.createElement('p');
  line.className = 'gfx-warn boot-line';
  line.textContent = crashLine;
  warn.after(line);
}
const reloadClean = () => {
  save();
  const url = new URL(location.href);
  for (const k of ['low', 'high', 'ultra', 'phone']) url.searchParams.delete(k);
  requestAnimationFrame(() => requestAnimationFrame(() => location.replace(url.toString())));
};
// Rebound keys (Settings > Keys): the InputManager turns a rebound key into the one the game reads,
// the HUD's prompts show the key you press now.
function setBindings(b: Bindings, store: boolean): void {
  activeKeys.b = sanitizeBindings(b);
  input.setBindings(activeKeys.b);
  if (!store) return;
  try {
    localStorage.setItem(KEYS_KEY, JSON.stringify(activeKeys.b));
  } catch {
    /* storage blocked: this session only */
  }
}
try {
  setBindings(JSON.parse(localStorage.getItem(KEYS_KEY) ?? '{}'), false);
} catch {
  /* bad or blocked storage: defaults */
}
function settingsMenuSet(s: Settings): void {
  settings = sanitizeSettings(s);
  applySettings(settings);
  try {
    localStorage.setItem(SETTINGS_KEY, serializeSettings(settings));
  } catch {
    /* storage blocked: this session only */
  }
}
let confirmUltra = false;
const presetIds: Preset[] = onTouch ? ['phone', 'low', 'high', 'ultra'] : ['low', 'high', 'ultra'];
const settingsMenu = new SettingsMenu(overlay, {
  ctx: { ultra: quality === 'ultra', low: quality === 'low', touch: onTouch },
  get: () => settings,
  set: (s) => settingsMenuSet(s),
  presets: presetIds.map((id) => ({ id, label: PRESET_LABEL[id] })),
  preset,
  autoScale: !!dynRes,
  choosePreset: (id) => {
    const next = id as Preset;
    // Touch devices: Ultra only past a warning (tap once to read it, again to switch).
    if (onTouch && next === 'ultra' && !confirmUltra) {
      confirmUltra = true;
      return `${ULTRA_PHONE_WARNING} Tap Ultra again to switch.`;
    }
    savePreset(next);
    showLoading(`Switching to ${PRESET_LABEL[next]} graphics…`);
    reloadClean();
    return undefined;
  },
  reload: () => {
    showLoading('Applying settings…');
    reloadClean();
  },
  keys: { get: () => activeKeys.b, set: (b) => setBindings(b, true) },
});
settingsMenu.onClose = () => {
  mainPanel.hidden = false;
};
const openSettings = () => {
  mainPanel.hidden = true;
  settingsMenu.show();
};
settingsBtn?.addEventListener('click', openSettings);
phone.onSettings = () => {
  showOverlay(true);
  if (document.pointerLockElement) document.exitPointerLock();
  openSettings();
};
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
  const cr = view.camRay;
  if (Number.isFinite(cr[0])) {
    frame.camX = cr[0];
    frame.camY = cr[1];
    frame.camZ = cr[2];
    frame.lookX = cr[3];
    frame.lookY = cr[4];
    frame.lookZ = cr[5];
  }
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
  // (the inventory lets the mouse go on purpose)
  if (document.pointerLockElement !== canvas && !inventory.open && !hud.fullMap.open) showOverlay(true);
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
// (Settings: FPS counter; ?fps shows it too.)
const fpsEl = document.createElement('div');
fpsEl.id = 'fps';
ui.appendChild(fpsEl);
applySettings(settings);
let fpsAcc = 0;
let fpsFrames = 0;
let fpsWorst = 0;
let loaderHidden = false;
let alpha = 1;
// Crash guard: the Ultra boot mark is cleared only once the game has really been played for a while
// (an out-of-memory kill on a phone can come during loading or in the first seconds of play).
let playedFor = 0;
let bootCleared = false;
// No pagehide clear: iOS can fire pagehide as it sends an out-of-memory web app to the background
// just before killing it, which wiped the mark and the next start crashed again with no notice.
// A page closed normally during loading falls back once too; that's the safe side.
// Every shader is compiled first (behind the loading screen), so nothing freezes in play.
// Breadcrumbs through the first seconds on screen (menu or play), then "running" once the guard clears.
let shownFor = 0;
let shownMark = 0;
const SHOWN_MARKS = [1, 5, 15];
// Over the canvas, under the HUD (the death screen's big text stays on top of the black).
const coverEl = document.createElement('div');
coverEl.style.cssText = 'position:fixed;inset:0;background:#000;pointer-events:none;opacity:0';
coverEl.hidden = true;
canvas.after(coverEl);
let coverShown = 0;
const begin = () => startLoop(stepper, (_alpha, frameDt) => {
  debug.begin();
  if (shownMark < SHOWN_MARKS.length && frameDt > 0 && frameDt < 1 && (shownFor += frameDt) >= SHOWN_MARKS[shownMark]) {
    crumb('play', { detail: `${SHOWN_MARKS[shownMark++]} s on screen${paused ? ' (menu)' : ''}` });
  }
  if (!loaderHidden) {
    loaderHidden = true;
    crumb('play', { detail: 'first frame' });
    if (ultraFellBack) sim.notify(ULTRA_CRASH_NOTICE);
    // The first frame has been drawn (shaders compiled, the scene settled behind the loading screen:
    // GameRenderer.precompile): fade the loading screen out (~0.3 s) rather than cut.
    requestAnimationFrame(() => {
      const l = document.getElementById('loading');
      if (!l) return;
      l.classList.add('fade');
      setTimeout(() => {
        l.hidden = true;
        l.classList.remove('fade');
      }, 320);
    });
  }
  if (!bootCleared && !paused && frameDt > 0 && frameDt < 1 && (playedFor += frameDt) >= ULTRA_BOOT_OK_AFTER) {
    // Played for a while: this setting works here.
    bootCleared = true;
    crumb('ok', { detail: `${ULTRA_BOOT_OK_AFTER} s played` });
    gpuTally.stop();
    try {
      localStorage.removeItem(BOOT_KEY);
    } catch {
      /* storage blocked */
    }
  }
  if (!fpsEl.hidden && frameDt > 0 && frameDt < 1) {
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
  if (!paused && !inventory.open && input.consumePressed('KeyM')) toggleMap();
  const invKey = input.consumePressed('KeyI') || input.consumePressed('Tab');
  if (inventory.open && (paused || invKey || input.consumePressed('Escape'))) toggleInventory();
  else if (!paused && !hud.fullMap.open && invKey) toggleInventory();
  if (hud.fullMap.open && (paused || input.consumePressed('Escape'))) toggleMap();
  if (hud.fullMap.open) {
    hud.fullMap.control(m.dx, m.dy, m.wheel);
    if (input.consumeMousePress()) hud.fullMap.clickCentre();
    input.consumePressed('KeyP');
  } else if (inventory.open) {
    inventory.update();
    input.consumePressed('KeyP');
  } else if (!paused) {
    view.look(m.dx, m.dy);
    if (input.consumePressed('KeyN')) settingsMenuSet({ ...settings, muted: !settings.muted });
    if (input.consumePressed('KeyP')) phone.toggle();
    if (sim.playerVehicle && input.consumePressed('KeyR')) hud.notice(audio.cycleStation(), 'radio');
    input.phoneOpen = phone.open;
    const hintLine = hints.update(sim, performance.now() / 1000, touch.enabled);
    if (hintLine) hud.hint(hintLine);
    prof.mark('sim');
    alpha = stepper.advance(frameDt);
  }
  const aiming = input.isDown('KeyK') || input.rightDown;
  prof.mark('view');
  const frozen = paused || hud.fullMap.open || inventory.open;
  view.render(frozen ? 0 : frameDt, aiming, frozen ? 1 : alpha);
  // Respawn cut: black over the jump while the new surroundings are built (renderer's respawnCover.ts).
  const cov = view.cover;
  if (cov !== coverShown) {
    coverShown = cov;
    coverEl.style.opacity = cov.toFixed(3);
    coverEl.hidden = cov <= 0;
  }
  prof.mark('hud');
  hud.update(view.yaw, frameDt);
  touch.update();
  dynRes?.frame(frameDt);
  phone.update(frameDt, view.timeOfDay);
  const cam = view.camera.position;
  audio.setListener(cam.x, cam.y, cam.z, view.yaw, frameDt);
  audio.update(Math.min(0.1, frameDt));
  debug.end(frameDt);
}, reportError, () => (settings.fpsCap > 0 ? 1 / settings.fpsCap : 0));
// Every shader is compiled behind the loading screen (see GameRenderer.precompile), then play starts.
view.precompile(showLoading).catch((err) => console.warn(err)).finally(() => {
  // (the phone post chain is built pass by pass while loading: switch the chosen effects again now)
  applySettings(settings);
  begin();
});
(window as unknown as { perf?: Record<string, number | string> }).perf = debug.stats;

// If the GPU drops the WebGL context, say so instead of showing a silent black screen.
canvas.addEventListener('webglcontextlost', (e) => {
  e.preventDefault();
  crumb(trail.last?.stage ?? 'play', { detail: 'WebGL context lost' });
  // Ultra lost the GPU: next load starts on a lighter setting.
  if (preset === 'ultra') savePreset(touchDevice ? 'phone' : 'high');
  sim.notify('Graphics driver reset - reload the page if the city does not come back');
});

// Exposed for debugging in the browser console.
(window as unknown as { game: unknown }).game = {
  sim, view, phone, input, shaderWatch, bootTrail: trail, gpuTally, prof,
  // settings: `game.settings()` reads them, `game.setSettings({ blood: 'off' })` changes (and saves) some
  settings: () => settings,
  setSettings: (patch: Partial<Settings>) => settingsMenuSet({ ...settings, ...patch }),
};
