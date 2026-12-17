// Audits public/models/nocta.glb: size, node and mesh names, materials, extensions, textures.
// Usage: node scripts/audit-glb.mjs [path] [--json]
// Exits 1 if the file breaks the brief (over budget, a required part missing, a material missing).
import { readFileSync, statSync } from 'node:fs';

const file = process.argv.find((a, i) => i > 1 && !a.startsWith('--')) || 'public/models/nocta.glb';
const BUDGET = 3 * 1024 * 1024;
const buf = readFileSync(file);
if (buf.readUInt32LE(0) !== 0x46546c67) throw new Error('not a GLB');
const jsonLen = buf.readUInt32LE(12);
const gltf = JSON.parse(buf.subarray(20, 20 + jsonLen).toString('utf8'));
const binStart = 20 + jsonLen + 8;
const size = statSync(file).size;

const nodes = gltf.nodes || [];
const meshes = gltf.meshes || [];
const materials = gltf.materials || [];
const textures = gltf.textures || [];
const images = gltf.images || [];
const views = gltf.bufferViews || [];

const meshNodes = nodes.filter((n) => n.mesh !== undefined);
const nameOf = (n) => n.name || '(unnamed)';
let tris = 0;
let verts = 0;
for (const m of meshes) {
  for (const p of m.primitives) {
    verts += gltf.accessors[p.attributes.POSITION].count;
    tris += gltf.accessors[p.indices ?? p.attributes.POSITION].count / (p.indices !== undefined ? 3 : 1);
  }
}

const imageInfo = images.map((im) => ({ name: im.name, mime: im.mimeType, bytes: views[im.bufferView]?.byteLength ?? 0 }));
const draco = (gltf.extensionsUsed || []).includes('KHR_draco_mesh_compression');

const required = ['headband', 'headband_pad', 'cup_R', 'cup_L', 'cushion_R', 'cushion_L', 'driver_R', 'driver_L', 'magnet_R', 'magnet_L', 'board_R', 'board_L', 'cap_R', 'cap_L', 'yoke_R', 'yoke_L', 'ring_R', 'ring_L', 'slider_R', 'slider_L'];
const anchors = ['anchor_cushion', 'anchor_shell', 'anchor_plate', 'anchor_board', 'anchor_magnet', 'anchor_driver', 'anchor_plate_centre', 'anchor_rim'];
const names = new Set(nodes.map(nameOf));
const missing = [...required, ...anchors].filter((n) => !names.has(n));
const requiredMats = ['alu_shell', 'alu_plate', 'trim_metal', 'band_coat', 'leather', 'driver_dome', 'ring_light', 'emblem_light'];
const matNames = new Set(materials.map((m) => m.name));
const missingMats = requiredMats.filter((n) => !matNames.has(n));
const emissive = materials.filter((m) => m.emissiveFactor && m.emissiveFactor.some((v) => v > 0)).map((m) => m.name);

const report = {
  file,
  bytes: size,
  mb: +(size / 1048576).toFixed(3),
  budgetMb: 3,
  withinBudget: size <= BUDGET,
  dracoCompressed: draco,
  extensionsUsed: gltf.extensionsUsed || [],
  nodes: nodes.length,
  meshNodes: meshNodes.length,
  uniqueMeshes: meshes.length,
  vertices: verts,
  triangles: Math.round(tris),
  textures: imageInfo,
  materials: materials.map((m) => ({
    name: m.name,
    metallic: m.pbrMetallicRoughness?.metallicFactor,
    roughness: m.pbrMetallicRoughness?.roughnessFactor,
    emissive: !!(m.emissiveFactor && m.emissiveFactor.some((v) => v > 0)),
    extensions: Object.keys(m.extensions || {}),
    textures: ['baseColorTexture', 'metallicRoughnessTexture', 'normalTexture'].filter((k) => m.pbrMetallicRoughness?.[k] || m[k])
  })),
  meshNodeNames: meshNodes.map(nameOf).sort(),
  otherNodeNames: nodes.filter((n) => n.mesh === undefined).map(nameOf).sort(),
  missingParts: missing,
  missingMaterials: missingMats,
  emissiveMaterials: emissive
};

if (process.argv.includes('--json')) {
  console.log(JSON.stringify(report, null, 2));
} else {
  console.log(`${file}`);
  console.log(`  size            ${report.mb} MB (${size} bytes), budget ${report.budgetMb} MB: ${report.withinBudget ? 'ok' : 'OVER'}`);
  console.log(`  draco           ${draco ? 'yes (KHR_draco_mesh_compression, the page ships the decoder)' : 'no'}`);
  console.log(`  geometry        ${report.nodes} nodes, ${report.meshNodes} mesh nodes on ${report.uniqueMeshes} unique meshes, ${verts} vertices, ${report.triangles} triangles`);
  console.log(`  mesh nodes      ${report.meshNodeNames.join(', ')}`);
  console.log(`  empties         ${report.otherNodeNames.join(', ')}`);
  console.log(`  materials (${materials.length})`);
  for (const m of report.materials) console.log(`    ${m.name.padEnd(14)} metal ${String(m.metallic).padEnd(5)} rough ${String(m.roughness).padEnd(5)} ${m.emissive ? 'EMISSIVE ' : ''}${m.textures.join('+')} ${m.extensions.join(' ')}`);
  console.log(`  textures        ${imageInfo.map((i) => `${i.name} ${i.mime.split('/')[1]} ${(i.bytes / 1024).toFixed(0)} KB`).join(', ')}`);
  console.log(`  required parts  ${missing.length ? 'MISSING ' + missing.join(', ') : 'all present'}`);
  console.log(`  required mats   ${missingMats.length ? 'MISSING ' + missingMats.join(', ') : 'all present'}`);
  console.log(`  emissive ring   ${emissive.includes('ring_light') ? 'ring_light is emissive' : 'NO emissive ring'}`);
}

if (!report.withinBudget || missing.length || missingMats.length || !emissive.includes('ring_light')) process.exit(1);
