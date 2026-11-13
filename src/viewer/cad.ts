import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { dirname, join, normalize } from 'node:path';

/**
 * The 3D viewer for cad exhibits. It runs in the exhibit's sandboxed frame and
 * loads three.js (and, for STEP, IGES and BREP, the OpenCascade WebAssembly
 * build) from the content origin, so it works offline and under the exhibit CSP.
 */

const require = createRequire(import.meta.url);
const ROOTS: Record<string, string> = {
  three: dirname(dirname(require.resolve('three'))), // .../three/build/three.cjs
  occt: dirname(require.resolve('occt-import-js')), // .../occt-import-js/dist/occt-import-js.js
  mermaid: dirname(require.resolve('mermaid')), // .../mermaid/dist/mermaid.core.mjs
};
/** Only these parts of each package are served. */
const ALLOWED: Record<string, RegExp> = {
  three: /^(build\/three\.(module|core)\.js|examples\/jsm\/(controls|loaders|libs|utils)\/[A-Za-z0-9_./-]+\.js)$/,
  occt: /^occt-import-js\.(js|wasm)$/,
  mermaid: /^mermaid\.min\.js$/,
};
const TYPES: Record<string, string> = { js: 'text/javascript; charset=utf-8', wasm: 'application/wasm' };

/** Reads a vendored viewer file, e.g. "three/build/three.module.js", or undefined if it isn't one. */
export async function vendorFile(path: string): Promise<{ body: Buffer; type: string } | undefined> {
  const slash = path.indexOf('/');
  const pkg = path.slice(0, slash);
  const rest = normalize(path.slice(slash + 1));
  if (!(pkg in ROOTS) || rest.includes('..') || !ALLOWED[pkg].test(rest)) return undefined;
  try {
    return { body: await readFile(join(ROOTS[pkg], rest)), type: TYPES[rest.split('.').pop() ?? ''] ?? 'application/octet-stream' };
  } catch {
    return undefined;
  }
}

const STYLE = `html,body{margin:0;height:100%;overflow:hidden;font:12px/1.4 ui-sans-serif,system-ui,-apple-system,"Segoe UI",sans-serif}
body{background:#f4f4f2;color:#2b2b29}body.dark{background:#1b1b1a;color:#e8e8e4}
canvas{display:block;outline:none}
#status{position:fixed;inset:0;display:grid;place-items:center;color:#8a8a85;pointer-events:none;text-align:center;padding:24px}
#size{position:fixed;left:12px;bottom:10px;color:#8a8a85;font-variant-numeric:tabular-nums}`;

const SCRIPT = String.raw`
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';

const entry = document.body.dataset.entry;
const ext = entry.split('.').pop().toLowerCase();
const q = new URLSearchParams(location.search);
const status = document.getElementById('status');
const sizeEl = document.getElementById('size');

const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
renderer.setPixelRatio(window.devicePixelRatio);
document.body.prepend(renderer.domElement);
renderer.domElement.tabIndex = 0;
const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(40, 1, 0.1, 1000);
scene.add(camera);
scene.add(new THREE.HemisphereLight(0xffffff, 0x8a8a85, 2));
const key = new THREE.DirectionalLight(0xffffff, 1.6);
key.position.set(1, 2, 3);
camera.add(key);
const controls = new OrbitControls(camera, renderer.domElement);
controls.enableDamping = true;
const model = new THREE.Group();
scene.add(model);
let grid = null;
let edges = [];
let state = { shade: q.get('shade') || 'solid', bg: q.get('bg') || 'light' };

function resize() {
  const w = window.innerWidth, h = window.innerHeight;
  renderer.setSize(w, h);
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
}
window.addEventListener('resize', resize);
resize();
renderer.setAnimationLoop(() => { controls.update(); renderer.render(scene, camera); });

const defaultMaterial = () => new THREE.MeshStandardMaterial({ color: 0xb9bdc4, metalness: 0.15, roughness: 0.55, side: THREE.DoubleSide });

// CAD formats are usually Z-up; three.js is Y-up.
const Z_UP = ['stl', 'step', 'stp', 'iges', 'igs', 'brep', '3mf', 'ply'];

async function occt() {
  await new Promise((resolve, reject) => {
    const s = document.createElement('script');
    s.src = '/__arteffect/vendor/occt/occt-import-js.js';
    s.onload = resolve;
    s.onerror = () => reject(new Error('Could not load the STEP reader'));
    document.head.append(s);
  });
  return window.occtimportjs({ locateFile: (f) => '/__arteffect/vendor/occt/' + f });
}

async function load() {
  let res;
  try {
    res = await fetch(entry);
  } catch (err) {
    throw new Error('Could not fetch ' + entry + ' (' + (err && err.message) + ')');
  }
  if (!res.ok) throw new Error('Could not load ' + entry + ' (' + res.status + ')');
  const buf = await res.arrayBuffer();
  if (ext === 'stl') {
    const { STLLoader } = await import('three/addons/loaders/STLLoader.js');
    const g = new STLLoader().parse(buf);
    // STL facet normals are often missing or wrong; flat normals from the triangles are reliable.
    g.computeVertexNormals();
    const m = defaultMaterial();
    if (g.hasColors) m.vertexColors = true;
    return new THREE.Mesh(g, m);
  }
  if (ext === 'ply') {
    const { PLYLoader } = await import('three/addons/loaders/PLYLoader.js');
    const g = new PLYLoader().parse(buf);
    if (!g.attributes.normal) g.computeVertexNormals();
    const m = defaultMaterial();
    if (g.attributes.color) m.vertexColors = true;
    return new THREE.Mesh(g, m);
  }
  if (ext === 'obj') {
    const { OBJLoader } = await import('three/addons/loaders/OBJLoader.js');
    return new OBJLoader().parse(new TextDecoder().decode(buf));
  }
  if (ext === 'gltf' || ext === 'glb') {
    const { GLTFLoader } = await import('three/addons/loaders/GLTFLoader.js');
    const base = new URL('.', new URL(entry, location.href)).href;
    return (await new GLTFLoader().parseAsync(buf, base)).scene;
  }
  if (ext === '3mf') {
    const { ThreeMFLoader } = await import('three/addons/loaders/3MFLoader.js');
    return new ThreeMFLoader().parse(buf);
  }
  if (['step', 'stp', 'iges', 'igs', 'brep'].includes(ext)) {
    status.textContent = 'Reading the CAD model...';
    let o;
    try {
      o = await occt();
    } catch (err) {
      throw new Error('Could not start the STEP reader (' + (err && err.message) + ')');
    }
    const read = ext === 'brep' ? o.ReadBrepFile : ext === 'iges' || ext === 'igs' ? o.ReadIgesFile : o.ReadStepFile;
    const result = read(new Uint8Array(buf), null);
    if (!result.success) throw new Error('This file could not be read as ' + ext.toUpperCase());
    const group = new THREE.Group();
    for (const m of result.meshes) {
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(m.attributes.position.array, 3));
      if (m.attributes.normal) g.setAttribute('normal', new THREE.Float32BufferAttribute(m.attributes.normal.array, 3));
      else g.computeVertexNormals();
      g.setIndex(new THREE.Uint32BufferAttribute(Uint32Array.from(m.index.array), 1));
      const mat = defaultMaterial();
      if (m.color) mat.color.setRGB(m.color[0], m.color[1], m.color[2], THREE.SRGBColorSpace);
      const mesh = new THREE.Mesh(g, mat);
      mesh.name = m.name || '';
      group.add(mesh);
    }
    return group;
  }
  throw new Error('arteffect cannot show .' + ext + ' files yet');
}

function meshes() {
  const out = [];
  model.traverse((o) => { if (o.isMesh) out.push(o); });
  return out;
}

function applyShade() {
  for (const e of edges) e.parent.remove(e);
  edges = [];
  for (const m of meshes()) {
    for (const mat of [].concat(m.material)) {
      mat.wireframe = state.shade === 'wire';
      // Push faces back a little so their edge lines draw cleanly on top.
      mat.polygonOffset = true;
      mat.polygonOffsetFactor = 1;
      mat.polygonOffsetUnits = 1;
    }
    if (state.shade === 'edges') {
      const line = new THREE.LineSegments(new THREE.EdgesGeometry(m.geometry, 30), new THREE.LineBasicMaterial({ color: state.bg === 'dark' ? 0xe8e8e4 : 0x2b2b29 }));
      m.add(line);
      edges.push(line);
    }
  }
}

function applyBg() {
  document.body.classList.toggle('dark', state.bg === 'dark');
  if (grid) {
    const c = state.bg === 'dark' ? 0x3a3a38 : 0xd8d8d4;
    grid.material.color.set(c);
  }
}

function fit() {
  const box = new THREE.Box3().setFromObject(model);
  if (box.isEmpty()) return;
  const size = box.getSize(new THREE.Vector3());
  const r = Math.max(size.length() / 2, 1e-6);
  const dist = r / Math.sin(THREE.MathUtils.degToRad(camera.fov / 2));
  camera.near = r / 100;
  camera.far = r * 100;
  camera.position.set(1, 0.75, 1.1).normalize().multiplyScalar(dist * 1.05);
  camera.updateProjectionMatrix();
  controls.target.set(0, 0, 0);
  controls.update();
}

function place() {
  // Center the model on the origin, resting on the grid.
  const box = new THREE.Box3().setFromObject(model);
  const center = box.getCenter(new THREE.Vector3());
  model.position.sub(center);
  const size = box.getSize(new THREE.Vector3());
  const span = Math.max(size.x, size.z) * 1.6 || 1;
  const step = Math.pow(10, Math.floor(Math.log10(span / 2)));
  const divisions = Math.max(2, Math.round(span / step));
  grid = new THREE.GridHelper(divisions * step, divisions, 0xd8d8d4, 0xd8d8d4);
  grid.position.y = -size.y / 2;
  scene.add(grid);
  const fmt = (n) => (n >= 100 ? n.toFixed(0) : n >= 10 ? n.toFixed(1) : n.toPrecision(3));
  const unit = ['step', 'stp', 'iges', 'igs'].includes(ext) ? ' mm' : '';
  sizeEl.textContent = fmt(size.x) + ' × ' + fmt(size.z) + ' × ' + fmt(size.y) + unit;
}

window.addEventListener('message', (e) => {
  const m = e.data;
  if (!m || m.type !== 'cad') return;
  if (m.fit) fit();
  if (m.shade && m.shade !== state.shade) { state.shade = m.shade; applyShade(); }
  if (m.bg && m.bg !== state.bg) { state.bg = m.bg; applyBg(); applyShade(); }
});
window.addEventListener('keydown', (e) => {
  if (e.key === 'f' && !e.metaKey && !e.ctrlKey && !e.altKey) fit();
});

applyBg();
load().then((obj) => {
  if (Z_UP.includes(ext)) obj.rotation.x = -Math.PI / 2;
  model.add(obj);
  model.updateMatrixWorld(true);
  place();
  applyBg();
  applyShade();
  fit();
  status.textContent = '';
}).catch((err) => {
  status.textContent = err && err.message ? err.message : String(err);
  console.error(err);
});
`;

const IMPORT_MAP = JSON.stringify({
  imports: { three: '/__arteffect/vendor/three/build/three.module.js', 'three/addons/': '/__arteffect/vendor/three/examples/jsm/' },
});

const attr = (s: string) => s.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');

/** The viewer page for a cad exhibit whose model file is `entry`. */
export function CAD_PAGE(title: string, entry: string): string {
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${attr(title)}</title><style>${STYLE}</style><script type="importmap">${IMPORT_MAP}</script></head><body data-entry="${attr(entry)}"><div id="status">Loading the model...</div><div id="size"></div><script type="module">${SCRIPT}</script></body></html>`;
}
