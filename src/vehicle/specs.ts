/** Vehicle archetypes. All original designs; tuning numbers are SI-ish (m, m/s, rad). */
export type VehicleKind =
  | 'compact' | 'hatch' | 'sedan' | 'taxi' | 'muscle' | 'sports' | 'supercar' | 'suv' | 'pickup' | 'van'
  | 'bus' | 'truck' | 'armored' | 'bike' | 'buggy' | 'limo' | 'lowrider'
  | 'cruiser' | 'interceptor' | 'swat' | 'guard' | 'cablecar'
  | 'speedboat' | 'fishingboat' | 'policeboat' | 'tank' | 'jetski'
  | 'wagon' | 'minivan' | 'convertible' | 'roadster' | 'hotrod' | 'classic' | 'luxury' | 'electric' | 'microcar' | 'crossover' | 'offroad' | 'boxtruck' | 'icecream' | 'ambulance' | 'towtruck' | 'garbage' | 'rally' | 'gt' | 'scooter' | 'chopper' | 'firetruck';

/** Silhouette family used by the renderer. */
export type BodyStyle = 'car' | 'hatch' | 'coupe' | 'super' | 'suv' | 'pickup' | 'van' | 'bus' | 'truck' | 'bike' | 'buggy' | 'limo' | 'cablecar' | 'boat' | 'tank';

export interface VehicleSpec {
  kind: VehicleKind;
  label: string;
  body: BodyStyle;
  length: number;
  width: number;
  height: number;
  mass: number;
  maxSpeed: number; // m/s
  accel: number; // m/s^2 at standstill
  brake: number; // m/s^2
  reverseMax: number;
  steerMax: number; // max front wheel angle (rad)
  wheelBase: number;
  grip: number; // lateral velocity damping rate (1/s)
  driftGrip: number; // lateral damping with handbrake
  boostAccel: number;
  maxHealth: number;
  colors: number[];
  /** Dealership price (0 = not for sale). */
  price: number;
  /** One-line flavour for the dealership menu. */
  blurb: string;
}

type Base = Omit<VehicleSpec, 'kind'>;
const S = (kind: VehicleKind, b: Base): VehicleSpec => ({ kind, ...b });

export const SPECS: Record<VehicleKind, VehicleSpec> = {
  compact: S('compact', { label: 'Pipsqueak', body: 'hatch', length: 3.6, width: 1.7, height: 1.45, mass: 900, maxSpeed: 34, accel: 11, brake: 26, reverseMax: 10, steerMax: 0.65, wheelBase: 2.3, grip: 10, driftGrip: 1.8, boostAccel: 9, maxHealth: 70, colors: [0xffd166, 0x7fe0d3, 0xf7a8c4, 0xffffff, 0xa7c7ff], price: 1200, blurb: 'Tiny, nimble, folds like paper' }),
  hatch: S('hatch', { label: 'Zippa GTi', body: 'hatch', length: 4.0, width: 1.8, height: 1.4, mass: 1100, maxSpeed: 44, accel: 15, brake: 28, reverseMax: 11, steerMax: 0.62, wheelBase: 2.5, grip: 11, driftGrip: 1.6, boostAccel: 12, maxHealth: 85, colors: [0xff3b5c, 0xffffff, 0x18f0ff, 0x111827], price: 4500, blurb: 'Hot hatch. Darts through traffic' }),
  sedan: S('sedan', { label: 'Cruisemaster', body: 'car', length: 4.7, width: 1.9, height: 1.45, mass: 1450, maxSpeed: 40, accel: 12, brake: 25, reverseMax: 10, steerMax: 0.56, wheelBase: 2.8, grip: 9, driftGrip: 1.9, boostAccel: 10, maxHealth: 110, colors: [0xeeeeee, 0x3a5a8c, 0x7a1f2b, 0x6f7b85, 0x222831], price: 2500, blurb: 'Boring. Nobody looks twice' }),
  taxi: S('taxi', { label: 'Cabby', body: 'car', length: 4.7, width: 1.9, height: 1.5, mass: 1450, maxSpeed: 40, accel: 12, brake: 25, reverseMax: 10, steerMax: 0.58, wheelBase: 2.8, grip: 9.5, driftGrip: 1.9, boostAccel: 10, maxHealth: 110, colors: [0xffc300], price: 0, blurb: '' }),
  muscle: S('muscle', { label: 'Stallion GT', body: 'coupe', length: 4.8, width: 2.0, height: 1.3, mass: 1550, maxSpeed: 50, accel: 16, brake: 24, reverseMax: 11, steerMax: 0.55, wheelBase: 2.9, grip: 7, driftGrip: 1.0, boostAccel: 15, maxHealth: 120, colors: [0xff3b5c, 0x111827, 0xffa200, 0x2ef2a0, 0xffffff], price: 9000, blurb: 'Big V8, loose rear end. Drift king' }),
  lowrider: S('lowrider', { label: 'Bayside Low', body: 'car', length: 5.2, width: 2.0, height: 1.2, mass: 1800, maxSpeed: 38, accel: 10, brake: 22, reverseMax: 10, steerMax: 0.5, wheelBase: 3.1, grip: 8, driftGrip: 1.5, boostAccel: 9, maxHealth: 120, colors: [0xb44dff, 0x2ef2a0, 0xff5fb8, 0x18f0ff], price: 6000, blurb: 'Candy paint, slow and proud' }),
  sports: S('sports', { label: 'Vortex R', body: 'coupe', length: 4.5, width: 2.0, height: 1.15, mass: 1300, maxSpeed: 60, accel: 20, brake: 32, reverseMax: 12, steerMax: 0.58, wheelBase: 2.7, grip: 11.5, driftGrip: 1.6, boostAccel: 16, maxHealth: 95, colors: [0xff2fa8, 0x18f0ff, 0xfff04f, 0xb44dff, 0xff6b35], price: 16000, blurb: 'Glued to the road, rockets out of corners' }),
  supercar: S('supercar', { label: 'Apex Zero', body: 'super', length: 4.6, width: 2.1, height: 1.05, mass: 1250, maxSpeed: 72, accel: 26, brake: 38, reverseMax: 12, steerMax: 0.55, wheelBase: 2.7, grip: 13, driftGrip: 2.0, boostAccel: 20, maxHealth: 80, colors: [0xff6b35, 0x2ef2a0, 0xffffff, 0x111111, 0xfff04f], price: 42000, blurb: 'Fastest thing on wheels. Made of glass' }),
  suv: S('suv', { label: 'Mesa XL', body: 'suv', length: 4.9, width: 2.1, height: 1.9, mass: 2200, maxSpeed: 41, accel: 11, brake: 22, reverseMax: 10, steerMax: 0.52, wheelBase: 3.0, grip: 9, driftGrip: 2.2, boostAccel: 10, maxHealth: 160, colors: [0x222831, 0xeeeeee, 0x3a5a8c, 0x6f7b85, 0x7a1f2b], price: 7000, blurb: 'Heavy, tough, bullies smaller cars' }),
  pickup: S('pickup', { label: 'Ranchhand', body: 'pickup', length: 5.3, width: 2.1, height: 1.85, mass: 2100, maxSpeed: 40, accel: 12, brake: 22, reverseMax: 10, steerMax: 0.52, wheelBase: 3.3, grip: 8, driftGrip: 1.8, boostAccel: 10, maxHealth: 150, colors: [0xa3533f, 0x3a5a8c, 0xeeeeee, 0x5f6b5a], price: 5500, blurb: 'Takes a beating, hauls anything' }),
  buggy: S('buggy', { label: 'Dune Rat', body: 'buggy', length: 3.4, width: 1.9, height: 1.5, mass: 750, maxSpeed: 46, accel: 19, brake: 28, reverseMax: 12, steerMax: 0.68, wheelBase: 2.3, grip: 12, driftGrip: 2.8, boostAccel: 14, maxHealth: 75, colors: [0xffa200, 0x2ef2a0, 0xff3b5c], price: 8000, blurb: 'Featherweight. Insane air on the beach' }),
  van: S('van', { label: 'Hauler', body: 'van', length: 5.4, width: 2.2, height: 2.4, mass: 2600, maxSpeed: 33, accel: 8, brake: 20, reverseMax: 9, steerMax: 0.5, wheelBase: 3.3, grip: 9, driftGrip: 2.5, boostAccel: 8, maxHealth: 180, colors: [0xffffff, 0xfff1c9, 0x9be7c4, 0xffb3a7], price: 3000, blurb: 'Slow, roomy, rolls through roadblocks' }),
  limo: S('limo', { label: 'Stretch Royale', body: 'limo', length: 7.2, width: 2.1, height: 1.45, mass: 2700, maxSpeed: 38, accel: 9, brake: 20, reverseMax: 9, steerMax: 0.55, wheelBase: 5.2, grip: 8.5, driftGrip: 1.6, boostAccel: 9, maxHealth: 170, colors: [0x111111, 0xffffff, 0xf7a8c4], price: 20000, blurb: 'Turns like a boat. Arrive in style' }),
  bus: S('bus', { label: 'Metro Liner', body: 'bus', length: 11, width: 2.6, height: 3.2, mass: 9000, maxSpeed: 26, accel: 5, brake: 14, reverseMax: 6, steerMax: 0.75, wheelBase: 7, grip: 9, driftGrip: 3, boostAccel: 5, maxHealth: 400, colors: [0x18f0ff, 0xff5fb8, 0xfff04f], price: 0, blurb: '' }),
  truck: S('truck', { label: 'Boxer Freight', body: 'truck', length: 8, width: 2.5, height: 3.4, mass: 7000, maxSpeed: 28, accel: 6, brake: 15, reverseMax: 7, steerMax: 0.62, wheelBase: 5, grip: 8.5, driftGrip: 3, boostAccel: 6, maxHealth: 350, colors: [0xffffff, 0xa3533f, 0x5f6b5a], price: 0, blurb: '' }),
  armored: S('armored', { label: 'Vaultline Armored', body: 'truck', length: 6.2, width: 2.4, height: 2.8, mass: 8000, maxSpeed: 30, accel: 7, brake: 18, reverseMax: 7, steerMax: 0.56, wheelBase: 3.8, grip: 9, driftGrip: 3, boostAccel: 7, maxHealth: 600, colors: [0x6f7b85], price: 0, blurb: '' }),
  bike: S('bike', { label: 'Razorback 900', body: 'bike', length: 2.2, width: 0.8, height: 1.3, mass: 230, maxSpeed: 58, accel: 22, brake: 30, reverseMax: 4, steerMax: 0.6, wheelBase: 1.5, grip: 12, driftGrip: 2.5, boostAccel: 16, maxHealth: 45, colors: [0xff2fa8, 0x111111, 0x18f0ff, 0xfff04f], price: 11000, blurb: 'Fits through alleys and doorways. Zero protection' }),
  cruiser: S('cruiser', { label: 'Patrol Cruiser', body: 'car', length: 4.9, width: 2.0, height: 1.5, mass: 1800, maxSpeed: 47, accel: 15, brake: 28, reverseMax: 11, steerMax: 0.58, wheelBase: 2.9, grip: 10, driftGrip: 1.8, boostAccel: 12, maxHealth: 150, colors: [0xf5f5f5], price: 0, blurb: '' }),
  interceptor: S('interceptor', { label: 'Pursuit Interceptor', body: 'coupe', length: 4.8, width: 2.0, height: 1.3, mass: 1700, maxSpeed: 58, accel: 20, brake: 32, reverseMax: 12, steerMax: 0.6, wheelBase: 2.8, grip: 11, driftGrip: 1.8, boostAccel: 16, maxHealth: 160, colors: [0x111111], price: 0, blurb: '' }),
  cablecar: S('cablecar', { label: 'Cable Car', body: 'cablecar', length: 8.4, width: 2.5, height: 3.3, mass: 7500, maxSpeed: 4.5, accel: 2, brake: 6, reverseMax: 0, steerMax: 0, wheelBase: 5, grip: 10, driftGrip: 10, boostAccel: 0, maxHealth: 900, colors: [0xa4161a], price: 0, blurb: '' }),
  speedboat: S('speedboat', { label: 'Bayrunner 24', body: 'boat', length: 7, width: 2.4, height: 1.3, mass: 1500, maxSpeed: 24, accel: 7, brake: 4, reverseMax: 4, steerMax: 0.6, wheelBase: 5, grip: 1, driftGrip: 1, boostAccel: 0, maxHealth: 160, colors: [0xffffff, 0xff3b5c, 0x18f0ff, 0xffd166], price: 0, blurb: '' }),
  jetski: S('jetski', { label: 'Wavecutter', body: 'boat', length: 3.1, width: 1.2, height: 1.0, mass: 380, maxSpeed: 27, accel: 11, brake: 6, reverseMax: 3, steerMax: 0.95, wheelBase: 2, grip: 1, driftGrip: 1, boostAccel: 0, maxHealth: 60, colors: [0xff006e, 0x3a86ff, 0xffbe0b, 0x06d6a0, 0xfb5607], price: 0, blurb: '' }),
  fishingboat: S('fishingboat', { label: 'Old Salt', body: 'boat', length: 9, width: 3.2, height: 2.6, mass: 6000, maxSpeed: 12, accel: 3, brake: 2, reverseMax: 3, steerMax: 0.5, wheelBase: 6, grip: 1, driftGrip: 1, boostAccel: 0, maxHealth: 260, colors: [0x2b6cb0, 0xc53030, 0x2f855a], price: 0, blurb: '' }),
  policeboat: S('policeboat', { label: 'Harbour Patrol', body: 'boat', length: 8, width: 2.6, height: 1.6, mass: 2500, maxSpeed: 25, accel: 7, brake: 4, reverseMax: 4, steerMax: 0.6, wheelBase: 5.5, grip: 1, driftGrip: 1, boostAccel: 0, maxHealth: 300, colors: [0x1e3a8a], price: 0, blurb: '' }),
  wagon: S('wagon', { label: 'Homestead Wagon', body: 'car', length: 4.9, width: 1.85, height: 1.55, mass: 1550, maxSpeed: 38, accel: 10, brake: 24, reverseMax: 9, steerMax: 0.55, wheelBase: 2.85, grip: 9, driftGrip: 2.0, boostAccel: 8, maxHealth: 120, colors: [0x7a8b6f, 0xd8cfc0, 0x5b4636, 0x2e4057], price: 2200, blurb: 'Room for the dog and the regrets' }),
  minivan: S('minivan', { label: 'Kinroute', body: 'van', length: 5.0, width: 2.0, height: 1.9, mass: 2000, maxSpeed: 36, accel: 9, brake: 22, reverseMax: 9, steerMax: 0.55, wheelBase: 3.0, grip: 8.5, driftGrip: 2.3, boostAccel: 7, maxHealth: 140, colors: [0xc0c6cf, 0x8a1c2b, 0x2a4d69, 0xf2efe9], price: 2800, blurb: 'Sliding doors, juice stains' }),
  convertible: S('convertible', { label: 'Breezeway', body: 'coupe', length: 4.5, width: 1.9, height: 1.25, mass: 1450, maxSpeed: 50, accel: 15, brake: 28, reverseMax: 9, steerMax: 0.58, wheelBase: 2.7, grip: 10, driftGrip: 1.7, boostAccel: 11, maxHealth: 90, colors: [0xd7263d, 0xf4d35e, 0x1b998b, 0xfafafa], price: 13000, blurb: 'Top down, hair everywhere' }),
  roadster: S('roadster', { label: 'Pocket Rocket', body: 'super', length: 3.9, width: 1.75, height: 1.15, mass: 950, maxSpeed: 54, accel: 19, brake: 30, reverseMax: 9, steerMax: 0.62, wheelBase: 2.3, grip: 12, driftGrip: 1.8, boostAccel: 14, maxHealth: 70, colors: [0xff6b35, 0x2ec4b6, 0xe71d36, 0xfdfffc], price: 15000, blurb: 'Two seats, zero luggage' }),
  hotrod: S('hotrod', { label: 'Flathead 32', body: 'coupe', length: 4.0, width: 1.8, height: 1.4, mass: 1100, maxSpeed: 52, accel: 21, brake: 20, reverseMax: 9, steerMax: 0.6, wheelBase: 2.6, grip: 7.5, driftGrip: 1.0, boostAccel: 16, maxHealth: 85, colors: [0x111111, 0xc1121f, 0xf77f00], price: 18000, blurb: 'All engine, no manners' }),
  classic: S('classic', { label: 'Bel Rosa 58', body: 'car', length: 5.3, width: 2.0, height: 1.45, mass: 1700, maxSpeed: 40, accel: 10, brake: 18, reverseMax: 9, steerMax: 0.5, wheelBase: 3.0, grip: 7.5, driftGrip: 1.4, boostAccel: 8, maxHealth: 120, colors: [0x80ced7, 0xf2d0a9, 0xd3463c, 0xfafafa], price: 9500, blurb: 'Chrome, fins and drum brakes' }),
  luxury: S('luxury', { label: 'Sovereign S', body: 'car', length: 5.2, width: 2.0, height: 1.48, mass: 2000, maxSpeed: 52, accel: 14, brake: 30, reverseMax: 9, steerMax: 0.54, wheelBase: 3.1, grip: 10.5, driftGrip: 1.8, boostAccel: 10, maxHealth: 140, colors: [0x0b0c10, 0x4a4e69, 0xe5e5e5, 0x3d2b1f], price: 26000, blurb: 'Quiet as a library' }),
  electric: S('electric', { label: 'Voltline E', body: 'hatch', length: 4.3, width: 1.85, height: 1.5, mass: 1700, maxSpeed: 44, accel: 17, brake: 28, reverseMax: 9, steerMax: 0.6, wheelBase: 2.7, grip: 10.5, driftGrip: 1.8, boostAccel: 13, maxHealth: 100, colors: [0xf8f9fa, 0x3a86ff, 0x8d99ae, 0x06d6a0], price: 12000, blurb: 'Silent, instant torque' }),
  microcar: S('microcar', { label: 'Bubble 600', body: 'hatch', length: 2.7, width: 1.5, height: 1.45, mass: 600, maxSpeed: 26, accel: 7, brake: 22, reverseMax: 9, steerMax: 0.7, wheelBase: 1.8, grip: 9, driftGrip: 2, boostAccel: 5, maxHealth: 50, colors: [0xffbe0b, 0x8ecae6, 0xffafcc, 0xcaffbf], price: 900, blurb: 'Parks anywhere. Loses every fight' }),
  crossover: S('crossover', { label: 'Trailmark', body: 'suv', length: 4.6, width: 1.95, height: 1.7, mass: 1750, maxSpeed: 42, accel: 12, brake: 25, reverseMax: 9, steerMax: 0.55, wheelBase: 2.8, grip: 9.5, driftGrip: 2.0, boostAccel: 9, maxHealth: 130, colors: [0x6c757d, 0xffffff, 0x9d0208, 0x264653], price: 6500, blurb: 'A tall hatchback with ambitions' }),
  offroad: S('offroad', { label: 'Rockcrawler', body: 'suv', length: 4.4, width: 2.0, height: 2.1, mass: 2100, maxSpeed: 36, accel: 11, brake: 20, reverseMax: 9, steerMax: 0.6, wheelBase: 2.6, grip: 8.5, driftGrip: 2.6, boostAccel: 8, maxHealth: 170, colors: [0x606c38, 0xdda15e, 0x283618, 0xbc6c25], price: 8500, blurb: 'Lifted, loud, unstoppable on curbs' }),
  boxtruck: S('boxtruck', { label: 'Movemaster 16', body: 'truck', length: 7.0, width: 2.4, height: 3.2, mass: 5500, maxSpeed: 30, accel: 6, brake: 16, reverseMax: 9, steerMax: 0.6, wheelBase: 4.2, grip: 8.5, driftGrip: 3, boostAccel: 4, maxHealth: 300, colors: [0xffffff, 0xf77f00, 0x219ebc], price: 0, blurb: '' }),
  icecream: S('icecream', { label: 'Mister Swirl', body: 'van', length: 5.2, width: 2.2, height: 2.6, mass: 2800, maxSpeed: 28, accel: 7, brake: 18, reverseMax: 9, steerMax: 0.5, wheelBase: 3.2, grip: 8.5, driftGrip: 2.5, boostAccel: 5, maxHealth: 160, colors: [0xfff1f2, 0xbde0fe], price: 0, blurb: '' }),
  ambulance: S('ambulance', { label: 'Bayview Rescue', body: 'van', length: 6.0, width: 2.3, height: 2.7, mass: 3500, maxSpeed: 40, accel: 11, brake: 22, reverseMax: 9, steerMax: 0.5, wheelBase: 3.6, grip: 9, driftGrip: 2.4, boostAccel: 8, maxHealth: 220, colors: [0xffffff], price: 0, blurb: '' }),
  firetruck: S('firetruck', { label: 'Bayview Fire Pumper', body: 'truck', length: 8.2, width: 2.5, height: 3.2, mass: 12000, maxSpeed: 32, accel: 7, brake: 16, reverseMax: 8, steerMax: 0.62, wheelBase: 4.8, grip: 9, driftGrip: 3, boostAccel: 5, maxHealth: 500, colors: [0xc1121f], price: 0, blurb: '' }),
  towtruck: S('towtruck', { label: 'Hookline Tow', body: 'pickup', length: 6.0, width: 2.2, height: 2.2, mass: 3800, maxSpeed: 34, accel: 8, brake: 20, reverseMax: 9, steerMax: 0.5, wheelBase: 3.8, grip: 8.5, driftGrip: 2.4, boostAccel: 6, maxHealth: 240, colors: [0xffb703, 0x023047, 0xd62828], price: 0, blurb: '' }),
  garbage: S('garbage', { label: 'Civic Compactor', body: 'truck', length: 8.5, width: 2.5, height: 3.4, mass: 11000, maxSpeed: 22, accel: 4, brake: 13, reverseMax: 9, steerMax: 0.62, wheelBase: 5.2, grip: 8.5, driftGrip: 3, boostAccel: 3, maxHealth: 450, colors: [0x2d6a4f], price: 0, blurb: '' }),
  rally: S('rally', { label: 'Gravel King', body: 'hatch', length: 4.2, width: 1.85, height: 1.45, mass: 1250, maxSpeed: 52, accel: 20, brake: 32, reverseMax: 9, steerMax: 0.66, wheelBase: 2.55, grip: 12, driftGrip: 2.2, boostAccel: 15, maxHealth: 100, colors: [0x1d3557, 0xe63946, 0xf1faee, 0xffb703], price: 19000, blurb: 'Built to slide, happy to' }),
  gt: S('gt', { label: 'Meridian GT', body: 'super', length: 4.7, width: 2.0, height: 1.2, mass: 1550, maxSpeed: 66, accel: 22, brake: 34, reverseMax: 9, steerMax: 0.56, wheelBase: 2.75, grip: 12.5, driftGrip: 1.9, boostAccel: 16, maxHealth: 105, colors: [0x14213d, 0xfca311, 0xe5e5e5, 0x6a040f], price: 34000, blurb: 'Crosses a continent before lunch' }),
  scooter: S('scooter', { label: 'Zipster 125', body: 'bike', length: 1.8, width: 0.7, height: 1.2, mass: 140, maxSpeed: 26, accel: 9, brake: 22, reverseMax: 4, steerMax: 0.7, wheelBase: 1.25, grip: 11, driftGrip: 2.5, boostAccel: 7, maxHealth: 30, colors: [0xe9c46a, 0x2a9d8f, 0xe76f51, 0xf4f1de], price: 1500, blurb: 'Weaves through anything' }),
  chopper: S('chopper', { label: 'Long Road', body: 'bike', length: 2.6, width: 0.9, height: 1.15, mass: 320, maxSpeed: 48, accel: 15, brake: 24, reverseMax: 4, steerMax: 0.5, wheelBase: 1.9, grip: 9.5, driftGrip: 2.2, boostAccel: 11, maxHealth: 60, colors: [0x111111, 0x7f0000, 0xc0c0c0], price: 14000, blurb: 'Lazy steering, endless torque' }),
  tank: S('tank', { label: 'Bulwark MBT', body: 'tank', length: 7.4, width: 3.4, height: 2.5, mass: 45000, maxSpeed: 15, accel: 4, brake: 10, reverseMax: 6, steerMax: 0.85, wheelBase: 4.5, grip: 14, driftGrip: 6, boostAccel: 0, maxHealth: 2600, colors: [0x4b5320], price: 0, blurb: '' }),
  guard: S('guard', { label: 'Guard Utility Truck', body: 'suv', length: 5.0, width: 2.3, height: 2.1, mass: 4200, maxSpeed: 40, accel: 12, brake: 24, reverseMax: 9, steerMax: 0.5, wheelBase: 3.3, grip: 9.5, driftGrip: 2.5, boostAccel: 10, maxHealth: 520, colors: [0x4b5320], price: 0, blurb: '' }),
  swat: S('swat', { label: 'Bulwark Tactical', body: 'suv', length: 5.6, width: 2.4, height: 2.5, mass: 5000, maxSpeed: 44, accel: 13, brake: 24, reverseMax: 9, steerMax: 0.5, wheelBase: 3.5, grip: 9.5, driftGrip: 2.5, boostAccel: 12, maxHealth: 450, colors: [0x1f2937], price: 0, blurb: '' }),
};

export const CIVILIAN_KINDS: VehicleKind[] = [
  'compact', 'compact', 'hatch', 'sedan', 'sedan', 'sedan', 'taxi', 'taxi', 'muscle', 'sports', 'suv', 'suv', 'pickup',
  'van', 'lowrider', 'limo', 'bus', 'truck', 'bike', 'supercar', 'buggy',
  'wagon', 'wagon', 'minivan', 'minivan', 'convertible', 'roadster', 'hotrod', 'classic', 'luxury', 'electric', 'electric',
  'microcar', 'crossover', 'crossover', 'offroad', 'boxtruck', 'icecream', 'ambulance', 'towtruck', 'garbage', 'rally', 'gt',
  'scooter', 'scooter', 'chopper',
];

export const POLICE_KINDS: VehicleKind[] = ['cruiser', 'interceptor', 'swat'];

export const DEALER_KINDS: VehicleKind[] = (Object.keys(SPECS) as VehicleKind[]).filter((k) => SPECS[k].price > 0).sort((a, b) => SPECS[a].price - SPECS[b].price);
