import { describe, expect, it } from 'vitest';
import {
  drawnKey, liveNotices, noticeKind, promptProgress, pushNotice, vitals, wantedStatus, weaponLine, weaponStrip, type NoticeItem,
} from '../src/systems/hudModel';

describe('wanted status', () => {
  it('one word per state, the escape bar only while unseen and escapable', () => {
    expect(wantedStatus(0, false, false)).toMatchObject({ word: '', tone: 'none', escapeBar: false });
    expect(wantedStatus(2, true, false)).toMatchObject({ word: 'PURSUIT', tone: 'pursuit', escapeBar: false });
    expect(wantedStatus(2, false, true)).toMatchObject({ word: 'SEARCHING', tone: 'search', escapeBar: true });
    expect(wantedStatus(1, false, false)).toMatchObject({ word: 'POLICE COMING', tone: 'coming', escapeBar: true });
    expect(wantedStatus(6, true, false)).toMatchObject({ word: 'MANHUNT', tone: 'manhunt', escapeBar: false });
    expect(wantedStatus(6, false, true).hint).toMatch(/not stop/);
    // short enough for the phone's status row
    for (const s of [1, 3, 6]) for (const f of [true, false]) expect(wantedStatus(s, f, !f).word.length).toBeLessThanOrEqual(13);
  });
});

describe('notices', () => {
  it('are typed from their words', () => {
    expect(noticeKind('You lost the cops (3★)')).toBe('police');
    expect(noticeKind('Police are on their way')).toBe('police');
    expect(noticeKind('Bought Frag Grenade')).toBe('money');
    expect(noticeKind('+$450 from the register')).toBe('money');
    expect(noticeKind("Too heavy: you can't carry that")).toBe('error');
    expect(noticeKind('Not enough cash')).toBe('error');
    expect(noticeKind('A bait & tackle shop: rods and bait. See the Guide on your phone (P).')).toBe('info');
    expect(noticeKind('<b>Shop</b> closed to wanted customers')).toBe('error');
  });

  it('keep at most the maximum, newest last, no duplicate stacking', () => {
    const n = (id: number, html = `n${id}`): NoticeItem => ({ id, kind: 'info', html, t: id });
    let q: NoticeItem[] = [];
    for (let i = 0; i < 6; i++) q = pushNotice(q, n(i), 3);
    expect(q.map((x) => x.id)).toEqual([3, 4, 5]);
    q = pushNotice(q, n(9, 'n4'), 3);
    expect(q.map((x) => x.html)).toEqual(['n3', 'n5', 'n4']);
    expect(q.length).toBeLessThanOrEqual(3);
    const before = q.slice();
    pushNotice(q, n(10), 2);
    expect(q).toEqual(before); // input untouched
    expect(pushNotice([], n(1), 2)).toHaveLength(1);
  });

  it('expire after their life', () => {
    const q: NoticeItem[] = [{ id: 1, kind: 'info', html: 'a', t: 0 }, { id: 2, kind: 'info', html: 'b', t: 3 }];
    expect(liveNotices(q, 3.9, 4).length).toBe(2);
    expect(liveNotices(q, 4.1, 4).map((x) => x.id)).toEqual([2]);
    expect(liveNotices(q, 8, 4)).toEqual([]);
  });
});

describe('weapon line', () => {
  it('says Unarmed, the gun, its rounds and its key', () => {
    expect(weaponLine({ label: 'Unarmed', melee: true, cap: 0, mag: 0, reloading: false, key: -1 })).toEqual({ name: 'Unarmed', ammo: '', key: '' });
    expect(weaponLine({ label: 'Pistol', melee: false, cap: 15, mag: 9, reloading: false, key: 1 })).toEqual({ name: 'Pistol', ammo: '9 / 15', key: '2' });
    expect(weaponLine({ label: 'Pistol', melee: false, cap: 15, mag: 0, reloading: true, key: 1 }).ammo).toBe('reloading');
    expect(weaponLine({ label: 'Baseball Bat', melee: true, cap: 0, mag: 0, reloading: false, key: 2 })).toEqual({ name: 'Baseball Bat', ammo: '', key: '3' });
    expect(weaponLine({ label: 'Unarmed', melee: true, cap: 0, mag: 0, reloading: false, key: 4, throwLabel: 'Frag Grenade x2' }).name).toBe('Frag Grenade x2');
  });

  it('the key strip hides when it says nothing new', () => {
    const none = [-1, -1, -1, -1, -1, -1, -1, -1, -1];
    expect(weaponStrip(none, [], 0)).toEqual([]);
    const pistolOn2 = [-1, 3, -1, -1, -1, -1, -1, -1, -1];
    // holstered: the strip shows which key draws it
    expect(weaponStrip(pistolOn2, [], 0)).toEqual([{ key: '2', kind: 'gun', drawn: false }]);
    // drawn: the weapon line already shows key 2
    expect(weaponStrip(pistolOn2, [], 3)).toEqual([]);
    const two = [-1, 3, 5, -1, -1, -1, -1, -1, -1];
    expect(weaponStrip(two, [null, null, null, 'burger'], 3).map((s) => `${s.key}${s.kind[0]}${s.drawn ? '*' : ''}`)).toEqual(['2g*', '3g', '4i']);
    expect(drawnKey(two, 5)).toBe(2);
    expect(drawnKey(two, 0)).toBe(-1);
  });
});

describe('vitals', () => {
  it('armour hidden at 0, low health flagged, percentages clamped', () => {
    expect(vitals(100, 100, 0, 100).armor).toBeNull();
    expect(vitals(22.4, 100, 50, 100)).toEqual({ hp: 23, hpPct: 22.4, low: true, armor: { value: 50, pct: 50 } });
    expect(vitals(-5, 100, 150, 100).hpPct).toBe(0);
    expect(vitals(-5, 100, 150, 100).armor!.pct).toBe(100);
  });
});

describe('prompt progress', () => {
  it('reads a hold in progress, none otherwise', () => {
    expect(promptProgress('Robbing… 40% — keep holding <kbd>E</kbd>')).toBeCloseTo(0.4);
    expect(promptProgress('Hold <kbd>E</kbd> to crack the safe 100%')).toBe(1);
    expect(promptProgress('<kbd>F</kbd> Enter Sedan')).toBeNull();
  });
});
