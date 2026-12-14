# Portfolio prototype: brick tower

A tower drawn like an architect's ink drawing, built from tetromino pieces. Each lift stop
clears pieces to reveal a floor: a low-poly scene painted in watercolour.

## Run it

```sh
npm install
npm run dev        # http://localhost:5173
npm run build      # production build in dist/
```

Deep links use each floor's `id` from `floors.js`, e.g. `/#forza`, `/#riot`, `/#1minus1`, `/#kitchen`.

## Controls

- The visit starts in the lobby. Scrolling down (or swiping up) takes the lift up the tower, one
  floor per gesture; scrolling up goes down. Floors are built on top as you arrive
- Drag to look around (mouse: any direction; touch: sideways only). The camera stays in front of
  the two walls that open up
- Pieces and props settle with a little spring as they land (`world/settle.js`)
- Roof: drag the piece hanging from the crane to swing it (`world/crane.js`); in the storm the wind
  swings and twists it too, and fights you for it
- Click toys (`world/toys.js`): the kitchen's pan tosses what's in it, the Riot floor's coins topple
  and restack, and the squirrel bounds off to hide behind the other plant (click again: it comes back)
- Lobby contact signs on hover (`world/signs.js`): the sign hops and coin-flips in stepped 8-bit
  frames, the icon's pixels push out of the panel as 3D voxels with a wave running down them, and
  sparkles twinkle at its corners; it settles flat when the pointer leaves (held still with reduced
  motion: the pixels just stand out)
- Touch: pinch to zoom in on a floor; while zoomed in, one finger pans and swipes don't change
  floors (pinch back out or use the lift). Changing floors resets the zoom
- `↓` `PageDown` `Space` go up, `↑` `PageUp` `Shift+Space` go down; `Home` back to the lobby, `End` to the roof
- Lift buttons (fully keyboard accessible; the current floor is marked with `aria-current`)

Floor changes are announced to screen readers. With *reduce motion* switched on, floors switch instantly.
Without WebGL, the page falls back to the text panels stacked as a normal page.

## Structure

```
src/
  floors.js          content for each lift stop (text, tags, links) + easter egg messages
  main.js            page glue: renders panels and lift, wires navigation, picking, URL hash
  navigator.js       wheel / swipe / key input -> single floor steps
  style.css
  world/             framework-agnostic Three.js code (no DOM besides the canvas)
    world.js         renderer, perspective orbit camera, goTo(step), pick(x, y)
    building.js      tower layout: slabs, walls, windows, roof and crane, all as tetrominoes
    tiler.js         seeded tetromino tiling of a grid with holes (walls, slabs, parapet)
    pieces.js        PieceSystem: instanced tetromino pieces + line-clear / drop-in animation
    groups.js        animation groups (progress 0..1 -> staggered per-item motion)
    props.js         prop library (people, trees, desks, trophies, race car, ...)
    stage.js         scene authoring API: put(), floor(), rug(), blob()
    scenes.js        the watercolour dioramas and the landscape
    pixelart.js      pixel-art fighting-game screens for the Evo cabinets
    scroll.js        scrolling through a full-page screenshot on the prints and laptops
    shaders.js       ink, prop (watercolour or lit), wash and shadow-map shaders
    materials.js     paper / ink colours and the shared materials
    lighting.js      lighting styles (presets) and the props' shadow map
    palettes.js      block colour palettes (tower and neighbourhood)
    weather.js       rain and snow particles (GPU-animated, one draw call each)
    surroundings.js  streets, street trees, lamps, parked cars, rooftop plant
    exhibit.js       how floors are dressed: white-model scenes plus the site and logo
    storm/           the roof in a storm (loaded on its own, after the first stop shows):
      storm.js       the scene, lights, crane rigging and the enter / leave fade; LOOK at the top
      materials.js   physically lit concrete, steel, panels and glass for the same instanced pieces
      sky.js         storm clouds at dusk, rain shafts, lightning in the cloud
      rain.js        GPU rain streaks, slanted by the wind, lit by the floodlight and lightning
      lightning.js   forked bolts, flashes, sheet lightning, thunder (camera shake)
      wind.js        the wind and its gusts: drives the rain, clouds, beam haze and the crane's load
      weathers.js    the weathers (sunny, golden, night, mist, storm, clearing) and the slow loop through them
      city.js        the streets (traffic, street lights), a city of tetromino buildings, the mountains
      post.js        HDR, bloom, film grade, and the fade over the paper
public/sites/        site screenshots per floor (desktop hero, scrolled section, mobile)
```

### Art direction

- **Building: pencil drawing.** Paper-white pieces with pencil-grey outlines (`PENCIL` in materials.js) drawn in the shader (constant
  pixel width, lines only where a piece's outline is, so each tetromino reads as one shape).
  Top faces white, left faces light grey, right faces hatched. Glass panes are multiplied over
  the interior with a mullion cross and reflection strokes.
- **Brand accents.** About 40% of each floor's top-course pieces get a watercolour wash in the
  floor's `accent` colour (`ACCENT_SHARE` in `building.js`).
- **Basement: a site section.** The kitchen sits below ground. An invisible paper cap at y = 0
  hides it from above; when you visit, the front of the site dissolves and the cut faces are
  drawn as hatched soil, like an architectural section (`uCut`, `buildGround()` in building.js).
- **Dramatic camera.** Each move between floors picks a random shot (low close-ups from the left or
  right, a worm's-eye view, a Dutch tilt, a tight side-on corner, three-quarter), never the same twice running, moving straight
  from one shot to the next. The lobby street view and roof hero shot stay fixed. `SHOTS` and
  `DRAMATIC_CAMERA` at the top of world.js.
- **Desktop start: street view.** The lobby is seen low and nearly front-on (`STREET_EL`,
  `STREET_AZ` in world.js); the camera swings up to the usual three-quarter view as you go up.
- **Opening view.** The roof stop (the end of the visit) is a low shot looking up the finished tower (base cropped, crane in
  view), with a neighbourhood of tetromino blocks fading into the paper and a watercolour sky behind, and the lobby (the start) sets the name on
  the paper with an architect's title block. Each part has a switch: `HERO_VIEW` / `HERO_EL` /
  `HERO_CROP` in `world.js`, `CONTEXT` in `building.js`, and `titleBlock` on the lobby entry in
  `floors.js` (remove it to get the card back).
- **Neighbours' rooms.** Two neighbouring blocks, placed in the gaps either side of the tower in the
  opening shot, have a corner room cut open: a small office and a living room, furnished with the
  same props (`buildContext()` in building.js).
- **Roof: a storm** (`world/storm/`, switch: `STORM` in main.js, or `?paper` in the URL). Arriving on
  the roof, the drawing fades into a storm (`REVEAL_TIME` in storm.js; both are drawn from one camera with a slight hand-held sway that comes in with the fade, so the pieces' lines stay together), then lightning strikes the crane. Behind it is a physically lit scene at dusk: the same
  tetromino pieces as wet precast concrete (seams, dirt streaks, puddles with rain rings, water
  trickling down the walls), the brand colours as painted panels, a safety-yellow crane with aviation
  lights, lit windows in the tower and the city, a floodlight on the mast whose beam the rain shows up
  in, wind-driven rain, storm clouds lit by a low sun breaking through, and lightning.
  - The storm draws the drawing's own pieces: each instanced mesh gets a twin with a PBR material that
    shares its geometry and instance matrices, so the build and the crane all
    carry over. The floors' props (people, furniture, the car, the site screens and logos), the street
    furniture and the neighbours' rooms get lit twins too, following the drawing's every frame, so they
    show through the tower's glass (`#buildProps()` in storm.js). Indoors they take an indoor fill
    light from the weather (`indoor`) rather than the sun. Roles for the crane's pieces (`crane`, `load`, `cargo`) are tagged in `buildRoof()`.
  - **The city round it** (`storm/city.js`): a street grid in the ground shader, running out to the
    horizon, one grid with the drawing's ring of streets (`RING`, `BLOCK` in surroundings.js: the
    neighbourhood is placed inside its blocks, `lot()`, so every street runs through), with
    moving traffic (the drawing's parked cars stay out of it) and street lights after dark; a low-rise city whose buildings each stand on a tetromino
    footprint, kept below the camera so the tower stays the hero; two downtowns and a broadcast mast on
    the skyline (where the roof shot looks: `CAM`, `VIEW`); fields and village lights beyond; and two
    ranges of mountains lost in the haze. Windows everywhere sit in the middle of 2 x 2 cells, clear
    of the seams, and light up a tetromino at a time. One instanced mesh for the city, two for the
    mountains; the storm's camera sees further than the drawing's (`far`).
  - **Left alone on the roof** for 15 s (`IDLE` in main.js) the panel and the lift fade out
    (`.ui-idle`); a click, touch, scroll or key press (not just moving the mouse) brings them back. Other floors keep the UI.
  - **Accents**: the floors' colours (`uAccents`, `ACCENT` in glsl.js, muted) turn up around the
    tower too: about half the neighbour buildings have a few pieces painted in one of them; in the
    city about a quarter of the concrete buildings have a coloured shopfront fascia over a shop window
    that lights up after dark, and a few are painted all over. Storm only; the drawing is unchanged.
  - **Phones** draw the storm lighter (`PHONE` in storm.js): at 1.25x resolution with bloom at
    half that, no shadows, the floors' insides left out (they're barely seen through the glass),
    less rain, reflections re-taken every 10 s, and 30 frames a second once it covers the screen.
  - **Wind** (`storm/wind.js`): a breeze left to right with random gusts. It slants the rain, drifts the
    clouds and the beam's haze, and pushes the crane's load: drag `|w - v| (w - v)` on the pendulum,
    so it leans downwind and gusts set it swinging, plus a twist on the cable from the wind's swirl
    (`DRAG`, `TWIST_*` in crane.js). You can still grab and fling it.
  - **Lightning**: a strike every 5-12 s, a quarter of them on the crane; each is two pulses at most
    (photosensitivity), and thunder shakes the camera a little.
  - **The weather turns** while you stay on the roof (`storm/weathers.js`): it starts on a sunny day,
    then golden hour, night (stars, moonlight, the city lit up), dawn mist, the storm (with lightning
    and rain), the clearing after it, and round again. Each holds 30 s and
    blends into the next over 15 s (`HOLD`, `BLEND`); the loop pauses while you're off the roof and
    carries on when you come back. Each weather is a set of values (light, sky, clouds, fog, rain, wetness,
    wind, lit windows, lamps, lightning); add one to `WEATHERS` and `LOOP`. Reflections are re-taken
    every few seconds while the sky changes. With `?debug`: `world.storm.weather('night')` jumps to
    one, `world.storm.cycle.speed = 20` runs the loop fast.
  - The walls only run with water while it rains; puddles on top faces dry off slowly after (`rain`,
    `wet`).
  - Rain and clouds drift by the wind added up a frame at a time, and the rain leans into gusts
    gradually (`rainLag`), so nothing jumps when the wind changes.
  - With reduced motion it appears at once and holds still: no falling rain, wind, lightning or
    changing weather.
  - The roof shot is lower and wider with the storm on (`STORM_EL`, `STORM_CROP`, `STORM_HEADROOM` in
    world.js), to leave room for the sky. Colours, lights, fog and exposure: `WEATHERS` in weathers.js.
  - Cost: nothing until the roof. It loads (13 kB gzipped) once the first stop shows, and is drawn only
    while it's on screen; phones get fewer drops, no MSAA and no floodlight shadows.
- **Labels: drawing-sheet style.** Floor panels and the lift are solid paper with square corners,
  an ink border and a thin outer frame; panels have a header strip with the floor name and its
  level as the sheet number, washed in the floor's colour. The lobby intro is a blueprint cover sheet (deep blue, faint grid,
  white title block) so the first view stands out (`.panel--title` in style.css).
- **Phones: compact panels.** Only the header strip, title and links show; body text and tags open
  with a "More" button. The lobby shows just the name and a "Swipe up" cue. The panel area sizes to
  its content, and "More" starts open. On the floors the camera comes in close and aims at the
  floor's props, low in the room (so they fill the screen and a drag turns about them:
  `PHONE_CLOSE`, `PHONE_EYE`, `#phoneTarget()` in world.js); the roof ends close on the crane and
  the deck (`PHONE_ROOF_EL`). The shot is sized against the closed panel and centred in the space
  left above the panel as it is, sliding up or down when "More" / "Less" is pressed.
- **Contact.** LinkedIn, GitHub and email live in `contact` in floors.js. They show as buttons on
  the lobby and roof panels, and as clickable pixel-art signposts by the lobby entrance.
- **Lift: a section key.** The floor navigation is drawn on the paper like the key on an
  architectural section: a stack of pencil slices with level markers, the current floor washed in
  its brand colour, a ground line under the lobby and hatched basements (style.css, "Lift").
- **Props: modelled, not low-poly.** Boxes have softly rounded edges, curved parts are
  smooth-shaded, and foliage is lumpy displaced spheres. The Forza car (a silver 90s
  GT coupe, after the one on forza.net) is the one fully smooth model: its body and cabin are
  lofted surfaces (`Shape.surface()`, about 30k triangles in one mesh, built once in ~50 ms) in
  lacquered paint and glass that reflect a photo studio (the `gloss` material, GLOSS in the prop
  shader, shiny per vertex via `aGloss`). The Evo arcade cabinets are two players in one versus
  match (world/pixelart.js): both screens show the same scripted fight in sync, round 1 to the
  left player and round 2 to the right, with YOU WIN / YOU LOSE on each cabinet. It's drawn into a
  small canvas at 10 frames a second, only while the Evo floor is in view (stage.js `live()`),
  and held on one frame with reduced motion.
  The two wall prints on each site floor, and its laptop, scroll through whole pages of the site
  like someone reading them (world/scroll.js): a pause at the top, a screen at a time, then back
  up, with a slim scroll bar. They read `public/sites/{site}-page-1.webp` and `-page-2.webp`,
  full-page desktop captures shrunk to 768 wide and at most 3072 tall (a 960 × 4096 texture would
  cost ~20 MB of GPU memory each); a 16:10 image (1minus1's) is a still screen and doesn't move.
  The window moves in the screen shader (SCROLL), it only redraws while moving and while the floor
  is in view, and with reduced motion it stays at the top of the page.
  People are proper scale figures (about 1.75 tall): jointed arms
  and legs, a shaped torso, hands, shoes, hair, and a nose so you can tell which way they face.
  The `Shape` builder in props.js has `limb()`, `lathe()`, `profile()` and `blob()` for this.
- **Lighting: Model,** the base of every weather. A white architectural model in soft daylight: painted (gouache-like)
  props and soft cast shadows. Props cast real shadows onto the building and each other (a depth
  map from the light around the current floor, sampled with soft edges in the ink and prop
  shaders). The painted blob shadows under props only show where there's no shadow map (phones). Other presets
  (watercolour, golden hour, night) are still in `world/lighting.js`, and block palettes (stone,
  terracotta, slate, colour) in `world/palettes.js`. Pick with `LIGHT` / `BLOCKS` in main.js.
- **Weather: Mist** (`LIGHT` in main.js). Soft, nearly shadowless light with height fog that
  pools low, so the base of the tower and the streets fade out. Other presets in
  `world/lighting.js`: clear (`model`), rain, snow, sunset (`golden`), night, storm.
  - Fog (`fog: { density, height, base }`) fades everything into the paper colour, starting just
    past the floor in view (`uFogStart`, from the camera distance). The floor you're on always
    stays clear.
  - Rain and snow fall in a box that follows the camera (`weather.js`), never inside the tower's
    footprint. While they fall, the world redraws every frame (held still with reduced motion).
- **Surroundings** (`world/surroundings.js`). A square ring of streets around the plaza (two
  lanes, a centre line left as bare paper, pavements), with rows of street trees, lamps and parked
  cars along the far sides (the near sides stay clear, so nothing stands between the camera and
  the tower), and plant on the neighbours' roofs: air-conditioning units, water tanks and aerials.
  Repeated props are drawn instanced (`many()` in stage.js), one draw call per kind, and cast no
  shadows. Distant props fade into the paper like the neighbourhood blocks.
- **Floors: the exhibit** (`world/exhibit.js`). Each floor's own scene from scenes.js, as a white
  model (easter-egg props and anything with `keep: true` stay in colour). Its wall-mounted props
  (factories wrapped in `wallProp()` in props.js) are taken down so the walls can show the site:
  a big framed screenshot on the back wall, a second on the side wall, the logo, and a side table
  with a laptop and phone showing the desktop and mobile site. Where each piece goes can be set
  per floor in `LAYOUTS`. The lobby and kitchen have no site, so they're just their scene.
- **Sites and logos.** Screenshots are in `public/sites/`, named by `site` on each floor in
  floors.js (desktop 1024 × 640, mobile about 296 × 640; replace a jpg to refresh it). Logos are in
  `public/logos/` (`logo` on the floor: file and aspect ratio). SVG logos are built as solid 3D
  letters in the brand colour, standing free on a low plinth on the floor where `LAYOUTS` gives
  them a `stand` spot (otherwise mounted on the wall) (`logo3d()` in props.js, via three's
  SVGLoader; main.js fetches their source alongside the 3D code). PNG logos go on a sign panel:
  white artwork on dark, or `full: true` for a multi-colour logo on light.
- **Screenshot loading.** Screenshots don't load with the page. Once the first stop is shown they
  load three at a time, nearest floor first (re-prioritised on every move), and screens stay dark
  until theirs arrives (`#pumpTextures` in world.js).
- **Washes.** Floors, rugs, shadows and the ground are glazes multiplied over the drawing, so the
  tetromino lines show through them.

### How the reveal works

Every piece and prop belongs to a group: `roof`, `f{i}-front` (the two camera-facing walls of
floor *i*) and `f{i}-rest` (slab, back walls and the scene). Each group has a `progress` from 0
(built) to 1 (gone); GSAP tweens it and `Groups.update()` turns it into per-item motion. To visit
floor *i*: everything above is removed, floor *i* loses its front walls, everything below stays.

Everything is strictly sequential, so a piece never passes through one already in place: groups
move one after another (building from each group's lowest row up, clearing from the top down;
`PIECE_TIME` in world.js). A move of more than one floor is one quick transition instead: every
group moves at once, alongside the camera. Within a group
rows land bottom-up and clear top-down. All pieces travel the same distance and finish turning
while still 3 cells clear (`TURN_CLEAR` in pieces.js).

Pieces leave row by row from the top, wiping across the screen. Each flashes to solid ink (the
line clear), then rises straight up like a falling piece in reverse: constant speed, one whole cell
at a time, with rotation in quarter-turn snaps, until it leaves the frame. Played backwards that is
the build: pieces spawn above, fall into place and flash as they lock. Props arrive the same
way: as soon as the slab of the floor you're going to has landed, its props drop in from above
like pieces, alongside its walls (`DROP_AT` in groups.js), a cell
at a time, sweeping in from the back corner (things on tables and walls just after the floor
ones; a screen moves with its laptop or frame). Leaving a floor downwards, its props lift straight
out before its pieces clear. Props on any other floor (the ones you pass on a longer move) just
fade, so nothing ever falls through a floor it doesn't belong to; floor washes always fade
(`propItem` in groups.js, `hooks.arriving` / `hooks.leaving` set in `goTo()`). Tune it with `RISE_MIN` / `RISE_VARY` and `#write()` in `pieces.js`.

All pieces are drawn with one `InstancedMesh` per tetromino shape (about 500 pieces, 6 draw calls).

### Writing scenes

Floors are listed top to bottom in `floors.js`; to reorder the building, move entries there.
The roof comes first and one entry has `lobby: true`; anything after the lobby is a basement (no
windows, revealed with the cutaway). Lift numbers and the "Floor n" prefix are worked out from the
order. To add a floor: add an entry with a new `scene` key, then add that scene to `scenes.js`
(an `accent` colour and a `build(a)` function). Things in the landscape that stand in front of the
back walls (x > -7 and z > -7) are removed while the basement is open.

Interior floor space runs from -6 to 6 on x and z. The camera looks from +x/+z, so put tall things
and wall props by the back walls (x = -6 or z = -6) and keep the front low. Props face +z.

```js
a.floor('#d9cfc3');                              // wash over the whole floor
a.rug(x0, z0, x1, z1, '#d13639');                // rectangular wash
a.put(P.trophy(P.GOLD), x, z, { y: 1.2, rot: 0.5, s: 1.3, shadow: 0.5 });
a.put(P.banner(RED), x, -6);                     // on the z = -6 wall
a.put(P.progressBars(RED, [0.8, 0.5]), -6, z, { rot: Math.PI / 2 }); // on the x = -6 wall
a.put(P.squirrel(), x, z, { tag: 'squirrel' });  // tag makes it clickable (see easterEggs in floors.js)
```

New props go in `props.js`: combine `box`, `cyl`, `cone` and `ball` in a `Shape` and `build()` it.

## Performance

Open the page with `?debug` (e.g. `/?debug#evo`) for a live readout: fps while something moves,
pixel ratio, draw calls, triangles and build time; `window.world` is exposed in the console.

- **Draws only on change.** Frames are drawn during transitions, drags and on the roof (the sky
  drifts). A still view draws nothing, which saves battery on phones.
- **Adaptive resolution.** If animation runs slowly (median frame over ~24 ms), the pixel ratio
  drops a step, down to 1 (`#adaptResolution` in world.js).
- **Noise from a texture.** Paper grain, line wobble and watercolour blotches sample a 256 x 256
  tiling noise texture made at startup instead of computing fbm per pixel.
- **Paint first.** The page (panels, lift, paper) is a small script (~7 kB gzipped) and shows
  straight away; the 3D world (three.js, ~170 kB gzipped) loads as a separate chunk after first
  paint, builds, and fades in (`startWorld()` in main.js). Brand colours live in
  `world/accents.js` so the page doesn't need three.js to style itself.
- **Shadows.** One extra pass per drawn frame renders the props (only) into a 2048² depth map,
  centred on the current floor. Phones skip it entirely (and the shadow sampling in every shader
  with it): the painted blob shadows stand in there, the difference is subtle, and it's the most
  expensive part of a frame there.
- **Shaders compile up front.** Every material is compiled while the world builds, including those
  of props that stay hidden until their floor is visited, so a first visit never stutters
  (`#precompile()` in world.js).
- **Images.** Screenshots and the raster logos are WebP (about 60% smaller than the JPEG/PNG
  originals: 0.8 MB in all) and load after the page is up, nearest floor first.
- **Startup.** The tower builds in ~120 ms on a desktop (the props are more detailed than they were;
  prop geometry is cached, so repeated props cost nothing). Wall and slab layouts repeat, so each is
  tiled at most twice and reused mirrored (`tileCached` in tiler.js); the tiler's inner loop
  avoids allocations. `?debug` shows per-step timings in `world.timings`.
- **Testing on a phone:** use `npm run build && npx vite preview --host`, not the dev server. The
  dev server serves unbundled source files and is much slower to load.
- **Budget.** About 1,600 instanced pieces (6 draw calls, ~58k triangles) plus one draw call per
  prop; 30 to 230 draw calls depending on the view. A person is ~1,700 triangles; a floor's scene is 10k–25k.

## Next steps

- Tune the look: line weight, hatch density, accent share, wash strength (all in shaders.js /
  building.js)
- Idle life: crane swinging its piece, people bobbing, screens flickering on the Evo floor
- Orbit feel: limits, speed and the ease-back are constants at the top of `world.js`
  (`FOV`, `AZ_LIMIT`, `EL_MIN`, `EL_MAX`, `ORBIT_SPEED`)
- Dark mode: the drawing is always on light paper for now; a blueprint variant (blue paper,
  white lines) is the natural dark theme
- Mobile performance check (fill-rate of the noise shaders at DPR 2)
- More floors and easter eggs; keyboard-accessible way to trigger easter eggs
- Port to Nuxt: wrap `World` in a client-only component (`<ClientOnly>`), feed it `floors`
  from content, render panels and the lift as Vue components, and call `world.dispose()` on unmount
