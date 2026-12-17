import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { DRACOLoader } from 'three/examples/jsm/loaders/DRACOLoader.js';

/**
 * The hero product. The geometry, names and PBR materials come from public/models/nocta.glb, which is
 * modelled in Blender (blender/build_nocta.py). This file only finds parts by name and drives them:
 * finish colours, the exploded view, the ring light's battery arc.
 */

const SY = 0.95; // cup oval, height (used by the halo, to match the modelled ring)
const SZ = 0.78; // cup oval, depth
const CUP_X = 1.59; // rim plane of the cup, from the centre line

export const DEFAULT_FINISHES = [
  { id: 'glacier', shell: '#dfe6f1', trim: '#e9eef7', leather: '#aeb9cc', band: '#c9d3e4', ring: '#9fe8ff' },
  { id: 'abyss', shell: '#1d2230', trim: '#59627a', leather: '#11141d', band: '#161a26', ring: '#8fd6ff' },
  { id: 'tide', shell: '#1f4fd8', trim: '#c9d6f2', leather: '#16234f', band: '#1a3aa6', ring: '#b4f0ff' }
];

/** The cup comes apart along X. offset is how far each part travels, delay staggers them. */
const EXPLODE = {
  cushion: { offset: -1.0, delay: 0.3 },
  cup: { offset: 1.35, delay: 0.06 }, // the aluminium shell
  cap: { offset: 2.0, delay: 0 }, // the touch plate; the ring light and mark ride with it
  board: { offset: 0.78, delay: 0.12 },
  magnet: { offset: 0.2, delay: 0.18 },
  driver: { offset: -0.38, delay: 0.24 }
};

const ease = (t) => t * t * (3 - 2 * t);

const additive = {
  transparent: true,
  depthWrite: false,
  blending: THREE.CustomBlending,
  blendEquation: THREE.AddEquation,
  blendSrc: THREE.OneFactor,
  blendDst: THREE.OneFactor,
  blendSrcAlpha: THREE.OneFactor,
  blendDstAlpha: THREE.OneFactor,
  toneMapped: false
};

/** The ring light. The modelled torus carries the UVs; this shader draws the battery arc along them. */
function ringMaterial() {
  return new THREE.ShaderMaterial({
    ...additive,
    uniforms: {
      uColor: { value: new THREE.Color('#9fe8ff') },
      uFill: { value: 1 },
      uGlow: { value: 1.2 },
      uDim: { value: 0.1 }
    },
    vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: `
      uniform vec3 uColor; uniform float uFill; uniform float uGlow; uniform float uDim; varying vec2 vUv;
      void main(){
        float t = fract(1.25 - vUv.x);
        float lit = 1.0 - smoothstep(uFill - 0.004, uFill + 0.004, t);
        float head = exp(-abs(t - uFill) * 70.0) * step(0.002, uFill) * (1.0 - step(0.999, uFill));
        float I = mix(uDim, 1.0, lit) + head * 1.4;
        vec3 c = uColor * I * uGlow; gl_FragColor = vec4(c, clamp(max(c.r, max(c.g, c.b)), 0.0, 1.0));
        #include <colorspace_fragment>
      }`
  });
}

/** A soft glow round the ring, a thicker torus with a falloff across the tube. */
function haloMaterial() {
  return new THREE.ShaderMaterial({
    ...additive,
    uniforms: { uColor: { value: new THREE.Color('#9fe8ff') }, uGlow: { value: 0.18 } },
    vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: `
      uniform vec3 uColor; uniform float uGlow; varying vec2 vUv;
      void main(){
        float d = abs(vUv.y - 0.5) * 2.0;
        float a = pow(1.0 - d, 2.0) * uGlow;
        vec3 c = uColor * a; gl_FragColor = vec4(c, clamp(max(c.r, max(c.g, c.b)), 0.0, 1.0));
        #include <colorspace_fragment>
      }`
  });
}

function haloGeometry() {
  const g = new THREE.TorusGeometry(0.766, 0.05, 10, 160);
  g.rotateY(Math.PI / 2);
  g.scale(1, SY, SZ);
  g.translate(0.462, 0, 0);
  return g;
}

/** Loads the GLB and returns the same small API the stage and the callouts use. */
export async function loadHeadphones(url, finishes = DEFAULT_FINISHES) {
  // The file is Draco-compressed. three bundles its own decoder, so nothing else needs to be served.
  const draco = new DRACOLoader();
  const loader = new GLTFLoader().setDRACOLoader(draco);
  const gltf = await loader.loadAsync(url);
  draco.dispose();

  const model = gltf.scene;
  const byName = {};
  const mats = {};
  model.traverse((o) => {
    if (o.name) byName[o.name] = o;
    if (o.isMesh) {
      for (const m of [].concat(o.material)) mats[m.name] = m;
    }
  });
  const need = (n) => {
    if (!byName[n]) throw new Error(`nocta.glb has no node named "${n}"`);
    return byName[n];
  };

  // The dome's iridescence is not carried by the file's PBR set, so it is added here.
  const dome = mats.driver_dome;
  const physicalDome = new THREE.MeshPhysicalMaterial({
    name: dome.name, color: dome.color, metalness: 1, roughness: dome.roughness,
    iridescence: 0.9, iridescenceIOR: 1.7, iridescenceThicknessMinimum: 180, iridescenceThicknessMaximum: 520
  });
  model.traverse((o) => {
    if (o.isMesh && o.material === dome) o.material = physicalDome;
  });
  mats.driver_dome = physicalDome;

  // Ring light: the modelled emissive torus is drawn by the arc shader; a halo goes with it.
  const ring = ringMaterial();
  const halo = haloMaterial();
  const emblem = mats.emblem_light;
  emblem.toneMapped = false;
  emblem.emissiveIntensity = 1;
  const haloGeo = haloGeometry();
  for (const side of ['R', 'L']) {
    need(`ring_${side}`).material = ring;
    need(`cap_${side}`).add(new THREE.Mesh(haloGeo, halo));
  }

  /* ---- finish handling: colours live on the file's named materials */
  const targets = {};
  const setTargets = (f) => {
    for (const k of ['shell', 'trim', 'leather', 'band', 'ring']) targets[k] = new THREE.Color(f[k]);
  };
  const colourOf = {
    shell: [mats.alu_shell, mats.alu_plate],
    trim: [mats.trim_metal],
    leather: [mats.leather],
    band: [mats.band_coat]
  };
  const applyTo = (fn) => {
    for (const k of Object.keys(colourOf)) for (const m of colourOf[k]) fn(m.color, targets[k]);
    fn(ring.uniforms.uColor.value, targets.ring);
    fn(halo.uniforms.uColor.value, targets.ring);
    fn(emblem.emissive, targets.ring);
  };
  setTargets(finishes[0]);
  applyTo((c, t) => c.copy(t));

  /* ---- exploded view: every named part of both cups */
  const parts = [];
  for (const [name, { offset, delay }] of Object.entries(EXPLODE)) {
    parts.push({ obj: need(`${name}_R`), sign: 1, k: 1, offset, delay });
    parts.push({ obj: need(`${name}_L`), sign: -1, k: 0.26, offset, delay });
  }

  const root = new THREE.Group();
  root.add(model);
  root.position.y = -0.9; // the centre of mass sits at the origin, so pose rotations feel right

  const api = {
    root,
    model,
    materials: { ...mats, ring, halo },
    anchors: {
      cushion: need('anchor_cushion'),
      driver: need('anchor_driver'),
      magnet: need('anchor_magnet'),
      board: need('anchor_board'),
      shell: need('anchor_shell'),
      plate: need('anchor_plate')
    },
    /** The right cup's plate centre, for the waveform and for framing. */
    plateAnchor: need('anchor_plate_centre'),
    /** The top edge of the right cup, for measuring its on-screen radius. */
    rimAnchor: need('anchor_rim'),
    setFinish(f) {
      setTargets(f);
    },
    setExplode(k) {
      for (const { obj, sign, k: kk, offset, delay } of parts) {
        const t = ease(Math.min(1, Math.max(0, (k - delay) / (1 - 0.3))));
        obj.position.x = sign * (CUP_X + offset * t * kk);
      }
    },
    /** fill is the battery arc 0..1, glow scales the light. */
    setRing(fill, glow) {
      ring.uniforms.uFill.value = fill;
      ring.uniforms.uGlow.value = glow;
      halo.uniforms.uGlow.value = 0.05 + glow * 0.16;
    },
    update(dt) {
      const k = 1 - Math.exp(-dt * 5);
      applyTo((c, t) => c.lerp(t, k));
    }
  };
  api.setExplode(0);
  return api;
}
