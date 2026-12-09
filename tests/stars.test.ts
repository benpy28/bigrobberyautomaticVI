import { describe, expect, it } from 'vitest';
import { WantedSystem } from '../src/systems/wanted';

const DT = 1 / 60;
const seen = (w: WantedSystem, secs: number) => {
  for (let i = 0; i < secs * 60; i++) w.update(DT, true);
};

describe('star design', () => {
  it('one killing is 1 star, two are 2', () => {
    const w = new WantedSystem();
    w.commit('gunfire');
    w.commit('pedKilled');
    expect(w.stars).toBe(1);
    w.commit('pedKilled');
    expect(w.stars).toBe(2);
  });

  it('a long pursuit builds heat on its own: 3 stars inside ~90 s, 4 inside ~2.5 min, never past 4', () => {
    const w = new WantedSystem();
    w.commit('pedKilled');
    w.commit('pedKilled'); // 2 stars, now in a pursuit
    seen(w, 40);
    expect(w.stars).toBe(2); // not instantly
    seen(w, 40); // 80 s in (measured: 3 stars at ~57 s)
    expect(w.stars).toBe(3);
    seen(w, 70); // 2.5 minutes in (measured: 4 at ~121 s)
    expect(w.stars).toBe(4);
    seen(w, 600);
    expect(w.stars).toBe(4);
  });

  it('a 1-star pursuit is noticeably hotter by 60-90 s', () => {
    const w = new WantedSystem();
    w.commit('carjack'); // 1 star
    seen(w, 20);
    expect(w.stars).toBe(1);
    seen(w, 25); // 45 s (measured: 2 stars at ~30 s)
    expect(w.stars).toBe(2);
    seen(w, 45); // 90 s (measured: 3 at ~75 s)
    expect(w.stars).toBe(3);
  });

  it('a short break in sight does not reset the build-up, a long escape does', () => {
    const w = new WantedSystem();
    w.commit('carjack');
    seen(w, 60);
    const p = w.pursuitTime;
    for (let i = 0; i < 60 * 5; i++) w.update(DT, false);
    expect(w.pursuitTime).toBeGreaterThan(p - 3);
    for (let i = 0; i < 60 * 600 && w.stars > 0; i++) w.update(DT, false, true, true);
    expect(w.stars).toBe(0);
    expect(w.pursuitTime).toBe(0);
  });

  it('shooting officers in a burst builds up instead of jumping to 6', () => {
    const w = new WantedSystem();
    w.commit('assaultPolice');
    for (let i = 0; i < 4; i++) w.commit('policeKilled');
    seen(w, 5);
    expect(w.stars).toBeLessThanOrEqual(3);
    seen(w, 40);
    expect(w.stars).toBeGreaterThanOrEqual(4); // it does keep climbing
  });

  it('5 and 6 stars take tearing up the city', () => {
    const w = new WantedSystem();
    for (let i = 0; i < 25; i++) w.commit('policeKilled');
    for (let i = 0; i < 6; i++) w.commit('policeVehicleDestroyed');
    for (let i = 0; i < 10; i++) w.commit('pedKilled');
    seen(w, 90);
    expect(w.stars).toBe(6);
  });
});
