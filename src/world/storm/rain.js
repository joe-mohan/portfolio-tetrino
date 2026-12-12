import * as THREE from 'three';

// Rain: thin streaks, one draw call per layer. Each drop has a random seed; the vertex shader
// works out where it is from the time and how far the wind has carried the rain (uRainDrift, added
// up a frame at a time in storm.js, so gusts never jump it), inside a box that moves with the view
// (drops stay put in the world as it moves). Streaks are stretched along their velocity, like a film
// camera's shutter sees them, and catch the floodlight and the lightning. Nothing falls inside
// the tower below the roof.

const VERT = /* glsl */ `
attribute vec4 aSeed;
uniform float uTime;
uniform vec3 uRainWind; // the wind, smoothed: the rain leans into gusts gradually
uniform vec3 uRainDrift;
uniform float uFall;
uniform vec3 uCentre;
uniform vec3 uBox;
uniform float uShutter;
uniform float uWidth;
uniform float uDeck;
uniform float uHalfW;
uniform vec3 uSpotPos;
uniform vec3 uSpotDir;
uniform float uSpotCos;
uniform vec3 uSpotCol;
uniform vec3 uAmbient;
uniform float uFlash;
varying vec2 vC;
varying float vA;
varying vec3 vLight;
void main() {
  float fall = uFall * (0.8 + 0.4 * aSeed.w);
  vec3 vel = vec3(uRainWind.x, -fall, uRainWind.z);
  vec3 lo = uCentre - 0.5 * uBox;
  vec3 p = lo + mod(aSeed.xyz * uBox + uRainDrift + vec3(0.0, -fall * uTime, 0.0) - lo, uBox);
  vec3 axis = normalize(vel);
  vec3 toCam = normalize(cameraPosition - p);
  vec3 side = normalize(cross(axis, toCam));
  float depth = -(viewMatrix * vec4(p, 1.0)).z;
  float w = max(uWidth, depth * 0.0011);
  vec3 wp = p + side * position.x * w - axis * position.y * length(vel) * uShutter;
  vC = position.xy;
  bool inside = abs(p.x) < uHalfW && abs(p.z) < uHalfW && p.y < uDeck;
  vA = (inside || p.y < 0.0) ? 0.0 : smoothstep(1.0, 4.0, depth) * (1.0 - smoothstep(90.0, 160.0, depth));
  // Light: the sky, the lightning, and the floodlight's cone
  vec3 L = p - uSpotPos;
  float dl = length(L);
  float cone = smoothstep(uSpotCos, uSpotCos + 0.06, dot(L / dl, uSpotDir));
  vLight = uAmbient * (1.0 + 5.0 * uFlash) + uSpotCol * cone * 30.0 / (1.0 + dl * dl * 0.05);
  gl_Position = projectionMatrix * viewMatrix * vec4(wp, 1.0);
}
`;

const FRAG = /* glsl */ `
uniform float uAlpha;
uniform float uRain; // how much is falling, 0..1 (the weather)
varying vec2 vC;
varying float vA;
varying vec3 vLight;
void main() {
  float across = 1.0 - abs(vC.x * 2.0);
  float along = smoothstep(0.0, 0.25, vC.y) * (1.0 - smoothstep(0.5, 1.0, vC.y));
  float a = across * along * vA * uAlpha * uRain;
  if (a < 0.002) discard;
  gl_FragColor = vec4(vLight, a);
}
`;

/**
 * One layer of rain. count: drops; box: the size of the box they fall through; shutter: streak
 * length per unit of speed; width: the thinnest a streak gets (world units).
 */
export function createRain(shared, { count, box, shutter = 0.04, width = 0.012, alpha = 0.35 }) {
  const quad = new THREE.InstancedBufferGeometry();
  // x across the streak (-0.5..0.5), y along it (0: the drop's head, 1: its tail)
  quad.setAttribute('position', new THREE.Float32BufferAttribute([-0.5, 0, 0, 0.5, 0, 0, 0.5, 1, 0, -0.5, 1, 0], 3));
  quad.setIndex([0, 1, 2, 0, 2, 3]);
  const seed = new Float32Array(count * 4);
  for (let i = 0; i < seed.length; i++) seed[i] = Math.random();
  quad.setAttribute('aSeed', new THREE.InstancedBufferAttribute(seed, 4));
  quad.instanceCount = count;
  const material = new THREE.ShaderMaterial({
    uniforms: {
      ...shared,
      uCentre: { value: new THREE.Vector3() },
      uBox: { value: new THREE.Vector3(...box) },
      uShutter: { value: shutter },
      uWidth: { value: width },
      uAlpha: { value: alpha },
    },
    vertexShader: VERT,
    fragmentShader: FRAG,
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide, // the streak's winding depends on which way it's seen
  });
  const mesh = new THREE.Mesh(quad, material);
  mesh.frustumCulled = false; // positions come from the shader
  mesh.raycast = () => {};
  mesh.renderOrder = 5;
  return mesh;
}
