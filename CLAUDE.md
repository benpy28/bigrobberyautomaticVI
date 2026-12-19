# CLAUDE.md — Big Robbery Automatic VI

Browser 3D open-world crime sandbox (TypeScript + Vite + Three.js). Pure gameplay: on-foot movement,
carjacking, arcade driving, ambient traffic/pedestrians, robberies/shops, and a perception-based
0–6 star wanted system. No story, no cutscenes, no external assets (everything is procedural).

## Commands

- `npm install` — install (plain npm; no flags needed)
- `npm run dev` — dev server (http://localhost:5173)
- `npm run build` — `tsc --noEmit` + production build into `dist/`
- `npx vitest run` / `npm test` — headless unit tests (Node, no WebGL)
- URL params: `?seed=N` (city seed), `?autoplay` (skip menu), `?low` / `?high` / `?ultra` (graphics detail; also the
  Settings menu (title screen, pause menu and the gear on the phone's top bar; schema, defaults and validation pure in
  `src/systems/settings.ts`, saved in localStorage) picks the preset: low = no shadows/AA, 0.8x resolution, shorter
  view; ultra = see "Ultra graphics" below; `?phone` = the phone preset, see "Mobile"), `?time=0..1` (time of day, 0.5 =
  noon), `?weather=clear|fog|rain`
- Settings menu (a `Screen` in the stack: one ✕ / Esc, the body scrolls; Q / E switch tabs) has five tabs, laid out
  by `sectionLayout` (settings.ts, pure: `GROUPS`, each row's `group`; `tests/settings.test.ts` checks every visible
  row shows exactly once): Graphics (preset, then Quality: render scale, view distance, shadows, AA; Ultra effects;
  Performance: FPS cap / counter; rows marked "after a reload" need one), Controls (Camera: sensitivities, invert Y,
  FOV, shake; Touch: stick size; Keys on desktop: rebinding, `src/core/keymap.ts`, pure + `tests/keymap.test.ts`; the
  InputManager turns a rebound key into the default code the game reads, a key in use swaps, HUD `<kbd>` prompts show
  the bound key; Esc, Tab, digits and F keys are fixed; stored under `bra6-keys-v1`; while it waits for a key the
  menu `grabsKeys`), Audio (mute, remembered and toggled by N; master / effects / radio / ambience buses; the jukebox
  never changes your car radio's station), Display (HUD: minimap, subtitles, place hints; Content: blood Full /
  Reduced / Off: Off also hides wounds and bullet holes on people; car holes stay), Game (New save, behind a confirm;
  the page stops saving before it reloads). Renderer-only. Console: `game.settings()` / `game.setSettings()`.
- Pointer-lock mouse deltas go through `src/core/mouseFilter.ts` (drops the bogus jumps Chromium sends after a lock,
  focus or visibility change, and lone spikes far above recent motion).
- Browser console: `window.game.sim` / `window.game.view` for debugging
- F3 (in game, any setting) toggles the debug screen (`src/render/perfOverlay.ts`, `frameProfiler.ts`): frame-time split
  (sim and its parts, render JS, shadow, scene, post, HUD, idle; GPU timers where supported) with a CPU/GPU-bound
  verdict, draws/tris/programs/memory, a frame-time graph, player/world state and floating damage numbers (sim events
  `pedHit` / `vehicleHit`). Remembered in localStorage; `?perf` opens it. Sim timing goes through the optional
  `sim.profiler` hook (null = free).
- Sim step cost in Node: `BENCH=1 npx vitest run tests/step.measure.test.ts` (`tests/helpers/stepBench.ts`: a car slid
  across the map at 50 m/s, a runner, teleports; per-step CPU time by profiler section). `tests/stepbudget.test.ts`
  pins the per-step work (spawns, graph searches). Keep per-entity hot loops allocation-free (no closures/objects per
  car or person per step: GC pauses), declare optional `PedState` fields in `spawnPed`, and do one-off builds (like
  the kerb spots) in the constructor, not on a first tick.
- Shaders (`src/render/shaderWatch.ts`, `GameRenderer.precompile`): the loading screen compiles one object per program
  (every car kind, damage looks, interiors, effects; one per `objectProgramKey`: materials + type + instancing, skinning,
  receiveShadow, colour width: an InstancedMesh's `type` is plain 'Mesh') into the render target the scene really uses
  (Ultra: the linear half-float target, NOT the screen: that is a different, tone-mapped program). Every program is
  issued first (the city's before the car stand-ins are built; Ultra's post chain by a dry run of the composer,
  `issuePostPrograms`) and only then waited on (`programsReady` polls `isReady`), so KHR_parallel_shader_compile
  compiles them side by side (the phone budget keeps its slice-by-slice path). Programs are kept small for ANGLE/D3D,
  whose compile time grows faster than the code: point / spot lights run in a real loop instead of three's unrolled
  copies (`lightLoops.ts`, imported first in main.ts; `tests/lightLoops.test.ts`), and the room / street lamp loops
  (`roomLight.ts`: one `RE_Direct`), interior, ground and water lamp loops start at a never-set uniform (`uRoomLoop0`,
  `uILoop0`, `uGLoop0`, `uWLoop0`, `lightLoopStart`: 0, but the compiler can't unroll them). Boats, the tank and the
  cable car get no far-car instanced probes (never batched). Low draws its first frame (and compiles the effect
  sprites) behind the loader. Then it draws a warm-up frame (shadow
  depth, post passes, uploads), then settles the scene at the spawn (`GameRenderer.settle`): the reflection map is
  re-baked from the real sky (the first bake runs before the sky is set up; it used to wait ~5 s of play and the whole
  city's ambient light snapped), the interiors around the spawn are built, 36 real frames are drawn with the exposure
  and TAA/GI histories restarted on the finished scene, and the loader fades out (0.3 s). Every compile in play is logged with its material and object
  (`[perf] shader compiled in play`, F3 hitch causes, `game.shaderWatch.events`); `game.view.programReport()` lists
  programs with their users. Keep `customProgramCacheKey` to real code differences (colours/levels as uniforms), keep
  the light count constant (pooled lights at intensity 0), and never give `onUpload` a closure (it keeps its scope alive).

## Architecture: simulation vs. rendering (the one hard rule)

Everything that affects gameplay lives in **pure TypeScript with no Three.js and no DOM**, so it runs
in Node under Vitest. Rendering, HUD and audio only *read* simulation state.

```
InputManager (DOM) --InputFrame--> Simulation.step(input, dt)   [pure, deterministic]
                                        |
                       GameRenderer / Hud / AudioFx read state each frame
```

- Fixed timestep: `STEP = 1/60` (`src/core/loop.ts`). `main.ts` samples one `InputFrame` per step.
- Determinism: never use `Math.random` in simulation code — use the seeded `Rng` (`src/core/rng.ts`).
  Renderer-only effects may use `Math.random`.
- Coordinates: XZ ground plane, +Y up. Heading 0 faces +Z; positive heading turns LEFT (matches
  `Object3D.rotation.y`). `forward(h) = (sin h, cos h)`, `right(h) = (-cos h, sin h)`.
  Steering input +1 = turn right = heading decreases.

## Ultra graphics (strong desktop GPUs)

Renderer-only, so the sim is identical on every setting. `src/render/ultra.ts`: EffectComposer chain (scene in its own
4x MSAA half-float target, sub-pixel jittered -> GTAO (its depth + view normals feed the rest) -> exposure meter ->
`ssgi.ts` half-res screen-space bounce + directional occlusion, temporally accumulated -> "light" pass (AO on the
indirect light only via an albedo estimate, bounce, SSR on wet ground and puddles, aerial haze) -> `taa.ts` TAA
(camera re-projection, variance clipping; no per-object motion vectors) -> "film" -> bloom -> "camera" (sharpen,
AgX)). The scene target's alpha says what a pixel is (`groundMark.ts`, tested): the ground's band carries its wet
gloss and puddles (lawn and sand never mirror), water 0.5-0.7, everything else 1; wet-street SSR goes on the ground
only, held to `SSR_CAP` x the sky / street by day (+ a night allowance so lamps and lit windows streak). It is
rough-surface SSR: roughness comes from the marked gloss (asphalt ~0.33, paving ~0.47 (duller), puddles ~0.05), the
reflected light is the ground shader's own env term (`envBRDF`, same split-sum fit, F0 0.04 / 0.02, x the canyon
darkening) swapped for the hit by a confidence (screen edge, end of the ~100 m march, back faces, a thin thickness
test, hits nearer the camera than the reflecting point or not above it, e.g. the player or the ground, are rejected),
luma-limited (never per channel: hue shifts left red blotches); 8 depth-aware taps over the lobe's footprint,
stretched vertically at grazing angles, stratified per pixel + frame (IGN) for the TAA; puddles get rain rings
(`uRain` = rain now, `uWet` = street wetness, which outlasts it). Water (alpha 0.5-0.7) has its own SSR: a 32-step march (~800 m),
then a 3-step secant past it for the far skyline (kept only if the point lies on the ray and is over 300 m off), so
lit towers a kilometre away mirror in a calm lake at night. Puddles (groundShader, end of `gGround`): hard
ground only, broad + fine fbm plus the gutter, wheel ruts, potholes, sunk slabs (~3% of open road, more in ruts and
gutters), with a darker damp margin. Debug in the console: `game.view.cine.set({ gi, taa, ssr, ao, debug: 1 gi | 2 albedo | 3 ao })`. The sky's
reflection-map bake adds a "city ring" (sunlit / shaded facades round the horizon) so shade gets directional warm
bounce. Film (HDR, uses GTAO's depth buffer): per-pixel
camera motion blur (re-projection with last frame's view-projection; off while aiming), depth of field (focus = player,
car or crosshair distance; scatter-as-gather so sharp foreground never halos), sun haze; it clamps output (no NaN/Inf
reaches bloom). Lens: chromatic fringing, sharpening, lens-flare ghosts + halo, anamorphic streaks, sun shafts,
teal/orange grade, film curve, vignette, grain, letterbox. **C toggles cinematic mode** (Ultra only, view-only:
2.39:1 bars, HUD hidden, longer lens from further back, softer camera, shallower focus). Keep window glass and
clear-coat roughness >= ~0.12: smoother sun glints overflow the half-float buffer and white out the frame via bloom. Clear-day look (`dayLook.ts`, pure, `tests/dayLook.test.ts`; `game.view.dayLook` live): blended in by `dayFactor` (sun
well up, no cloud / fog / rain / morning haze; 0 from dusk to dawn, so night, dusk, fog and rain keep their tuning
exactly): less multiple-scattering lift and aerosol in the sky table (`uMS` 2.2 -> 0.55, mie 3 -> 1.3: a deep blue
sky), sun x1.25 (warmed a touch: `sunWarmDay`) and sky fill x0.7 (~3 stops sun to shade, cool shade), haze x0.45 starting at 120 m, AgX look
1.22 / 1.24 -> 1.32 / 1.45 (`uLook`), meter view adaptation 0.7 -> 0.5 (`uAdaptView`) and +0.95 EV, bloom 0.16 ->
0.08, AO on the indirect light x1.4. The sky shader has `LINEAR_OUT` on Ultra (an exact inverse of the
ACES fit + sRGB) because the composer tone-maps everything once more. Glow materials are boosted x3 (`boostGlows`) so
bloom catches them. The sky is baked into a PMREM reflection map (`updateEnvironment`) for car paint (clear-coat,
`paintHD`), chrome, rims, glass and window glass (the facade shader scales the env light: walls barely, glass fully).
Detailed models: `peopleHD.ts` (jointed instanced rig: knees, elbows, hands, shoes, ears, eyes...; heads: the LOD0 face and
ears are polygonised on a 2.3 mm grid (`HEAD_FINE` boxes, the rest of the head 4.5 mm; prims marked `lod: 0` only
there), sculpted lids cut along `lidOpening` (an almond `LID` shape, upper / lower lid curves `lidUp` / `lidLo`, shared with the eye paint via `peopleHead.ts` `pplLidOpen`; a ~29 mm fissure on a globe drawn `EYE_SX` wider, sitting `EYE_FWD` forward so the cornea is ~1-2 cm behind the nasion, not sunk), a nasion dip under the glabella, nostrils
underneath, a helix polyline on the ear; `peopleHead.ts`: beard styles by seed (stubble, full, boxed, goatee,
moustache: `pplBeardStyle`, pushed out in the vertex shader, painted in strands), a cavity term `pCav` on the
indirect light; facial hair (`peopleFacialHair.ts`, pure, `tests/peopleFacialHair.test.ts`) is grown INTO the LOD0
body mesh as parts 12 beard (locks scattered over the union of the beard styles, flowing down the jaw / out and down
the cheeks / down and out from the philtrum), 13 lashes (upper fringe fanning out, sparse lower) and 14 brows (hairs
lying along the brow): skinned and morphed with the face, no new draw or program; the vertex shader
(`pplLockVis` in peopleCloth.ts: this person's style, length, mask / hood cover, brows by `pplBrow`) keeps or
collapses each lock and `LOCK_PROJECT` opens it to face the camera (>= ~0.4 px, fades out by 5.8 m; flat, so no
shadow); stubble stays paint; +24k tris on the male LOD0 mesh (124k), +4.6k female (96k); lids: per-person crease / monolid /
hood (`pplLidFold`), lower-lid bag and tear trough with age; eyes (`peopleEyes.ts`, tested): the iris parallaxes
under the cornea, the pupil opens at night (`uRoomNight`), the eyes lead the head's gaze saccades plus
micro-saccades, and blink (dead: half-lidded), carried in the head bone matrix's spare bottom row (`packEyes`;
the skinning chunk zeroes it); hair (`peopleHair.ts`, pure, `tests/peopleHair.test.ts`) is a thin shell (`buildHair`: the volume, painted as the
dark depth of the hair) with locks grown over it in the worker: tapered ribbons seeded on the shell and traced along a
flow per style (`LOCKS`: from the crown whorl, off a parting, combed back, to a bun / ponytail, hanging under gravity
below `hang` with tips past the shell, coils for curls, short coils standing out of an afro, twists along cornrows),
roots under the shell so they layer, ends lifting and separating; opaque, no alpha (MSAA / TAA soften the tips); the
vertex shader turns each lock to face the camera round its centre line (half-width `aLock.w`; the shadow pass sees it flat), at
least ~1 px wide; strands / tone / salt-and-pepper greying painted in lock space (`aLock` = u, t, seed + shine x7),
two-lobe Kajiya-Kay along `aHairT`, light through thin ends, little sky reflection; the mid level is the same with
fewer wider locks (`buildHair(..., 1)`); under a hat / hood the covered locks get zero width (`hairCover`, coded in
the instance colour's red); one program, same draws; ~20-70k tris a near head (was 11-43k shell); roots on the scalp
under the soft hair line (`hairline` jagged + male temple recession, the same curve in `pplHairline`; fine short hairs
painted below it), short back and sides; `anthropometry.ts` `MESH` = what the base sculpt measures (the test re-measures it: nasion / subnasale / gnathion on the midline profile, nose length / lower face 0.7-0.97, the cornea only a few mm behind brow, cheek and nasion); face soft tissue: malar mound, cheek fat pad, a nasolabial roll, a chin with a mentolabial groove, lips with a cupid's bow (painted to match), per-person nose / lips / cheekbones / jaw / brow / eye tilt (`pplEyeTilt`) and youth fullness vs age sag in `peopleCloth.ts` `pplShape`'s head block; cloth in the
shader: `pplFolds` (fold / crease relief by garment and limb, faded out with pixel size), skin contact shadows at hems
and necklines, softer fabric sheen and capped saturation, sneaker soles / toe caps, ties; garments stand off the body in the vertex shader (`peopleCloth.ts` `pplGarment`: sleeves and trouser legs are tubes
round the bone line, read from the mesh's `aAux` = offset from the limb axis, with ends, cuffs, a trouser break; loose
tops fall from the chest, hems lip, open jackets over an inner shirt with lapels, collars, a hoodie's hood bump,
waistband / belt; the normal tilts with the offset; one sample at far LOD), fit (slim..oversized, `fitOf`) and
hood-up packed in the shoe code `o[15]` (code % 8, fit x8, hood x32); muted dye (`dye`: tops desaturated, trousers
dark); skin tones are `peopleLook.ts` `SKIN_RAMP` (linear, G/R and B/R near measured skin: no waxy pale pink); the player's shop outfit is a real garment set (`playerWear`: bomber, suit, hi-vis vest, hoodie...) on an
average build; standing people take their weight on one leg (contrapposto, `peopleGait` `restOf`) and keep a rest
habit for their hands (a hash: in the pockets / hoodie pouch, one pocket, clasped, behind the back, texting with
the phone in hand from `look.texting`, also the Pockets / Phone fidgets); people in vehicles are
the same rig, `poseSeat` (`PersonDraw.seat`: seated, pole, lever, at the wheel, car passenger): the cable car's crew
and riders from `seatedPeople.ts` (pure, tested; the car's baked figures are left out via `setHdRiders`), car and bus
drivers / front passengers in place of the `seatedHD` figures, which are only hidden), `vehicleHD.ts`
(extruded car body with wheel arches, glasshouse with tumblehome, pillars, doors, mirrors, lamps, plates, interior,
spoked wheels; `roundBox` replaces box() for the other body styles; lorries get a flat-faced cab-over cab with a
grille panel, low lamps, a deep bumper, entry steps, grab handles and mirrors on arms (`lorryCabHD`), heavies twin
rear tyres (`wheelHD(..., dual)`, in the wheel's own group), the fire engine a crew cab and its pumper body
(`fireEngineHD`), the ambulance a box module behind the van cab (`ambulanceModuleHD`); all into the kit's material
buckets, existing materials only), facade relief (frames, mullions, sills, bricks). Tower crowns' curtain walls (`buildingDetail.ts` `curtainMaterial`) are box-filtered by pixel footprint: 3.1 m lit offices
(occupancy per floor and 23 m zone) fade to the floor's and then the whole average, at the facade's lit-window level
(full-brightness 6.2 m blocks clumped into white patches far off under TAA). Warehouse windows are steel factory
sashes (`facade.ts` class `industrial`: 4 cm bars, panes nearly coplanar so the reflection doesn't jump pane to pane,
whitewashed lower rows / odd milky panes / pivot vents per window); their roofs are ridge-and-furrow gables inside the
walls (`landmarks.ts`); their street face gets a modelled roller loading door (`buildingDetail.ts` `rollerGeo`: ribbed slats, guides, housing, bollards; Low keeps `landmarks.ts`' flat box). Civic name boards on HD are a tray with stroke letters (`nameBoard`, `letterStrokes`, `tests/nameBoard.test.ts`) and a halo that only lights at night (`halos`: `nightGlow`, day 0); the hospital cross is an enamel panel, the clock tower and station tower get quoins, courses, louvred belfries and real dials (`towerDress`, `clockDial`), the station's great window bars; terraces' area railings use the balcony rail. Shop windows (`buildingDetail.ts` `shopGlassMaterial`, one program) are interior-mapped by what the unit is (`SHOP_GLASS_KIND` + the unit's seed as the fraction in the per-instance `aShop`: shelves + a window display, cafe / bar with tables, stools and a back bar, boutique rails + mannequins, office / bank desks and screens, gun wall behind bars, a showroom car, an empty unit); the instance colour is only the room's light (never a glass tint: clear glass, a hint of green). Dressing on the glass is diffuse under the glass's own reflection: posters, signwriting, roller blinds, an office's frosted band, a cafe curtain on a brass rod (bars, some diners), a Strip club's blacked-out vinyl with a pink neon cocktail glass, an empty unit's whitewash and letting bill. The reflection is the street (`bdStreetReflect`: facades across it with windows, lit at night, the pavement, the sky over the roofline; each pane a hair out of true), not one smear of the sky map. Stock (`bdShelf`) is packs with gaps, fading to an average under ~2 px.
Pitched roofs (Ultra / desktop High, `roofsHD.ts`, pure geometry tested in `tests/roofsHD.test.ts`): victorian gables,
canal houses (ridge back from the stepped gable), villa hip roofs, the two-tier flared pagoda roofs, the warehouses'
ridge-and-furrow bays, the clock tower spire, the civic pediments and the fort's barracks / hangar vault are built as
roofs (slabs with thickness and eaves, soffits, fascia, gutters, barge boards, ridge / hip caps, gable walls closed in
the wall colour, chimneys), merged per 540 m cell with ONE material (`roofCover`: covering kind, slope u / v and a
weathering seed in the `aCov` attribute: clay, slate, shingle, seam, corrugated, glazed, glass, brick, weatherboard).
Villas and canal houses lose cityMesh's flat parapet cap there. None of these roofs is walkable (flat decks only).
4096 shadow map over +-150 m, longer view (far 1700, fog x1.5), camera roll into corners.
Outlands (`src/render/outlands.ts`, Ultra and desktop High, renderer only, `tests/outlands.test.ts`): past the ground
mesh (`groundRect`) the land rolls into hills and ridges (farm patchwork, hedges, scrub, rock, forest), with ~11k low-poly
trees, farmsteads, pylons and a country road, all one vertex-coloured mesh (1 draw, ~300k tris, 1 program) whose first
row IS the ground mesh's edge (same vertices and heights); it falls into the bay (the ocean sheet runs on north and
south). Ultra: a ring just short of where the post chain reads depth as sky (`ringRadius`, ~1300 m) follows the camera
and stands up to the skyline beyond (`OutlandRing`, CPU-filled from a 48 m height grid when the camera moves).
Far cars (Ultra and desktop High): past `LOD_MID` a car is drawn from its kind's merged copy (`vehicleLod.ts`), drawn
instanced across cars (`carBatch.ts`, only programs the precompile built): one batch per kind and slot. A kind's
paints (colour, finish, wear, chrome) share one batch (`userData.batchFamily`), each car's look in instanced
attributes (`PAINT_LOOK`, from `userData.paintLook`; the paint shader reads them only when instanced: same programs); a
dented paint (own dent uniforms) keeps its own batch. The main pass and the shadow maps batch apart: one main batch
per part (no shadow, layer 0) whatever its cars cast, and shadow-only batches (`SHADOW_ONLY_LAYER` /
`SHADOW_ONLY_NEAR_LAYER`, on High enabled on the sun's shadow camera) with just the casting cars. Every plain part of a copy (any opaque,
untextured stock Standard / Physical look: trim, rubber, chrome, clear-coated black trim, lamp lenses, screens,
two-sided cabin trim) shares ONE material, `CAR_PLAIN` (`carPlain.ts`: colour, roughness, metalness, clear coat and
glow per vertex), the opaque lamp emitters one `CAR_GLOW`, a parked car's dark lamps one mesh; small parts sit at the
end of each slot and the far level draws a prefix (`Slot.far`), not a slot of their own. Anything in the car's own
colour stays per car. High keeps a damaged car (dents, parts, glass, holes, flats) on its own model.
Near cars (same settings, `carNear.ts`, `tests/carNear.test.ts`): an untouched car within `LOD_MID` (`nearUntouched`: no
damage, holes, dents, burn, roll, no door open or about to open) is drawn from merged copies of its OWN parts at full
detail (~100 meshes -> ~20 for a sedan): the model is cut into pivots (body, each spinning wheel group, a fork, turret,
gun) and each pivot's parts are merged in its space per material slot (plain -> `CAR_PLAIN`, glows -> `CAR_GLOW`, paint /
glass / textured / custom shaders keep the car's material; casters and non-casters apart), hung off the pivot so pitch,
roll, lean, spin, steering and the turret still move them. Merges are shared by hash of what went in (geometry, look,
placement); the body's per-car extras and plates are one small merge per car (freed in `releaseModel`); the switched
lamps merge per role and copy the look `carLamps` gave them every frame (`nearSync`; lamps disagreeing = back to own
meshes). A moving car past `LOD_MID` shows just its lamp copy (`NEAR_LAMPS`). Anything happening goes back to the own
meshes at once (they were only hidden). Occupants, riders, light bars, underglow, overlays, track links stay live.
Parts over `nearBuild.bigPart` (16k corners: a bus shell) stay live. Built in play, one car at a time in 3 ms slices a
frame (`nearBuild.sliceMs`, `mergeBudgetUsed`, shared with the far templates; the car stays on its own meshes till done;
60 ms a frame during the load's settle frames); shared copies no car uses are dropped past `nearBuild.cacheBytes`
(128 MB, refcounted). Load compiles only `nearProbeMeshes` (other slots use the cars' own programs). Merged meshes are
named `lod-part` (skipped by the lamp rig and hole targets). Dev: `game.view.mergeNear`.
Litter and wind (Ultra and desktop High, renderer only; pure rules in `litterRules.ts`, `tests/litter.test.ts`):
`streetLitter.ts` places leaf drifts in the gutters / against kerbs and walls (more under and downwind of trees,
`PREVAILING`), leaf scatters (parks: leaves, no rubbish), rubbish (paper, receipts, a cup, a can, a packet, a glove)
and cigarette ends by doors, bins, benches and bus stops, by district (`LITTER_DENSITY`), by hashes, only the gutter
strip of a road (`gutterWeight`); 6 InstancedMeshes in streetHD's hard material (no new program, no shadow casting)
refilled from 32 m cells when the camera changes cell. `windLitter.ts`: a pool of 40 leaves / paper / bags round the
player (`stepLitter`: skitter, gust hops, pile up at walls and kerbs, a little vortex now and then, car slipstream,
people scuff them; wet: stuck) in one more InstancedMesh; it drives `WIND_U` (the street trees' sway) and `HARD_WET`
(the hard material's low parts darken and gloss on a wet street) from `windAt` (gusts by noise; rain / waterfront
windier, fog calm). Dev: `game.view.cityView.litter`.
Interiors (`interiorsHD.ts`) stream per 96 m chunk: `stream()` once a frame from the renderer, 3 ms a frame (8 when a chunk
within 70 m is missing), ranked by distance to the camera's path over the next 3 s (`streamPlan.ts`, tested); a dropped
chunk keeps its parts as typed arrays (24 kept) so coming back only re-creates the instanced meshes.
Rooms are seen from outside only through their front doors (facade windows are the window shader, not glass), so a
chunk of rooms (Ultra / High `interiorsHD`, Low's furniture batches) is drawn only when the camera is in or right by
one of its buildings, or one of its doors is in view, faces the camera and has a clear line from it (`interiorCull.ts`,
pure + `tests/interiorCull.test.ts`: `packDoors` per chunk in `userData.doors`, `OccluderGrid` = 2 m cells wholly inside
a building with the roof height, desktop only; an alley never blocks). A streamed chunk keeps its never-drawn meshes
in the scene until three has drawn (uploaded) them once (`keepUndrawn`), so a door coming into view uploads nothing.
`game.view.cullRoomsOn` (dev switch), `roomsCulled`. The staged upload at load uses the distance alone. A door seen
from so far to the side that its jambs close it (`JAMB_B` + `JAMB_K` x distance in front: a 1.7 m gap in a 0.6 m wall)
doesn't count, so most doors along a street don't. The shops' floor rings go through the same test; fuel pumps have a
400 m range. Desktop facade and roof batches are chunked by `FACADE_CELL_HD` (360 m; boxes are cheap, draws aren't).
Measured (headless, Ultra 960x540, before -> after; main / shadow draws): Canal Ring 1261 / 717 -> 1003 / 555, downtown
avenue 955 / 542 -> 817 / 459, Wharf at night 1234 / 886 -> 1061 / 674, at a shop door 2123 / 533 -> 1686 / 451.

## High graphics (mid-range desktops)

`src/render/presetLook.ts` (pure, `tests/presetLook.test.ts`) says what each preset draws. Desktop High (budget
`DESKTOP_HIGH`: one 2048 sun map, 2048 ground canvases, interiors built within 120 m, 8 kept) gets Ultra's models and
materials: `vehicleHD` cars (near / far merges and the instanced far batch as on Ultra), the `peopleHD` rig, the
detailed city (facade relief, `buildingDetail`, `streetHD`, `interiorsHD`, HD ground / water / quay shaders, lamp-lit
ground at night from the lamp texture, no point lights), the detailed helicopter, and the plain sky baked into a
PMREM reflection map (`scene.environmentIntensity` `HIGH_ENV`, hemisphere light x `HIGH_HEMI`). On a clear day (`dayFactor`) `HIGH_DAY` scales
the sun, the hemisphere fill, the distance fog and the exposure (`game.view.highDay`). The plain sky's day cycle (Low / Phone / High: dome, sun / moon, hemisphere) is
`skyKeys.ts` (pure, `tests/skyKeys.test.ts`: keyed to the real sun elevation, no magenta cast, dim at the sun / moon swap). Shadows: the small
casters Ultra keeps for its near cascade cast into High's single map, PCF radius `HIGH_SHADOW_RADIUS`. Small detail
is drawn over a shorter range (`hdDetail.range` = `HIGH_DETAIL_RANGE`: buildingDetail ranges, streetHD LOD switches)
and cars switch level of detail nearer (`HIGH_CAR_LOD` x `LOD_MID` / `LOD_FAR`).
Drawn straight to the canvas (canvas MSAA, ACES): no post chain, physical sky, cascades, street-lamp lights or
boosted glows. High on a touch device (an iPad) keeps the old box-built High. Measured in headless SwiftShader at
960x540 over 7 spots: ~2.3 s/frame vs Ultra ~3.5 s (old High ~1.2 s), ~860 draws / 6.7M tris / 1.7M shadow tris vs
Ultra ~1100 / 8.1M / 3.5M and 30 post passes; 170 programs (Ultra 202, old High 44), none compiled in play.

## Mobile (phones / tablets, landscape)

- Touch controls only switch on for a coarse pointer (or the first real touch); desktop never builds them. They feed
  the SAME `InputFrame`: `InputManager.virtualKey/virtualTap` (keys) + `touchHook` (analog stick / pedals) + `mouseDX/DY`
  (look) + `wheel` (map pinch). Pure mapping in `src/core/touch.ts` (tested in `tests/touch.test.ts`); DOM in
  `src/systems/touchUi.ts` + `touch.css` (all scoped to `body.touch`, safe-area insets via `env()`).
- Left thumb: floating stick (rim = sprint; driving: steer, push well up/down = gas/brake). Right thumb: drag to look,
  FIRE (drag it to aim too), JUMP, AIM toggle, WEAPON (tap next / hold holster); driving: GAS, BRAKE, DRIFT, HORN,
  RADIO, Exit. F/E/T/G buttons appear only while the HUD prompt names that key (read from its `<kbd>` tags, labelled
  with the prompt's verb). Pause / map / phone / inventory beside the minimap. Shop and locker rows, the phone (tap an app or a tab; tap a
  row, tap again to confirm; swipe sideways for tabs; on touch it is centred, full height and never scaled, 12 px text
  floor, 44 px rows, back and ✕ in its top bar) and the full map (drag, pinch, ✕) are tappable (44 px rows; shop rows: tap selects, tap again buys; T at the locker opens the
  inventory screen on the locker). Inventory screen on touch (`inventoryUi.ts`, pointer events
  only, rule pure in `inventoryTap.ts` + `tests/inventoryTap.test.ts`): tap-tap: tap a thing, then a key (full or empty),
  the Backpack or the Locker / Home stash column (lit up); lists swipe-scroll, a sideways drag still drags; fills the
  safe area at 852x393. With a mouse a click on a full key still just selects it.
- Graphics preset "Phone" (`src/render/mobilePreset.ts`): Low + pixel ratio 1.3 with an FPS governor (0.75-1.5).
  Auto-selected on touch devices unless a setting was saved; Ultra never auto-enables.
- Boot breadcrumbs (`src/render/bootTrail.ts`, pure + tested; GPU tally `gpuTally.ts` while starting): every startup step
  (the simulation's city build, context caps, city meshes, each shader batch, each post pass, reflection map, uploads,
  warm-up, first seconds) is written to localStorage before it runs; the trail starts before `new Simulation`.
  Crash guard (`bootGuard` in `mobilePreset.ts`, tested): every start on a touch device (Ultra on a desktop) leaves a
  mark cleared after `BOOT_OK_AFTER` s of play; a mark found at the next start = it crashed: the start screen says in one
  line what this start does and where the last one stopped (`crashNotice`), and it goes one step lighter: Ultra ->
  Phone / High, High -> Phone, Low / Phone -> Phone in safe mode (`SAFE_MODE`: pixel ratio 1.0 (0.6-1.1), view and
  car / room draw distances x0.8, rooms' dressing left out (solid pieces as plain boxes); stored `bra6-safe-gfx`, shown
  as "Phone (safe)" in Settings, picking any preset leaves it). The trail is in `game.bootTrail.text()` / F3; a crash
  inside an Ultra pass that can go (GTAO, SSGI, TAA, film, bloom, reflection map) switches it off for later Ultra
  starts on that device (`bra6-ultra-skip`). Ultra on touch: no MSAA (TAA), half-float exposure target, the post chain
  built one pass a frame (`budget.progressivePost`).
- Memory on touch (any preset gets the phone budget, `ultraBudget(touch)`): the city goes to the GPU in 24 MB stages
  behind the loader (Low / Phone too: `precompile`'s Low path, only what can be drawn from the spawn), canvas textures
  free their pixels once uploaded (`canvasFree.ts`: the city's signs whenever they first upload), and static chunked
  batches (furniture, floors, facades: `userData.staticInstances`) drop their JS instance arrays once uploaded. Load
  peaks to keep down: the ground (`terrainCut.ts` shares vertices and writes typed arrays: 1.27M -> 0.62M vertices,
  49 -> 29 MB; `groundPlane` replaces PlaneGeometry's JS arrays) and `BoxBatch` (flat Float32 / hex arrays, no Matrix4 /
  Color per instance). Measured in headless Chromium at 852x393 @3x (Phone): renderer process peak ~850 -> ~630 MB,
  GPU tally ~82 -> ~64 MB; JS heap after load ~90 MB (the simulation ~55 of it). City build on Low/Phone: ~22 MB
  of geometry. Probe scripts: drive a car across districts and step into buildings, sample `ps` RSS + CDP heap.

## Source layout

- `src/core/` — math (AABB, slab ray tests, cones), seeded RNG, fixed-step loop, input
  (`InputFrame` snapshot + browser `InputManager`), player mode state machine
  (`onFoot → entering → driving → exiting`), typed event bus.
- `src/world/`
  - `city.ts` — procedural grid city, 24x24 blocks (`BLOCKS`): roads (every 3rd is a 4-lane avenue),
    blocks, 9 districts, beach/ocean, props, traffic graph (intersections) + pedestrian graph
    (sidewalk corners), traffic-light timing, loot spots, inland water. Everything collidable is a `Solid`.
    The original city is the 8x8 core at blocks `CORE_X..+7`, `CORE_Z..+7` and keeps its old world
    coordinates (roads are laid out so the core stays centred on the origin). Around it: Canal Ring
    (Amsterdam-inspired: narrow gabled brick houses, canals every 3rd block row with road/pavement
    bridges), Westgate (London-inspired: brick terraces, the River Wend, the clock tower, the army base in
    the south-west corner), Palm Crest (Beverly Hills-inspired: villas on lawns with pools and hedges,
    hills, two lakes); the docks and the Wharf stretch along the coast. Water (`city.water`) sits
    `WATER_DROP` below the street behind 0.6 m quay walls (canals, the river, the docks; lakes and ponds have
    natural banks, below); `waterLevelAt` / `waterAt` / `isBridge`.
    Hardcoded road indices for the core are offset by 16 (x) and 8 (z); pick random spawn nodes from a
    ring near the player (`nodesNear`), never from the whole map.
    Not a uniform grid: block depths vary outside the core (`GAPS_X` / `GAPS_Z`, the core keeps 60 m).
    `SUPERBLOCKS` merge blocks between avenues into Mirror Lake (6x6 blocks, the inner avenues closed: a
    ~450 m natural lake with bays, two wooded islands, a shore path, five moored boats, lake police at 3+
    stars), Crest Reservoir, Founders Park (pond), Kingsmere Common and Tulip Green; streets inside are closed.
    About 12 side streets in the old neighbourhoods are pedestrianised (paving + trees). Closed stretches
    are in `city.closed` (`segmentOpen`, `closedAreas`): no traffic edge, not `isOnRoad`, painted as lawn
    or paving; junctions with no links left are skipped by `graph.nearest` and `nodesNear`. The River Wend
    (block row 5) runs right across the city through the docks and out across the beach into the bay.
    Canals and the river are split into one water region per block, each a little below the street there
    (levels step under the bridges); compare water bodies by `name`, and only `moor` stretches get boats.
    **No water is a rectangle**: every `WaterRegion` has an exact outline (`shape`, polygon + island
    holes; `box` is only its bounding box) and `waterAt` / `waterLevelAt` / quay walls / the minimap /
    the water meshes all use it (`src/world/shapes.ts`: `blob`, `inShape`, `edgePieces`). The ground mesh is cut along
    every outline (`terrainCut.ts` `cutGround`, `tests/groundWater.test.ts`): the bank is the terrain right to the
    edge, the bed `WATER_BED` under the surface, and the quay wall (`cityMesh.ts` `quayBox`) covers the step.
    **Lakes and ponds have no walls** (`src/world/lakeShore.ts`, pure, `tests/lakeShore.test.ts`): Mirror Lake, Crest
    Reservoir, Founders Pond and Crest Lake carve a bank into `city.terrain()` itself (a `ShoreField` per lake: 2 m
    grid of signed distance, bank width, steepness): the park slopes down to the waterline (width by the drop and a
    seeded steepness round the ring, at most `BANK_MAX_SLOPE`; `fitShore` pulls the outline in where the bank would
    not fit in the park, keeping the drop) and a shelf runs under the water to `BED_MAX`. So walking, cars, props,
    the camera clamp and rain all follow it; lake water shallower than `WADE_DEPTH` is wading, you walk out anywhere
    (`city.onBank`, `lakeOnLine` keeps AI shortcuts off the water). The ground mesh pins the cut to the waterline and
    to `shoreContours` (bank / shelf lines at the terrain), sand / pebbles / mud band (`shoreBand`), reeds and rocks
    in the deck batch: no new draws or programs. A lake's park is one lawn (`city.lakeParkKind`, painted the same): gravel only
    on the shore path and the paths in from the corners (`city.lakeSpurs`), no block pavements or corner paths down the bank.
    Rain lands on what is drawn (`render/rainFloor.ts`: roofs, the water, decks, the shore shelf) and is never drawn
    in a room (`render/rainCover.ts`, `tests/rainCover.test.ts`: a 0.5 m grid of roof heights round the camera, rebuilt
    every 8 m; a streak in a footprint under its roof, or over the building the camera is in, is dropped: Ultra's GPU
    streaks read it as a small float texture in the same shader, Low / High test their CPU streaks and splashes), so
    indoors the rain is cut at the walls, not faded out, and the street still rains through the door. Canals and the
    river bend and change width between bridges (`city.bandShape(bx, bz)`: centre line `zc(x)` and
    `half(x)`, straight under the bridges at both ends; the river swings 9-14 m in Westgate and flares
    out across the beach at its mouth); lakes and ponds are seeded blobs with bays. Boats moor at
    `city.berths(w, n, ...)` and you step ashore at the nearest dry, clear spot within `LANDING_REACH`.
    **The grid is broken up** (`src/world/roadPlan.ts`, fixed like the superblocks, laid out by
    `planStreets` / `applyPlan` / `planTraffic` / `planPedGraph` in city.ts with their own Rng streams, so
    the rest of the city is unchanged; `tests/roundabout.test.ts`, `tests/cityplan.test.ts`):
    - Five **roundabouts** (`ROUNDABOUTS`, `city.roundabouts`) at avenue crossings: a kerbed, planted island
      (`RB_ISLAND` 7 m, `raisedAt`, grass; a fountain / statue / obelisk solid in the middle), a one-way
      ring of 8 nodes (`RB_NODES`, island on the driver's left, `city.ringOf`), no lights
      (`lightPhases` 0). Arms join at `mergeA` and leave at `exitA` (`LaneSpec`s in `city.laneSpecs`:
      `laneGeometry` reads them first; ring edges carry a `RingArc` and progress is by angle).
      Traffic slows to `RB_SPEED`, gives way at the line to anything on the ring coming round
      (`ringTrafficFor`, brakingFor `'yield'`), follows the circle (no grid turn arcs, overtaking or
      going round people on the ring), signals right before its exit; police A* uses the same edges
      (no turn penalty on the ring). Pedestrians cross the arms set back `RB_CROSSING` m on a gap in
      traffic. No parking near them (`noParking`).
    - **The Parade**, a diagonal boulevard (`BOULEVARDS`): its own traffic edges across four junctions
      (5/6-way, three light phases: `LIGHT_CYCLE_3`, axis `'d'`; `TravelAxis`), 18 m with 5 m walks; the
      buildings it cut through were removed and the cut blocks refilled with frontages facing it
      (still walk-in). `city.signals()` lists every signal head (one-way and diagonal approaches too).
    - **Civic landmarks** (`LANDMARKS`, `city.landmarks`): City Hall with its plaza, the Westgate Law
      Courts, Central Station (forecourt), Dogpatch Arena, the Crest Galleria (car park) and Wend General
      Hospital (a hospital location). Each spans two blocks and the street between (closed: `'civic'`),
      is a real walk-in building (`landmarkInterior`) and is labelled on the full map.
    - Cul-de-sacs (`CULDESACS`: a road stub with a turning bulb, footpath beyond), staggered junctions
      (`STAGGERS`: a side street closed on one side so it jogs) and one-way old-town lanes (`ONE_WAY`,
      `city.oneWay`). Off-grid road and paving queries go through `planRoad` / `planPaved` behind a 16 m
      cell mask (`planMask`), so `isOnRoad` stays cheap.
    - Drawn: `src/render/planPaint.ts` (ground canvas on Low/High, the mask on Ultra), the Ultra ground
      shader's plan uniforms (fixed array sizes: the program never changes), `landmarks.ts` (civic
      buildings and monuments), the minimap (discs, the boulevard, landmark squares).
  - `coast.ts` — the coast is a curve, not the line `beach.maxX`: `city.coastX(z)` (= `beach.maxX` +
    `coastOffset(z)`): Gull Head (a broad headland with a hill, in the north), Rook Point (a rocky point
    in the south), Shell Cove and Driftwood Cove, a long gentle wave; it stays put round the pier and
    marina. `coastGLSL` gives the ground and bay shaders the same line. The bay is water east of
    `coastX(z) - 2.5`; cars are clamped at it (the map edge, `clampToBounds`, is invisible and soft for vehicles: `mapEdge` in `vehicle.ts` takes the velocity into it away and turns you along it, never any damage or jolt at any speed; `tests/mapedge.test.ts`; cars reach `CAR_SEA_REACH` into
    the bay, where they sink: see "Cars in water"); `bounds.maxX` is the furthest point of land. Woodland
    clumps (tree props) grow outside the west, north and south edges and on the headland and the point.
  - `interiors.ts` — **every building is hollow and walk-in**: four 0.6 m walls, a 1.7 m door facing
    the street (too narrow for cars; bikes fit), a lintel, an upper-floor "core" from the plan's ceiling, and
    furniture by interior type (store, bank, gunstore, dealership, hospital, police, diner, club,
    office, apartment, warehouse, boutique). Invisible `doorway` solids block only vehicles.
    `dressing.ts` (pure, own seed per building) then dresses every room by kind (and the landmark halls,
    bait / pawn / fish shops): big pieces are solids (`city.dressed`), clutter is render-only and
    rebuilt on demand (`city.dressing(i)`). Floor pieces keep off the way in, counters, clerks, machines,
    safes, beds, handlers and the room points; a flood fill from the door drops any piece that cuts
    off a place reachable before (`tests/interiorDressing.test.ts`). Drawn from `render/decorLooks.ts`
    (High: a few boxes per piece, Low/Phone: one box per big piece, both in the per-chunk furniture
    batches, no new draws; rugs and floor decals lie on the floor slab (`FLOOR_TOP`), civic halls have their
    own floor colours (`LANDMARK_FLOORS`); Ultra: `interiorsHD` builders and materials, no new programs).
    Nothing drawn outside may reach into a hall: the station's vault is built cut at the roof
    (`vaultGeometry`; the whole cylinder's ribs were solid discs across the concourse, a black view).
    **Floor plans** (`floorPlan.ts`, pure, own Rng per building: `planSeed`; `tests/floorPlan.test.ts`): every
    ground floor is split into rooms (`b.plan`: rooms with a role, partition walls, doors; `b.room` = the room
    the front door opens into, symmetric about the door: the shop / home maths (markers, clerks, counters,
    customers, the locker, handlers, hiding) runs in it). Homes (3.0 m ceiling, `HOME_CEILING`): a studio, rooms
    one behind the other (narrow houses), or a hall with living room, kitchen, bedroom (the double bed:
    `plan.bed`, sleep at `plan.bedSide`), bathroom, study / second bedroom; a big footprint gets a shared lobby
    (mailboxes, stairs, lift, the other flats' closed doors) with one flat behind; a wide shallow one is sealed
    to a terrace house. Shops, diners, clubs, offices, gun stores, warehouses: the front of house capped to a
    believable size (`SHOP_CAP`, the rest sealed as the units next door), a staff door (`plan.staffDoor`) to a
    back strip (stock room / galley / staff room / office, a WC in a corner); banks, the hospital, police,
    dealerships, halls and the Strip's club stay one room. Partitions are sim solids (kind `'partition'`,
    0.12 m, a lintel over each 0.95 m opening): they block people, rounds and sight (`lineOfSight`); safes
    (`plan.safe`), beds and every room are reachable from the door (flood fills in both tests). Foot routing
    goes door to door (`planStep` / `navigation.ts` `planWay`); raids sweep every room (`search.ts`
    `roomPoints` = `planSpots`; customers use `frontPoints`). `dressPlan` (dressing.ts) furnishes each room by
    role at real sizes (2.1 m sofa, 1.25-1.6 m TV, 1.4-1.8 m bed, kitchen runs with the fridge at the end,
    bathroom suites, stairs / lift / mailboxes, stock shelving, galley grills), a picture / rug style per room
    (`Piece.variant`). Drawn: Ultra / desktop High room by room (`interiorsHD` `planShell`: per-room floor,
    ceiling at the plan height, walls lined in the room's own paint, skirting, cornice, cased openings with a
    threshold, closed flat doors, front windows with blinds or curtains, one light fitting per room by role),
    each part lit by its room's zone (`roomZones.ts`: lamp kinds 12-16 = kitchen spots, bathroom tube, bedroom
    pendant, hall dome, back-of-house batten; roomB.y carries the low-ceiling and no-window bits; people too via
    `roomLight.ts`), floors / walls by role and room seed (tiles, mosaic, carpet, boards, terrazzo, wallpapers),
    art and rug styles from the print / rug thickness (no new programs); Low / Phone / touch High: partitions in
    the furniture batches, a floor colour per room (`ROLE_FLOORS`), the ceiling at the plan height.
  - `locations.ts` — picks buildings for stores, the bank, gun stores, dealerships, hospital and
    police station; CCTV cameras mounted inside.
  - `graph.ts` (A* waypoint graph), `spatial.ts` (static uniform grid for solids; `forEachAlong` visits only the
    cells a segment crosses: sight lines and rounds use it; `forEachSolidNear` has its own split, shells on 24 m
    cells and room furniture / partitions on 6 m, `tests/spatialAlong.test.ts`).
- `src/player/player.ts` — on-foot controller (walk/sprint/jump, collision), 13 weapons with distinct
  damage/rate/spread/pellets/explosive/zoom/mobility, buffs (speed/jump/disguise/adrenaline).
  On-foot collision is `src/core/footCollision.ts` (`sim.footWorld`): every collider is a box with a top (solids,
  planters/benches, cars as body + cabin from `vehicle/bodyBox.ts`, whose drawn heights bullets and seated occupants use
  too), sub-stepped, 0.35 m step-ups, you stand on tops, sprinting/jumping into 0.5-1.3 m with room beyond vaults
  (`player.vault`) and a jump at a car roof climbs onto it. A vault still under way is dropped the moment anything takes
  you off your feet (a car, the bus, the metro, a ladder, the water): left on you it resumed when you next walked,
  carrying you back to where it began (`tests/exitteleport.test.ts`).
  Magazines (`src/player/magazine.ts`, `MAGAZINES`): reserve ammo is unlimited, each gun has a realistic mag and
  reload time (pump shotgun loads shell by shell, fire interrupts); R reloads on foot (radio only in a vehicle), firing
  empty auto-reloads; switching / vehicles / knockdown / swimming cancel. Officers and armed NPCs reload too (per-id,
  no Rng draws). Events `reloadStart` / `reloadShell` / `reloadEnd` / `dryFire`; `player.reload` for a future pose.
- `src/vehicle/` — `specs.ts` (20 vehicle kinds incl. bike, bus, armored van, 3 police kinds) and
  `vehicle.ts` arcade physics: bicycle-model yaw with a grip-limited yaw cap, velocity that lags the
  body (slip), handbrake drift, nitro, crest airtime, sub-stepped building collision with damage,
  vehicle–vehicle impulses (PIT spin), visual pitch/roll. A slide never stops dead: sliding tyres keep ~80% grip
  and the tyre model runs sideways/backwards too (kinematic model only below ~4 m/s total speed); bikes use a
  grip-capped lean model (`bikeLateral`): stable, no slides, tight low-speed turns.
  The player's tyres break away gradually (`BREAK_SPAN`: the force rounds over into its peak), and the car (not bikes;
  traffic and police keep the sharp knee and plain rack) gets driving help: `playerSteer` (rack speed by kind, `steerQuickness`:
  sports quick, trucks slow; unwinds `STEER_RETURN`x faster), full lock at speed = what the tyres can use
  (`gripLock`; the handbrake brings the full rack back), counter-steer help (`COUNTER_STEER`), a spin guard
  (`SPIN_GUARD`, not with the handbrake) and slide recovery (`SLIDE_RECOVER`: none with full lock into the turn, so
  a drift can be held), and a sport ESC (full power up to ~11 deg of slide). `v.wheelAngle` is the real front-wheel
  angle. Body pitch (+ = nose down) and roll (+ = left side up: leans out of a turn) scale with
  `suspensionSoftness`. The chase cam leads into turns and swings with a slide (`chaseYawTarget` in
  `chaseFollow.ts`). Harness: `tests/handling.test.ts` + `tests/helpers/handling.ts` (`HANDLING=1` prints a table).
  A hillside's cross slope (`sideSlope`) pushes cars sideways only on loose ground for the player's car and police
  cars (paved roads hold them straight, so a pursuer handles like the car it chases); ambient traffic feels it
  everywhere and steers against it (`steerTowards`' slope hold, sized by `sideSlope`).
- `src/ai/` — `traffic.ts` (right-hand lanes, lights, obstacle braking, panic, unstick, pull over
  for sirens; a car crawling while pointing well away from its edge for `LOST_AFTER` s, e.g. swerved into a
  side street, takes the street it is in: `rehome`). No gridlock (`tests/gridlock.test.ts`, watch helper `tests/helpers/gridlock.ts`): a car waits at
  the line while its exit past the junction is queued (`exitBlocked`, brakingFor `'box'`; not for a car waiting on
  us); two stopped cars in each other's way (nose to nose, or across each other in the box, e.g. opposing left
  turns) are a standoff: `givesWay` picks the one to back off and hold (sirens, police and the player go first, then
  the lower id), head-on the other keeps right and edges past (`dodge`); if neither can back up, it's overtaken like
  a parked car. Overtaking an empty car or wreck: stopped cars across the road only count if they overlap the
  passing line, and one left just short of the stop line is passed through the junction after a while (`squeeze`).
  A car wedged at an angle (swung wide, half pulled out) backs off and re-aligns; repeated unsticks back off further
  (heavies longer). People only block from in front of the bonnet (not pressed against the doors at a crossing).
  Someone standing still in a lane (the player or a pedestrian; not someone crossing) is gone round: see "Traffic
  manners". `peds.ts` (wander/idle/flee/cower/watch/call/fight, clerks, wait at crosswalks for the
  lights), `navigation.ts` (road routing with turn penalties, lane discipline, corner braking,
  wall "whiskers", three-point turns; foot routing through doors and along sidewalks),
  `police.ts` (patrol / pursue / search / roadblock / leave, PIT aim, drive-by fire, cops on foot,
  helicopter with spotlight: `heli.ts`, needs a real 3D line of sight).
- `src/systems/` — `wanted.ts` (0–6 stars, heat, escape timer), `detection.ts` (witness / CCTV /
  police reporting), `shop.ts` (catalogues), `hud.ts`, `minimap.ts`, `audio.ts` (DOM/WebAudio: effects, city soundscape, generative car radio on R), `news.ts`
  (local news feed, pure), `dialogue.ts` (talk / provoke, pure).
- `src/game/simulation.ts` — the orchestrator: owns all state, crimes, interactions (rob, mug, loot,
  shop), spawning/despawning, scoring, death/arrest/respawn.
- `src/render/` — Three.js only: instanced city (`cityMesh.ts`, window shader), vehicle models,
  instanced people, sky + day/night cycle, effects (tracers, explosions, skids, smoke), camera rig
  with spring arm. Camera collision is `src/core/cameraClear.ts` (pure, tested): a sphere the size of the
  near plane's corners swept from the target, so the frame never shows through a wall; it pulls in at once
  and eases back out (`easePull`), and the lagging chase cam is re-checked against walls each frame. Pulled in to the
  player's head (a small room), the player model is left out (`bodyTooClose`: within 0.55 m of the body's axis, back
  at 0.7 m; never at the normal arm lengths), so you see the room from their eyes, not the back of their neck.
  The renderer's camera world is the sim grid plus render-only relief the camera must not enter (`withCameraExtras`,
  `CityView.camRelief`: the HD shopfront frames, roller-door housings), so it never sits inside a 0.5 m shopfront.
  Ground: `src/core/cameraGround.ts` (pure, tested) keeps the near plane's corners, edges and centre 0.25 m above
  the DRAWN ground (the terrain mesh's own 4 m triangles, `TerrainView.grid`; skipped inside buildings): the
  renderer lifts the final camera (after the chase lag and shake) by `groundLiftNeeded`, eased by `easeLift`
  (fast up, slow down, never left with the near plane under the surface).
- `tests/` — Vitest: wanted escalation/decay, detection fairness, enter/exit state machine, traffic
  routing & lights, vehicle physics, city generation (walk-in doors), end-to-end simulation.

## Crime detection rules (keep these fair)

Police never react to a crime they could not know about:
1. **Police saw it** (car/foot cop view cone + 3D line of sight, or heli spotlight) → instant report and
   a live fix (pursuit).
2. **CCTV** camera cone + line of sight → report after 1.5 s unless the camera is shot first.
3. **Civilian witnesses** (view cone + LOS; gunshots are heard within 26 m) stare to identify the player
   (awareness meter), then flee and phone it in after 4–7.5 s. Killing or intimidating them (aim
   close) stops the call; breaking LOS early drains awareness.
3b. **Ear witnesses**: up to 3 people within `EARSHOT` (55 m) who only heard shots / a killing / an
   explosion phone it in too, but with no description. If the first report of an episode has no
   description, `sim.anonymous` is set: stars and a search, but officers who see you do NOT chase
   (no live fix) unless you give yourself away (`givingYourselfAway`: gun out, shot in the last 8 s, a
   reported stolen car) or a later report describes you (a witness who saw you, CCTV, police). An ear
   witness who gets a look at you within 22 m while on the phone can describe you. A disguise kit
   bought mid-search (under 5 stars, not in sight) makes you anonymous again. Calls (and footage) about
   things before the disguise describe your old look: they don't make you un-anonymous (`disguisedAt`).
4. A witness/CCTV report gives stars but only a **search area** at the crime location, not a live fix.
Disguise kit makes the player look 1.7× further away to witnesses and to police without a live fix.
6. **Bodies get found.** An unwitnessed killing gives no stars, but the body stays (up to ~6 min) until a
   passer-by phones it in (4–7.5 s later, unless something happens to them) or an officer sees it. Police
   then canvass the area for 3 min with no suspect: an officer who sees you with a gun out, or hanging
   around the body, makes you the murder suspect (2+ stars, live fix). A driver or passenger killed in their
   seat is a body too (`seatBodyKey(vehicleId)`, seen through the glass within 9 m; dragged out it stays on file);
   dead officers stay at 0 stars like anyone; gang members never phone a body in. People inside a vehicle that
   goes up die with it and lie by the wreck; every death in a blast that was your doing (you hit it lately, or
   its fire was yours) is your killing, one `pedKilled` / `policeKilled` per victim.
7. **Descriptions.** If anyone reported you during a chase, the police keep your description for 4 min
   after you escape: an officer who gets a good look (cars 30 m, on foot 22 m) recognises you. A
   disguise kit clears it.
5. **A drawn gun is itself noticed** (`brandishing`, one star if reported). The player starts holstered
   (`Unarmed`; the pistol is on key 2). People who see a gun stare, back off, cower or run.
8. **Plates.** An incident carries the vehicle involved (`Incident.vehicleId`: any crime done at the wheel, a
   carjacking, a theft); a report WITH a description puts that plate on `hotVehicles` (heard-only calls don't).
   Police cars and the patrol boat are hot the moment you take one (and the body shop won't respray them). A driver
   who just got out (crash, road rage, wounded, thrown off: `owners`) and sees you take their car reports theft.
9. **Self-defence.** Hitting back at someone attacking you right now (in a fight with you, hit or shot at you in
   the last `SELF_DEFENCE_WINDOW` s) is no assault or killing charge (the gunfire still is); once they run it is.
   One assault per victim per 6 s (`freshHit`), civilians, officers and a police crew behind glass alike.
10. Gunfire and blasts that aren't yours (police, armed civilians, tank shells, wrecks) scare people within
   earshot (`sim.alarm`), with no crime and no call about you.
11. Low-heat crimes: `trespass` (2 s in someone else's flat, where someone is sometimes home, or an office /
   warehouse with a gun out or while wanted; shops, diners, clubs are public), `burglary` (a flat's safe; your
   own safe gives nothing), `vandalism` (shooting out CCTV or a parked car's windows).
12. **Recognised fugitive** (`src/ai/fugitive.ts`, `sim.stepFugitive`, `tests/fugitive.test.ts`): while you're wanted,
   ordinary civilians and clerks who SEE you (the witness cone + LOS, `streetSight`, smoke, the disguise's 1.7x)
   know you: within `RECOGNISE_RANGE` by stars (1-2: 6-8 m and only with a description, never while `anonymous`;
   3-4: 18-22 m; 5-6: 30-34 m), in the same building from any facing at `ROOM_RANGE` (20 m; 9 at 1-2) and quicker
   (`recogniseTime`). Once per person per wanted spell (`PedState.knowsYou`; scanned every 0.25 s, sight test only
   in range), reaction by hashed roll (`fugitiveReaction`, no Rng draw): most run (outdoors to a doorway; indoors out
   of the door, or if you block it cower / back off to the far corner), timid ones cower, clerks cower at the
   counter, a wildcard may stand and say so, an armed brave one may step in ONLY through the hero rules. 45%
   (`SIGHTING_CALL_CHANCE`) of those who get away phone in a **sighting** (`detection.sighted`, at most 2 at once):
   like a witness call (once out of your sight, 4-7.5 s, dropped if killed or intimidated), but NOT a crime:
   `applySighting` moves the search area (and direction) to where you were seen; no heat, stars, news or live fix;
   nothing at 0 stars or with a live fix on.

## Police response

- Every unit is dispatched from one of three police stations: it pulls out onto the street in front
  of the station nearest the job and drives back to park when done. The helicopter takes off from and
  lands on a station roof. Roadblocks are cars sent ahead, only if they can beat the suspect there. From 3 stars
  (`FIELD_UNIT_STARS`) a patrol already out on the streets can join instead (`spawnFieldUnit`: a road out of your
  view and line of sight, at least `FIELD_UNIT_MIN` 150 m from you; it belongs to the nearest station): back-up when
  the station is over `FIELD_STATION_FAR` (450 m) from the job, and blocks no station car could reach in time.
- The response builds up: one car first, one more every ~7 s up to the star level's number (spawns at
  least 2.5 s apart). Two killings plus gunfire is two stars even with a record. A car chase at 1-2 stars builds up
  faster (every ~4 s) and gets one extra car once it has run 30 s; a fast getaway car (sports class) mostly gets
  interceptors. No car pulls out of a station in plain view of the suspect within 70 m (it waits till you've passed).
- Rounds that hit your car (`src/vehicle/bullets.ts`) hit the side facing the shooter: bodywork (a hole,
  a little damage), a tyre (bursts), the engine from the front (less power), the tank from the back (it
  leaks fuel) or a window (it shatters). Only a round through a window can hurt you. Bullet holes and
  broken glass show on the model. Never below the 16% fire floor. Ducking while hot-wiring: only ~30% of
  rounds through the glass reach you.
- NPC and police fire is a real round (`sim.npcFire` -> `traceRound`): aimed at the body (not the feet), a miss
  flies on past you, and it stops at the first thing on the line: buildings and furniture/counters, the ground,
  standing hedges, rooted props (`StreetProps.rayBlock`, by real trunk/pole radius), vehicles at their drawn
  heights (`rolledBody` for a tipped car), people. Tracers end at the impact. A round that hits a bystander or
  another car (glass, occupants, parts via `roundIntoCar`) is never your crime. Per-gun damage and range
  falloff in `src/player/incoming.ts` (`NPC_GUNS`: pistol / shotgun / rifle (SWAT, soldiers)). Helicopters never shoot.
- Rounds that hit you land on a body part (`playerPartAt`, `PLAYER_PART`: head x1.8, unarmoured); arm / leg
  wounds shake your aim / slow you (`woundPlayer`, heal in `WOUND_HEAL` s). Armour soaks by kind (`ARMOUR_SOAK`:
  rounds 70%, blasts 40%, falls / crashes / run-overs / fire 0%). Falls over `FALL_HURT_SPEED` hurt (cause 'fall').
- Tanks shrug off small arms (`smallArmsProof`); armored vans / SWAT trucks have bullet-resistant glass
  (`bulletResistant`, 25% through). Your rounds on other cars use the same part model as theirs on yours.
- Blasts are 3D (`explode`, `blastExposure`): a wall between halves them to `BLAST_BEHIND_WALL`, a floor / roof
  blocks except right next to it; people inside a vehicle are shielded by its kind (`blastShelter`: tank 0,
  armoured 0.25, car 0.5, bike / jet ski 1). Blasts flatten hedges, throw street props and debris (which hurt
  people: `strikeAlong`), destroy CCTV in reach and knock people down. Your own car going up kills you (bike /
  boat: thrown, badly hurt).
- Driving is never a crime: no nitro (real cars), no speeding / red-light / phone stops
  (`MOVING_VIOLATIONS = false`), no reckless-driving charge for clipping cars. Running people over is.
  In a car only crashes with a jolt over `CRASH_HURT_JOLT` (14 m/s) hurt you.
  Motorbikes have no cap (`src/vehicle/rider.ts`): scrapes under ~20 km/h, thrown off from ~25 km/h, badly
  hurt at 40, usually dead at 70+ into something solid; a car hitting you knocks you off. NPC riders are
  thrown off too and hurt like a pedestrian hit (`throwRider`).
- Officers are proportionate and smart (`tests/policesmart.test.ts`): below 3 stars they only shoot at a dangerous
  suspect (`sim.isDangerous()`: gun out, shooting in the last 30 s, a killing in the last 2 min, but not someone you ran down: `crime(..., { byCar })`), whatever your record (`lethalFrom`); an unarmed driver is
  chased and arrested, not shot. Below 3 stars a pursuer shadows your car at `followGap` (22 m at 1 star, 16 m at 2)
  instead of tailgating; PIT from 3. Police cars don't use nitro either. Crews get out only once your car has been
  stopped 2 s (`intel.stoppedFor`), and if you drive off they run back (`sim.copCar`, `unit.recall`), get in and carry
  on; they also get back in before driving home. A caller who saw you leave gives your direction of travel
  (`sim.reportVel`), so the search area moves the way you went.
- Arrest (`cuffReach`): an officer must be right beside you (`ARREST_REACH` 1.8 m and `ARREST_HEIGHT` 1.2 m: 3D,
  so not from the street under your roof), seeing you, you above ground (never on the metro, a ladder, swimming).
  Seen on a roof: officers on foot wait at the foot of that fire escape (`sim.roofSeen`, `intel.ladderX`), lost on
  one: the search sends foot officers to its ladders first (`SearchState.roof`), and the helicopter comes from 2 stars.
  On a bus / the cable car while wanted: police who see you have it stopped (`sim.pulledOver`) and cuff you at the
  door; drivers may refuse you from `TRANSIT_REFUSE_STARS` (3).
- Surrender: hold H on foot with no gun out (`sim.handsUp`, you stand still): nobody shoots (`intel.surrendered`),
  officers walk up and cuff you; at 1-2 stars in `SURRENDER_CUFF_TIME` (0.8 s) and half the bail. Officers don't
  chat with a wanted suspect (they order you down).
- A police car's crew is real (`crewAboard`, `occupied`): with the crew out it's an empty car (taken without a
  struggle, nobody behind its glass); if they all die or stray it's left empty (`abandonPoliceVehicle`). Shooting
  a police car (bodywork, tyres) is assaulting police and the crew gets out.
- At 0 stars police deal with NPC attackers they see (`stepNpcJustice`, `collar`): cuff them and take them away, or
  shoot it out with a shooter; a unit sent to a fight sends its crew in. NPC break-in alarms sometimes bring a patrol.
- A downed helicopter falls onto the roof or street under it (`stepHeliFall`), explodes, crew of two dead (yours if
  you brought it down).
- Crash damage never blows a car up on the spot (`crashDamage`): a wreck sits at 1 health, burns (HUD: "Your car is on
  fire") and goes up ~7 s later. Explosives still destroy at once.
- Fire hurts (`src/vehicle/fire.ts`, `sim.stepFire`): on or within 1 m of a burning car (its fuse, or a wreck for 28 s
  after it goes up) ~20 hp/s, 1.5 s lingering burn; sitting in a burning car ~30 hp over the fuse. Civilians flee
  flames; a burn death is your killing only if the fire was your doing. Victims and close witnesses flee first and
  only phone once out of your sight (`detection.ts` 'fleeing'); being hit or shot at near them drops a call.
  NPC drivers in a burning car pull up and everyone gets out (`stepFireBail`, `FIRE_BAIL` s, a police crew too, the car
  left empty). Burning cars and blast sites (`BLAST_HAZARD_TIME` s) are `ctx.hazards`: traffic swings wide or stops
  short of them (`hazardAhead`), people walk wide.
- Emergency services (`src/game/serviceRun.ts`, rules `src/systems/emergency.ts`, `tests/emergency.test.ts`): below
  `SERVICE_MAX_STARS` (2) within `SERVICE_RANGE` a fire engine (`firetruck`) comes from out of sight to a burning car
  and hoses it out (`sim.putOut`, `sim.extinguished`), an ambulance to the badly hurt lying down (tended back up; it
  leaves if they get up first) and to bodies the police know of. One of each at a time, own Rng stream. They pull up
  short of junction boxes, are `v.standing` at the job (traffic goes round them like a parked car) and leave into
  traffic. Renderer: `sim.services.hoses()`, drawn by `src/render/emergencyFx.ts` (one instanced particle batch for
  water jets, spray, steam, sinking-car bubbles / rings and the tank's muzzle flash and smoke; up to 4 pooled hose
  lines from the engine's pump panel; pure maths in `emergencyLook.ts`, `tests/emergencylook.test.ts`). Fire engine
  ("Bayview Fire, Engine 7") and ambulance ("Bayview Rescue") have their own models on every setting (Ultra / desktop
  High: crew cab, pump panel, roller-shutter lockers, ladder rack, hose beds, light bars; the ambulance's box module).
  The hoses leave the pump panel at `firePump` (`emergencyLook.ts`: behind the crew cab on the detailed engine). Light bars
  flash per service (`sirenFlash`: police red/blue, fire and ambulance red/white); on Ultra two point lights
  (`SirenLights`: the last two of the street-lamp pool, lent while a light bar is near; no lights of their own, as
  two more would cost every lit pixel) light the street round the nearest two. Siren audio
  follows the nearest vehicle with `v.siren` (tone by service: `sirenTone`). Tank guns are a `gun` group (elevation,
  recoil on each shot); `vehicleLod` keeps instanced children (the track loop) live past `LOD_MID`.
- Teamwork (`assignPursuitRoles`, `tests/policeteam.test.ts`): pursuing cars get roles, not one queue in your lane:
  `lead` (closest unit with eyes on you: shadows / PITs), `cutoff` (junction ahead on your predicted route; it waits
  there, it never parks across: that's the roadblock rules), `flank` (parallel street, one each side), `trail` (back-up
  at a gap; holds the road behind a stopped suspect). Back-up units only close in once they see you up close.
  `driveSafely` sits on top of all police driving: brake/steer for anyone in (or stepping into) the path, keep a gap to
  the police car ahead, look behind before reversing; `pursuitPressure` (stars, live fix, your speed) sets how careful:
  with no real chase on they yield to traffic and ease through junctions. No pedestrians hit at 1-2 stars.
  A live chase is a chase at any star level: pressure never drops below `PURSUIT_PRESSURE` and pursuers drive at full
  speed; slow traffic is overtaken on the clear side (oncoming lane), the suspect's own car is never "traffic"; hot
  pursuit carries on `HOT_PURSUIT` (6 s) towards where you were heading before falling back to a search; a unit that
  ends up facing the wrong way swings round on full lock when the street is wide enough (`uTurnClear`); a car held
  nose-to-tail behind a car that isn't moving squeezes past at walking pace after 2 s (no deadlocks). The people check
  looks along the line being steered (round corners), allows for the car's slide and turn, and gives running /
  fleeing people extra room; pedestrians never step off the kerb in front of a siren.
- The helicopter (`src/ai/heli.ts`, `tests/heli.test.ts`) must SEE you: a 3D ray from it to you against every building
  box (`skyLineClear`), plus `coveredFromAbove` (indoors, on the water under a bridge, under tree canopy) and the
  metro. States: `track` (light follows a smoothed estimate that lags and wobbles with your speed and range) ->
  lost for `HELI_LOSE` s -> `search` (sweeps around where it lost you, drifting the way you went; or where the radio
  says if ground units have you) -> `acquire` (light on you with clear sight for `HELI_ACQUIRE` s) -> `track`. It flies
  a stand-off orbit (`HELI_ORBIT`) at ~72 m above the roofs with max speed/accel/turn rate, so fast cars weaving between
  towers lose it; in the open (parks, avenues, water, roofs) it is still a real threat. Never sees through roofs.
  From `HELI_SPOT_STARS` (3) the crew also picks out your car tearing along in the open (over `HELI_SPOT_SPEED`
  15 m/s, within `HELI_SPOT_RANGE` 150 m, a clear line from the sky) without the light on it: the light swings
  onto it and they call it after twice the dwell. While searching it sweeps the sim's search area (`intel.searchRadius`).
  Helicopters are unarmed spotters (police and army): no gunfire from the air. At most `MAX_HELIS` (1) is on you at
  once (`helisOnPlayer`): no police one is sent while an army one is up, and an army scramble (5+ stars) stands the
  police one down (`standDown`: it sees nothing and flies home), so there is one light in the sky.
  Drawn (`GameRenderer.drawBeam`, the police one's or an army one's that is up): one unshadowed pooled `SpotLight`
  (warm white, soft penumbra, its cone sized to `HELI_LIGHT_RADIUS` x `BEAM_POOL_EDGE`, a slight flicker) lights
  whatever is in the pool; the shaft is analytic volume (`heliBeam.ts` `BEAM_GLSL`: ray against the cone, 10 samples
  of a soft flat-topped profile, brightest by the lamp, drifting dust noise, lit rain drops, forward scattering, the
  lamp's glare while it points at you and has a clear line (`skyLineClear`)); thickness by night / fog / rain
  (`heliBeamLook.ts`, pure + `tests/heliBeamLook.test.ts`). Ultra sums it in the light pass, cut at the scene depth
  (no mesh, no program: soft where it meets things, the view itself lit from inside the beam); High / Low draw it
  on a cone mesh (one small program, `heliBeam`; front faces from outside, back faces with no depth test from inside).
- Chase tuning: `tests/helpers/chaseBot.ts` drives a bot getaway in a full Simulation and measures sightings, tail
  time, gap, stuck/crashing police, spawns in view, injuries by cause, escapes, pedestrians hit by police (by star,
  needs `civilians`), police-police / police-civilian bumps, pile-ups behind you, roles and heli sight without LOS.
  `tests/policefun.test.ts` runs 10 seeded chases with fairness/fun checks; `N=25 npx vitest run
  tests/chase.measure.test.ts` is the big batch (`CIV=1` keeps pedestrians).
- The search clock only runs while officers are actually in the search area (45 s at 1 star, +15 s
  per star); outside the area it runs 1.3x (`OUTSIDE_AREA_RATE`) below 3 stars, 0.8x from 3
  (`OUTSIDE_AREA_RATE_HIGH`). You can't escape a search that hasn't started. From 3 stars (`FAST_AREA_STARS`) the
  area grows with the speed you were doing when they lost you (`searchFocus`: half that speed, out to 650 m), and
  search units favour the way a fast car was heading; at 5+ the cordon goes round that likely area, not the map edge.
- Building raids (`search.ts` `updateRaids`, `tests/raids.test.ts`): from 3 stars (`RAID_STARS`), lost on foot, the
  police raid the buildings you could plausibly be in: every door within a brisk walk of the last sighting
  (`raidReach`: 30 m + 2 m per second lost), nearest first (the one you were seen going into first), 1 at a time at
  3 stars, 2 at 4-5, 3 at 6 (`raidTeams`). A car (a SWAT truck from 4) is sent to the door and its crew sweeps every
  room (`roomPoints`), then the next building; cleared ones aren't redone for `RAID_RECHECK`. They don't know which
  building: they work down the list. Sitting tight in a building inside the raid ring, the escape clock runs at
  `HOLED_UP_RATE` (0.2x), so hiding isn't a safe wait; slipping out the back and away unseen still works. At any
  star level, still in the building they saw you go into while officers on foot are in it (`sweptBuilding`), the
  clock runs at that rate too: they go room to room (back rooms, the toilet) before giving up.
- Star design (`wanted.ts`): one or two killings = 1-2 stars; a store job 2, the bank just under 3 (`BANK_JOB_HEAT`:
  heat 99, two stars at once whatever your record; the third as soon as anything else comes in). A live pursuit
  builds heat on its own, faster the longer it runs (`pursuitHeatRate`, `pursuitTime` winds down at half speed
  while unseen): from 1 star, 2 after ~30 s, 3 after ~75 s, 4 after ~2.3 min; never past 4. 5-6 only for
  tearing up the city (killing officers, wrecking police cars, a long spree). After the first jump, stars
  rise at most one level every 12 s (30 s to reach 5 or 6). Chase crimes (`CHASE_CRIMES`: ramming police,
  clipping traffic, a stolen car, gunfire...) can't push past 4 on their own; ramming one police car is one
  charge per 10 s; a police car that rams you and wrecks itself (or its crew dies) is not on you.
- A stolen tank is not a car chase: taking one is 4 stars, and what you destroy from it (`RAMPAGE_CRIMES`: wrecked
  cars and police cars, killings, run-downs; `Incident.rampage`) counts `RAMPAGE_HEAT_MULT` (2.5x) and is never held
  under the chase cap, so a visible rampage reaches 5 in about a minute and 6 if it goes on (gunfire and ramming stay
  chase crimes). Still only what the police get to know: police see a tank as if 1.5x nearer (`TANK_SIGHT_SCALE`,
  360 deg within `TANK_SENSE`), and officers within `TANK_GUN_HEARD` (220 m) of its main gun get a radio fix on the
  spot (not a live fix). Measured with `tests/helpers/tankBot.ts` (`TANK=1 npx vitest run tests/tank.measure.test.ts`;
  heat by crime, how each was reported, chase-cap clipping, police distance, roadblocks met, helicopters up).
- Police against a tank (4+ stars, `intel.tank`, `tests/tankpolice.test.ts`): the whole response is sent at once; no
  PIT and no ramming: pursuers hold `TANK_STANDOFF` (30 m; others 40 m) and match its speed. Roadblocks after
  `TANK_ROADBLOCK_DELAY` (8 s), every 20 s, on the street it is heading down 60-320 m ahead (`tankRoadblock`): pursuing
  units that can beat it there are re-tasked first, else two cars from the station if they can; a `cutoff` unit
  waiting at its junction with the tank coming parks across. Roadblocks it has passed rejoin the chase. Barricades
  after 15 s (up to 6, only ahead). At 5+ stars SWAT / Guard crews that see it within 75 m get out and one of each
  crew carries a launcher (`p.launcher`, `fireLauncher`): a traced rocket (6 s reload, 15-110 m, error grows with
  range and the tank's speed) that goes off through `explode()`; on foot they keep `TANK_FOOT_KEEP` (28 m) and back
  off. Crews are only recalled once it is 90 m off and moving. Units on their way to a wanted job despawn only past
  `DISPATCHED_DESPAWN` (2.5 km; the far stations used to lose their cars at 500 m before they arrived), and a unit
  on its way to a roadblock is not turned into a pursuer by a live fix.
- Roadblocks (`spawnRoadblock`, `tests/highstars.test.ts`): from `ROADBLOCK_DELAY` (25 s) at 3 stars, then every
  30 s (20 s from 4 stars; 4 s retry when none could be set up), with a live fix or within ~10 s of losing it, at a
  junction down the street you're heading along (`junctionsAhead`, from `ROADBLOCK_MIN` 70 m to `ROADBLOCK_AHEAD`
  22 s of your driving, at most 600 m), planned from what they know (`suspectTrack`), never your true position.
  Two cars, only if they can park across before you get there (`BLOCK_ETA_SPEED` 18 m/s x1.3 road factor): units
  already out first (not the one on your tail or one that sees you), then the station, then a patrol nearby.
  Barricades (`placeBarricade`) from `BARRICADE_DELAY` (20 s) at 4 stars, every 20 s, at most 4 out at once (6 at 5+),
  out of your sight 110 m+ from you: on the move, on the streets ahead of you (up to 15 s of your driving); stopped
  or hiding, a ring 110-230 m round where they think you are. A roadblock or barricade you've got past
  (`BLOCK_REJOIN_BEHIND` 60 m), that's 700 m off, or that has sat `BLOCK_HOLD` (75 s) with no fix rejoins the hunt. Counters: `sim.blockStats`; flat-out getaways are
  measured by `HS=10 npx vitest run tests/highstar.measure.test.ts`. Repeated hits on one officer count as one assault (6 s window);
  police ramming you is never your crime; crash injuries are capped so one hit rarely kills.
- 5+ stars (`CITYWIDE_STARS`): much harder to reach (thresholds 650 / 1200 heat: a dozen-plus dead
  officers or wrecked police cars), never anonymous, and city-wide: no search area or ring, search
  points across ~750 m, no bonus for leaving the area; 5 stars takes ~3 min unseen to lose.
- Stars: 1 patrols (arrest) · 2 more units, lethal if armed · 3 interceptors, helicopter, roadblocks ·
  4 SWAT trucks · 5 National Guard utility trucks and soldiers · 6 everything, and no escape (only
  arrest or death ends it).

## People in cars (`src/ai/drivers.ts`, pure)

- Drivers sit front-left, a passenger front-right (`frontSeats`; NPC cars with `id % 3 === 0` and police
  with the crew in carry one, matching the renderer). A round through the glass shatters it and only hurts
  whoever it passes (`occupantHit`); an empty back seat soaks up nothing.
- Carjacking: an occupied car can only be opened below `JACK_MAX_SPEED` (2.5 m/s). The car is held while
  you pull and the driver is dragged out at the end. They react in character (`jackReaction`): comply
  (most, with a gun in their face), resist (+1.4 s struggle, then they fight you), or floor it (the jack
  fails and you're thrown clear). Passengers get out and run.
- Road rage (`sim.rage`): bumping someone, sitting in their way, or honking (H) at the car in front winds
  the driver up (`rageFor`, scaled by temper). At `RAGE_SNAP` calm drivers shout and honk; hotheads chase
  and try to ram you for up to 20 s and get out to fight (sometimes armed) when you stop or are on foot.
  After a crash you caused, the other car pulls up and the driver gets out.

## Realism rules

- No cash for evading the police. Money comes from robbing, mugging, looting, registers, safes,
  armored vans and jobs. No cash for stunts (drifts, airtime, near misses) or wrecking things, no
  collectibles, no stunt ramps: keep the world believable.
- Hot money (`src/systems/hotCash.ts`, `sim.hotCash`, `addHotCash`): the bank vault (~$7-9k, `ROB_PAYOUT`) isn't
  yours yet. It shows as one small "+$N hot" line under your cash, becomes cash the moment your stars drop to 0
  (or after `HOT_CASH_SETTLE` quiet seconds if you were never wanted), and is lost if you're arrested or killed
  first. Store tills still go straight into your cash. Not saved (you can't sleep while wanted).
- Mugging needs no button: point a gun at a civilian within 6 m for ~1.2 s and they hand over their
  wallet, then run for the nearest building and hide for ~30 s (and usually phone the police).
- Street furniture (`src/world/knockdown.ts`, `StreetProps.items` = city props, then the traffic-signal poles):
  **rooted** (mature trees/palms, signal poles, avenue lamp standards, planters) are walls to a car: it stops,
  takes crash damage via `impactAt` and the jolt hurts the driver; a heavy vehicle (>= 4.5 t) over 12 m/s snaps
  an avenue lamp (big speed loss, some damage). **Thin poles** (side-street lamps) bend and fall above ~40 km/h
  (40% speed lost, some damage), stop you below. **Breakaway** (bins, news boxes, mailboxes, cafe tables,
  stalls, carts, bike racks, benches, hydrants, saplings) are thrown along the impact to a rest point the sim
  works out (never into a building); speed lost by their mass, a little damage for heavy ones; broken hydrants
  gush (renderer only). A tank flattens anything. People on foot are pushed round poles and trees
  (`pushOut`); AI shortcuts check them (`city.streetBlocks` in `corridorClear`). AI-driven cars (traffic, police) keep the
  old forgiving contact (`AI_DRAG`: knock over, no damage, pass signal poles): their routing clips kerbs at corners
  and solid poles there made pursuits crash (chase measure 0 -> 6 wall crashes). Stood back up once you're 260 m away.
- Some civilians are brave and fight back when punched (not when a gun is out).
  Armed bystanders who step in against you (`src/ai/heroes.ts`, `tests/heroes.test.ts`): only ordinary civilians who
  saw it (no gangs, clerks, soldiers), each decides once per `HERO_REROLL` s, at most `HERO_MAX` (2) at a time, and
  nobody opens fire on your vehicle above `HERO_MAX_TARGET_SPEED` (they dive clear).
  Provoked (G) while you're wanted or notorious (`provoke` in dialogue.ts): most ordinary people back off and run;
  the hot-tempered and brave square up or pull a gun (`provokeFightChance`: ~11% overall, at most 45%), but that is
  a have-a-go hero too: with `HERO_MAX` already fighting you (`TalkContext.heroFull`) they run instead.
- Knocked down (`PedState.down`, `knockDownPed` / `stepDownPed` in `peds.ts`): blasts, a hard punch, a car
  over `PED_KNOCKDOWN_SPEED`, thrown props; they slide, lie there (25 s if badly hurt) and get up to flee.
  A car nudging someone hurts them once a second at most (`pedRunOverAt`), one charge per 6 s.
- Melee (`meleeSwing`) needs a clear line and a body within 1.3 m of height; a seated occupant is hit only
  through broken glass or an open / missing front door. A bat smashes glass (vandalism; assault on police on a
  police car), dents panels and smashes a CCTV camera it can reach (vandalism).
- Thrown props, falling poles and flying debris hurt people in their path (`strikeDamage`, `strikePath`):
  your crime only if your car or your blast did it (debris remembers the car it came off: `Debris.by`).
- Hit locations: tyres burst (grip loss, pull to that side, drag) and take no body damage; gunfire can
  wreck a car to 16% health but never sets it on fire or blows it up (crashes and explosives can).
  NPCs shot in an arm or leg are hurt (legs: limp, arms: may drop a gun) A first limb wound never kills someone healthy, but wounds add up (`limbCanKill`: from the third hit or below 40% health a limb hit does full damage), so nobody survives six pistol rounds.
  Head shots from heavy guns (`src/ai/wounds.ts` `LETHAL_HEAD`: hand cannon, rifles, LMG, minigun, sniper; shotguns within
  ~10-12 m) drop any ordinary person (civilians, clerks, gangs, drivers and passengers) outright; officers, SWAT and
  soldiers (helmets) and a contract target keep the plain x4 maths, as do pistol and SMG head shots. Where someone is
  hurt is recorded for the renderer: `hurtLeg` / `hurtArm` (-1 their left, 1 right, 0 none), `hurtTorso` (0..1,
  eases off), `hurtHead` (survived a head wound).
  Drivers die in their seat; getting in drags the body out (no hot-wiring: the keys are in it).
- Police must never steer straight through buildings: route on roads, cut direct only through a clear
  car-wide corridor. `tests/police.test.ts` drives random pursuits and fails on any wall crash.

## Surfaces, foliage, body parts, kerbs, rollovers (vehicle physics)

- **Surfaces** (`src/world/surface.ts`, pure): `city.surfaceKind(x, z)` = asphalt / concrete / cobbles / metal (bridge
  decks) / grass / dirt / mud / sand / water, wet versions via `city.wetness` (dirt turns to mud in rain). Each has grip,
  sideways slide, rolling drag, sinking drag (soft), ride bumps and steering wander (from a seeded position hash, never
  `Math.random`), scaled by `offroadAbility(spec)` (off-roaders, buggies and tanks shrug it off; supercars bog down). Bikes
  crawling through sand / mud wobble and go over (`v.toppled`, `BIKE_SAND_SAFE`). On foot: sand and mud are slower and the
  sprint fades (`SOFT_SPRINT`). Boats ignore it. Renderer: `groundFx.ts` (one pooled billboard batch: dust, sand
  roost, grass / mud clumps, spray; instanced ruts) and skid colour per surface; `audio.ts` `groundAt` reads `surfaceKind` for tyre scrub and footsteps; kerbs thump (`updateKerbs`).
- **Foliage** (`src/world/foliage.ts`): Palm Crest hedges (2.4 m segments) and park bushes can be driven through. The
  car loses speed by the bush's mass against its own and its speed, the bush flattens (leaf burst, `foliageView.ts`) and
  stands back up after a while once you're 260 m away. AI cars barely slow; a tank ignores them. On foot they're solid
  (`Foliage.pushOut` in `keepOffPoles`; flattened ones can be stepped over), AI shortcuts go round them
  (`blocksPath` via `city.streetBlocks`), a standing hedge stops rounds (`stopsRound`: your hitscan, and police /
  civilian fire at you through one misses); shrubs don't. The camera ignores them. Drawn seated on the slope
  (`footing`: base runs end to end at the lowest ground, sunk 12 cm) with one leaf shader (world-noise lumps, leaf
  bump, colour patches, soil-dark root; no texture, no tiling). Ultra / desktop High (`foliageHD.ts`, define `FOL_HD`,
  still one program): hedges swept from a rounded profile (narrow woody base, rounded shoulders), joined segments
  open into each other and only a run's ends rounded (`hedgeRuns` -> per-instance `folEnd`), one tone per run; ~4-7 cm
  leaf cards and sprigs anchored on the shell (`folLeaf`: shape in metres, folded away past ~50 m) break the
  silhouette; between them a cellular leaf mosaic, fresh growth on top, dark gaps and hollows, bare stems at the
  foot, light through the leaves from the shadowed sun behind. Shrubs: lobed clumps, same leaves. ~2.1k tris a
  near hedge segment (was 0.5k), far shell 144 (was 176). Low / Phone keep the plain shells. Chunks (110 m) are drawn out to `FOLIAGE_DRAW` (700 m)
  and cast shadows out to `FOLIAGE_SHADOW` (200 m) from the camera (`FoliageView.cull`, once a frame).
- **Body parts** (`src/vehicle/parts.ts`): bumpers, bonnet, boot, 4 doors, mirrors, hubcaps and lamps each go intact ->
  dented -> hanging loose (0.45) -> fall off; crashes hit the parts near the contact point, bullets only knock off
  mirrors and lamps (panels capped at `BULLET_PANEL_CAP`). Fallen parts are debris on the road (`DebrisField`, max 30,
  cars knock them about); a dragging bumper adds drag. Renderer `carDamage.ts`: hinge springs for loose parts, sparks
  from a dragging bumper (a loose or missing driver's door replaces the `carDoor.ts` hinge), smashed lamps go dark one by one in `carLamps.ts`, debris in one instanced batch; Ultra dents the paint (`dentPaint`).
  Front doors are the body's own panels: Ultra clips them out of the lofted shell (`doorCut.ts`, pure + tested:
  shut lines, sill, arcs clear of the wheel arches, window frame) and reorders each bucket so a draw range leaves
  them out; `doorRig.ts` swings the cut panel (same paint, dents, holes, glass) with its inner card on a hinge
  leaning with the body side and shows the opening's jambs and cabin. High cuts a box door the same way. Nothing
  is built until a door first opens; shut cars draw exactly as before (LOD merges the full geometry).
- **Repairs** (`src/vehicle/repair.ts`, `tests/repair.test.ts`): the body shop and the repair kit (`repairVehicle`) fix
  everything: health, flats, glass, bullet holes, the fuel leak, the engine and every part. The kit only works standing
  beside the car (`REPAIR_REACH` from its body). Side damage pulls the steering (`DAMAGE_PULL`), scaled with speed like
  the lock and capped at `DAMAGE_PULL_YAW` rad/s, so a scraped car is easy to hold straight at speed
  (`tests/damagepull.test.ts`; `BENCH=1 npx vitest run tests/veer.measure.test.ts`).
- **Kerbs** (`src/vehicle/kerbs.ts`): pavements are flush in the geometry and walking height; `city.raisedAt` is the
  kerb-step query. A wheel crossing it kicks the body through a damped spring (sports cars bounce, trucks thud,
  off-roaders soak it up), and the player gets a jolt capped at `KERB_MAX_JOLT` (well below any injury), a little speed
  loss and, above `KERB_BURST_SPEED`, a hashed chance of a burst tyre. AI cars only get the visual rock.
- **Rollovers** (`src/vehicle/rollover.ts`): `v.tip` / `v.tipRate` pivot about the edge; gravity rights it unless the
  centre of mass passes over (`tipOverRate`), then it lands on its side, and with spin onto the roof (`v.overturned`).
  Only sideways kicks start it: side hits (`collideVehicles`), landing sideways, sliding into a kerb (player only).
  Tall vehicles go over far more easily; cornering never tips anything (tested on every kind). Overturned: no drive,
  slides to a stop, can be pushed; F crawls out; NPC drivers crawl out after 1.5 s. Renderer: `rollPose`.
  Going over jolts the occupants by speed (`rolloverJolt`; x1.4 onto the roof), through the same
  `CRASH_HURT_JOLT` rule as crashes; NPC passengers are hurt in crashes too, and people in a burning car burn.

## Shops

Stores, gun stores and dealerships open their menu only after you talk to the clerk (T at the counter,
gun away); walking off or drawing a gun closes it. With a gun out, E at a store counter is a robbery.
The menu is the **shop screen** (`src/ui/shopScreen.ts`, stack id `shop`: pauses, frees the mouse; rules pure in
`src/ui/shopModel.ts`, `tests/shopScreen.test.ts`): Buy / Sell tabs (Sell only where the clerk buys: pawn, fish
market), rows with icon, price, weight and state ("Need $X more", "All keys taken / Too heavy / Backpack full: goes
to your locker", already yours, wearing it), your cash and load in the header; wanted = "Closed to wanted
customers", every row off. Arrows + Enter, 1-9 press that row of the tab (Q no longer pages), Left / Right tabs,
click / tap selects and a second click / tap buys; buys of `CONFIRM_PRICE` ($1,000)+ and every car ask "Buy X for
$Y?" first (Esc cancels the confirm, else closes). It buys through `sim.shopBuy(id)` (same rules as the digit path,
which the sim keeps), Esc / ✕ calls `sim.closeShop()`; main.ts opens it when `sim.shopOpen` turns on.
Shelves show the stock (store aisles and fridges, the gun wall and ammo shelf, clothes on rails).
Clerks carry a little cash (looting one never gives items or guns). No clerk left alive (shot, fled for good): no
robbery (`stepRobbery` says so; the till / safe loot spots still work).
Clothes shops (`boutique` locations: up to 8 boutique buildings 380 m apart, `src/systems/outfits.ts`, `tests/outfits.test.ts`):
T the clerk, buy an outfit (drawn on you, saved in `outfit`); a new look drops the description the police kept.
Inventory (`src/systems/inventory.ts`, pure, `tests/backpack.test.ts`): every item has an id, kind (gun / food / fish /
valuable / junk / tool / consumable / gear), weight, stack size and use (draw / eat / drink / heal / wear / apply /
none): guns, food and drink, catches, the first aid kit, armour (`armor`, `armor_worn`), the disguise kit, scanner,
repair kits, scratchers, the rod and bait. The backpack (`player.pack`, stacks) is weight-limited
(`PACK_LIMIT` 40 kg; the guns on your keys count): over it nothing more is picked up and the one-line prompt says
so (`sim.invNote`). Shop buys go into the backpack (nothing is used on the spot), full: into the locker. Gear works
from the backpack (scanner, rod). Guns never go in the backpack: a gun you carry is on a key, the rest in a stash.
Keys 1-9: `player.slots` (a gun: WEAPONS index or -1) or `player.keyItems` (a backpack item id; never both on one
key). A gun key draws, the drawn gun's key or an empty key holsters (fists take no slot); an item key uses one (eat,
drink, heal, put on armour: `sim.useFromPack`; kept if it would do nothing, e.g. a first aid kit at full health);
Q cycles fists then each gun key. A new gun goes on the first free key (2..9, then 1) if it isn't too heavy, else
into the locker. Stashes (no weight limit, duplicates kept): the locker, the same in every gun store (guns
`player.locker`, items `player.lockerItems`), and home, the same in every home you own (`player.home`);
`sim.stashHere()` is the one you're inside. T at the locker opens the inventory screen on the locker (main.ts sees
`sim.lockerOpen` and calls `sim.closeLocker()`); the sim's old digit locker path (Q picks, a number key puts it on
that key: `stashSlot` / `takeFromLocker`) is kept for tests. Inventory screen (`inventoryUi.ts`, on the `Screen`
frame, stack id `inventory`, styles `src/ui/shops.css`, item kinds drawn with `KIND_ICON` icons): I or Tab (a bag button on touch, the pause menu, the shop's Inventory hint, opened over it), pauses and frees
the mouse: backpack grid with weights, keys, the stash you're at; click or drag onto a key, into
the stash or back, 1-9 puts the selection on that key, Use / Store / Take / Drop (a dropped gun lands at your
feet). All changes go through `sim.inventoryOp` (also `PlayerAction` `inv`). Arrest confiscates every gun on your
keys; the rest of the backpack and both stashes are safe; death keeps everything (only hot cash is lost). Saves:
`pack`, `keyItems`, `lockerItems`, `home`; older saves migrate (`migrateGuns` for `owned` / `carried` flags,
`migrateItems` for the `scanner` / `rod` / `worms` / `lures` flags and the old fishing `bag`), and all the old
fields are still written.
Shops are spread over the whole map (`locations.ts`: farthest-point coverage after the hand-placed ones, no Rng
draws): a gun store within ~500 m of anywhere on land, a corner shop within ~300 m, a dealership within ~750 m
(`tests/shopcoverage.test.ts`). Gun prices are street prices (`GUN_PRICE_CAP` $6,000 except the commented
`PRICEY_GUNS`).

Fishing (`src/systems/fishing.ts`, pure, `tests/fishing.test.ts`): bait & tackle shops (`tackle`: rod, worms,
lures) by the water. With the rod and no gun out, hold E facing water (`sim.fishableWater()`: a quay, bank, the
pier, a lake shore, the bay) to cast; a bite comes after `biteDelay` and you strike with E within `BITE_WINDOW`.
`rollCatch` by water (sea / river / canal / lake), hour (eels and catfish at night) and bait: common and rare fish,
junk, now and then a valuable (ring, watch). Rod and bait are backpack items; catches go into the backpack (too
heavy: you let it go, and the prompt says so); eat fish like any food (a key, the inventory screen, `sim.eat`, the
old `service` action `eat:<id>`). Pawn shops (`pawn`) buy any catch in the backpack (fish at 40%, valuables 60%) and sell
six used things that change daily (`pawnStock`: cheaper second-hand guns, worn armour, a used scanner...); the
Wharf Fish Market (`fishmarket`) pays full price for fish only. Sell rows are `ShopEntry.sell`.

## Throwables (`src/systems/throwables.ts` pure, `src/game/throwRun.ts` = `sim.throws`, `src/render/throwView.ts`)

Gun stores sell them (one each, into the backpack; kind `throwable`, use `throw`): Frag Grenade $250 (0.4 kg),
Sticky Bomb $450, Firebomb $90, Smoke Grenade $120, Spike Strip $300 (3.5 kg), Flashbang $180.
- **Ready one**: its key (1-9), Q (fists -> gun keys -> throwable keys -> fists), or Ready in the inventory screen.
  It replaces the fists (no punching); drawing a gun or key 0 puts it away. The HUD weapon line shows it and the count.
- **On foot**: hold fire (LMB / J / touch FIRE "THROW") to aim: a dotted arc and a landing ring (`throws.arc`, the
  same physics `predictArc` runs), let go to throw towards the crosshair with a loft (`THROW_LOFT`). A frag's pin is
  out while you hold it (3 s `FRAG_FUSE`, it cooks; held too long it goes off in your hand). A spike strip is laid
  across your path 1.6 m ahead. **At the wheel** (not a tank): the keys / Q ready one, fire (touch "DROP") tosses it
  out of the window behind the car; a spike strip is laid across the lane behind you.
- **X** (touch DETONATE, shown while any are out) sets off every sticky bomb you placed (`STICKY_STAGGER` ripple, at
  most `STICKY_MAX` out). **E** on foot by your spike strip picks it back up.
- Physics (`stepProjectile`): gravity, each step's segment traced with `sim.traceRound` (buildings, furniture,
  props, hedges, vehicles at their drawn heights, people), the blocked axes bounce (`bounce`), the ground bounces
  then rolls (`ROLL_DECEL`) to a stop, water sinks it (only a frag / sticky still goes off, weaker).
  A sticky sticks to the first thing (a car or person: rides along in its frame; on a car it goes off against the
  body: a police car or any ordinary car is wrecked); a firebomb shatters into a `FIRE_PATCH_R` patch for 10 s,
  added to the fire sources (`addFires`: burns people as a car fire does, your fire), and a car hit or standing in it
  `FIRE_IGNITE_TIME` catches (`sim.igniteVehicle`: on its fuse, goes up 7 s later). Frag / sticky go through
  `explode()` with the 3D blast rules (`FRAG_RADIUS` / `STICKY_RADIUS`).
- **Smoke** (`SMOKE_R` 8 m, `SMOKE_TIME` 20 s, grows over 3 s, thins over the last 4): `throws.blocks(a, b)` is in
  every sight test (police cars and officers, witnesses, CCTV, soldiers, the patrol boat, the helicopter through
  `PoliceIntel.smoke`): a line through more than `SMOKE_SEE` (2 m) of cloud is blocked, so someone right beside you
  in it still sees you. Unseen in smoke the live fix drops like breaking LOS. A list of spheres: free with none out.
- **Spike strip** (`SPIKE_LEN` 4 m, 2 min or until picked up, at most 4): any tyre rolling over it bursts
  (`wheelsOnStrip`, `sim.spikeTyres`; tanks, boats, the cable car ignore it). Your own car too if you reverse onto it.
- **Flashbang** (1.5 s fuse): everyone within `FLASH_R` who can see it is dazed `FLASH_DAZE` s (`throws.dazed`:
  they stand, see nothing, can't shoot, chase or cuff). Officers who see a live frag / flashbang within `SCATTER_R`
  (a stuck sticky within half that) get away from it for `SCATTER_TIME` s (`holdPed` in stepAi); civilians run.
- **Crimes**: a frag, sticky, firebomb or flashbang going off is `explosives` (heat 12, a chase crime, heard within
  EARSHOT like gunfire; makes you dangerous); its kills and wrecks are your blast / your fire as ever. Smoke is
  `obstruction` (heat 6) only if officers are within 45 m of it and see you at the time. A police car's tyre burst
  on your strip or a police car you set alight is assaulting police (`shotAtPolice`), reported like any crime.
- **Arrest confiscates every throwable you carry** (they're weapons; `throws.confiscate`) and clears the ones out
  there; death keeps them. Not saved while out in the world (only the backpack).
- Tests: `tests/throwables.test.ts`. Chase measure: `THROWS=10 STARS='[3,4]' npx vitest run tests/throwchase.measure.test.ts`
  (`tests/helpers/throwBot.ts`: drops spikes and smoke when a pursuer is on its tail; chaseBot `setup` / `act` hooks).

- **The Bare Minimum** (`world/stripClub.ts` `city.club` + `clubLayout`, `game/clubRun.ts` `sim.club`, rules `systems/club.ts`,
  `render/stripClubView.ts` frontage, `render/clubDance.ts` dancing, `tests/stripClub.test.ts`): the Strip's gentlemen's club,
  non-graphic (clubwear, dancing, deadpan lines). Bouncer at the rope (fixed); within `CREW_NEAR` of the door, out of sight,
  from the activity id range on its own Rng: a bartender behind the bar (its box `BAR_SHIFT` deeper, counter out, back bar on the wall: `shiftClubBar` in
  `placeClub`), a DJ (his set is `sim.jukebox`), dancers (2 by day, 4 from 21:00-04:00; `clubRoster` names / clubwear
  colours) on a pole rota (`onPole`, `STAGE_SET` s) then working the floor, customers on stools / sofas / at the stage.
  Calm, the club moves them (`club.holdPed` in stepAi, no AI); a gun, a punch, gunfire or a fugitive hands them to the
  civilian AI (cower, flee, phone it in; they settle back once it's calm). Door: cover `COVER_CHARGE` at night (paid once
  per visit), kept out with a gun out, broke or barred. E inside, gun away: tip the dancer on a pole (`TIPS` $10/$20/$50
  per set), a drink ($`DRINK_PRICE`; `club.tipsy`: the renderer sways the camera, so the crosshair), a private dance from a
  floor dancer (her rate $100-200, `PRIVATE_TIME` s on the back sofa, booth camera `club.view`: side on, from the roomier side; E or walking ends it, no
  refund). Gun out within `EJECT_SEE` of the door or hurting anyone in there at 0 stars: thrown out (`eject`, barred
  `BAN_TIME`). Gun out at the bar with the bartender there: hold E = a store robbery; with him gone, the till by hand
  (theft). `REGULAR_AT` tips / dances to one dancer (one per set) and she texts her number: Work > Contacts, tip-offs at a
  heist target (saved: `club`). Lines: `bouncerTalk/Block/Eject`, `dancerTalk/Tip/Private`, `bartenderTalk/Drink`,
  `djTalk`, `clubPatronTalk`. Renderer: `PersonDraw.dance` (2 pole: `poleOrbit`, 3 sway, 4 private, 5 DJ) posed by
  `peopleHD.poseDance` / the plain rig's `lowDance`, `seat` for customers and you, `wear: 'club'` (tank / dress, shorts /
  skirt, heeled boots), the private dance `wear: 'bikini'` (a plain two-piece swimsuit in her colour, sandals: outfit codes
  top 18 / bot 11 painted in peopleShader, nothing stood off in peopleCloth; the plain rig: skin with two bands on the hat
  and gun boxes): no new programs or draws. Arms never go through the body: `clearArms` (pure FK of the rig against
  ellipsoids of the sculpt riding their bones) opens an arm out from the shoulder just enough, `clearLowArms` against the
  plain rig's boxes (`tests/clubDance.test.ts` samples every dance, seed and build). Guide `club`, place hint `club`.

## Machines and customers

`furnish()` puts machines by the front wall of rooms (either side of the door, clear of the doorway):
ATMs (stores, bank: bank all your cash), vending (snack $3), coffee ($3), water fountains (hospitals),
jukeboxes ($1: music near it for 3 min, via `sim.jukebox`), arcade cabinets ($1: opens Rail Dash).
They're in `city.machines`; hold E. Stores, boutiques, diners and clubs near you get customers inside
(posted at room points; only spawned while you're not in that building).

## UI rule: no clutter

New features must not crowd the screen. The HUD shows only what matters right now (money, health,
stars, one objective line, one context prompt, minimap). The minimap uses drawn symbols, not letters
(`src/systems/mapDraw.ts`), and only shows places nearby: inside the circle, plus the nearest of each kind
within 230 m pinned small to the rim (`nearbyPlaces` in `mapIcons.ts`, pure + tested). M opens the full city
map (`fullmap.ts`: pauses the game and lets the mouse go, drag pans, wheel zooms, legend); N mutes. Status icons (hunger, tiredness, buffs) appear
only when relevant. Menus, stats, the criminal record, jobs, bank and homes live in the phone (P); what you carry
lives in the inventory screen (I / Tab).

**The phone** (`src/systems/phone/`: `phone.ts` shell + one file per app; the registry `apps.ts` is pure,
`tests/phoneApps.test.ts`): six apps on a 2 x 3 home screen, merged ones with tabs: Guide; Work (Gigs, Contacts =
`contactRows`, Plans = `planRows`); Money (Bank, Homes); Record (Record with the reputation tier, Stats); News
(Headlines, Loopr); Arcade (Rail Dash). No Bag (the inventory is I / Tab / the bag button) and no Settings app (the
gear in the phone's top bar opens it). `OLD_APP_HOME` says where each of the 13 old apps went; name a place in the
phone as "Phone > Work > Gigs" (`phonePath`): the test fails on any "Phone > X" path that isn't a real app / tab
and on "<old app> app" in strings. Keys: home: arrows + Enter; in an app ↑↓ rows, Enter, ←→ tabs (← on the first
tab: home), Backspace home, X cancels a gig, L likes. The tracked Contacts / Plans row is pinned on top
(`pinTracked`). Styles `phone/phone.css` on the tokens. It stays LIVE (the game runs; the player's decision).

**HUD layout** (`hud.ts` + `hud.css`; touch sizes in `touch.css`'s HUD block): every piece sits in a zone from
`src/systems/hudLayout.ts` (pure; hud.ts writes the rects inline on resize / touch / wheel change).
`tests/hudLayout.test.ts` checks no two zones meet, none meets a touch button (`TOUCH_SPOTS` / `CTX` mirror
touch.css, the test reads the stylesheet), the notch or the home bar, at 1600x900, 1280x720, 852x393 (also with
insets) and 734x343, on foot / at the wheel (shops, the locker and the inventory are screens, not HUD cards). Desktop: top-right = you vs the police (cash, "+$N
hot", stars as drawn icons, one wanted word + hint (`wantedStatus`), escape bar, detection pills with icons + counts);
notices on the left (max `MAX_NOTICES` 3, typed by `noticeKind`: info / money / police / error / radio / place,
`NOTICE_LIFE` s on the HUD clock, then fade); objective (pin, up
to 2 lines) and district name top centre, cash pop-ups under them; subtitle above the action prompt at the bottom
centre (one panel style for objective, prompt, subtitle and notices; the prompt keeps plain `<kbd>` caps, which
`touchUi` reads, and gets a bar while a hold is under way: `promptProgress`); minimap, health / armour (heart / shield
+ number, armour hidden at 0) and status icons bottom-left; weapon block bottom-right (key cap, name, "Unarmed" with
fists, "9 / 15" rounds, a key strip only when it says something new: `weaponLine` / `weaponStrip` in `hudModel.ts`,
tested) or the speedometer. Touch: minimap column top-left, status in 2-3 short rows top-right (shorter at the
wheel), objective and notices (max 2) right of the system buttons, the district as a notice, subtitle + prompt
between the thumbs, speedometer bottom centre, no weapon block (the WEAPON button names it); text >= 12 px.

## UI foundation: tokens, icons, screens (`src/ui/`)

- **Tokens** (`tokens.css`, imported before `style.css`; the same values in `tokens.ts` for canvas UIs, kept in step
  by `tests/uiTokens.test.ts`, which also checks contrast, the 12 px floor and 44 px touch targets): colour ROLES
  (`--text`/`-2`/`-3`, `--panel`/`-2`/`-3`, `--line`, `--accent` = brand / primary / active, `--accent-2` = info /
  focus, `--money`, `--hot`, `--warn`, `--danger`, `--police`, `--on-accent`), type scale `--fs-xs..title` (smaller
  steps under `body.touch`, never under 12 px), `--s1..s6` spacing, `--r-sm/md/lg/pill`, `--tap` (32 / 44 on touch),
  `--safe-*` insets, one font (`--font-ui`; canvas: `canvasFont()`). Use these in new rules, not raw hex; the old
  `--pink/--cyan/--gold/--font` now point at them.
- **Controls** (`components.ts` + `screen.css`): `.ui-btn` (primary / secondary / danger / ghost / icon), `.ui-tabs`,
  `.ui-row`, `.ui-kbd` (`keycap()` shows the bound key), one state set (hover, `:focus-visible`, `.is-selected`,
  `.is-active`, `.is-disabled`). **Icons** (`icons.ts`): drawn SVG paths on a 24 grid in `currentColor`, `icon(name)`;
  no emoji / unicode glyphs in new UI.
- **Screens**: `Screen` (`screen.ts`): header (title, tabs, ✕), scrolling body, footer of key hints (`Hint`: keys +
  label; with `run` it is a button, on touch a 44 px button without key caps; `touch: false` hides mouse-only ones).
  Layout `'panel'` (centred card) or `'full'` (the content fills the screen, bars on top: the city map).
  **Screen stack** (`screenStack.ts`, pure, `tests/screenStack.test.ts`; DOM in `screenHost.ts`, one capture-phase
  keydown listener): a screen's key (its keymap action, so rebinds work) toggles it and opens it over another; Esc
  closes the top one (none open: pause); closing one closes those above it. Per screen in `SCREEN_SPECS`: `pauses`,
  `freesPointer`, `capture` (`'all'`: the game gets `screenFrame()` = an empty InputFrame and no keys; `'own'`: a
  LIVE screen that takes only its `ownKeys`). Wired: the city map (full, pauses), the inventory and the shop (panels,
  pause; `Screen.setTabs` for per-shop tabs; a view's `grabsKeys` lets the shop's Esc cancel a confirm) and the phone (live, does not pause:
  the player's decision; its arrows / Enter / Backspace / X / L never reach the game; Esc on desktop, which drops the
  pointer lock first, closes it instead of pausing; ✕ in its top bar). Opening the pause menu closes every
  screen. Open / close screens through the host (`game.screens`), never show / hide directly.
- **Menus** (step 2; styles `src/ui/menus.css`, screens in the `#menus` layer over the title): the **title screen**
  (`#overlay`, stack id `title`, `stays`: Esc leaves it; only Settings / Controls open over it) is the logo, Play /
  Continue, Settings, Controls (and Full screen on touch), no controls sheet. The **pause menu** (`pauseMenu.ts`, Esc /
  the touch pause button; saves): Resume, then Map, Phone, Inventory, Settings, Controls, a one-line summary (cash,
  stars or record tier, time, district: `menuText.ts` `pauseSummary`) and Title screen. Map / Settings / Controls / Inventory
  open over it and Esc returns to it; Phone goes back to the game with the phone up (it is live; its key from the
  pause menu does the same). The **Controls** screen (`helpScreen.ts`) is built from the live bindings on
  every open (`helpSheet`: every bindable action once, with its bound key; touch: the thumbs and buttons) plus the
  police tips; `tests/menuText.test.ts`. A view's `key()` returning false leaves the browser's own handling (Tab
  focus, Enter on a button); arrows move the focus in menus (`focusStep`). Step 4: shops, the locker / stash and the inventory (see "Shops").

## Guide and waypoints

- **Guide** (phone app, first on the home screen; other places in the phone are named by `phonePath`, e.g. "Phone >
  Work > Gigs"): `src/systems/guide.ts` (pure, `tests/guide.test.ts`) is one table
  (`GUIDE`) of every activity and service in five groups (money, activities, shops & services, getting around,
  staying alive & the police): 1-4 plain lines each (keys, hours / requirements, risks) and either `where` (a query
  over the sim's own data: locations, dens, chop shops, race meets with "open now", heist targets, ATMs, diners,
  homes for sale, bus stops, metro, moored boats, fire escapes, gang corners, the fort; `fishingSpots`: a dry spot on
  the nearest shore of each body of water and the beach) or `noPlace` (a phone app, "anywhere"). The phone shows
  the nearest three with distances; Enter (or tap twice) sets / clears the waypoint on one. When a feature is
  added, changed or removed, update its entry; the test fails on entries with no place and on removed features.
- **Waypoint / tracking**: `sim.waypoint` (one: `{x, z, label, ref?}`; `setWaypoint` / `clearWaypoint` / `track(ref,
  ...)`, which toggles off when the same ref is tracked again; UI state the phone and the paused map set directly;
  saved). **Whatever the player picked last wins** the objective line, the world beam and both maps' routes until
  they arrive or clear it (`src/systems/tracking.ts`, pure, `tests/tracking.test.ts`: `activityObjective` order is
  race / heist job under way -> tracked waypoint -> casing, street events, fence -> contract -> chop order). A ref
  (`heist:N`, `den:N`, `contract`, `order`, `chop:N`, `race:N`, `guide:<id>`) makes the line the next step
  (`trackedStep`: "Case the {name} ({district}): hang by the door, gun away", prep, "hold E at the safe"; ask the
  handler, then the contract is tracked by itself, then "collect at the den"; race hours...) and the pin follows
  the step; plain pings and places clear within `ARRIVE` 10 m, activity refs when the job is done or gone
  (`waypointDone`). Work > Contacts / Plans rows and Guide places show "TRACKING ✓" and "Enter: track it" / "Enter: stop
  tracking"; texts that offer a job say where to track it. `mapTarget` is what both maps mark: a tinted zone
  (`area`: casing reach, a contract's or order's search area while unseen) and a labelled pin (minimap: held on
  the rim). GPS (`src/systems/gps.ts`): A* on `city.traffic` to the target, recomputed when it moves 30 m or every
  `REROUTE` 1.5 s, drawn on the minimap and the full map until within `GPS_DONE` (`routeWanted`).
- **Full map** (M, pauses and frees the mouse): click / tap a symbol (tracks it, named after it) or any spot (a ping,
  "Your ping, {district}"); right-click pings too; click the pin again to clear. Legend rows (every `ICON_KINDS`
  kind: shops by counter kind, contract dens, chop shops, race meets, heist targets...) toggle that kind on the map
  (remembered: `bra6-map-hidden`; L shows / hides the legend card, C centres on you; touch rows 44 px). Pointer-locked, a
  click acts on the centre cross (`input.consumeMousePress`). Every map colour (minimap, full map, symbols) is a
  token: `MAP` / `MAP_ICON` in `tokens.ts` (`tests/mapicons.test.ts` fails on a colour literal in the map code).
- **Place hints** (`guideHints.ts`, pure + tested): the first time you pass within `HINT_RANGE` of a kind of place,
  one notice line says what it is and points at the Guide; one per kind ever (`bra6-hints-seen`), at most one per
  `HINT_GAP` s, never while wanted. Settings > HUD > Place hints.

## Conversations and voice lines

- **Who is speaking** (`src/core/personTraits.ts`, pure, shared with the renderer): sex and age come from the face
  seed (`pedFace`: `p.face ?? id*31+7`; a car's driver `driverFace(vehicleId)`, given to the ped when they get out), so
  the voice, the name and the drawn body agree. `personaOf` (`src/systems/dialogue.ts`): name by sex, one of ~45
  archetypes (job, see `JOBS` in `lines/types.ts`) fitted to age, temper, warmth. ~4% of civilians are **wildcards**
  (`isWildcard`: more on the Strip, the harbor and downtown at night, few in Palm Crest; label "local character"):
  half the time they stand their ground instead of fleeing, and they walk up to you three times as often.
- **The lines** (`src/systems/lines/`, ~14,000, all original): `keys.ts` is the catalogue (`KEYS` situation keys,
  `TOPICS` for NPC-to-NPC talk); the content files (`civTalk`, `civSituation`, `roles`, `exchanges`, `wildcards`,
  `extra`, each a folder of parts) hold `LineSet`s with a `When` filter (sex, age, job, role, district, time, weather,
  stars, crew, crime...); `index.ts` combines them (sets under one key from several files are pooled). Tokens
  `{name}` `{other}` `{district}` `{street}`. `tests/lineBanks.test.ts` validates the real banks (known keys / topics /
  jobs, <= 160 chars, tokens, no line twice under one key or in two files); new content must pass it.
- **The picker** (`lines/pick.ts`, `tests/linePicker.test.ts`): filters sets by `When` (the more specific a set, the
  likelier; wildcard-job sets win for a wildcard), never repeats a text within `REPEAT_WINDOW` (16 min; one slot per
  distinct text, else the least recently used), fills tokens. Its own Rng stream (`city.seed ^ TALK_SEED`).
- **Better lines a bit more often** (`lines/quality.ts`, tested in `linePicker` / `lineBanks`): every line and
  conversation has a score: hand-picked standouts (`lines/standout.ts`, exact texts / opening turns: `GOLD` 2.6),
  hand-tagged sets (`tier: 'good'` on a `LineSet` / `Exchange`: at least `GOOD` 1.8), else `autoScore` (0.6-2: filler
  of <= 3 words low; a turn in the line (2-3 sentences), a named detail, a wildcard's set, a set fitted to the moment
  higher). The picker weighs x score^`bias`: `QUALITY_BIAS` 0.6 (gold ~1.8x, filler ~0.75x), `QUALITY_BIAS_START` 1.4 at
  the session start; never exclusive, the no-repeat window still holds. Session start (`TalkRun.boost()`,
  `sessionBoost`: full for `SESSION_FULL` 120 s of game time from the runner's start, smoothstep to 0 at
  `SESSION_FADE_END` 300 s): ambient gaps x(1 - `START_GAP_CUT` 0.4), first ambient line at 7 s (else 12),
  approaches / NPC-to-NPC talk x1.6, a local character nearby asked first, the wildcard topic +0.25. REACT / PERSON /
  KEY gaps and `sim.quiet` unchanged. `TalkRun.rig = false` (static, read at construction) turns it all off for a
  before / after: `TALK_START=6 npx vitest run tests/talkstart.measure.test.ts --silent=false` (`tests/helpers/talkWalk.ts`).
  New standouts: add the exact text to `standout.ts` (the test fails on one that isn't in the banks).
- **The talk runner** (`src/game/talkRun.ts`, `sim.talk`, `tests/talk.test.ts`): T / G (`talkTo` / `provoke` take a
  `say(key, fallback)`; youProvoke filters describe the person provoked) and the ad-hoc lines (carjacks, road rage,
  mugging, runners' handlers, fence, race meet, bus driver, clerk thanks, arrest) go through bank keys, with the old
  fixed lines as fallback. Barks: every `SCAN` (0.35 s) the people within `BARK_RANGE` (16 m) are checked for their
  state (`stateKey`: hurt by you, a witness on the phone, a clerk, fleeing, cowering, a cop chasing / searching / your
  surrender, soldiers, gang heat, a near miss, a bump, fire, a car alarm...) plus queued reactions (`react`: honked at,
  hit by a car, a body found, after a blast, an officer down); the best by priority (`PRIO`: overheard < react < you <
  convo) and distance speaks. Gates: `REACT_GAP` after any line, `AMBIENT_GAP` (+0-6 s) before unprompted lines,
  `PERSON_GAP` per person, `KEY_GAP` per key; nothing while a screen is open (`sim.quiet`) or you're dead / cuffed.
  Ambient: strangers walk up (`approachYou` / `approachYouWanted`), passers-by remark (`passerbyRemark` + a
  `PASSERBY_CONTEXT` situation: in a car, speeding, hurt, carrying a fish, wet, gun out, on a bike), a police car's
  radio, and two people near you talk (`EXCHANGES` by topic: gossip / afterCrime with the crime behind it, cops,
  gang, wildcard...; they stop and face each other, turns alternate; you walking off 26 m ends it).
- **What people saw you do** (`src/systems/witnessMemory.ts`, pure, `tests/witnessLines.test.ts`; written by talkRun.ts from the
  sim's events: `pedKilled` / `pedHit` by you, `crime` (its payload now carries `victims` / `vehicleId` / `byCar`), and a
  per-scan `watch()` of your driving: a drift / jump / near miss in a chase, the pavement, a crash, the helicopter losing
  you, a news story about you): one pooled record per witness (`MEMORY_CAP` 256, `MEMORY_LIFE` 30 min; who = ordinary
  people and clerks in the same building, or outdoors within `SEE_RANGE`): the spree in that place (kills / hurts, last
  victim's name, the place, your weapon), robbery, mugged, the car taken (kind / colour / plate), run-over, crash, blast,
  stunt, pavement, police car wrecked, saved / paid. T / G (`recallFor` -> `TalkContext.recall`, beats the generic keys):
  `talkKeyOf` / `provokeKeyOf` (survivorMany 3+ dead / survivorFew / survivorHurt, talkSaw*, talkShotByYouEarlier,
  talkSavedByYou, talkOnTheNews...). Unprompted shouts (`shoutKeyOf`, once per thing seen: `markShouted`): the moment
  (shoutKilled, shoutGunWarn, shoutWarnOthers, shoutCarTheft, shoutRunOver, stuntWow, shoutPavement...), a survivor's cry
  for help once you're off, recognition later (shoutYouKilled, shoutRecognise, recogniseCar); shouts reach `SHOUT_RANGE`
  (40 m; muttered barks 16), a chase going past is narrated (chaseNarrate), callers give the car (witnessCallCar) or your
  look (witnessCallDescribe), the radio in a chase names your car (copRadioChase), officers say copStepOut / copDropWeapon;
  pairs who saw it talk about it (topics afterShootout / afterChase / afterCarTheft / afterRobbery / afterRunOver /
  afterBlast / afterCopKilled). Same gates as every bark. More situations: outdoors some call to their own people instead
  (shoutFamily, `callsFamily` hash), shots with nobody hit (shoutShotsFired / talkSawShots), a mugging / cash-machine
  robbery / pickpocketing / smashed parked car seen (shoutSawMugging, shoutSawAtm, shoutSawPickpocket, shoutSmashedCar +
  talk keys), you running past while wanted (shoutFleeingPast, `FLED_GAP`), hiding (stood still `HIDE_STILL` s, wanted,
  no live fix: shoutHiding / talkSawHiding), the stolen car crashed where it was taken (shoutCrashStolen, by plate), a
  burning car (shoutBurningCar), a bystander telling a searching officer which way you went or covering for you if you
  helped them (copLostTellWay / copLostCover, `tipKeyOf`), an officer who chased you knowing you at 0 stars
  (copRecogniseYou, `copKnowsYou`), and a bystander after you die / are cuffed (shoutPlayerDied / shoutArrested, via the
  `playerWasted` / `playerBusted` events). ~3,100 witness lines over 64 keys (each >= 40; the common ones >= 100, tested)
  and ~360 conversations.
  **Detail tokens** (`lines/tokens.ts`): {car} (spec label, model number dropped: "Movemaster"), {colour}, {plate}
  ("7-K-Q"), {heading} ("north", "towards the water"), {weapon}, {count}, {victim}, {shirt} (your outfit; none in a
  disguise or at the wheel), {place} ("the diner", else the street); the picker skips a line whose token it can't fill
  (`tokenMask` per line vs `availMask`). Lines in `lines/witness/*.ts`.
- **Shown**: `sim.speech` (`Speech`: speaker name, text, your reply, voice, position), one subtitle line naming the
  speaker. **Spoken** (`src/systems/voices.ts`, renderer side): browser speechSynthesis, a voice per sex and accent
  (Westgate British), pitch / rate by age, temper and panic, volume by distance; Settings > Audio: Voices on / off and
  volume. Officers warn twice then charge disorderly conduct.

## Getting around and hiding

- Kerbside parking (`curbSpots` in `src/vehicle/fuel.ts`, `sim.stepParking`): both kerbs of every side street are
  lined with parked cars that suit the district (villas: luxury cars; docks: pickups, vans, dented beaters), avenues
  only mid-block and sparsely, never by junctions, crosswalks, bus stops, hydrants, doors, drives or the street in
  front of a police station. Mostly full (`CURB_FILL`: ~3 in 4 side-street spots; villas and warehouses fewer; at most
  `PARK_MAX` 100). Cars fill in up to 125 m from you, only where you can't see them (`sim.inView`), and go
  past 170 m once out of sight; the same kerb fills the same way every visit (own `parkRng`, so parking never shifts the main stream). A parked car is rarely
  more than ~25 m away on a side street, ~45 m on an avenue (`tests/fuel.test.ts`). No keys: hot-wire them.

- `src/world/transit.ts`: bus stops (with shelters) mid-block on the avenues; buses pull in and wait.
  Board a stopped bus or the cable car with F (gun away, small fare), ride as a passenger
  (`sim.riding`; not "on foot" for traffic/arrests), F to get off when it stops. Gun out, F hijacks (the cable car too:
  you drive it on its rails). The cable car stops for anyone waiting beside it (`CABLE_WAIT_SIDE`).
- `src/world/metro.ts`: one station per district; F at an entrance rides to the next station. Underground
  nobody can see you; police who saw you go down search that entrance and send a car ahead.
- `src/world/roofs.ts`: fire escapes on two in three low/mid-rise flat-roofed buildings (hold E to climb, release
  between climbs). Each is built to its `escapeLook` (hash of the building): landings at every floor, switchback
  stair flights between them (taller ones) or a caged ladder; at the top a gooseneck over the parapet down a short
  inner ladder onto a grating, a safety gate or chain, a wall lamp (lit at night) wired over the parapet, a warning
  plate, a drainpipe, rust streaks (`roofView.ts`, all small parts in one instanced unit-box batch). The solid bits
  up there (side rails, a hatch, a chair / crates / plants / dish) are roof items laid out by `escapeArrival`
  (roofProps.ts), never on the step-off point or the lane in from it (`tests/escapeTop.test.ts`);
  roofs are walkable via `city.surfaceAt(x, z, y)`; falling off hurts. Roof props (`roofProps.ts`) are solid on foot,
  stop rounds and hide you from police / witnesses / CCTV (`RoofProps.rayBlock`; thin masts and vents only stop rounds,
  rails neither); a billboard poster is a box from `POSTER_LIFT` up (you walk under it).
- `src/vehicle/boat.ts`: boats (jet ski, speedboat, fishing boat, police boat). Own water physics (thrust,
  rudder needs flow, sideways slide, swell) on any water via `city.waterLevelAt`: bow, stern and both sides
  must stay over water, so quays and the shore are hard edges; they pass under road bridges. Jet skis and
  speedboats are moored at the quay of every canal, the river and each lake (and off the beach). Get off
  onto the nearest quay/bank (`landingFor`, within 4 m) or the beach. At 3+ stars on the water, the
  water police launch on the body of water you're on (the marina for the bay).
  Boats crash on the shore over `BOAT_CRASH_SPEED` (jolt, hull damage, jet ski riders thrown in); a holed
  hull sinks (`holeHull`, `sim.boatSunk`: no explosion, everyone aboard swims). Crews are shootable above the
  gunwale; blasts push boats. Boats burn fuel: fuel docks at the marina and on each moored stretch
  (`sim.fuelDocks`, hold E within `FUEL_DOCK_REACH`); dry, a boat drifts. You can always go over the side (you
  swim); getting off above 5 m/s hurts like a car bail (`BOAT_BAIL_HURT`). Taking a moored boat is theft if seen
  (`boatsTaken`: once per boat).
- Cars in water (`sim.sinkingCars`, `tests/sinking.test.ts`): a car that drives into the bay, a canal or a lake stalls
  and sinks (`SINK_RATE`, nose down `SINK_PITCH`; drawn from `v.y` / pitch); you and any NPCs swim out; it can't be
  entered.
- Sirens (`stepSiren`, `tests/siren.test.ts`): hold H (`SIREN_HOLD`) in a police car, the ambulance or the fire engine
  (`v.siren`): traffic pulls over. Not a crime; in a stolen car on the hot list it is heard: a radio fix when wanted
  (`SIREN_HEARD`), a fresh theft report every 30 s at 0 stars.
- Pushing (`pushCar`, `tests/pushcar.test.ts`): walk (not sprint) into an empty car up to `PUSH_MAX_MASS` and it rolls
  along at up to `PUSH_SPEED`.
- Roof riding (`sim.roofCar`, `tests/roofride.test.ts`): standing on a car's roof you go and turn with it; a change of
  velocity over `ROOF_HOLD` m/s^2 (hard turns, braking, a crash) throws you off (`ROOF_FALL_HURT`).
- Car alarms (`hasCarAlarm`: 60% of ordinary parked cars, `tests/caralarm.test.ts`): a bump over `CAR_ALARM_BUMP`, a
  round, a bat or a break-in sets `v.alarm` for `CAR_ALARM_TIME` s; civilians within `CAR_ALARM_HEARD` stop and look
  (which is how you get seen); nobody phones about the noise. Two-wheelers have no glass (`breakInHasGlass`) and
  hot-wire in `HOTWIRE_TIME_BIKE` (`hotwireTime`: bikes, scooters, choppers).

## On foot: water, cars, crowds

- Swimming (`src/player/swim.ts`, pure): over water (`swimSurfaceAt`; bridge decks are land on top,
  water underneath; the beach shallows are wading) you fall to the surface and swim (`player.swimming`):
  1.2 m/s, crawl 1.8 m/s draining energy, head at the surface, no guns. Quay walls are hard edges; E /
  Space within 1.5 m of a quay or bank (`landingNear`, shared with boats) climbs out, the beach you swim
  onto. Nobody drowns. Officers on foot wait at the quay and can't cuff a swimmer; people knocked in swim
  to the nearest bank. A boat lost far out leaves you swimming where it was. Water is the exact outlines
  and the curved coast (`coastX`), same answers as `city.waterLevelAt`, through a cached grid (32 m
  region lists + a lazy 4 m cell cache: a cell no outline crosses is one answer, edge cells are tested
  exactly). `landingNear` rings out from you to the nearest dry spot clear of walls (boats:
  `LANDING_REACH`). A dropped gun that lands in the water sinks (`dropWeapon(x, z, id, y)`).
- Bodies don't overlap (`src/ai/crowd.ts`): people are pushed out of every vehicle's collision circles each
  step (boats only push swimmers; a standing car's boxes are reused between steps, so the parked kerbs
  cost nothing), with no damage (fast cars still use the run-over path), and keep a soft
  distance from each other on a spatial hash (step right when walking into someone).
- Getting out above 5 m/s is a bail (`bailHurt`, `bailDownTime` in `rider.ts`): knocked down, tumbling, hurt
  by speed; the car rolls on driverless. Exit side (`exitSpot`): left, right, then the back; never into a
  wall, water or a lane with a car in it or coming.
- Dropped guns are `weapon` pickups (2 min): dead officers drop pistols, SWAT / soldiers rifles, armed
  crew their pistol; walk over to carry it if you have room.

## Traffic manners and spawning

- Traffic stops with its front bumper at the stop line (`STOP_LINE`, nearer on the diagonal and at roundabouts), sees
  a person about to step into its path from the side (`STEP_IN_LOOK`), and a car that has drifted `LOST_OFF_STREET`
  off its street re-homes (`tests/trafficstop.test.ts`). A car stopped alongside one waiting for a person backs off
  after `BESIDE_AFTER` s, or overtakes if it can't.
- A car stopped 4 s behind a stationary obstacle (parked/abandoned car, wreck, the player's stopped car)
  honks once, then goes round it through the next lane when it's clear for a safe distance and gets back
  in (`traffic.ts`, `tests/overtake.test.ts`). Never past a car in a queue or waiting at a red light; hotheads
  (and anyone already wound up) stay behind your car and fume instead (road rage).
- Someone standing still in the lane (the player on foot or a pedestrian): ordinary traffic stops further back
  (`STANDING_BERTH`, more for long cars: `swingRoom`), honks after `PERSON_HONK_AFTER` (1.2 s) and after `PERSON_PASS_AFTER` (3.5 s) edges round
  them at walking pace (`PERSON_PASS_SPEED`) on whichever side fits on the road and is clear of parked or queued
  cars, oncoming traffic and other people, keeping the car's side `PERSON_GAP` (1.2 m) from the body; it backs up
  for room if there is some, and holds still rather than come closer than `PERSON_MIN_GAP` (`passPerson`,
  `tests/standing.test.ts`). Not with them just short of the stop line on a red, or with under `PASS_GREEN_LEFT`
  (4 s) of green left (caught half way round it sat astride the centre line at the junction mouth and knotted up
  the cars turning in): it waits for the green. People walking across are still waited for. Someone who stays
  within `PINNED_R` (2 m) of one spot for 3.5 s counts as standing whatever their speed says (pinned against a
  parked car they still "walk"). Patrol cars (police in traffic) go round people too (one sat in front of you for
  good and backed the street up). A car stopped for someone standing in the road doesn't count as a queue for
  `exitBlocked`. The gridlock tests include the player standing in each lane at the junction, watched city-wide.
- People on foot who get nowhere for 3 s while trying to walk (`sidestep` in `peds.ts`: wedged between a van's
  nose and a parked car) step aside for 1.5 s, the other way each time (`tests/sidestep.test.ts`).
- Turning (`aimThroughTurn`, `tests/longvehicles.test.ts`): through a junction traffic follows an arc from its
  lane into the new lane (radius up to `TURN_RADIUS`, never under the vehicle's own turning circle, speed capped
  for the arc), so left turns don't cut into the lane of cars waiting at the line and long vehicles don't swing
  across the street on right turns. The lookahead grows with the wheelbase (a bus over-steered into parked cars).
  Turning circles: `wheelBase / tan(steerMax)`; buses and lorries have real-world locks (a bus ~7.5 m at the
  rear axle) so they get round a 14 m side street. A car parked at the kerb clear of a vehicle's lane strip isn't
  an obstacle for it, even if it's still a little crooked out of a turn (`clearOfLane`).
- Vehicles spawned at rest sit on the ground (`settleVehicle`: height and slope tilt from the terrain, boats
  on the water); people spawn at ground height (`tests/settle.test.ts`).
- Horns: `sim.honks` (`collectHonks`: the player's while H is held, traffic on onset) for audio; people in the road ahead of a horn
  step aside.
- No pop-in: ambient cars, parked cars and people spawn only where the camera can't see (`sim.inView`:
  view cone from `cameraYaw` + a roof-height march for buildings in the way) and stay while in plain view
  until out of sight or past `sim.drawDistance` (set by main.ts from the graphics setting; people 250 m).
  `tests/popin.test.ts` checks a long drive.
- Street life (`src/world/streetLife.ts`, `tests/streetLife.test.ts`): the ambient targets are `PED_BASE` people
  (spawned 30-100 m out, gone past 120 m unseen) and `TRAFFIC_BASE` cars (70-210 m, gone past 250 m) x the hour /
  weather (`crowdFactor`) x the district you're in (`DISTRICT_LIFE`: Financial District, the Wharf, Lantern Row busy;
  Palm Crest, Dogpatch quiet); shop customers don't count against the street crowd (`sim.streetCrowd()`). Drawn
  from their own stream (`popRng`): the crowd never shifts the main one. A jump of over `JUMP_DIST` in a step
  (teleport, the metro) tops up every step for `CATCH_UP_TIME` s, still out of view. `sim.fillAround()` fills the
  streets at once in view or not, only behind a cover: main.ts after the load (and the constructor fills the kerbs),
  the respawn under its black (`fillPending`). Debug teleports: call it after moving the player. Measure:
  `LIFE=1 npx vitest run tests/streetlife.measure.test.ts --silent=false` (people within 60 m, moving cars within
  120 m, parked within 60 m). Traffic AI looks only at the cars within 170 m / people within 80 m of each driver
  (`NearIndex`, `src/core/nearIndex.ts`, also the 7 m pair sweep in `stepImpacts`), so fuller streets cost less.
  Fuller streets met two old gaps: someone walking into the side of an AI car that's pulling away is brushed aside, not
  run over (judged by how fast the touching part comes at them, `SIDE_BRUSH_SPEED`; your car keeps the plain rule),
  and a parked car exactly at the edge of the lane strip is clear (`clearOfLane`: a bus beside a kerbside van).

## The army

`src/world/military.ts`: Fort Bayview covers the four by two blocks in the south-west corner (`FORT_BLOCKS`,
`base.area`; a ~290 x 122 m yard): the streets between them are closed (`'base'`), what was built there is
cleared (still generated, so the rest of the city is unchanged), no pedestrian paths inside the wire. Chain-link
fence (cut into pieces that follow the slope: `fencePieces`) with the main gate south and a rear gate east onto
the avenue, guard booth; three rows of barracks (west), the HQ with its flag and the parade ground with a
reviewing stand (middle), the fuel depot and the firing range (shelter, targets, berm) by the main gate, the
motor pool (three tanks, three army utility trucks, the workshop), two hangars, the helipad and a container
stack (east); internal roads (spine and cross road), aprons and the range are painted on the ground and are
real surfaces (`baseGround`). Guarded but breachable (`src/ai/army.ts`, `sim.stepGarrison`,
`tests/fortguard.test.ts`): six towers (four corners, two mid-fence; guard on top at `TOWER_TOP`; the main gate
pair watch the street, the rest the yard; long narrow cones sweeping a little), posted guards at both gates (all
round), the tanks, the helipad, the fuel depot and the HQ (`post`), four patrols (two round the inside of the
fence one each way, two inner loops that never come over to the west); every structure is a solid (cover from
sight and rounds; the test checks none overlap a gate, a post, a patrol leg, a parking spot or the helipad); a
gap in the west fence where the wire is down, hidden behind the middle row of barracks. Each guard has its own cone and
range (`SOLDIER_SIGHT`); at night they see `NIGHT_SIGHT` as far except in a floodlight's pool. Seen inside the
wire, a guard's awareness builds (faster up close) and drains out of sight; at 1, or a guard sees a body in
the yard, is hit and still up, or sees you commit a crime at the fort (inside the wire or within 10 m of it;
a scuffle down the street is the police's business): the alarm (`sim.baseAlarm`): 3 stars (the old
trespass rule; a live fix if they saw you), four reinforcements out of the barracks door then one every 8 s
(up to 8), and every soldier fights (traced rounds; tower guards from the tower). Shots they hear (within
`SOLDIER_HEAR`) send them to look, no alarm: a guard dropped with one round unseen (a tower: the body stays up
there) is one fewer. The garrison is posted while you're within 300 m of the wire (`fortDistance`; own Rng stream: the main one never
shifts), stood down past 450 m from it, and a dead guard's slot refills only once you've gone. Floodlights are drawn
(mast lamp heads; High/Low: an additive pool disc of the sim's radius; Ultra: a lamp in `lampHeads` over the
pool, so the ground shader and pooled point lights light it). The alarm ends with the stars. Getting into a
tank = 4 stars at once. Your tank:
heavy, slow, left-click (or touch FIRE) fires the main gun (2.5 s reload). Its reticle is drawn where the shell will go
off: `sim.tankAim` (pure geometry in `src/vehicle/tankGun.ts`: muzzle, `shellImpact`, `reloadFraction`; the same ray
`fireTankGun` uses, against walls, ground, poles, hedges and vehicles), projected by the HUD (`drawTankReticle`) with
a reload ring, dimmed when nothing is in range (`TANK_SHELL_RANGE`, `tests/tankgun.test.ts`). At 5 stars one tank rolls out of the gate to
hunt you (6 stars: two); tank crews shell you when they see you. From 4 stars, cars are sent to
barricade junctions 110-230 m away that you can't see (they swing across the road out of sight).
Two army helicopters sit on the helipad at the back of the yard (`base.heliSpots`, `sim.milHelis`): at 5+ stars one
scrambles (never both: one helicopter on you at a time, it takes over from the police one); it hunts with the police
helicopter's AI (must see you) and is an unarmed spotter like it; stood down they fly home and land.
Aiming covers near straight up / down (`AIM_PITCH_LIMIT` 1.45 rad; the camera boom stays low when you look up).
Your rounds hit helicopters against the real airframe (`heliRayHit`: body + tail boom turned to its heading), but
small arms barely scratch one (`HELI_ROUNDS_TO_DOWN`: ~3,000 pistol rounds, ~300 rifle rounds, 60 from the .50);
explosives as before. Shooting a crewed one is assaulting police; brought down it falls (`stepHeliFall`), crew dead.

## Gangs

`src/world/gangs.ts`: Rust Crew (Dogpatch Yards) and Verde 24 (Mission Flats) hold a few blocks each
(tinted on the minimap). Members hang out on a corner, many armed, never report crimes (or bodies) to the police.
Any harm you do them (shot, punched, run down, blown up, burnt) makes the crew hostile (`angerCrew`). Police
shooting on their turf: armed members turn on the officers (`crewDefends`). Rarely the rival crew turns up at a
manned corner out of your sight for a shootout (`rivalClash`).
Heat builds if you're on their turf with a gun out, loiter on their corner or mouth off; hurting one makes
them hostile at once. At `GANG_HOSTILE` anyone from the crew who can see you comes for you.

## Weather, crowds, hours

`src/world/weather.ts` (pure): clear / fog / rain on its own seeded stream. Rain wets the roads (tyre grip
down to 75%, via `city.grip`); fog and rain cut how far witnesses and police can see. Night does too
(`daylightSight`: `NIGHT_SIGHT` 0.75 from 21:00 to 05:00, ramps at dusk and dawn; `sim.streetSight()` in every police
and witness sight test; floodlights, CCTV and the helicopter's light don't care). Fog and rain cut the helicopter's
range (`intel.skySight`); rain roughens the bay (`waterRoughness`: boats up to 20% slower on open water, bigger swell). Traffic and crowds
follow the clock (rush hours busy, 3 a.m. quiet, fewer people out in the rain). Every shop, diner, gun store,
dealership (and body shop) and the hospital is open 24/7.

## Daily life

`sim.clock` (0..1, `DAY_LENGTH` real seconds per day) is simulation state; the renderer reads it.
Hunger and energy drain over time. Starving never does damage: sprint is 20% slower and energy drains 20%
faster. Exhaustion blocks sprinting. Bank
money is safe from death/arrest; transfers need an ATM (inside a store or the bank). Owned homes have a
bed: hold E beside it to sleep 8 hours, heal and save (not while wanted), and a stash (inventory, I). Sleeping passes
the time (`sim.passTime`: the weather steps on, shop / loot / chop cooldowns and buffs run down) and you wake by the bed.
Dying respawns you at the nearest hospital (`nearestHospital`).
Saves (`exportSave` / `importSave`, `tests/garage.test.ts`): written only when `sim.canSave()` (0 stars, alive, no hot
cash); the position (`savePos`: the bed you slept in, else where you stand on foot on the ground, else the nearest
pavement node; same seed only), owned cars and the outfit are saved. Nitro kits are withdrawn: old saves get $200
each back (`NITRO_REFUND`). An item that would do nothing (first aid at full health, food when full) isn't used up.
Garages (`src/systems/garage.ts`, pure): a home has 1-3 spaces by its price (`garageSpaces`; `homePremium` prices
the bigger ones), kerb spots near its door reserved from parking (`garageSpots`). A bought car goes to a home with a
free space (else it waits at the dealer); hold E in a car (not police / stolen-hot / boats / heavies) at your space to
keep it there. `sim.ownedCars` (saved) follow the car's health and fuel; a car left somewhere returns to its space
once despawned, one wrecked or sunk is written off; it's spawned at its space when you come within 150 m out of view.
Gigs (`jobs.ts`): legal jobs fail the moment you get stars; rideshare passengers refuse bikes, boats, heavies, police
cars and burning cars (`rideRefusal`), wait `RIDE_WAIT` s while you're out of the car and fail in another car.

## Activities (`src/game/*Run.ts` runners, pure rules in `src/systems/`)

Each runner hangs off `sim` (`contracts`, `chop`, `pickpocket`, `fence`, `streetEvents`, `races`, `heists`), has its own
Rng stream (`city.seed ^ const`) and spawns from the activity id range (`ACTIVITY_ID`, `spawnPedFrom` /
`spawnVehicleFrom`: the main stream and ambient ids never shift), out of sight (`inView`), kept from despawn by
`keepsPed` / `keepsVehicle`. Hooks: `activityObjective` (one line; `subtle` = minimap marker, no beam),
`activityPrompt`, `activityTalk` (T), phone rows (`contactRows` -> Work > Contacts, `planRows` -> Work > Plans; Enter sends
`act:<verb>:<what>` to `activityAction`). Tests: `contracts`, `chopshop`, `pickpocket`, `fence`, `streetevents`,
`races`, `heists`.
- **Hit contracts** (`contracts.ts`): three handlers in three dens (bar, laundromat, pool hall), tiers 1-3 unlock by
  contracts done (an armed nobody / minders / a motorcade: VIP in the passenger seat, two escort cruisers in police mode
  `escort`). T at the handler twice to accept; paid only at the same den at 0 stars (`claimCheck`), and only if the
  kill was yours (`sim.killedByPlayer`; tier 3 by the VIP's seat key `passengerKillKey`): dead by another hand, it's off. Targets keep the
  plain x4 head-shot maths. The old phone hit job is gone.
- **Car orders / chop shops** (`chopShop.ts`): two harbor garages. An order (kind + colour) comes by text, one is
  parked at a kerb; hold E at the door in it: pay by worth and condition, hot plates half. Any other car strips for a
  little (cooldown). Shut while wanted.
- **Pickpocketing** (`pickpocket.ts`): from behind, sneaking (slow walk), hold E `PICK_TIME`; their eyes, a wary mark
  or a watching crowd and you're caught (`theft`). Stolen phones / watches go in the pack, hot `HOT_GOODS_TIME`.
- **Fence** (`fence.ts`): call Silk from Work > Contacts, meet out of sight a short walk off, T sells all stolen goods at 80%
  (pawn shops 45%, never while hot, never jewellery). Gone if you're wanted.
- **Street events** (`streetEvents.ts`): rare, one at a time, heard on the subtitle line: bag snatch (stop the thief:
  no assault; E the bag, T it back for a thank-you or keep it), hold-up (step in / face him down: a thank-you; ignored,
  it's called in, not about you), club fight at night (T breaks it up), drunk driver (`weave`; boxed in, he gets out).
  Culprits are fair game (`isCulprit`).
- **Street races** (`races.ts`): 22:00-04:00 at two meets (`pickMeets`, far from stations): three rivals and a crowd.
  Pull up in a car, hold E to pay the entry; seeded checkpoint route of junctions (`makeRoute`), road flares at the
  next two (`flarePts`, drawn by the renderer), rivals drive it with `driveRoute` (`races.drive` in `stepAi`). Winner
  takes the pot (`racePot`). A patrol that sees the crowd (`CROWD_SEEN`, LOS) breaks it up: no stars, entry lost.
- **Heists** (`heists.ts`): a jeweller's (boutique), the armoured-van depot (harbor warehouse), a club's back office.
  Case it (`casingRate`: on foot by the door or inside, gun away, no stars, not seen by a guard near the safe,
  `CASE_TIME`) -> Phone > Work > Plans shows the plan and prep (drill, thermal charge, getaway car at a kerb; disguise kit
  from a store). Cased: 1 guard, reported only if seen; blind: 3 guards, the alarm at once; no tool: a slow locked
  safe. One `heist` crime per job (bank-job stars); the take is hot cash (+ fence-only jewellery). Cooldown two days.
  Cased = tracked by itself (`heist:N` waypoint), one step and one place per line (`trackedStep`): no tool: "phone
  (P) > Work > Plans > buy a drill or charge" (small pin on the safe, no beam); then "Go to the safe in the ..." (beam,
  pin and GPS on the SAFE, the distance to the safe), inside "Safe: in the back office...", at it "hold E". Buying
  a tool tracks the nearest cased target; the safe open lets the pin go, and a getaway car bought for it becomes
  the next line ("Get to the getaway car", `fleeCar`) while the take is hot.
- Saved: contracts, chop order / cooldowns, hot goods, heists (cased, casing, cooldowns, getaway).

## Conventions

- Strict TS (`noUnusedLocals/Parameters`). Prefix intentionally unused params with `_`.
- New gameplay = pure code + a Vitest test. Renderer changes must not mutate sim state.
- Keep the map/vehicles/weapons/brands original — no names, logos, characters or UI copied from
  existing games.
- `npm install`, `npm run build` and `npx vitest run` must all pass before committing.
- Debug tip: the camera/aim yaw is passed as `InputFrame.cameraYaw` (movement basis) and
  `aimYaw/aimPitch` (the renderer's hand-to-crosshair direction: facing, mugging, the tank gun).
- Hit registration: your on-foot rounds don't use aimYaw/aimPitch: the renderer also sends the crosshair ray
  (`InputFrame.camX..` / `lookX..`) and `sim.crosshairAim` traces it (people where they are this step, cars, poles,
  hedges, walls, ground; things behind your hand skipped) and fires from the hand (1.45 m up) at that point; at a
  person, at the point on their centre line, so the round meets the part the crosshair is on. (Aiming the hand at
  the wall behind someone near passed up to ~0.6 m beside them: the camera is 0.7 m right of and 2.2 m behind you.)
  `rayVsPed` is the one person test (a muzzle already inside someone's cylinder hits them). A round that meets
  something the camera looks past leaves an impact puff. `tests/hitreg.test.ts` + `tests/helpers/aimHarness.ts`.
  One trigger pull shoves a person at most `SHOT_KICK_CAP` (3 m/s; a shotgun inside 5 m `SHOTGUN_KICK_CAP`) however
  many pellets land (`shotKick`); a knockdown still goes by the weapon's own blow (hand cannon, sniper). Blasts and
  cars as before. `pedHit` carries `sx`/`sz` (where it came from) and `kind` (weapon id, an NPC gun, or 'blast' /
  'debris' / 'fire'). Your rounds and blasts that hit a body on the ground emit `corpseHit` (no damage, no shove;
  the body is low, `CORPSE_HEIGHT`, so it never stops a round at someone standing behind it). `tests/hitevents.test.ts`.
