import { describe, expect, it } from 'vitest';
import { cooldownFor, CRIME_HEAT, MAX_STARS, STAR_THRESHOLDS, starsForHeat, WantedSystem, OUTSIDE_AREA_RATE } from '../src/systems/wanted';

describe('starsForHeat', () => {
  it('maps thresholds exactly', () => {
    expect(starsForHeat(0)).toBe(0);
    expect(starsForHeat(STAR_THRESHOLDS[1] - 0.01)).toBe(0);
    for (let s = 1; s <= MAX_STARS; s++) {
      expect(starsForHeat(STAR_THRESHOLDS[s])).toBe(s);
      if (s > 1) expect(starsForHeat(STAR_THRESHOLDS[s] - 0.01)).toBe(s - 1);
    }
    expect(starsForHeat(1e9)).toBe(6);
  });
});

describe('WantedSystem escalation', () => {
  it('a carjack gives one star, a cop killing escalates further', () => {
    const w = new WantedSystem();
    w.commit('carjack');
    expect(w.heat).toBe(CRIME_HEAT.carjack);
    expect(w.stars).toBe(1);
    w.commit('policeKilled');
    expect(w.stars).toBe(2); // one level now...
    for (let i = 0; i < 60 * 13; i++) w.update(1 / 60, false);
    expect(w.stars).toBe(starsForHeat(CRIME_HEAT.carjack + CRIME_HEAT.policeKilled)); // ...the rest catches up
  });

  it('caps at 6 stars', () => {
    const w = new WantedSystem();
    for (let i = 0; i < 50; i++) w.commit('bankRobbery');
    for (let i = 0; i < 60 * 90; i++) w.update(1 / 60, true);
    expect(w.stars).toBe(6);
  });

  it('heat creeps up while seen, but a chase alone stops at 4 stars', () => {
    const w = new WantedSystem();
    w.commit('carjack'); // 1 star
    for (let i = 0; i < 60 * 10; i++) w.update(1 / 60, true); // 10s in view
    expect(w.heat).toBeGreaterThan(CRIME_HEAT.carjack);
    for (let i = 0; i < 60 * 900; i++) w.update(1 / 60, true);
    expect(w.stars).toBe(4);
    expect(w.heat).toBeLessThan(STAR_THRESHOLDS[5]);
  });

  it('notifies on star changes', () => {
    const changes: [number, number][] = [];
    const w = new WantedSystem({ onStarsChanged: (s, p) => changes.push([s, p]) });
    w.commit('gunfire'); // 8 -> 0 stars
    expect(changes).toEqual([]);
    w.commit('gunfire'); // 16 -> 1 star
    expect(changes).toEqual([[1, 0]]);
  });
});

describe('WantedSystem decay', () => {
  it('clears after cooldownFor(stars) seconds out of sight (no cash reward)', () => {
    let evaded: number | null = null;
    const w = new WantedSystem({ onEvaded: (s: number) => (evaded = s) });
    w.commit('storeRobbery'); // 45 -> 2 stars
    expect(w.stars).toBe(2);
    const need = cooldownFor(2) / OUTSIDE_AREA_RATE; // out of the search area: the clock runs faster
    const dt = 1 / 60;
    let t = 0;
    while (t < need - 0.1) {
      w.update(dt, false, true, true);
      t += dt;
    }
    expect(w.stars).toBe(2);
    expect(w.searching).toBe(true);
    expect(w.escapeProgress).toBeGreaterThan(0.95);
    for (let i = 0; i < 12; i++) w.update(dt, false, true, true);
    expect(w.stars).toBe(0);
    expect(w.heat).toBe(0);
    expect(evaded).toBe(2);
  });

  it('line of sight resets the escape timer', () => {
    const w = new WantedSystem();
    w.commit('storeRobbery');
    for (let i = 0; i < 60 * 10; i++) w.update(1 / 60, false);
    expect(w.unseenTime).toBeGreaterThan(5.9) // 10 s at the in-area rate (0.6x);
    w.update(1 / 60, true);
    expect(w.unseenTime).toBe(0);
    expect(w.stars).toBe(2);
  });

  it('a new reported crime resets the escape timer', () => {
    const w = new WantedSystem();
    w.commit('carjack');
    for (let i = 0; i < 60 * 5; i++) w.update(1 / 60, false);
    w.commit('assault');
    expect(w.unseenTime).toBe(0);
  });

  it('higher star levels take longer to lose', () => {
    for (let s = 1; s < MAX_STARS; s++) expect(cooldownFor(s + 1)).toBeGreaterThan(cooldownFor(s));
  });

  it('sub-star heat fades away on its own', () => {
    const w = new WantedSystem();
    w.commit('gunfire');
    expect(w.stars).toBe(0);
    for (let i = 0; i < 60 * 5; i++) w.update(1 / 60, false);
    expect(w.heat).toBe(0);
  });
});

describe('search clock', () => {
  it('is slow while units are on their way, steady while they comb the area, quick once you are out of it', () => {
    const time = (searching: boolean, outside: boolean) => {
      const w = new WantedSystem();
      w.commit('storeRobbery'); // 2 stars
      let t = 0;
      while (w.stars > 0 && t < 1000) {
        w.update(1 / 60, false, searching, outside);
        t += 1 / 60;
      }
      return t;
    };
    const enRoute = time(false, false);
    const searching = time(true, false);
    const away = time(true, true);
    expect(searching).toBeCloseTo(cooldownFor(2) / 0.6, 0);
    expect(enRoute).toBeCloseTo(cooldownFor(2) / 0.35, 0);
    expect(away).toBeCloseTo(cooldownFor(2) / OUTSIDE_AREA_RATE, 0);
    expect(away).toBeLessThan(35); // two stars, out of the area: about 30 s
    expect(away).toBeGreaterThan(25); // ...not a 15-second shrug
  });
});

describe('proportionate response', () => {
  it('a hit-and-run is 1 star; a short look adds nothing, only a long pursuit escalates it', () => {
    const w = new WantedSystem();
    w.commit('vehicularManslaughter');
    expect(w.stars).toBe(1);
    for (let i = 0; i < 60 * 15; i++) w.update(1 / 60, true, true); // seen for 15 s
    expect(w.stars).toBe(1);
    w.commit('pedHit');
    expect(w.stars).toBeLessThanOrEqual(2);
    // Keep fleeing in plain sight and it builds (measured: 3 stars at ~71 s), but a chase alone stops at 4.
    for (let i = 0; i < 60 * 600; i++) w.update(1 / 60, true, true);
    expect(w.stars).toBe(4);
  });
});
