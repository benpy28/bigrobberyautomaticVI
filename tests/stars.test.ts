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

  it('a chase climbs to 3 stars over ~2 minutes and 4 over ~4, and never past 4 on its own', () => {
    const w = new WantedSystem();
    w.commit('pedKilled');
    w.commit('pedKilled'); // 2 stars, now in a pursuit
    seen(w, 90);
    expect(w.stars).toBe(2);
    seen(w, 90); // 3 minutes in
    expect(w.stars).toBe(3);
    seen(w, 120); // 5 minutes in
    expect(w.stars).toBe(4);
    seen(w, 600);
    expect(w.stars).toBe(4);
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
