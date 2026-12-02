# Big Robbery Automatic VI

A browser-based 3D open-world crime sandbox set in a neon coastal city. No story, no cutscenes:
walk, sprint, jack any car, drift through traffic, rob stores and the bank, mug people, crack safes,
spend it at gun stores and car dealerships, and try to stay one step ahead of a police force that only
reacts to what it actually knows.

Everything (city, buildings, interiors, cars, people, sound) is procedural. No downloads, no assets.

## Run it locally

Requires Node.js 20.19+ (or 22+).

```bash
npm install
```

```bash
npm run dev
```

Open http://localhost:5173 and click **CLICK TO PLAY** (the mouse is captured; press Esc to pause).

Production build and preview:

```bash
npm run build
```

```bash
npm run preview
```

Tests (headless, no browser needed):

```bash
npx vitest run
```

Optional URL parameters: `?seed=42` (different city), `?time=0.5` (start at noon; 0 = midnight),
`?autoplay` (skip the title screen).

## Controls

| Key | On foot | Driving |
| --- | --- | --- |
| W A S D | move | throttle / brake-reverse / steer |
| Mouse | look / aim | look (camera recentres behind the car) |
| Shift | sprint | nitro |
| Space | jump | handbrake (drift) |
| T / G | talk to / provoke the person in front of you | |
| Left click | shoot / punch | — |
| Right click | aim down sights / sniper scope | — |
| F | enter / jack the nearest car | exit |
| E (hold) | rob store/bank, empty registers, crack safes | — |
| 1–9, 0 | pick weapon (1 = holster); in a shop: buy item | — |
| Q | next weapon; in a shop: next page | — |
| M / Esc | mute / pause | |

## What's in it

- **City**: 8×8 block grid with 4-lane avenues, five districts (Neon Strip, Downtown, Palm Heights,
  Harbor Yards, Coral Gardens), alleys, parks, a beach and an animated ocean.
  Working traffic lights, street lamps, palms, a full day/night cycle with lit windows and neon.
- **Every building can be walked into**: real walls and doors, furnished interiors (stores, bank vault,
  gun store, showroom, diners, clubs, offices, apartments, warehouses), clerks behind counters.
- **20 vehicles** with different handling (hatchbacks, sedans, taxis, muscle, sports, a supercar, SUVs,
  pickups, vans, limo, bus, trucks, an armored cash van, a motorbike, a dune buggy, police cruisers,
  interceptors and tactical SUVs). Drift, nitro, airtime, damage, fire and explosions.
- **13 weapons**: fists, bat, knife, pistol, hand cannon, SMG, pump shotgun, auto shotgun, assault
  rifle, LMG, sniper (scope), rocket launcher, minigun.
- **Making money**: rob stores (hold E with a gun out), the bank vault (silent alarm), registers,
  safes, mugging (just point a gun at someone up close), looting bodies, armored cash vans and jobs.
  Stunts, wrecking cars and escaping the police pay nothing.
- **Spending it**: convenience stores (protein bars, energy drinks, med kits, disguise kits, lottery
  scratchers, a police scanner, repair and nitro kits, adrenaline), gun stores, two car dealerships.
- **People act like people**: your gun starts holstered and drawing it in public gets noticed (people
  stare, back off, run or call it in). Pedestrians wait at crosswalks, dive away from speeding cars,
  pause on the street, and some will fight back if you punch them. Traffic pulls over for sirens.
- **Fair detection and a 6-star wanted level**: witnesses have to see you and identify you before
  they phone it in (stop them, or get out of sight). CCTV cameras can be shot out. Reports only give
  the police a search area, and they need to see you to chase you. Higher stars bring interceptors,
  police who drive properly (lanes, braking for corners, overtaking, three-point turns), PIT manoeuvres, roadblocks, cops on foot, a spotlight helicopter, and at 6 stars a full manhunt.

See `CLAUDE.md` for the architecture and development rules.
