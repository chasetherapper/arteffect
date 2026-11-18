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
  marked: dirname(require.resolve('marked')), // .../marked/lib/marked.esm.js
  pdfjs: dirname(dirname(require.resolve('pdfjs-dist'))), // .../pdfjs-dist/build/pdf.mjs
};
/** Only these parts of each package are served. */
const ALLOWED: Record<string, RegExp> = {
  three: /^(build\/three\.(module|core)\.js|examples\/jsm\/(controls|loaders|libs|utils)\/[A-Za-z0-9_./-]+\.js)$/,
  occt: /^occt-import-js\.(js|wasm)$/,
  mermaid: /^mermaid\.min\.js$/,
  marked: /^marked\.umd\.js$/,
  pdfjs: /^build\/pdf(\.worker)?\.min\.mjs$/,
};
const TYPES: Record<string, string> = { js: 'text/javascript; charset=utf-8', mjs: 'text/javascript; charset=utf-8', wasm: 'application/wasm' };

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
#size{position:fixed;left:12px;bottom:10px;color:#8a8a85;font-variant-numeric:tabular-nums}
body.commenting canvas{cursor:crosshair}
#pins{position:fixed;inset:0;pointer-events:none;overflow:hidden}
.pin{position:absolute;width:24px;height:24px;margin:-24px 0 0 0;border-radius:12px 12px 12px 2px;background:#2b2b29;color:#fff;font-weight:600;font-size:11px;display:grid;place-items:center;pointer-events:auto;cursor:pointer;box-shadow:0 1px 3px rgba(0,0,0,.25);border:1.5px solid #fff}
.pin.on{background:#2f6fed}.pin.done{opacity:.55}.pin.behind{opacity:.3}
#hint{position:fixed;left:50%;top:10px;transform:translateX(-50%);padding:4px 10px;border-radius:6px;background:rgba(43,43,41,.86);color:#fff;font-size:11px;pointer-events:none;display:none}
body.commenting #hint{display:block}`;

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
      // Which triangles make up each B-rep face, so comments can point at real CAD faces.
      if (Array.isArray(m.brep_faces)) mesh.userData.faces = m.brep_faces.map((f) => ({ first: f.first, last: f.last }));
      group.add(mesh);
    }
    return group;
  }
  throw new Error('arteffect cannot show .' + ext + ' files yet');
}

function meshes() {
  const out = [];
  model.traverse((o) => { if (o.isMesh && !o.userData.helper) out.push(o); });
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
  camera.position.set(1, 0.75, 1.1).normalize().multiplyScalar(dist * 1.2);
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
  if ((e.key === 'f' || e.key === '!') && !e.metaKey && !e.ctrlKey && !e.altKey) fit();
});

// ---- comments on the model ------------------------------------------------------------
// The viewer turns comment mode on and off; a click (not a drag) on the model picks the face
// or edge under the pointer and sends its place, in the model file's own coordinates.
const post = (m) => parent.postMessage(Object.assign({ arteffect: 1 }, m), '*');
const ACCENT = 0x2f6fed;
let root = null;
let commenting = false;
let pins = [];
const ray = new THREE.Raycaster();
const hoverDot = new THREE.Mesh(new THREE.SphereGeometry(1, 16, 12), new THREE.MeshBasicMaterial({ color: ACCENT, depthTest: false }));
hoverDot.renderOrder = 10;
hoverDot.visible = false;
hoverDot.userData.helper = true;
scene.add(hoverDot);
const edgeHi = new THREE.LineSegments(new THREE.BufferGeometry(), new THREE.LineBasicMaterial({ color: ACCENT, depthTest: false }));
edgeHi.renderOrder = 11;
edgeHi.visible = false;
scene.add(edgeHi);
let faceHi = null;
const hint = document.createElement('div');
hint.id = 'hint';
hint.textContent = 'Click a face or edge to comment';
document.body.append(hint);
const pinLayer = document.createElement('div');
pinLayer.id = 'pins';
document.body.append(pinLayer);

const toRoot = (v) => root.worldToLocal(v.clone());
const round = (v) => [v.x, v.y, v.z].map((n) => Math.round(n * 1000) / 1000);

function edgeSegs(mesh) {
  if (!mesh.userData.edgeSegs) mesh.userData.edgeSegs = new THREE.EdgesGeometry(mesh.geometry, 30).attributes.position.array;
  return mesh.userData.edgeSegs;
}

function hit(clientX, clientY) {
  if (!root) return null;
  const r = renderer.domElement.getBoundingClientRect();
  ray.setFromCamera(new THREE.Vector2(((clientX - r.left) / r.width) * 2 - 1, -((clientY - r.top) / r.height) * 2 + 1), camera);
  const h = ray.intersectObjects(meshes(), false)[0];
  if (!h) return null;
  const mesh = h.object;
  const out = { mesh, point: h.point.clone(), normal: h.face ? h.face.normal.clone().transformDirection(mesh.matrixWorld) : null, faceIdx: -1, edge: null };
  const faces = mesh.userData.faces;
  if (faces && h.faceIndex != null) out.faceIdx = faces.findIndex((f) => h.faceIndex >= f.first && h.faceIndex <= f.last);
  // The nearest drawn edge, if it is within a few pixels of the pointer.
  const tol = (8 * 2 * h.distance * Math.tan(THREE.MathUtils.degToRad(camera.fov / 2))) / r.height;
  const p = mesh.worldToLocal(h.point.clone());
  const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3(), line = new THREE.Line3();
  const segs = edgeSegs(mesh);
  let best = tol;
  for (let i = 0; i < segs.length; i += 6) {
    a.set(segs[i], segs[i + 1], segs[i + 2]);
    b.set(segs[i + 3], segs[i + 4], segs[i + 5]);
    line.set(a, b).closestPointToPoint(p, true, c);
    const d = c.distanceTo(p);
    if (d < best) { best = d; out.edge = [mesh.localToWorld(a.clone()), mesh.localToWorld(b.clone())]; out.point = mesh.localToWorld(c.clone()); }
  }
  return out;
}

function partName(mesh) {
  const all = meshes();
  return mesh.name || 'part ' + (all.indexOf(mesh) + 1);
}

function showHover(h) {
  if (faceHi) { faceHi.parent.remove(faceHi); faceHi.geometry.dispose(); faceHi = null; }
  hoverDot.visible = !!h;
  edgeHi.visible = !!(h && h.edge);
  if (!h) return;
  hoverDot.position.copy(h.point);
  hoverDot.scale.setScalar(radius() * 0.012);
  if (h.edge) {
    edgeHi.geometry.setFromPoints(h.edge);
  } else if (h.faceIdx >= 0) {
    const f = h.mesh.userData.faces[h.faceIdx];
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', h.mesh.geometry.attributes.position);
    g.setIndex(new THREE.BufferAttribute(h.mesh.geometry.index.array.slice(f.first * 3, (f.last + 1) * 3), 1));
    faceHi = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ color: ACCENT, transparent: true, opacity: 0.35, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }));
    faceHi.userData.helper = true;
    h.mesh.add(faceHi);
  }
}

function radius() {
  const box = new THREE.Box3().setFromObject(model);
  return Math.max(box.getSize(new THREE.Vector3()).length() / 2, 1e-6);
}

let down = null;
renderer.domElement.addEventListener('pointerdown', (e) => { down = { x: e.clientX, y: e.clientY }; });
renderer.domElement.addEventListener('pointermove', (e) => {
  if (!commenting || e.buttons) return;
  showHover(hit(e.clientX, e.clientY));
});
renderer.domElement.addEventListener('pointerleave', () => showHover(null));
renderer.domElement.addEventListener('pointerup', (e) => {
  const click = down && Math.hypot(e.clientX - down.x, e.clientY - down.y) < 4;
  down = null;
  if (!commenting || !click) return;
  const h = hit(e.clientX, e.clientY);
  if (!h) return;
  const n = h.normal ? round(h.normal.transformDirection(new THREE.Matrix4().copy(root.matrixWorld).invert())) : undefined;
  post({
    type: 'pick',
    x: e.clientX / innerWidth,
    y: e.clientY / innerHeight,
    model: {
      part: partName(h.mesh),
      face: h.faceIdx >= 0 && !h.edge ? h.faceIdx + 1 : undefined,
      point: round(toRoot(h.point)),
      normal: h.edge ? undefined : n,
      edge: h.edge ? h.edge.map((v) => round(toRoot(v))) : undefined,
    },
  });
});

function setCommenting(on) {
  commenting = !!on;
  document.body.classList.toggle('commenting', commenting);
  if (!commenting) showHover(null);
}

function paintPins() {
  pinLayer.innerHTML = '';
  for (const p of pins) {
    const el = document.createElement('div');
    el.className = 'pin' + (p.on ? ' on' : '') + (p.done ? ' done' : '');
    el.textContent = p.label;
    el.title = p.title || '';
    el.onclick = () => post({ type: 'thread', id: p.id });
    p.el = el;
    pinLayer.append(el);
  }
}

function placePins() {
  if (!root || !pins.length) return;
  const w = innerWidth, h = innerHeight;
  for (const p of pins) {
    const v = root.localToWorld(new THREE.Vector3(p.point[0], p.point[1], p.point[2])).project(camera);
    p.el.style.left = ((v.x + 1) / 2) * w + 'px';
    p.el.style.top = ((1 - v.y) / 2) * h + 'px';
    p.el.style.display = v.z > 1 ? 'none' : '';
  }
}
controls.addEventListener('change', placePins);

window.addEventListener('message', (e) => {
  const m = e.data;
  if (!m || m.arteffect !== 1) return;
  if (m.type === 'mode') setCommenting(m.comment);
  if (m.type === 'pins' && Array.isArray(m.pins)) { pins = m.pins.filter((p) => Array.isArray(p.point) && p.point.length === 3); paintPins(); placePins(); }
});
window.addEventListener('keydown', (e) => {
  if (e.key === 'Backspace') e.preventDefault();
  const k = e.key.toLowerCase();
  if (k === 'escape' || (k === 'c' && !e.metaKey && !e.ctrlKey && !e.altKey)) { e.preventDefault(); post({ type: 'key', key: k }); }
  else if (k === 'k' && (e.metaKey || e.ctrlKey) && !e.altKey) { e.preventDefault(); post({ type: 'key', key: 'find' }); }
});
window.addEventListener('resize', placePins);

applyBg();
load().then((obj) => {
  if (Z_UP.includes(ext)) obj.rotation.x = -Math.PI / 2;
  root = obj;
  model.add(obj);
  model.updateMatrixWorld(true);
  place();
  applyBg();
  applyShade();
  fit();
  status.textContent = '';
  post({ type: 'ready' });
  placePins();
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
