import { describe, expect, it } from 'vitest';
import { emptyInput } from '../src/core/input';
import { bindKey } from '../src/core/keymap';
import { SCREEN_SPECS, ScreenStack, screenFrame, type ScreenId } from '../src/ui/screenStack';

const make = (...ids: ScreenId[]) => new ScreenStack(ids.map((id) => SCREEN_SPECS[id]));

describe('screen stack', () => {
  it("a screen's own key toggles it; Esc closes the top one; Esc with nothing open is pause", () => {
    const s = make('map', 'phone');
    expect(s.key('KeyM')).toEqual({ kind: 'opened', id: 'map' });
    expect(s.top).toBe('map');
    expect(s.key('KeyM')).toEqual({ kind: 'closed', id: 'map' });
    expect(s.top).toBeNull();
    s.key('KeyM');
    expect(s.key('Escape')).toEqual({ kind: 'closed', id: 'map' });
    expect(s.key('Escape')).toEqual({ kind: 'pause' });
  });

  it('a screen opened from another goes on top; Esc pops back to the one under it', () => {
    const s = make('map', 'phone');
    s.key('KeyP');
    s.key('KeyM');
    expect(s.stack).toEqual(['phone', 'map']);
    expect(s.key('Escape')).toEqual({ kind: 'closed', id: 'map' });
    expect(s.stack).toEqual(['phone']);
    expect(s.key('Escape')).toEqual({ kind: 'closed', id: 'phone' });
    expect(s.stack).toEqual([]);
  });

  it('closing a screen closes everything opened on top of it; open() on an open one makes it the top', () => {
    const changes: string[] = [];
    const s = make('map', 'phone', 'inventory');
    s.onChange = (o, c) => changes.push(`+${o.join(',')} -${c.join(',')}`);
    s.open('phone');
    s.open('map');
    s.open('inventory');
    s.open('map');
    expect(s.stack).toEqual(['phone', 'map']);
    s.close('phone');
    expect(s.stack).toEqual([]);
    expect(changes).toEqual(['+phone -', '+map -', '+inventory -', '+ -inventory', '+ -map,phone']);
    s.open('map');
    s.closeAll();
    expect(s.top).toBeNull();
  });

  it('pausing is per screen: the map pauses, the phone stays live', () => {
    const s = make('map', 'phone');
    expect(s.paused).toBe(false);
    s.open('phone');
    expect(s.paused).toBe(false);
    expect(s.freesPointer).toBe(false);
    s.open('map');
    expect(s.paused).toBe(true);
    expect(s.freesPointer).toBe(true);
    s.close('map');
    expect(s.paused).toBe(false);
    // flipping the phone's rule is one field
    const t = new ScreenStack([{ ...SCREEN_SPECS.phone, pauses: true }]);
    t.open('phone');
    expect(t.paused).toBe(true);
  });

  it('input capture: a full screen takes every key, a live one only its own', () => {
    const s = make('map', 'phone');
    expect(s.capture).toBe('none');
    expect(s.key('KeyW')).toEqual({ kind: 'pass' });
    s.open('phone');
    expect(s.capture).toBe('own');
    for (const k of ['ArrowUp', 'ArrowDown', 'Enter', 'Backspace', 'KeyX']) expect(s.key(k)).toEqual({ kind: 'local', id: 'phone' });
    // driving / walking keys still reach the game with the phone up
    for (const k of ['KeyW', 'KeyA', 'Space', 'KeyF', 'Digit2']) expect(s.key(k)).toEqual({ kind: 'pass' });
    s.open('map');
    expect(s.capture).toBe('all');
    for (const k of ['KeyW', 'KeyF', 'Space', 'Digit2', 'KeyQ', 'Enter']) expect(s.key(k)).toEqual({ kind: 'local', id: 'map' });
  });

  it('no input leaks: under a full screen the game gets an empty frame (camera kept)', () => {
    const f = { ...emptyInput(), moveZ: 1, moveX: -1, fire: true, firePressed: true, interact: true, digit: 3, cycleWeapon: true, rob: true, jump: true, cameraYaw: 1.2, cameraPitch: -0.3, action: { type: 'cancelJob' as const } };
    const e = screenFrame(f, 'all');
    expect(e).toEqual({ ...emptyInput(), cameraYaw: 1.2, cameraPitch: -0.3, aimYaw: undefined, aimPitch: undefined });
    expect(screenFrame(f, 'own')).toBe(f);
    expect(screenFrame(f, 'none')).toBe(f);
  });

  it('rebound keys: the bound key toggles, the old default does not', () => {
    const s = make('map');
    const b = bindKey({}, 'map', 'KeyY');
    expect(s.key('KeyM', b)).toEqual({ kind: 'pass' });
    expect(s.key('KeyY', b)).toEqual({ kind: 'opened', id: 'map' });
    expect(s.key('KeyY', b)).toEqual({ kind: 'closed', id: 'map' });
  });

  it('canOpen gates opening (title screen, inventory up); a refused key passes', () => {
    const s = make('map', 'phone');
    s.canOpen = () => false;
    expect(s.key('KeyM')).toEqual({ kind: 'pass' });
    expect(s.open('phone')).toBe(false);
    expect(s.top).toBeNull();
  });

  it("only registered screens open; unknown screens' keys pass", () => {
    const s = make('map');
    expect(s.open('phone')).toBe(false);
    expect(s.key('KeyP')).toEqual({ kind: 'pass' });
    expect(s.key('KeyI')).toEqual({ kind: 'pass' });
  });

  it('every spec: a full screen frees the pointer and captures all; specs keep their own id', () => {
    for (const [id, spec] of Object.entries(SCREEN_SPECS)) {
      expect(spec.id).toBe(id);
      if (spec.capture === 'own') expect(spec.ownKeys.length).toBeGreaterThan(0);
      if (spec.pauses) expect(spec.capture).toBe('all');
    }
  });
});

describe('screen stack: title, pause, settings, controls', () => {
  it('Esc never closes the title screen; Settings and Controls over it close back to it', () => {
    const s = make('title', 'pause', 'settings', 'help', 'map');
    s.canOpen = (id) => !s.isOpen('title') || id === 'settings' || id === 'help';
    s.open('title');
    expect(s.key('Escape')).toEqual({ kind: 'local', id: 'title' });
    expect(s.top).toBe('title');
    expect(s.key('KeyM')).toEqual({ kind: 'local', id: 'title' }); // no map over the title
    s.open('settings');
    expect(s.key('Escape')).toEqual({ kind: 'closed', id: 'settings' });
    expect(s.stack).toEqual(['title']);
    s.open('help');
    expect(s.paused && s.freesPointer && s.capture === 'all').toBe(true);
    s.close('help');
    s.close('title');
    expect(s.paused).toBe(false);
  });

  it('the pause menu: settings / controls / map open over it and Esc returns to it; Esc on it resumes', () => {
    const s = make('pause', 'settings', 'help', 'map', 'phone');
    s.canOpen = (id) => !s.isOpen('pause') || id !== 'phone';
    expect(s.key('Escape')).toEqual({ kind: 'pause' });
    s.open('pause');
    s.open('settings');
    expect(s.key('Escape')).toEqual({ kind: 'closed', id: 'settings' });
    expect(s.key('KeyM')).toEqual({ kind: 'opened', id: 'map' });
    expect(s.stack).toEqual(['pause', 'map']);
    expect(s.key('Escape')).toEqual({ kind: 'closed', id: 'map' });
    // the phone key is the pause menu's to handle (it resumes with the phone up)
    expect(s.key('KeyP')).toEqual({ kind: 'local', id: 'pause' });
    expect(s.key('Escape')).toEqual({ kind: 'closed', id: 'pause' });
    expect(s.top).toBeNull();
  });
});
