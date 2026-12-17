import * as THREE from 'three';

/**
 * A small photo studio, built from emissive planes, baked once into a PMREM
 * environment map. It is the only light the metal sees, so the shape of the
 * softboxes is the shape of the reflections.
 */
export function buildEnvironment(renderer) {
  const scene = new THREE.Scene();

  // Room: dark cold blue, a little lighter overhead.
  const room = new THREE.Mesh(
    new THREE.SphereGeometry(30, 32, 16),
    new THREE.ShaderMaterial({
      side: THREE.BackSide,
      uniforms: {},
      vertexShader: `varying vec3 vP; void main(){ vP = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }`,
      fragmentShader: `varying vec3 vP; void main(){
        float h = vP.y * 0.5 + 0.5;
        vec3 low = vec3(0.012, 0.024, 0.07);
        vec3 high = vec3(0.07, 0.13, 0.30);
        gl_FragColor = vec4(mix(low, high, smoothstep(0.1, 1.0, h)), 1.0);
      }`
    })
  );
  scene.add(room);

  const light = (w, h, color, intensity, pos, look = new THREE.Vector3()) => {
    const m = new THREE.Mesh(
      new THREE.PlaneGeometry(w, h),
      new THREE.MeshBasicMaterial({ color: new THREE.Color(color).multiplyScalar(intensity), side: THREE.DoubleSide, toneMapped: false })
    );
    m.position.copy(pos);
    m.lookAt(look);
    scene.add(m);
    return m;
  };

  // Key: big overhead softbox.
  light(16, 9, 0xeaf4ff, 5.2, new THREE.Vector3(0, 11, 2));
  // Strips left and right give the long, clean edge highlights on the cups.
  light(2.6, 15, 0xd6ecff, 9, new THREE.Vector3(-11, 1, 3));
  light(2.6, 15, 0xcfe3ff, 7, new THREE.Vector3(11, 1, 2));
  // Back rim, slightly teal, separates the product from the ground.
  light(14, 3, 0x9fdcff, 6, new THREE.Vector3(0, 3, -12));
  // Front fill, wide and dim.
  light(20, 12, 0xbcd4ff, 1.5, new THREE.Vector3(0, 1, 14));
  // Floor bounce.
  light(26, 26, 0x2d5cff, 0.9, new THREE.Vector3(0, -9, 0));
  // Two small hot kickers for specular sparkle on the grooves.
  light(1.4, 1.4, 0xffffff, 22, new THREE.Vector3(6, 6, 8));
  light(1.2, 1.2, 0xbfe2ff, 18, new THREE.Vector3(-7, 4, 9));

  const pmrem = new THREE.PMREMGenerator(renderer);
  const rt = pmrem.fromScene(scene, 0.015);
  pmrem.dispose();
  scene.traverse((o) => {
    if (o.geometry) o.geometry.dispose();
    if (o.material) o.material.dispose();
  });
  return rt.texture;
}
