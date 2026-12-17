import * as THREE from 'three';
import { buildEnvironment } from './environment.js';
import { loadHeadphones, DEFAULT_FINISHES } from './headphones.js';

const MODEL = 'models/nocta.glb';
const CAM_Z = 13.5;
const FOV = 28;

/** The WebGL half of the page: one product, one camera, one environment. */
export class Stage {
  constructor(canvas, { finishes = DEFAULT_FINISHES, reduced = false } = {}) {
    this.canvas = canvas;
    this.reduced = reduced;
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true, powerPreference: 'high-performance' });
    this.renderer.setClearColor(0x000000, 0);
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.05;
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;

    this.scene = new THREE.Scene();
    this.scene.environment = buildEnvironment(this.renderer);
    this.scene.environmentIntensity = 1;

    this.camera = new THREE.PerspectiveCamera(FOV, 1, 0.1, 80);
    this.camera.position.set(0, 0, CAM_Z);

    this.finishes = finishes;
    this.hp = null;
    // One group carries the whole product. Nothing moves it unless the visitor scrolls or drags.
    this.pivot = new THREE.Group();
    this.scene.add(this.pivot);

    this.size = { w: 1, h: 1 };
    this.v = new THREE.Vector3();
    this.fit = 1;
  }

  /** Loads the Blender model (public/models/nocta.glb) into the scene. Rejects if it cannot be fetched. */
  async load(base = './') {
    this.hp = await loadHeadphones(base + MODEL, this.finishes);
    this.pivot.add(this.hp.root);
    return this;
  }

  resize(w, h, dpr) {
    this.size = { w, h };
    this.renderer.setPixelRatio(dpr);
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    // Portrait screens need the whole instrument to fit the narrow width.
    const visW = 2 * CAM_Z * Math.tan((FOV * Math.PI) / 360) * this.camera.aspect;
    this.fit = Math.min(1, (visW * 0.9) / 4.5);
    this.camera.updateProjectionMatrix();
  }

  /** pose: x y z rotX rotY rotZ scale explode ring fill camZ */
  render(pose, dt) {
    this.pivot.position.set(pose.x, pose.y, pose.z);
    this.pivot.rotation.set(pose.rotX, pose.rotY, pose.rotZ);
    this.pivot.scale.setScalar(pose.scale * this.fit);
    this.hp.setExplode(pose.explode);
    this.hp.setRing(pose.fill, pose.ring);
    this.hp.update(dt);
    this.camera.position.z = CAM_Z + (pose.camZ || 0);
    this.renderer.render(this.scene, this.camera);
  }

  /** CSS-pixel position of a 3D anchor. */
  project(obj) {
    obj.getWorldPosition(this.v);
    this.v.project(this.camera);
    return {
      x: (this.v.x * 0.5 + 0.5) * this.size.w,
      y: (-this.v.y * 0.5 + 0.5) * this.size.h,
      z: this.v.z
    };
  }
}
