/**
 * Browser entry point: wires the pure Simulation to input, the Three.js
 * renderer, the HUD and audio, using a fixed-timestep loop.
 */
// First: patches three's light loops before any module copies the chunks (render/lightLoops.ts).
import './render/lightLoops';
import { activeKeys, KEYS_KEY, sanitizeBindings, type Bindings } from './core/keymap';
// Design tokens and the shared screen look first (src/ui/), then the game's own styles on top of them.
import './ui/tokens.css';
import './ui/screen.css';
import './ui/menus.css';
import './style.css';
import { Simulation } from './game/simulation';
import { InputManager } from './core/input';
import { FixedStepper, startLoop, STEP } from './core/loop';
import { GameRenderer } from './render/renderer';
import { Hud } from './systems/hud';
import { AudioFx } from './systems/audio';
import { Voices } from './systems/voices';
import { Phone } from './systems/phone/phone';
import './systems/phone/phone.css';
import { GuideHints } from './systems/guideHints';
import { InventoryScreen } from './systems/inventoryUi';
import { ShopScreen } from './ui/shopScreen';
import type { SaveData } from './game/simulation';
// Mobile: phone graphics preset + touch controls (feed the same InputFrame as keys and mouse).
import { applyPhonePreset, applyUltraTouch, bootGuard, BOOT_KEY, BOOT_OK_AFTER, crashNotice, fallbackNotice, ULTRA_PHONE_WARNING, detectTouch, loadPreset, loadSafe, PRESET_LABEL, presetQuality, savePreset, saveSafe } from './render/mobilePreset';
import type { Preset } from './render/mobilePreset';
import { TouchControls } from './systems/touchUi';
import { DebugScreen } from './render/perfOverlay';
import { prof } from './render/frameProfiler';
import { shaderWatch } from './render/shaderWatch';
import { presetLook } from './render/presetLook';
import { crumb, PASS_LABEL, startBootTrail, stoppedAt } from './render/bootTrail';
import { gpuTally } from './render/gpuTally';
import { parseSettings, sanitizeSettings, serializeSettings, SETTINGS_KEY } from './systems/settings';
import type { Settings } from './systems/settings';
import { SettingsMenu } from './systems/settingsMenu';
import { Screen } from './ui/screen';
import { ScreenHost } from './ui/screenHost';
import { SCREEN_SPECS, screenFrame } from './ui/screenStack';
import { PauseMenu, type PauseAction } from './ui/pauseMenu';
import { HelpScreen } from './ui/helpScreen';
import { THREAT_TIERS, threatLevel } from './systems/record';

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
// The menus' screens (pause, settings, controls, the city map) sit in their own layer over the title screen.
const menus = document.createElement('div');
menus.id = 'menus';
document.body.appendChild(menus);

const touchDevice = detectTouch();
// Player settings (systems/settings.ts): view, feel and sound only, never the simulation.
let settings: Settings = (() => {
  try {
    return parseSettings(localStorage.getItem(SETTINGS_KEY));
  } catch {
    return parseSettings(null);
  }
})();
// Crash guard (mobilePreset.ts `bootGuard`; every preset on a phone / tablet, Ultra on a desktop): a start
// that never got going (iOS killed the tab for memory, or the GPU died, while building the city, compiling
// or in the first seconds of play) would otherwise crash again on every reload, with no way to reach the menu and no word on why. The mark
// is set here, before anything is built (the simulation's city included), and cleared only after
// BOOT_OK_AFTER s of play; if it is still there next time, this start goes one step lighter (Ultra ->
// Phone / High, High -> Phone, Low / Phone -> Phone in safe mode) and the start screen says where it stopped.
// No pagehide clear: iOS can fire pagehide as it sends an out-of-memory web app to the background just
// before killing it. A page closed normally while loading falls back once too; that's the safe side.
let preset = loadPreset(touchDevice);
const presetFromUrl = ['low', 'high', 'ultra', 'phone'].some((k) => params.has(k));
const crashedPreset = preset;
let guard = bootGuard(preset, false, loadSafe(), presetFromUrl, touchDevice);
try {
  guard = bootGuard(preset, localStorage.getItem(BOOT_KEY) === 'pending', loadSafe(), presetFromUrl, touchDevice);
  if (guard.mark === 'set') localStorage.setItem(BOOT_KEY, 'pending');
  if (guard.mark === 'clear') localStorage.removeItem(BOOT_KEY);
  if (guard.fellBack) {
    preset = guard.preset;
    savePreset(preset);
    saveSafe(guard.safe);
  }
} catch {
  /* storage blocked: no guard */
}
const safeMode = guard.safe && (preset === 'phone' || preset === 'low');
// Boot breadcrumbs (render/bootTrail.ts): every startup step is written to localStorage before it runs,
// so after a kill the next start can say where it stopped. If the last start crashed, keep that trail,
// switch off the Ultra post pass it died in (if it can go) and say so on the start screen.
const trail = startBootTrail(preset);
trail.gauge = () => {
  const mem = (performance as unknown as { memory?: { usedJSHeapSize: number } }).memory;
  return { heap: mem ? mem.usedJSHeapSize / 1048576 : undefined, gpu: gpuTally.active ? gpuTally.mb : undefined };
};
const crashLine = guard.crashed ? crashNotice(guard, crashedPreset, stoppedAt(trail.noteCrash().last)) : '';
crumb('start', { detail: `${preset}${safeMode ? ' safe' : ''}${touchDevice ? ' touch' : ''} ${innerWidth}x${innerHeight}@${devicePixelRatio}` });
// The simulation builds the whole city (props, rooms' dressing, parking, graphs): the first big step.
crumb('sim', { detail: `seed ${seed}` });
const sim = new Simulation(seed);
const quality = presetQuality(preset);
// Ultra on a phone / tablet gets the phone memory budget (render/budget.ts): same look, models streamed.
// Desktop High gets Ultra's models and materials on its own budget (render/presetLook.ts).
const view = new GameRenderer(sim, canvas, quality, presetLook(quality, touchDevice).budget, { antialias: settings.antialias, shadows: settings.shadows, safe: safeMode });
const dynRes = preset === 'phone' ? applyPhonePreset(view, safeMode) : preset === 'ultra' && touchDevice ? applyUltraTouch(view) : null;
view.dynamicRes = !!dynRes;
view.applySettings(settings);
// Matches the renderer's car draw distance (view distance setting included): nothing ambient pops in
// or out in view closer than this.
sim.drawDistance = view.drawDistance;
const input = new InputManager(canvas);
const hud = new Hud(sim, ui, view);
const audio = new AudioFx(sim);
// People's lines read aloud (speechSynthesis; silent where the browser has none).
const voices = new Voices();
const phone = new Phone(sim, ui, (a) => input.queueAction(a));
// Inventory (I / Tab, the bag button on touch, T at the gun locker) and shops (T at a
// clerk): screens on the stack (they pause and free the mouse). The phone (live) goes first.
const inventory = new InventoryScreen(sim, menus);
const shop = new ShopScreen(menus, sim);
const openInventory = () => {
  screens.close('phone');
  screens.open('inventory');
};
shop.onInventory = () => screens.open('inventory');
/** The title screen or the pause menu is up (the game waits under them and under what opened from them). */
const menuUp = () => screens.stack.isOpen('title') || screens.stack.isOpen('pause');
/**
 * Take the mouse back (a request outside a click / key press is refused: then a click on the game does it).
 * Never inside an Esc press: the browser takes that lock straight back, which read as "pause" (Esc closing the
 * pause menu or the inventory reopened the pause menu).
 */
function lockPointer(): void {
  if (screens.handlingKey === 'Escape') return;
  const p = canvas.requestPointerLock?.() as unknown;
  if (p instanceof Promise) p.catch(() => {});
}
const touch = new TouchControls({
  sim, input,
  mapEl: () => hud.fullMap.el,
  mapOpen: () => hud.fullMap.open,
  pause: () => openPause(),
  unlockAudio: () => audio.start(),
});
// Screens (src/ui/): one stack with one set of rules (Esc closes the top one, each one's key toggles it,
// pausing and input capture per screen: ui/screenStack.ts SCREEN_SPECS). The city map (M) is a full screen
// on the shared frame: the game waits and the mouse is let go to drag the map and click symbols / the
// legend. The phone (P) is a LIVE screen: the game runs on, it takes only its own keys.
const fullMap = hud.fullMap;
fullMap.legend = !touch.enabled;
const toggleLegend = () => {
  fullMap.legend = !fullMap.legend;
  mapScreen.renderHints();
};
const mapScreen = new Screen(menus, {
  id: 'map',
  title: 'City map',
  layout: 'full',
  hints: () => [
    { keys: ['Drag'], label: 'Move', touch: 'Drag: move' },
    { keys: ['Wheel'], label: 'Zoom', touch: 'Pinch: zoom' },
    { keys: ['Click'], label: 'Waypoint', touch: 'Tap: waypoint' },
    { keys: ['KeyL'], label: fullMap.legend ? 'Hide legend' : 'Legend', run: toggleLegend, icon: 'legend' },
    { keys: ['KeyC'], label: 'Centre on me', run: () => fullMap.centre(), icon: 'locate' },
    { keys: ['map', 'Escape'], label: 'Close', run: () => screens.close('map'), touch: false },
  ],
});
mapScreen.body.appendChild(fullMap.el);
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
  voices.setVolumes(s);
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
// Set by New save: the page is about to reload, nothing may write the old game back (pagehide saves).
let wiped = false;
const save = () => {
  // No saving while wanted (or dead, or holding hot money): the last clean save stands.
  if (wiped || !sim.canSave()) return;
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
// The settings menu (title screen, pause menu, the gear on the phone). The graphics preset needs a
// reload (antialiasing is fixed when the renderer is made); its crash notices stay on the title screen.
const settingsBtn = document.getElementById('settings-btn');
const onTouch = touchDevice || touch.enabled;
const warn = document.createElement('p');
warn.className = 'gfx-warn';
warn.textContent = ULTRA_PHONE_WARNING;
// Ultra running without a pass the kill switch took out on this device: say which (one line).
if (preset === 'ultra' && trail.skips.length) {
  warn.textContent = `${onTouch ? ULTRA_PHONE_WARNING + ' ' : ''}Left out on this device after a crash: ${trail.skips.map((p) => PASS_LABEL[p]).join(', ')}.`;
}
warn.hidden = !((onTouch && preset === 'ultra') || (preset === 'ultra' && trail.skips.length > 0));
settingsBtn?.parentElement?.after(warn);
if (crashLine) {
  // The last start crashed: what this one does about it and where that one stopped, in one line (the
  // full trail: game.bootTrail.text(), F3). Said on the start screen: the in-game notice can come and go
  // behind the menu.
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
const settingsMenu = new SettingsMenu(menus, {
  ctx: { ultra: quality === 'ultra', low: quality === 'low', touch: onTouch },
  get: () => settings,
  set: (s) => settingsMenuSet(s),
  // Safe mode (after a crashed start) shows as its own choice; picking any preset (the same one too) leaves it.
  presets: [...(safeMode ? [{ id: 'safe', label: `${PRESET_LABEL[preset]} (safe)` }] : []), ...presetIds.map((id) => ({ id, label: PRESET_LABEL[id] }))],
  preset: safeMode ? 'safe' : preset,
  autoScale: !!dynRes,
  choosePreset: (id) => {
    const next = id as Preset;
    // Touch devices: Ultra only past a warning (tap once to read it, again to switch).
    if (onTouch && next === 'ultra' && !confirmUltra) {
      confirmUltra = true;
      return `${ULTRA_PHONE_WARNING} Tap Ultra again to switch.`;
    }
    savePreset(next);
    saveSafe(false);
    showLoading(`Switching to ${PRESET_LABEL[next]} graphics…`);
    reloadClean();
    return undefined;
  },
  reload: () => {
    showLoading('Applying settings…');
    reloadClean();
  },
  keys: { get: () => activeKeys.b, set: (b) => setBindings(b, true) },
  // Settings > Game > New save (behind its confirm): no more saving from this page, wipe, start over.
  newSave: () => {
    wiped = true;
    try {
      storage?.removeItem(SAVE_KEY);
    } catch {
      /* ignore */
    }
    location.reload();
  },
});
// Pause menu (Esc, the pause button on touch) and the Controls sheet (built from the live key bindings).
const pauseMenu = new PauseMenu(
  menus,
  () => ({
    cash: sim.cash,
    stars: sim.wanted.stars,
    record: THREAT_TIERS[threatLevel(sim.record)].name,
    clock: view.timeOfDay,
    district: sim.city.districtAt(sim.px, sim.pz).name,
  }),
  (a) => pauseAction(a),
);
const helpScreen = new HelpScreen(menus, {
  touch: onTouch,
  ultra: quality === 'ultra',
  openSettings: () => {
    if (screens.open('settings')) settingsMenu.frame.setTab('controls');
  },
});
const screens = new ScreenHost([
  {
    spec: SCREEN_SPECS.map,
    view: {
      frame: mapScreen,
      show: () => {
        mapScreen.show();
        if (!fullMap.open) fullMap.toggle();
      },
      hide: () => {
        mapScreen.hide();
        if (fullMap.open) fullMap.toggle();
      },
      key: (code) => {
        if (code === 'KeyL') toggleLegend();
        if (code === 'KeyC') fullMap.centre();
      },
    },
  },
  {
    spec: SCREEN_SPECS.phone,
    view: {
      show: () => {
        if (!phone.open) phone.toggle();
      },
      hide: () => {
        if (phone.open) phone.toggle();
      },
      key: (code) => phone.key(code),
    },
  },
  { spec: SCREEN_SPECS.inventory, view: inventory },
  { spec: SCREEN_SPECS.shop, view: shop },
  { spec: SCREEN_SPECS.pause, view: pauseMenu },
  { spec: SCREEN_SPECS.settings, view: settingsMenu },
  { spec: SCREEN_SPECS.help, view: helpScreen },
  {
    spec: SCREEN_SPECS.title,
    view: {
      show: () => {
        overlay.style.display = 'flex';
        playBtn.textContent = sim.time > 1 ? 'Continue' : 'Play';
      },
      hide: () => {
        overlay.style.display = 'none';
      },
      key: (code) => {
        // Enter / Space with nothing else focused: play.
        const f = document.activeElement as HTMLElement | null;
        if ((code === 'Enter' || code === 'Space') && !(f && f.tagName === 'BUTTON' && overlay.contains(f))) {
          playBtn.click();
          return;
        }
        return false;
      },
    },
  },
], touch.enabled);
phone.onClose = () => screens.close('phone');
phone.onOpen = () => screens.open('phone');
// Over the title screen only Settings and Controls open; the phone is live, so from the pause menu it opens
// as you go back to the game (PauseMenu.key / its Phone button), not over the menu.
screens.stack.canOpen = (id) => {
  if (screens.stack.isOpen('title')) return id === 'settings' || id === 'help';
  if (screens.stack.isOpen('pause')) return id !== 'phone' && id !== 'title';
  return true;
};
screens.onChange = (_opened, closed) => {
  // Nothing pressed while a screen was up (or that opened / closed it) reaches the game.
  input.clearPressed();
  input.phoneOpen = phone.open;
  if (screens.stack.freesPointer) {
    if (document.pointerLockElement) document.exitPointerLock?.();
  } else if (closed.length && !touch.enabled && document.pointerLockElement !== canvas) lockPointer();
};
// Esc with nothing open (the pointer lock's release on desktop does the same: pointerlockchange below).
screens.onPause = () => openPause();

settingsBtn?.addEventListener('click', () => screens.open('settings'));
document.getElementById('help-btn')?.addEventListener('click', () => screens.open('help'));
/** Esc in play: the pause menu over the game alone (every other screen closes first). Saves. */
function openPause(): void {
  if (menuUp()) return;
  screens.stack.closeAll();
  screens.open('pause');
  save();
}
function pauseAction(a: PauseAction): void {
  switch (a) {
    case 'resume':
      screens.close('pause');
      break;
    case 'map':
    case 'settings':
    case 'help':
    case 'inventory':
      screens.open(a);
      break;
    case 'phone':
      // The phone is live: back to the game with it up.
      screens.close('pause');
      screens.open('phone');
      break;
    case 'title':
      screens.stack.closeAll();
      screens.open('title');
      save();
      break;
  }
}
phone.onSettings = () => {
  openPause();
  screens.open('settings');
};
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
  // A screen that captures everything: the game gets an empty frame (live screens' keys never got in).
  // Any screen open (the phone too): nobody talks unprompted (talkRun.ts).
  sim.quiet = !!screens.stack.top;
  const frame = screenFrame(input.sample(view.yaw, view.pitch, view.aimYaw, view.aimPitch), screens.stack.capture);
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

playBtn.addEventListener('click', () => {
  audio.start();
  // (touch screens have no pointer lock: the pause button stops play; the click's gesture takes the lock)
  screens.close('title');
});
document.addEventListener('pointerlockchange', () => {
  // (the open screens let the mouse go on purpose: a lock granted late, after one opened, goes)
  if (document.pointerLockElement === canvas) {
    if (screens.stack.freesPointer) document.exitPointerLock?.();
    return;
  }
  if (screens.stack.freesPointer) return;
  // Esc on desktop drops the pointer lock before the page sees the key: with a live screen up (the phone)
  // it closes that screen, as Esc does everywhere; otherwise (and leaving the window) it pauses.
  if (screens.stack.top && document.hasFocus() && !document.hidden) screens.close();
  else openPause();
});

// ?autoplay skips the menu (screenshots / quick testing); ?time=0.5 sets the time of day.
if (params.has('autoplay')) overlay.style.display = 'none';
else screens.open('title');
if (params.has('time')) sim.clock = Number(params.get('time')) % 1;
const wq = params.get('weather');
if (wq === 'rain' || wq === 'fog' || wq === 'clear') {
  sim.weather.kind = wq;
  sim.weather.intensity = wq === 'clear' ? 0 : 1;
  sim.weather.wetness = wq === 'rain' ? 1 : 0;
  sim.weather.timer = 600;
}
// The streets round the start filled for this hour and weather (people, traffic, the kerbs) while the
// loading screen is still up, so the first frame isn't an empty street (spawning is out of view after this).
sim.fillAround();
sim.bus.on('slept', () => save());
sim.bus.on('arcade', () => phone.openApp('arcade'));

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
    crumb('play', { detail: `${SHOWN_MARKS[shownMark++]} s on screen${menuUp() ? ' (menu)' : ''}` });
  }
  if (!loaderHidden) {
    loaderHidden = true;
    crumb('play', { detail: 'first frame' });
    if (guard.fellBack) sim.notify(fallbackNotice(guard, crashedPreset));
    // A GPU crash can leave Chrome drawing on the CPU until it is fully restarted: seconds a frame.
    if (view.softwareGpu() && !/[?&]soft/.test(location.search)) {
      sim.notify('Your browser is drawing without the graphics card (very slow). Fully quit and reopen the browser, and check hardware acceleration is on.');
    }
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
  if (!bootCleared && !screens.stack.paused && frameDt > 0 && frameDt < 1 && (playedFor += frameDt) >= BOOT_OK_AFTER) {
    // Played for a while: this setting works here.
    bootCleared = true;
    crumb('ok', { detail: `${BOOT_OK_AFTER} s played` });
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
  // Screen keys tapped on touch (the sys buttons): the same toggles as the keyboard's (ui/screenHost.ts).
  if (input.consumePressed('KeyM')) screens.toggle('map');
  if (input.consumePressed('KeyI') || input.consumePressed('Tab')) {
    if (inventory.open) screens.close('inventory');
    else if (!screens.stack.paused) openInventory();
  }
  inventory.update();
  shop.update();
  if (shop.open && !sim.shopOpen) screens.close('shop');
  if (screens.stack.capture === 'all') {
    // Full map: the mouse moves the map instead of the camera; nothing else reaches the game.
    if (fullMap.open) {
      const ins = mapScreen.insets();
      fullMap.insetTop = ins.top;
      fullMap.insetBottom = ins.bottom;
      fullMap.control(m.dx, m.dy, m.wheel);
      if (input.consumeMousePress()) fullMap.clickCentre();
    }
    input.clearPressed();
  } else if (!screens.stack.paused) {
    view.look(m.dx, m.dy);
    if (input.consumePressed('KeyN')) settingsMenuSet({ ...settings, muted: !settings.muted });
    if (input.consumePressed('KeyP')) screens.toggle('phone');
    if (sim.playerVehicle && input.consumePressed('KeyR')) hud.notice(audio.cycleStation(), 'radio');
    input.phoneOpen = phone.open;
    const hintLine = hints.update(sim, performance.now() / 1000, touch.enabled);
    if (hintLine) hud.hint(hintLine);
    prof.mark('sim');
    alpha = stepper.advance(frameDt);
    // T at a clerk opens the shop screen; T at the gun locker opens the inventory on the locker.
    if (sim.lockerOpen) {
      sim.closeLocker();
      openInventory();
    } else if (sim.shopOpen && !shop.open && sim.shopEntries().length) {
      screens.close('phone');
      screens.open('shop');
    }
  }
  const aiming = input.isDown('KeyK') || input.rightDown;
  prof.mark('view');
  const frozen = screens.stack.paused;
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
  voices.update(sim.speech, cam.x, cam.z, screens.stack.paused);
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
  sim, view, phone, input, screens, voices, shaderWatch, bootTrail: trail, gpuTally, prof,
  // settings: `game.settings()` reads them, `game.setSettings({ blood: 'off' })` changes (and saves) some
  settings: () => settings,
  setSettings: (patch: Partial<Settings>) => settingsMenuSet({ ...settings, ...patch }),
};
