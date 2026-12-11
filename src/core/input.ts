/**
 * Input. `InputFrame` is a plain data snapshot consumed by the simulation, so
 * tests can drive the game without a browser. `InputManager` is the browser
 * implementation (keyboard + mouse + pointer lock).
 */
import { remapTable, type Bindings } from './keymap';
import { acceptMouse, mouseResync, newMouseFilter } from './mouseFilter';
import type { InvOp } from '../systems/inventory';

export interface InputFrame {
  moveX: number; // -1 left .. +1 right (A/D)
  moveZ: number; // -1 back .. +1 forward (W/S)
  sprint: boolean; // Shift (on foot)
  jump: boolean; // Space pressed this step (on foot) / held = handbrake (driving)
  handbrake: boolean; // Space held
  boost: boolean; // Shift held while driving (nitro)
  fire: boolean; // Left mouse held
  aim: boolean; // Right mouse held (aim down sights / scope)
  firePressed: boolean; // Left mouse pressed this step
  interact: boolean; // F pressed this step
  horn: boolean; // H held
  rob: boolean; // E held (hold up a store while standing in its marker)
  /** T pressed this step: talk to the person in front of you. */
  talk?: boolean;
  /** G pressed this step: provoke them. */
  provoke?: boolean;
  digit: number; // number key pressed this step: 0 for '1' .. 8 for '9', 9 for '0', -1 none (weapon select / shop menu)
  cycleWeapon: boolean; // Q pressed this step
  /** X pressed this step: set off every sticky bomb you placed (throwables). */
  detonate?: boolean;
  /** R pressed this step on foot: reload (R is the car radio while driving; main.ts takes it there). */
  reload?: boolean;
  cameraYaw: number; // radians, from the camera rig
  cameraPitch: number; // radians, used for aiming elevation when aimPitch is absent
  /** Phone is out (distracted driving / walking). */
  phoneOut?: boolean;
  /** A menu action from the phone (accept / cancel a job, etc.). */
  action?: PlayerAction | null;
  /** Direction from the player's hand to whatever is under the crosshair (defaults to cameraYaw/cameraPitch). */
  aimYaw?: number;
  aimPitch?: number;
  /**
   * The camera ray through the crosshair: the camera's position and its unit look direction. When
   * present the sim finds what is under the crosshair itself (people included, where they are this
   * step) and fires from your hand at that point, so a near person the crosshair is on is hit
   * (the hand is ~0.7 m left of and below the camera: aimYaw/aimPitch towards the wall behind them
   * passed beside them).
   */
  camX?: number;
  camY?: number;
  camZ?: number;
  lookX?: number;
  lookY?: number;
  lookZ?: number;
}

export type PlayerAction =
  | { type: 'acceptJob'; index: number } | { type: 'cancelJob' } | { type: 'bank'; amount: number } | { type: 'service'; id: string }
  | { type: 'inv'; op: InvOp };

export function emptyInput(): InputFrame {
  return {
    moveX: 0,
    moveZ: 0,
    sprint: false,
    jump: false,
    handbrake: false,
    boost: false,
    fire: false,
    aim: false,
    firePressed: false,
    interact: false,
    horn: false,
    rob: false,
    digit: -1,
    cycleWeapon: false,
    cameraYaw: 0,
    cameraPitch: 0,
  };
}

const DIGITS = ['Digit1', 'Digit2', 'Digit3', 'Digit4', 'Digit5', 'Digit6', 'Digit7', 'Digit8', 'Digit9', 'Digit0'];

export class InputManager {
  private down = new Set<string>();
  /** Rebound keys: physical code -> the code the game reads ('' = does nothing). Null = none rebound. */
  private remap: Map<string, string> | null = null;
  setBindings(b: Bindings): void {
    this.remap = remapTable(b);
    this.down.clear();
    this.pressed.clear();
  }
  private logical(code: string): string {
    return this.remap ? (this.remap.get(code) ?? code) : code;
  }
  private pressed = new Set<string>();
  private mouseDown = false;
  rightDown = false;
  /** While the phone is open, arrow keys and Enter belong to the phone. */
  phoneOpen = false;
  private actions: PlayerAction[] = [];

  /** Queue a UI action (from the phone) for the next simulation step. */
  queueAction(a: PlayerAction): void {
    this.actions.push(a);
  }
  private mousePressed = false;
  mouseDX = 0;
  mouseDY = 0;
  wheel = 0;
  locked = false;
  /** Mouse-look outlier filter state (`mouseFilter.dropped` counts rejected events). */
  readonly mouseFilter = newMouseFilter();

  constructor(readonly target: HTMLElement) {
    window.addEventListener('keydown', (e) => {
      if (['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Tab'].includes(e.code)) e.preventDefault();
      const c = this.logical(e.code);
      if (!c) return;
      if (!this.down.has(c)) this.pressed.add(c);
      this.down.add(c);
    });
    window.addEventListener('keyup', (e) => {
      const c = this.logical(e.code);
      if (c) this.down.delete(c);
    });
    window.addEventListener('blur', () => {
      this.down.clear();
      this.mouseDown = false;
    });
    target.addEventListener('mousedown', (e) => {
      if (!this.locked) {
        target.requestPointerLock?.();
        return;
      }
      if (e.button === 0) {
        this.mouseDown = true;
        this.mousePressed = true;
      }
      if (e.button === 2) this.rightDown = true;
    });
    window.addEventListener('mouseup', (e) => {
      if (e.button === 0) this.mouseDown = false;
      if (e.button === 2) this.rightDown = false;
    });
    target.addEventListener('contextmenu', (e) => e.preventDefault());
    document.addEventListener('pointerlockchange', () => {
      this.locked = document.pointerLockElement === target;
      mouseResync(this.mouseFilter, performance.now());
    });
    window.addEventListener('focus', () => mouseResync(this.mouseFilter, performance.now()));
    document.addEventListener('visibilitychange', () => mouseResync(this.mouseFilter, performance.now()));
    window.addEventListener('mousemove', (e) => {
      if (!this.locked) return;
      // Chromium's pointer lock now and then reports one huge bogus jump: dropped (mouseFilter.ts).
      if (!acceptMouse(this.mouseFilter, e.movementX, e.movementY, e.timeStamp || performance.now())) return;
      this.mouseDX += e.movementX;
      this.mouseDY += e.movementY;
    });
    window.addEventListener('wheel', (e) => {
      this.wheel += Math.sign(e.deltaY);
    });
  }

  // ---- Touch controls (src/systems/touchUi.ts) feed this same snapshot: no separate path into the sim.
  /** Finishes each sampled frame with the stick / pedals (analog moveX / moveZ). */
  touchHook: ((f: InputFrame) => void) | null = null;
  /** Hold or release a key as if on the keyboard. */
  virtualKey(code: string, down: boolean): void {
    if (down && !this.down.has(code)) this.pressed.add(code);
    if (down) this.down.add(code);
    else this.down.delete(code);
  }
  /** Tap a key (pressed this step, not held). */
  virtualTap(code: string): void {
    this.pressed.add(code);
  }

  /** A left click (pointer-locked) not yet sampled by the game: taken here (the full map's click). */
  consumeMousePress(): boolean {
    const was = this.mousePressed;
    this.mousePressed = false;
    return was;
  }

  isDown(code: string): boolean {
    return this.down.has(code);
  }

  wasPressed(code: string): boolean {
    return this.pressed.has(code);
  }

  /** Build a frame snapshot. Call once per simulation step; edge flags are consumed. */
  sample(cameraYaw: number, cameraPitch = 0, aimYaw = cameraYaw, aimPitch = cameraPitch): InputFrame {
    const k = (c: string) => this.down.has(c);
    const arrows = !this.phoneOpen;
    const f: InputFrame = {
      moveX: (k('KeyD') || (arrows && k('ArrowRight')) ? 1 : 0) - (k('KeyA') || (arrows && k('ArrowLeft')) ? 1 : 0),
      moveZ: (k('KeyW') || (arrows && k('ArrowUp')) ? 1 : 0) - (k('KeyS') || (arrows && k('ArrowDown')) ? 1 : 0),
      sprint: k('ShiftLeft') || k('ShiftRight'),
      jump: this.pressed.has('Space'),
      handbrake: k('Space'),
      boost: k('ShiftLeft') || k('ShiftRight'),
      fire: this.mouseDown || k('KeyJ'),
      aim: this.rightDown || k('KeyK'),
      firePressed: this.mousePressed || this.pressed.has('KeyJ'),
      interact: this.pressed.has('KeyF') || (!this.phoneOpen && this.pressed.has('Enter')),
      phoneOut: this.phoneOpen,
      action: this.actions.shift() ?? null,
      horn: k('KeyH'),
      rob: k('KeyE'),
      talk: this.pressed.has('KeyT'),
      provoke: this.pressed.has('KeyG'),
      digit: DIGITS.findIndex((d) => this.pressed.has(d)),
      cycleWeapon: this.pressed.has('KeyQ'),
      reload: this.pressed.has('KeyR'),
      detonate: !this.phoneOpen && this.pressed.has('KeyX'),
      cameraYaw,
      cameraPitch,
      aimYaw,
      aimPitch,
    };
    this.touchHook?.(f);
    for (const c of [...DIGITS, 'KeyQ']) this.pressed.delete(c);
    this.pressed.delete('Space');
    this.pressed.delete('KeyF');
    this.pressed.delete('KeyT');
    this.pressed.delete('KeyG');
    this.pressed.delete('Enter');
    this.pressed.delete('KeyJ');
    this.pressed.delete('KeyR');
    this.pressed.delete('KeyX');
    this.mousePressed = false;
    return f;
  }

  /** Forget every key press not yet sampled (a screen that held the keys is closing: none of them reach the game). */
  clearPressed(): void {
    this.pressed.clear();
    this.mousePressed = false;
  }

  /** Consume non-simulation key presses (UI toggles). */
  consumePressed(code: string): boolean {
    const had = this.pressed.has(code);
    this.pressed.delete(code);
    return had;
  }

  consumeMouse(): { dx: number; dy: number; wheel: number } {
    const r = { dx: this.mouseDX, dy: this.mouseDY, wheel: this.wheel };
    this.mouseDX = 0;
    this.mouseDY = 0;
    this.wheel = 0;
    return r;
  }
}
