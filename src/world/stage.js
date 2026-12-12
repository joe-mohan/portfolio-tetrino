import * as THREE from 'three';
import { propItem } from './groups.js';
import { scroller } from './scroll.js';

const SHADOW = '#8d93ad'; // watercolour shadows lean blue-violet
const flat = (w, d) => new THREE.PlaneGeometry(w, d).rotateX(-Math.PI / 2);
const BLOB = flat(2, 2);
const MONO_WASH = '#dcd8d0'; // floors and rugs in the white-model look
const noRaycast = () => {};

// Materials are shared between props, so each object sets the fade just before it draws
function fadeHook(_r, _s, _c, _g, material) {
  if (!material.uniforms?.uFade) return;
  material.uniforms.uFade.value = this.userData.fade ?? 1;
  material.uniformsNeedUpdate = true;
}

/**
 * Authoring API for floor scenes. Coordinates are world x/z; `y` is height above the floor the
 * scene stands on. Everything added joins animation group `group`.
 * parent: where meshes go (a variant's group; default the scene root).
 * mono: white architectural model look; props keep their colour only if tagged (easter eggs).
 */
export function sceneApi(ctx, y0, group, { parent = ctx.root, mono = false } = {}) {
  const { groups, materials, props } = ctx;
  const root = parent;
  const tone = (c) => (mono ? MONO_WASH : c);

  /**
   * When a prop drops in (seconds after its floor lands): a sweep across the room, back corner
   * first, with things on tables and walls just after the floor ones. `follow`: another prop
   * this one moves with (a screen with its laptop), so they never come apart in the air.
   */
  const dropDelay = (x, z, y, follow) => follow?.userData.dropDelay ?? ((x - z + 12) / 24) * 0.25 + (y > 0.3 ? 0.1 : 0);

  function glaze(geom, x, z, y, material) {
    const m = new THREE.Mesh(geom, material);
    m.position.set(x, y0 + y, z);
    m.raycast = noRaycast;
    root.add(m);
    m.onBeforeRender = fadeHook;
    groups.add(group, propItem(m, { drop: false }));
    return m;
  }

  return {
    /**
     * Place a prop (a geometry from props.js). Props face +z; `rot` turns them about y.
     * shadow: radius of a soft shadow wash under the prop. tag: makes it clickable (easter eggs).
     * keep: stays in colour in the white-model look. cast: false for things flat on a wall
     * (frames, signs): the walls don't cast shadows, so theirs would float on the floor alone.
     */
    put(geom, x, z, { y = 0, rot = 0, s = 1, tag = null, shadow = 0, keep = false, cast = true } = {}) {
      const lit = geom.attributes.aGloss ? materials.gloss : materials.watercolour; // lacquered props reflect
      const mesh = new THREE.Mesh(geom, mono && !tag && !keep ? materials.mono : lit);
      mesh.position.set(x, y0 + y, z);
      mesh.rotation.y = rot;
      mesh.scale.setScalar(s);
      mesh.userData.tag = tag;
      mesh.onBeforeRender = fadeHook;
      if (cast) mesh.layers.enable(1); // casts shadows (lighting.js)
      if (shadow) {
        const sh = new THREE.Mesh(BLOB, materials.wash(SHADOW, 'blob', 0.45, { shadow: true }));
        // Offset away from the light, expressed in the prop's rotated frame.
        const ox = -0.25 * shadow;
        const oz = -0.35 * shadow;
        const c = Math.cos(rot);
        const sn = Math.sin(rot);
        sh.position.set((ox * c - oz * sn) / s, 0.02 / s, (ox * sn + oz * c) / s);
        sh.scale.setScalar(shadow / s);
        sh.raycast = noRaycast;
        sh.onBeforeRender = fadeHook;
        mesh.add(sh);
      }
      root.add(mesh);
      props.push(mesh);
      mesh.userData.dropDelay = dropDelay(x, z, y);
      // Things standing on the floor settle as they land (settle.js); not ones on walls or tables
      groups.add(group, propItem(mesh, { delay: mesh.userData.dropDelay, settle: y <= 0.3 }));
      return mesh;
    },
    /**
     * Many copies of one prop in a single draw call (street trees, lamps, cars, rooftop units).
     * list: [{ x, z, y, rot, s, colour }]; colour tints the whole prop (white parts take it fully).
     * They fade with their group but never drop in, and don't cast shadows (they're far off).
     */
    many(geom, list, { tint = false } = {}) {
      const m = new THREE.InstancedMesh(geom, materials.watercolour, list.length);
      const o = new THREE.Object3D();
      const c = new THREE.Color();
      list.forEach(({ x, z, y = 0, rot = 0, s = 1, colour = '#ffffff' }, i) => {
        o.position.set(x, y0 + y, z);
        o.rotation.set(0, rot, 0);
        o.scale.setScalar(s);
        o.updateMatrix();
        m.setMatrixAt(i, o.matrix);
        if (tint) m.setColorAt(i, c.set(colour).convertLinearToSRGB()); // our colours are sRGB values
      });
      m.computeBoundingSphere();
      m.raycast = noRaycast;
      m.onBeforeRender = fadeHook;
      root.add(m);
      groups.add(group, propItem(m, { drop: false }));
      return m;
    },
    /**
     * Wash over the whole interior floor. Not in the white-model look: a grey square under grey
     * props makes them harder to see, so the slab's own white shows instead.
     */
    floor(colour, strength = 0.75) {
      if (mono) return null;
      return glaze(flat(12, 12), 0, 0, 0.01, materials.wash(tone(colour), 'rect', strength));
    },
    /**
     * Rectangular wash: rugs, carpets, paths, streets. keep: stays in colour in the white-model
     * look. cut: dissolves where the basement cutaway opens.
     */
    rug(x0, z0, x1, z1, colour, strength = 0.85, { keep = false, cut = false } = {}) {
      if (mono && !keep) return null; // a plain white model has no rugs (they'd read as stray shadows)
      return glaze(flat(x1 - x0, z1 - z0), (x0 + x1) / 2, (z0 + z1) / 2, 0.015, materials.wash(keep ? colour : tone(colour), 'rect', strength, { cut }));
    },
    /** Round wash with a ragged edge. cut: dissolves where the basement cutaway opens. */
    blob(x, z, radius, colour, strength = 0.7, { cut = false } = {}) {
      return glaze(flat(radius * 2, radius * 2), x, z, 0.01, materials.wash(tone(colour), 'blob', strength, { cut }));
    },
    /**
     * A screen showing an image (a site screenshot), w x h, centred at (x, y, z). It faces +z,
     * then turns rx (tilt back, negative) and rot (about y). Unlit, like a real display.
     * follow: the prop it's fixed to (moves with it when the floor's props drop in).
     */
    /**
     * A logo w wide (height from its aspect), centred at (x, y, z), facing +z then turned rot.
     * Drawn in `colour` (the artwork's shape only), or in its own colours with `full`.
     */
    logo(url, aspect, w, x, z, { y = 0, rot = 0, colour = '#ffffff', full = false, follow = null } = {}) {
      const m = new THREE.Mesh(new THREE.PlaneGeometry(w, w / aspect), materials.logo(ctx.logo(url, aspect, y0), colour, full));
      m.position.set(x, y0 + y, z);
      m.rotation.y = rot;
      m.raycast = noRaycast;
      m.onBeforeRender = fadeHook;
      root.add(m);
      groups.add(group, propItem(m, { delay: dropDelay(x, z, y, follow) }));
      return m;
    },
    /**
     * Something that moves while this floor is in view: fn(t) is called every frame with the time
     * in seconds, and returns true when the picture changed (world.js redraws). Not called with
     * reduced motion.
     */
    live(fn) {
      ctx.live.push({ y: y0, fn });
    },
    /** A display showing an image: `src` is its URL (loaded lazily), or a ready texture. */
    screen(src, w, h, x, z, { y = 0, rot = 0, rx = 0, follow = null, scroll = null } = {}) {
      const tex = typeof src === 'string' ? ctx.texture(src, y0) : src;
      const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), scroll ? materials.scrollScreen(tex) : materials.screen(tex));
      // scroll: a full-page screenshot, scrolled through while its floor is in view (scroll.js);
      // { delay } in seconds
      if (scroll) ctx.live.push({ y: y0, fn: scroller(tex, m.material.uniforms.uWin.value, w / h, scroll.delay) });
      m.position.set(x, y0 + y, z);
      m.rotation.set(rx, rot, 0, 'YXZ');
      m.raycast = noRaycast;
      m.onBeforeRender = fadeHook;
      root.add(m);
      groups.add(group, propItem(m, { delay: dropDelay(x, z, y, follow) }));
      return m;
    },
  };
}
