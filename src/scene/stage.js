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

    this.parts = null; // meshes whose bounding boxes give the on-screen silhouette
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
    if (pose.zone) this.fitToZone(pose.zone);
    this.renderer.render(this.scene, this.camera);
  }

  /** Top and bottom of the model on screen, in CSS pixels, from the bounding boxes of its meshes. */
  silhouette() {
    if (!this.parts) {
      this.parts = [];
      this.hp.root.traverse((o) => {
        if (!o.isMesh) return;
        if (!o.geometry.boundingBox) o.geometry.computeBoundingBox();
        this.parts.push(o);
      });
    }
    this.pivot.updateMatrixWorld(true);
    let top = Infinity;
    let bottom = -Infinity;
    for (const o of this.parts) {
      if (!o.visible) continue;
      const { min, max } = o.geometry.boundingBox;
      for (let i = 0; i < 8; i++) {
        this.v.set(i & 1 ? max.x : min.x, i & 2 ? max.y : min.y, i & 4 ? max.z : min.z).applyMatrix4(o.matrixWorld).project(this.camera);
        const y = (-this.v.y * 0.5 + 0.5) * this.size.h;
        if (y < top) top = y;
        if (y > bottom) bottom = y;
      }
    }
    return { top, bottom };
  }

  /**
   * Keeps the model clear of the copy under it (phones). zone = { top, bottom } in CSS pixels: the model must
   * end above zone.bottom. A pose that already clears it is left exactly as designed. Otherwise the model is
   * shrunk to fit the room (never below minScale of its designed height) and stood on zone.bottom.
   */
  fitToZone({ top, bottom, minScale = 0.4 }) {
    this.camera.updateMatrixWorld();
    const designed = this.silhouette();
    if (designed.bottom <= bottom) return;
    const h0 = designed.bottom - designed.top;
    const h = Math.min(h0, Math.max(bottom - top, h0 * minScale));
    this.pivot.scale.multiplyScalar(h / h0);
    // Pixels to world units at the model's depth, then two passes so perspective cannot leave a residue.
    const perPx = (2 * (this.camera.position.z - this.pivot.position.z) * Math.tan((this.camera.fov * Math.PI) / 360)) / this.size.h;
    for (let k = 0; k < 2; k++) {
      this.pivot.position.y += (this.silhouette().bottom - bottom) * perPx; // lower on screen than the zone: raise it
    }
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
