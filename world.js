/* world.js: the summit, the bird, the scroll camera and the paradoxes.
   Simulation happens in a flat world. The "fold" bends that world in the shaders,
   and the camera, the tap-to-walk ray and the fog all go through the same bend. */
(() => {
'use strict';
const T = window.THREE, SH = window.SH, AS = window.ASSETS || {};
const TEST = !!window.__TEST__;
const $ = s => document.querySelector(s);
const loadEl = $('#load');
function fail() {
  document.body.classList.add('nogl');
  if (loadEl) loadEl.textContent = 'This device could not start the 3D world, so this is a picture of the bird instead.';
}
if (!T || !SH) { fail(); return; }

try {

/* ---------------------------------------------------------------- helpers */
const REDUCE = matchMedia('(prefers-reduced-motion: reduce)').matches;
const COARSE = matchMedia('(pointer: coarse)').matches;
const DEG = Math.PI / 180, TAU = Math.PI * 2;
const clamp = (x, a, b) => x < a ? a : x > b ? b : x;
const lerp = (a, b, t) => a + (b - a) * t;
const sstep = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
const damp = (a, b, k, dt) => lerp(a, b, 1 - Math.exp(-k * dt));
const angDiff = (a, b) => { let d = (b - a) % TAU; if (d > Math.PI) d -= TAU; if (d < -Math.PI) d += TAU; return d; };
function rng(seed) { return () => { seed |= 0; seed = seed + 0x6D2B79F5 | 0; let t = Math.imul(seed ^ seed >>> 15, 1 | seed); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }
const h2 = (x, y) => { const n = Math.sin(x * 127.1 + y * 311.7) * 43758.5453; return n - Math.floor(n); };
function vn(x, y) {
  const xi = Math.floor(x), yi = Math.floor(y), xf = x - xi, yf = y - yi, u = xf * xf * (3 - 2 * xf), v = yf * yf * (3 - 2 * yf);
  return lerp(lerp(h2(xi, yi), h2(xi + 1, yi), u), lerp(h2(xi, yi + 1), h2(xi + 1, yi + 1), u), v);
}
function fbm(x, y, o) { let a = .5, s = 0; for (let i = 0; i < o; i++) { s += a * vn(x, y); x = x * 2.03 + 17.1; y = y * 2.03 + 9.2; a *= .5; } return s; }

/* ---------------------------------------------------------------- the ridge */
const ridgeW = x => 10.5 + 2.2 * Math.sin(x * .045 + 1) + 1.2 * Math.sin(x * .11);
function groundH(x, z) {
  const c = Math.abs(z) / ridgeW(x);
  let dunes = (fbm(x * .07 + 3.1, z * .07 + 8.7, 3) - .44) * 1.1 + (fbm(x * .31, z * .31, 2) - .37) * .22;
  dunes += .9 * Math.exp(-(x * x + z * z) / 90);
  const edge = sstep(.8, 1.7, c);
  let h = dunes * (1 - edge * .8);
  h -= Math.pow(sstep(.85, 2.8, c), 1.25) * 34;
  h += (fbm(x * .12 + 40, z * .12, 3) - .44) * 7 * sstep(1, 2.2, c);
  const ex = clamp(sstep(-42, -85, x) + sstep(112, 150, x), 0, 1);
  return h - Math.pow(ex, 1.3) * 34;
}
function clampWalk(v) { v.x = clamp(v.x, -34, 100); const w = ridgeW(v.x) * .78; v.z = clamp(v.z, -w, w); return v; }

/* ---------------------------------------------------------------- renderer */
const canvas = $('#c');
T.ColorManagement.enabled = false;
const renderer = new T.WebGLRenderer({ canvas, antialias: false, alpha: false, depth: false, stencil: false, powerPreference: 'high-performance' });
renderer.outputColorSpace = T.LinearSRGBColorSpace;
const scene = new T.Scene();
const camera = new T.PerspectiveCamera(45, 1, .15, 700);
const Q = { dpr: 1, msaa: 4, tier: 0, snow: COARSE ? 2000 : 3400 };
function pickDpr() {
  const want = Math.min(window.devicePixelRatio || 1, COARSE ? 1.5 : 2) * [1, .78, .62, .5][Q.tier];
  const maxPx = (COARSE ? 1.5e6 : 2.8e6) * [1, 1, .55, .4][Q.tier], px = innerWidth * innerHeight * want * want;
  return px > maxPx ? want * Math.sqrt(maxPx / px) : want;
}

/* ---------------------------------------------------------------- shared uniforms */
const V3 = (x, y, z) => new T.Vector3(x, y, z);
const PM = AS.panoMeta || { aspect: 3.75, sunU: .726, sunV: .8, horV: .478 };
const SUN_V = .80, SUN_AZ = -1.985;                         // put the hidden sun behind the bird's shoulder
const sunTan = (SUN_V - PM.horV) / (PM.aspect / TAU), sunEl = Math.atan(sunTan);
const U = {
  uTime: { value: 0 }, uCamPos: { value: V3(0, 2, 8) }, uCamFlat: { value: V3(0, 2, 8) },
  uFoldK: { value: 0 }, uFoldX0: { value: 14 },
  uFogColor: { value: V3(.80, .815, .845) },
  uSunDir: { value: V3(Math.cos(SUN_AZ) * Math.cos(sunEl), Math.sin(sunEl), Math.sin(SUN_AZ) * Math.cos(sunEl)) },
  uSunGlow: { value: V3(.17, .16, .14) }, uFogDensity: { value: .06 },
};
const blobs = [V3(0, 0, 0), V3(0, 0, 0), V3(0, 0, 0), V3(0, 0, 0)];
const mat = (vs, fs, uniforms, extra) => new T.ShaderMaterial(Object.assign({ uniforms: Object.assign({}, U, uniforms), vertexShader: vs, fragmentShader: fs }, extra));
const matte = o => mat(SH.MATTE_VS, SH.MATTE_FS, {
  uColor: { value: V3(...o.color) }, uSnow: { value: o.snow || 0 }, uSpec: { value: o.spec || 0 }, uDissolve: { value: 0 },
  uStripe: { value: o.stripe || 0 }, uVar: { value: o.vary == null ? .15 : o.vary }, uEmis: { value: o.emis || 0 }, uForm: { value: o.form || 0 }, uGlint: { value: o.glint || 0 },
}, { side: o.side || T.FrontSide });
const add = (m, order) => { m.frustumCulled = false; if (order != null) m.renderOrder = order; scene.add(m); return m; };
const extras = [];                                             // the first things to go on a slow device

/* ---------------------------------------------------------------- horizon, ground, clouds */
const blank = new T.DataTexture(new Uint8Array([200, 206, 214, 255]), 1, 1); blank.needsUpdate = true;
const backMat = mat(SH.BACK_VS, SH.BACK_FS, {
  tPano: { value: blank }, uHasPano: { value: 0 }, uBackHaze: { value: 1 },
  uPanoMap: { value: V3(PM.sunU - (SUN_AZ / TAU + .5), PM.aspect / TAU, PM.horV) },
}, { depthTest: false, depthWrite: false, side: T.BackSide });
add(new T.Mesh(new T.SphereGeometry(10, 32, 20), backMat), -10);

{ // snow ridge
  const x0 = -90, x1 = 150, z0 = -40, z1 = 40, nx = 320, nz = 110, pos = new Float32Array((nx + 1) * (nz + 1) * 3), idx = [];
  let k = 0;
  for (let j = 0; j <= nz; j++) for (let i = 0; i <= nx; i++) { const x = lerp(x0, x1, i / nx), z = lerp(z0, z1, j / nz); pos[k++] = x; pos[k++] = groundH(x, z); pos[k++] = z; }
  for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) { const a = i + j * (nx + 1), b = a + 1, c = a + nx + 1, d = c + 1; idx.push(a, c, b, b, c, d); }
  const g = new T.BufferGeometry(); g.setAttribute('position', new T.BufferAttribute(pos, 3)); g.setIndex(idx); g.computeVertexNormals();
  add(new T.Mesh(g, mat(SH.TERRAIN_VS, SH.TERRAIN_FS, { uBlobs: { value: blobs } })), -5);
}
{ // sea of clouds, finely cut where the fold will curl it
  const xs = [-400, -260, -160, -100, -60, -36, -18], zs = [-400, -240, -140, -80, -48, -30, -18, -8, 0, 8, 18, 30, 48, 80, 140, 240, 400];
  for (let x = -6; x <= 156; x += 3) xs.push(x); xs.push(175, 205, 250, 320, 400);
  const p = new Float32Array(xs.length * zs.length * 3), idx = [], nx = xs.length; let k = 0;
  for (const z of zs) for (const x of xs) { p[k++] = x; p[k++] = 0; p[k++] = z; }
  for (let j = 0; j < zs.length - 1; j++) for (let i = 0; i < nx - 1; i++) { const a = i + j * nx, b = a + 1, c = a + nx, d = c + 1; idx.push(a, c, b, b, c, d); }
  const g = new T.BufferGeometry(); g.setAttribute('position', new T.BufferAttribute(p, 3)); g.setIndex(idx);
  add(new T.Mesh(g, mat(SH.CLOUD_VS, SH.CLOUD_FS, { uY: { value: -5.8 }, uLayer: { value: 0 } }, { side: T.DoubleSide })), 1);
  extras.push(add(new T.Mesh(g, mat(SH.CLOUD_VS, SH.CLOUD_FS, { uY: { value: -4.5 }, uLayer: { value: 1 } }, { side: T.DoubleSide, transparent: true, depthWrite: false })), 2));
  extras.push(add(new T.Mesh(g, mat(SH.CLOUD_VS, SH.CLOUD_FS, { uY: { value: -3.3 }, uLayer: { value: 2 } }, { side: T.DoubleSide, transparent: true, depthWrite: false })), 3));
}

/* ---------------------------------------------------------------- rocks and standing stones */
const M4 = new T.Matrix4(), QT = new T.Quaternion(), EU = new T.Euler(), SC = V3(1, 1, 1), PO = V3(0, 0, 0);
function rockGeo(seed) {
  const g = new T.IcosahedronGeometry(1, 3), p = g.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
    const s = .62 + .5 * fbm(x * 1.3 + seed, y * 1.3 + z * 1.7, 3) + .34 * Math.abs(fbm(x * 3.7 + z * 2.3, y * 3.7 - z * 1.9 + seed, 3) - .44) * 2;
    p.setXYZ(i, x * s, Math.max(y * s * .8, -.35), z * s);
  }
  g.computeVertexNormals(); return g;                       // faceted on purpose: broken rock, not pebbles
}
{
  const R = rng(5), spots = [];
  for (let i = 0; i < 40; i++) { const x = -32 + R() * 132, s = R() < .5 ? -1 : 1; spots.push([x, s * ridgeW(x) * (.84 + R() * .34), .6 + R() * 1.9]); }
  const im = new T.InstancedMesh(rockGeo(3), matte({ color: [.15, .16, .18], snow: 1, vary: .6 }), spots.length);
  spots.forEach((s, i) => {
    PO.set(s[0], groundH(s[0], s[1]) - .3 * s[2], s[1]); EU.set(R() * .5, R() * TAU, R() * .5); QT.setFromEuler(EU);
    SC.set(s[2] * (.8 + R() * .5), s[2] * (.6 + R() * .5), s[2] * (.8 + R() * .5)); im.setMatrixAt(i, M4.compose(PO, QT, SC));
  });
  add(im);
  // the slabs: nobody put them here
  const g = new T.BoxGeometry(1, 1, 1, 1, 10, 1); g.translate(0, .5, 0);
  const st = [[-4.6, -7.4, 6.2], [6.2, -8.4, 7.4], [-14, 5, 5.2], [-24, -4, 6.6]];
  for (let i = 0; i < 10; i++) st.push([12 + i * 9.2 + R() * 3, (i % 2 ? 1 : -1) * (2.8 + R() * 3.8), 4.4 + R() * 3.4]);
  const sm = new T.InstancedMesh(g, matte({ color: [.05, .055, .065], spec: .22, vary: .25 }), st.length);
  st.forEach((s, i) => {
    PO.set(s[0], groundH(s[0], s[1]) - .5, s[1]); EU.set((R() - .5) * .03, R() * TAU, (R() - .5) * .03); QT.setFromEuler(EU);
    SC.set(1.45 + R() * .5, s[2], .36 + R() * .1); sm.setMatrixAt(i, M4.compose(PO, QT, SC));
  });
  add(sm);
}

/* ---------------------------------------------------------------- snow, fog banks, footprints, tap mark */
const snowMat = mat(SH.SNOW_VS, SH.SNOW_FS, { uSnowT: { value: 0 }, uPx: { value: 800 }, uBox: { value: V3(44, 26, 44) }, uWindW: { value: V3(.5, 0, .22) }, uSnowAlpha: { value: .9 } }, { transparent: true, depthWrite: false });
{
  const R = rng(21), n = Q.snow, p = new Float32Array(n * 3), r = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) { p[i * 3] = R() * 44; p[i * 3 + 1] = R() * 26; p[i * 3 + 2] = R() * 44; r[i * 3] = R(); r[i * 3 + 1] = R(); r[i * 3 + 2] = R(); }
  const g = new T.BufferGeometry(); g.setAttribute('position', new T.BufferAttribute(p, 3)); g.setAttribute('aRnd', new T.BufferAttribute(r, 3));
  extras.snow = add(new T.Points(g, snowMat), 8);
}
const quadXY = () => { const g = new T.InstancedBufferGeometry(); g.setAttribute('position', new T.Float32BufferAttribute([-.5, -.5, 0, .5, -.5, 0, -.5, .5, 0, .5, .5, 0], 3)); g.setIndex([0, 1, 2, 1, 3, 2]); return g; };
const quadXZ = G => { const g = new G(); g.setAttribute('position', new T.Float32BufferAttribute([-.5, 0, -.5, .5, 0, -.5, -.5, 0, .5, .5, 0, .5], 3)); g.setIndex([0, 2, 1, 1, 2, 3]); return g; };
const wispMat = mat(SH.WISP_VS, SH.WISP_FS, { uCamRight: { value: V3(1, 0, 0) }, uCamUp: { value: V3(0, 1, 0) }, uWispT: { value: 0 }, uWispAlpha: { value: .3 } }, { transparent: true, depthWrite: false });
{
  const R = rng(33), n = 34, c = new Float32Array(n * 3), s = new Float32Array(n * 2), sd = new Float32Array(n), g = quadXY();
  for (let i = 0; i < n; i++) { c[i * 3] = R() * 140 - 70; c[i * 3 + 1] = .6 + R() * 3.6; c[i * 3 + 2] = R() * 30 - 15; s[i * 2] = 10 + R() * 12; s[i * 2 + 1] = 4 + R() * 4; sd[i] = R(); }
  g.setAttribute('aCenter', new T.InstancedBufferAttribute(c, 3)); g.setAttribute('aSize', new T.InstancedBufferAttribute(s, 2)); g.setAttribute('aSeed', new T.InstancedBufferAttribute(sd, 1));
  g.instanceCount = n; extras.push(add(new T.Mesh(g, wispMat), 6));
}
const NPRINT = 72, printP = new Float32Array(NPRINT * 4), printB = new Float32Array(NPRINT);
const printMat = mat(SH.PRINT_VS, SH.PRINT_FS, { uNow: { value: 0 } }, { transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
const printGeo = quadXZ(T.InstancedBufferGeometry);
printGeo.setAttribute('aP', new T.InstancedBufferAttribute(printP, 4)); printGeo.setAttribute('aB', new T.InstancedBufferAttribute(printB, 1)); printGeo.instanceCount = NPRINT;
add(new T.Mesh(printGeo, printMat), 3);
let printI = 0;
function stamp(x, z, rot, now) {
  const i = printI++ % NPRINT; printP[i * 4] = x; printP[i * 4 + 1] = groundH(x, z); printP[i * 4 + 2] = z; printP[i * 4 + 3] = rot; printB[i] = now;
  printGeo.attributes.aP.needsUpdate = true; printGeo.attributes.aB.needsUpdate = true;
}
const markMat = mat(SH.MARK_VS, SH.MARK_FS, { uMark: { value: 1 } }, { transparent: true, depthWrite: false, depthTest: false });
const marker = add(new T.Mesh(quadXZ(T.BufferGeometry), markMat), 4); marker.scale.set(2.2, 1, 2.2);

/* ---------------------------------------------------------------- fur and bodies */
const HUNCH = .12;
const BIRD_PY = [0, .5, 1.1, 1.7, 2.2, 2.6, 2.85, 3.05, 3.22, 3.34, 3.40], BIRD_PR = [.46, .56, .58, .52, .43, .33, .26, .25, .21, .12, 0];
const WAT_PY = [0, .25, .6, .95, 1.2, 1.38, 1.48, 1.56, 1.66, 1.76, 1.80], WAT_PR = [.40, .36, .30, .26, .24, .23, .17, .145, .15, .11, 0];
function profR(PY, PR, y) { if (y <= PY[0]) return PR[0]; for (let i = 0; i < 10; i++) if (y < PY[i + 1]) return lerp(PR[i], PR[i + 1], (y - PY[i]) / (PY[i + 1] - PY[i])); return 0; }
function coreGeo(PY, PR, hunch, inset) {
  const pts = [], top = PY[10];
  for (let i = 0; i <= 40; i++) { const y = top * i / 40; pts.push(new T.Vector2(Math.max(profR(PY, PR, y) - inset, .001), y)); }
  const g = new T.LatheGeometry(pts, 24), p = g.attributes.position;
  for (let i = 0; i < p.count; i++) p.setZ(i, p.getZ(i) + hunch * sstep(1.4, 3.2, p.getY(i)));
  g.computeVertexNormals(); return g;
}
function strandGeo(roots) {
  const SEG = 6, g = new T.InstancedBufferGeometry(), pos = [], idx = [], n = roots.length;
  for (let j = 0; j <= SEG; j++) pos.push(-1, j / SEG, 0, 1, j / SEG, 0);
  for (let j = 0; j < SEG; j++) { const a = j * 2; idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); }
  g.setAttribute('position', new T.Float32BufferAttribute(pos, 3)); g.setIndex(idx);
  const aR = new Float32Array(n * 3), aN = new Float32Array(n * 3), aP = new Float32Array(n * 4), aH = new Float32Array(n);
  roots.forEach((r, i) => { aR.set([r.x, r.y, r.z], i * 3); aN.set([r.nx, r.ny, r.nz], i * 3); aP.set([r.L, r.W, r.ph, r.layer], i * 4); aH[i] = r.head; });
  g.setAttribute('aRoot', new T.InstancedBufferAttribute(aR, 3)); g.setAttribute('aNrm', new T.InstancedBufferAttribute(aN, 3));
  g.setAttribute('aPar', new T.InstancedBufferAttribute(aP, 4)); g.setAttribute('aHead', new T.InstancedBufferAttribute(aH, 1));
  g.instanceCount = n; g.userData.full = n; return g;
}
function rootAt(PY, PR, hunch, R, y, phi, L, W, head, up) {
  const r = profR(PY, PR, y), cx = Math.cos(phi), sz = Math.sin(phi), nl = Math.hypot(1, up);
  return { x: cx * r, y, z: hunch * sstep(1.4, 3.2, y) + sz * r, nx: cx / nl, ny: up / nl, nz: sz / nl, L, W, ph: R(), layer: R(), head };
}
function birdRoots() {
  const R = rng(7), out = [];
  for (let i = 0; i < 12500; i++) {
    const y = .15 + 3.2 * Math.pow(R(), .85), phi = R() * TAU, fz = Math.sin(phi), face = y > 2.84 && y < 3.15 && fz > .7;
    if (face && Math.abs(y - 3.10) < .07 && Math.abs(Math.abs(phi - Math.PI / 2) - .64) < .3) continue;      // eye sockets
    if (face && R() < .45) continue;
    let L, W;
    if (face) { L = .09 + R() * .2; W = .035 + R() * .03; }
    else if (y >= 3.15 && fz > .45) { L = Math.max(.04, (y - 3.13) * (.7 + .3 * R())); W = .04 + R() * .03; }   // brow stops above the eyes
    else if (y < 1.25) { L = y + .08 + R() * .45; W = .055 + R() * .04; }
    else if (y < 2.5) { L = .75 + R() * .95; W = .05 + R() * .04; }
    else { L = .65 + R() * 1.05; W = .04 + R() * .035; }
    out.push(rootAt(BIRD_PY, BIRD_PR, HUNCH, R, y, phi, L, W, sstep(2.6, 2.95, y), y > 3.2 ? .9 : .3));
  }
  for (let i = 0; i < 700; i++) {                             // crown hair and the heavy brow
    const y = 3.18 + R() * .2, phi = R() * TAU, front = Math.sin(phi) > .45;
    out.push(rootAt(BIRD_PY, BIRD_PR, HUNCH, R, y, phi, front ? Math.max(.04, (y - 3.13) * (.7 + .3 * R())) : .6 + R() * .9, .045 + R() * .035, 1, .9));
  }
  return out;
}
function watcherRoots() {
  const R = rng(9), out = [];
  for (let i = 0; i < 520; i++) {                             // only a fringe: hem, and a little at the shoulders
    const hem = R() < .93, y = hem ? .16 + .42 * R() : 1.3 + .12 * R(), phi = R() * TAU;
    out.push(rootAt(WAT_PY, WAT_PR, 0, R, y, phi, hem ? y + .03 + R() * .14 : .16 + R() * .2, .035 + R() * .03, 0, .2));
  }
  return out;
}
const furMat = (PY, PR, o) => mat(SH.FUR_VS, SH.FUR_FS, {
  uProfY: { value: PY }, uProfR: { value: PR }, uHunch: { value: o.hunch }, uVelL: { value: V3(0, 0, 0) }, uWindL: { value: V3(0, 0, 0) },
  uFurTime: { value: 0 }, uOut: { value: o.out }, uLag: { value: o.lag }, uHeadYaw: { value: 0 }, uPivot: { value: V3(...o.pivot) }, uWidthMul: { value: 1 },
  uFurColor: { value: V3(...o.color) }, uFurShadow: { value: V3(...o.shadow) }, uRim: { value: V3(...o.rim) }, uDissolve: { value: 0 },
}, { side: T.DoubleSide, alphaToCoverage: true });
function beakGeo() {
  const P0 = V3(0, 3.06, .30), P1 = V3(0, 3.06, .74), P2 = V3(0, 2.24, .69), NS = 18, NR = 16, pos = [], uv = [], idx = [];
  for (let i = 0; i <= NS; i++) {
    const t = i / NS, a = (1 - t) * (1 - t), b = 2 * (1 - t) * t, d = t * t;
    const cy = a * P0.y + b * P1.y + d * P2.y, cz = a * P0.z + b * P1.z + d * P2.z;
    let ty = 2 * (1 - t) * (P1.y - P0.y) + 2 * t * (P2.y - P1.y), tz = 2 * (1 - t) * (P1.z - P0.z) + 2 * t * (P2.z - P1.z);
    const tl = Math.hypot(ty, tz); ty /= tl; tz /= tl;
    const rad = lerp(.108, .010, Math.pow(t, .95)) * (i === NS ? .1 : 1);
    for (let j = 0; j <= NR; j++) { const an = j / NR * TAU, sn = Math.sin(an), rg = 1 + .38 * Math.pow(Math.max(sn, 0), 3), ox = Math.cos(an) * rad * .95, on = sn * rad * .8 * rg; pos.push(ox, cy + tz * on, cz - ty * on); uv.push(j / NR, t); }
  }
  for (let i = 0; i < NS; i++) for (let j = 0; j < NR; j++) { const a = i * (NR + 1) + j, b = a + 1, c = a + NR + 1, d = c + 1; idx.push(a, c, b, b, c, d); }
  const g = new T.BufferGeometry(); g.setAttribute('position', new T.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new T.Float32BufferAttribute(uv, 2)); g.setIndex(idx); g.computeVertexNormals(); return g;
}
const birdFurGeo = strandGeo(birdRoots()), birdCoreGeo = coreGeo(BIRD_PY, BIRD_PR, HUNCH, .03), birdBeakGeo = beakGeo(), eyeGeo = new T.SphereGeometry(.03, 14, 12);
const PIVOT = [0, 2.7, .10];
function makeBird(dark) {
  const g = new T.Group();
  const fm = furMat(BIRD_PY, BIRD_PR, { hunch: HUNCH, out: .13, lag: .16, pivot: PIVOT,
    color: dark ? [.17, .18, .20] : [.965, .972, .985], shadow: dark ? [.02, .02, .03] : [.40, .43, .51], rim: dark ? [.45, .55, .7] : [.9, .95, 1] });
  const fur = new T.Mesh(birdFurGeo, fm); fur.frustumCulled = false; fur.renderOrder = -1; g.add(fur);
  const coreMat = matte({ color: dark ? [.04, .04, .05] : [.50, .53, .60], vary: .1 });
  const core = new T.Mesh(birdCoreGeo, coreMat); core.frustumCulled = false; core.renderOrder = -2; g.add(core);
  const head = new T.Group(); head.position.set(...PIVOT); g.add(head);
  const beakMat = matte({ color: [.70, .705, .70], spec: .06, stripe: 1, vary: .10, form: 1, side: T.DoubleSide });
  const beak = new T.Mesh(birdBeakGeo, beakMat); beak.position.set(-PIVOT[0], -PIVOT[1], -PIVOT[2]); beak.frustumCulled = false; head.add(beak);
  const eyeMat = matte({ color: dark ? [.93, .94, .96] : [.03, .03, .04], glint: dark ? 0 : .9, vary: 0, emis: dark ? .85 : 0 });
  for (const sx of [-1, 1]) { const e = new T.Mesh(eyeGeo, eyeMat); e.scale.set(1.15, .8, .7); e.position.set(sx * .128 - PIVOT[0], 3.098 - PIVOT[1], .316 - PIVOT[2]); e.frustumCulled = false; head.add(e); }
  scene.add(g);
  return { g, fur, fm, head, mats: [coreMat, beakMat, eyeMat], pos: V3(0, 0, 0), vel: V3(0, 0, 0), prev: V3(0, 0, 0), heading: 0, speed: 0, target: null, idle: 9, phase: 0, step: 0, headYaw: 0, bob: 0, roll: 0, pitch: 0, active: true };
}
const bird = makeBird(false), twin = makeBird(true);
twin.g.visible = false; twin.active = false;
bird.pos.set(0, groundH(0, 0), 0);

const watcher = (() => {
  const g = new T.Group(), cloth = matte({ color: [.86, .875, .90], vary: .12 });
  const robe = new T.Mesh(coreGeo(WAT_PY, WAT_PR, 0, 0), cloth); robe.frustumCulled = false; g.add(robe);
  const face = new T.Mesh(new T.SphereGeometry(.09, 14, 12), matte({ color: [.05, .05, .06], vary: 0 })); face.scale.set(1.2, 1.4, .6); face.position.set(0, 1.63, .118); face.frustumCulled = false; g.add(face);
  const fm = furMat(WAT_PY, WAT_PR, { hunch: 0, out: .05, lag: .12, pivot: [0, 9, 0], color: [.92, .93, .95], shadow: [.46, .50, .60], rim: [.9, .95, 1] });
  g.scale.setScalar(1.38);
  const fr = new T.Mesh(strandGeo(watcherRoots()), fm); fr.frustumCulled = false; g.add(fr);
  scene.add(g);
  return { g, fm, pos: V3(1.05, 0, .15), heading: 0, moving: false, vel: V3(0, 0, 0), prev: V3(1.05, 0, .15) };
})();
const penguin = (() => {
  const g = new T.Group(), pts = [[.001, 0], [.13, .02], [.17, .2], [.15, .42], [.10, .55], [.085, .64], [.05, .70], [.001, .72]].map(p => new T.Vector2(p[0], p[1]));
  const body = new T.Mesh(new T.LatheGeometry(pts, 14), matte({ color: [.06, .07, .09], vary: .1 })); body.frustumCulled = false; g.add(body);
  const belly = new T.Mesh(new T.SphereGeometry(1, 12, 10), matte({ color: [.92, .93, .95], vary: .05 })); belly.scale.set(.12, .23, .07); belly.position.set(0, .3, .1); belly.frustumCulled = false; g.add(belly);
  const bk = new T.Mesh(new T.ConeGeometry(.025, .09, 8), matte({ color: [.25, .2, .16], vary: 0 })); bk.rotation.x = Math.PI / 2; bk.position.set(0, .635, .11); bk.frustumCulled = false; g.add(bk);
  scene.add(g);
  return { g, pos: V3(-7.5, 0, 6.2), heading: 0, flee: null };
})();

/* ---------------------------------------------------------------- the screen and the top */
const portalMat = mat(SH.PORTAL_VS, SH.PORTAL_FS, { tPrev: { value: blank }, tStill: { value: blank }, uStillMix: { value: 0 }, uStillScale: { value: new T.Vector2(1, 1) } }, { side: T.DoubleSide });
const portal = { g: new T.Group(), active: false, base: V3(0, 0, 0), w: 2.4, h: 5, parts: [] };
{
  const scr = new T.Mesh(new T.PlaneGeometry(1, 1, 1, 12), portalMat); scr.frustumCulled = false; portal.g.add(scr); portal.scr = scr;
  const fmat = matte({ color: [.05, .05, .06], vary: .2 });
  for (let i = 0; i < 4; i++) { const b = new T.Mesh(new T.BoxGeometry(1, 1, 1, 1, 10, 1), fmat); b.frustumCulled = false; portal.g.add(b); portal.parts.push(b); }
  portal.g.visible = false; scene.add(portal.g);
}
function layoutPortal() {
  const a = innerWidth / innerHeight; portal.h = a < 1 ? 5 : 4.3; portal.w = clamp(portal.h * a, 2.2, 8);
  const { w, h, parts, scr } = portal, y0 = .5;
  scr.scale.set(w, h, 1); scr.position.set(0, y0 + h / 2, 0);
  parts[0].scale.set(.16, h + .32, .22); parts[0].position.set(-w / 2 - .08, y0 + h / 2, 0);
  parts[1].scale.set(.16, h + .32, .22); parts[1].position.set(w / 2 + .08, y0 + h / 2, 0);
  parts[2].scale.set(w + .32, .16, .22); parts[2].position.set(0, y0 + h + .08, 0);
  parts[3].scale.set(w + .32, y0 + .9, .3); parts[3].position.set(0, y0 / 2 - .45, 0);
}
const topS = { g: new T.Group(), tilt: new T.Group(), active: false };
{
  const stone = new T.Mesh(rockGeo(8), matte({ color: [.2, .21, .23], vary: .4, snow: .8 })); stone.scale.set(.36, .13, .3); stone.frustumCulled = false; topS.g.add(stone);
  const pts = [[.001, 0], [.018, .02], [.085, .075], [.095, .095], [.03, .115], [.012, .135], [.012, .2], [.001, .205]].map(p => new T.Vector2(p[0], p[1]));
  const top = new T.Mesh(new T.LatheGeometry(pts, 18), matte({ color: [.36, .38, .42], spec: 1.1, vary: .3 })); top.frustumCulled = false;
  topS.tilt.position.y = .11; topS.tilt.scale.setScalar(1.25); topS.tilt.add(top); topS.g.add(topS.tilt); topS.top = top; topS.g.visible = false; scene.add(topS.g);
}

/* ---------------------------------------------------------------- screen passes */
const postCam = new T.Camera(), quad = new T.PlaneGeometry(2, 2);
const matA = new T.ShaderMaterial({ uniforms: { tScene: { value: null }, tPrev: { value: null }, uRes: { value: new T.Vector2(1, 1) }, uT: { value: 0 }, uGlitch: { value: 0 }, uSmear: { value: 0 }, uBloom: { value: .22 }, uRoll: { value: 0 }, uMosh: { value: 0 }, uCA: { value: .0012 } }, vertexShader: SH.POST_VS, fragmentShader: SH.POSTA_FS, depthTest: false, depthWrite: false });
const matB = new T.ShaderMaterial({ uniforms: { tFb: { value: null }, tStill: { value: blank }, uRes: { value: new T.Vector2(1, 1) }, uStillScale: { value: new T.Vector2(1, 1) }, uT: { value: 0 }, uFlash: { value: 0 }, uInv: { value: 0 }, uGrain: { value: .05 }, uVig: { value: .55 }, uFade: { value: 1 } }, vertexShader: SH.POST_VS, fragmentShader: SH.POSTB_FS, depthTest: false, depthWrite: false });
const sceneA = new T.Scene(), sceneB = new T.Scene();
{ const a = new T.Mesh(quad, matA), b = new T.Mesh(quad, matB); a.frustumCulled = b.frustumCulled = false; sceneA.add(a); sceneB.add(b); }
let sceneRT = null, fbA = null, fbB = null;

/* ---------------------------------------------------------------- chapters */
const DEF = { az: 0, dist: 7, h: 1.5, look: 2.2, fov: 45, roll: 0, fog: .04, haze: .6, glitch: .04, bars: .1, inv: 0, fold: 0, dil: 0, rec: 0, end: 0, smear: 0, drift: 4, side: 0, truck: 0, shift: .04, shake: 1, bloom: .13, dim: 0 };
const CH = [
  { az: 8, dist: 6.6, h: .55, look: 2.3, fov: 42, fog: .034, haze: .86, glitch: .05, bars: .085, drift: 3, truck: .45, p: { dist: 7.2, fov: 46 } },
  { az: -58, dist: 11.5, h: 3.2, look: 2.3, fov: 50, fog: .007, haze: .08, glitch: .02, bars: .10, drift: 8, p: { dist: 14 } },
  { az: 14, dist: 2.4, h: 3.0, look: 2.93, fov: 30, fog: .045, haze: .7, glitch: .2, bars: .12, smear: .18, drift: 2, shake: .4, shift: .06, p: { dist: 2.8, shift: .09 } },
  { az: 0, dist: 9.5, h: 1.5, look: 1.8, fov: 46, fog: .03, haze: .5, glitch: .1, bars: .12, inv: 1, p: { az: -68, dist: 6.6, h: 2.4, look: 2.2 } },
  { az: -92, dist: 8.5, h: 1.1, look: 3.8, fov: 62, fog: .011, haze: .3, glitch: .05, bars: .10, roll: -7, fold: 1, dim: 1, p: { dist: 9.5, fov: 70 } },
  { az: 42, dist: 4.4, h: 1.9, look: 2.45, fov: 36, fog: .038, haze: .6, glitch: .03, bars: .13, dil: 1, smear: .72, shake: .3, p: { dist: 5.6 } },
  { az: -112, dist: 5.2, h: 2.7, look: 2.6, fov: 44, fog: .028, haze: .6, glitch: .12, bars: .12, rec: 1, smear: .12, side: 1.4, p: { dist: 5.8, side: 1.1 } },
  { az: -6, dist: 6.8, h: .28, look: 1.4, fov: 50, fog: .05, haze: .85, glitch: .07, bars: .10, end: 1, drift: 1, shift: .06, shake: .4, p: { dist: 7.6, shift: .06 } },
];
const NCH = CH.length, KEYS = Object.keys(DEF);
let CHE = [], SEC = 1;
function buildChapters() { const portrait = innerWidth / innerHeight < .8; CHE = CH.map(c => Object.assign({}, DEF, portrait ? { shift: .10 } : null, c, portrait && c.p ? c.p : null)); }
function params(s) {
  const i = clamp(Math.floor(s), 0, NCH - 1), j = Math.min(i + 1, NCH - 1), f = sstep(.14, .86, s - i), a = CHE[i], b = CHE[j], o = {};
  for (const k of KEYS) o[k] = k === 'az' ? a.az + angDiff(a.az * DEG, b.az * DEG) / DEG * f : lerp(a[k], b[k], f);
  o.e = clamp((s - (NCH - 1)) / .3, 0, 1);
  return o;
}

/* ---------------------------------------------------------------- state */
const S = {
  t: 0, wt: 0, snowT: 0, s: 0, sv: 0, sForce: null, P: null, frames: 0, flip: false,
  follow: V3(0, 0, 0), camFlat: V3(0, 2, 8), camLook: V3(0, 2, 0), camFov: 45, camInit: false,
  foldK: 0, foldX0: 14, folding: false, mirrorX: 3.2,
  burst: 0, burstAmp: 0, nextBurst: 5, flash: 0, rollT: 0, jit: 0, jitX: 0, still: 0,
  below: 0, mark: 1, tapped: false, scrolled: false, started: false, chap: 0, hudT: 0, acc: 0, accN: 0,
};
const GR = rng(99);

/* ---------------------------------------------------------------- the fold, in script */
function bend(v, out) {
  const k = S.foldK, x0 = S.foldX0;
  if (k < 1e-4 || v.x <= x0) return out.copy(v);
  const d = v.x - x0, R = 1 / k, th = d * k;
  if (th < Math.PI) { const h = Math.sin(th * .5); return out.set(x0 + Math.sin(th) * (R - v.y), v.y * Math.cos(th) + 2 * R * h * h, v.z); }
  return out.set(x0 - (d - Math.PI * R), 2 * R - v.y, v.z);
}
function unbend(p, out) {
  const k = S.foldK, x0 = S.foldX0;
  if (k < 1e-4) return out.copy(p);
  const R = 1 / k;
  if (p.x <= x0) return p.y < R ? out.copy(p) : out.set(x0 + Math.PI * R + (x0 - p.x), 2 * R - p.y, p.z);
  const vx = p.x - x0, vy = p.y - R;
  return out.set(x0 + Math.atan2(vx, -vy) * R, R - Math.hypot(vx, vy), p.z);
}
function bendUp(x, out) {
  if (S.foldK < 1e-4) return out.set(0, 1, 0);
  const th = clamp((x - S.foldX0) * S.foldK, 0, Math.PI); return out.set(-Math.sin(th), Math.cos(th), 0);
}
const ray = new T.Raycaster(), ndc = new T.Vector2(), _p = V3(0, 0, 0), _q = V3(0, 0, 0);
function pick(cx, cy) {
  ndc.set(cx / innerWidth * 2 - 1, -(cy / innerHeight) * 2 + 1); ray.setFromCamera(ndc, camera);
  const o = ray.ray.origin, d = ray.ray.direction, under = t => { _p.copy(o).addScaledVector(d, t); unbend(_p, _q); return _q.y < groundH(_q.x, _q.z); };
  let prev = 0;
  for (let t = .4; t < 170; t += .12 + t * .02) {
    if (under(t)) { let a = prev, b = t; for (let i = 0; i < 10; i++) { const m = (a + b) / 2; if (under(m)) b = m; else a = m; } under(b); return _q.clone(); }
    prev = t;
  }
  return null;
}

/* ---------------------------------------------------------------- creatures */
const WIND = V3(.5, 0, .22);
function furUniforms(c, heading, vx, vz, lagSign, t) {
  const ch = Math.cos(heading), sh = Math.sin(heading), u = c.fm.uniforms, gust = .7 + .6 * vn(t * .23, 4.2);
  u.uVelL.value.set((vx * ch - vz * sh) * lagSign, 0, (vx * sh + vz * ch) * lagSign);
  u.uWindL.value.set((WIND.x * ch - WIND.z * sh) * gust, 0, (WIND.x * sh + WIND.z * ch) * gust);
  u.uFurTime.value = t;
}
function updateBird(b, dt, look) {
  b.prev.copy(b.pos);
  if (b.target) {
    const dx = b.target.x - b.pos.x, dz = b.target.z - b.pos.z, dist = Math.hypot(dx, dz);
    if (dist < .1) b.target = null;
    else {
      const dh = angDiff(b.heading, Math.atan2(dx, dz)); b.heading += clamp(dh, -3.2 * dt, 3.2 * dt);
      b.speed = damp(b.speed, 2.5 * Math.max(0, Math.cos(dh)) * clamp(dist * 1.4 + .15, 0, 1), 4, dt);
      const st = Math.min(dist, b.speed * dt); b.pos.x += dx / dist * st; b.pos.z += dz / dist * st; b.idle = 0;
    }
  }
  if (!b.target) {
    b.speed = damp(b.speed, 0, 6, dt); b.idle += dt;
    if (look) { const dh = angDiff(b.heading, Math.atan2(look.x - b.pos.x, look.z - b.pos.z)); b.heading += clamp(dh, -.8 * dt, .8 * dt) * sstep(.8, 2.4, b.idle); }
  }
  b.pos.y = groundH(b.pos.x, b.pos.z);
  const k = 1 - Math.exp(-8 * dt);
  b.vel.x = lerp(b.vel.x, (b.pos.x - b.prev.x) / dt, k); b.vel.z = lerp(b.vel.z, (b.pos.z - b.prev.z) / dt, k);
  const sn = clamp(b.speed / 2.5, 0, 1);
  b.phase += b.speed * dt * 2.4;
  const st = Math.floor(b.phase / Math.PI);
  if (st !== b.step) { b.step = st; const sd = st % 2 ? .24 : -.24; stamp(b.pos.x + Math.cos(b.heading) * sd, b.pos.z - Math.sin(b.heading) * sd, b.heading, S.t); }
  b.bob = Math.abs(Math.sin(b.phase)) * .06 * sn; b.roll = Math.sin(b.phase) * .045 * sn; b.pitch = .05 * sn;
  if (look) b.headYaw = damp(b.headYaw, clamp(angDiff(b.heading, Math.atan2(look.x - b.pos.x, look.z - b.pos.z)), -1.15, 1.15), 3, dt);
  b.g.position.set(b.pos.x, b.pos.y + b.bob - .02, b.pos.z);
  b.g.rotation.set(b.pitch, b.heading, b.roll, 'YXZ');
  b.g.scale.y = 1 + Math.sin(S.t * .9) * .006;
  b.head.rotation.set(Math.sin(S.t * .5) * .02, b.headYaw, 0);
  b.fm.uniforms.uHeadYaw.value = b.headYaw;
  furUniforms(b, b.heading, b.vel.x, b.vel.z, 1, S.wt);
}
function updateTwin(P) {
  if (P.inv > .02 && !twin.active) { twin.active = true; twin.g.visible = true; S.mirrorX = bird.pos.x + 3.2; }
  if (P.inv <= .01 && twin.active) { twin.active = false; twin.g.visible = false; }
  if (!twin.active) return;
  twin.pos.set(2 * S.mirrorX - bird.pos.x, 0, bird.pos.z); twin.pos.y = groundH(twin.pos.x, twin.pos.z);
  twin.g.position.set(twin.pos.x, twin.pos.y + bird.bob - .02, twin.pos.z);
  twin.g.rotation.set(bird.pitch, -bird.heading, -bird.roll, 'YXZ');
  twin.head.rotation.set(0, -bird.headYaw, 0); twin.fm.uniforms.uHeadYaw.value = -bird.headYaw;
  furUniforms(twin, -bird.heading, -bird.vel.x, bird.vel.z, -1, S.wt + 40);   // its fur leads instead of trailing
  const dis = 1 - P.inv; twin.fm.uniforms.uDissolve.value = dis; for (const m of twin.mats) m.uniforms.uDissolve.value = dis;
}
function updateWatcher(dt) {
  const w = watcher, h = bird.heading, tx = bird.pos.x + Math.cos(h) * 1.05 + Math.sin(h) * .15, tz = bird.pos.z - Math.sin(h) * 1.05 + Math.cos(h) * .15;
  const dx = tx - w.pos.x, dz = tz - w.pos.z, dist = Math.hypot(dx, dz);
  w.prev.copy(w.pos);
  if (dist > 1.1) w.moving = true;
  let want;
  if (w.moving) {
    const st = Math.min(dist, Math.min(2.1, dist * 1.6 + .2) * dt); w.pos.x += dx / dist * st; w.pos.z += dz / dist * st; want = Math.atan2(dx, dz);
    if (dist < .15) w.moving = false;
  } else want = Math.atan2(S.camFlat.x - w.pos.x, S.camFlat.z - w.pos.z);
  w.heading += clamp(angDiff(w.heading, want), -1.6 * dt, 1.6 * dt);
  w.pos.y = groundH(w.pos.x, w.pos.z);
  const k = 1 - Math.exp(-8 * dt); w.vel.x = lerp(w.vel.x, (w.pos.x - w.prev.x) / dt, k); w.vel.z = lerp(w.vel.z, (w.pos.z - w.prev.z) / dt, k);
  w.g.position.set(w.pos.x, w.pos.y - .02, w.pos.z); w.g.rotation.y = w.heading;
  furUniforms(w, w.heading, w.vel.x, w.vel.z, 1, S.wt + 11);
}
function updatePenguin(dt) {
  const p = penguin, dx = p.pos.x - bird.pos.x, dz = p.pos.z - bird.pos.z, d = Math.hypot(dx, dz) || 1;
  if (d < 2.6 && !p.flee) p.flee = clampWalk(V3(p.pos.x + dx / d * 4.5, 0, p.pos.z + dz / d * 4.5));
  let tilt = 0;
  if (p.flee) {
    const fx = p.flee.x - p.pos.x, fz = p.flee.z - p.pos.z, fd = Math.hypot(fx, fz);
    if (fd < .1) p.flee = null; else { const st = Math.min(fd, 3.4 * dt); p.pos.x += fx / fd * st; p.pos.z += fz / fd * st; p.heading = Math.atan2(fx, fz); tilt = 1.25; }
  } else p.heading += clamp(angDiff(p.heading, Math.atan2(-dx, -dz)), -2 * dt, 2 * dt);
  p.pos.y = groundH(p.pos.x, p.pos.z);
  p.g.position.set(p.pos.x, p.pos.y + (tilt ? .1 : 0), p.pos.z); p.g.rotation.set(damp(p.g.rotation.x, tilt, 8, dt), p.heading, 0, 'YXZ');
}
function updateProps(P) {
  if (P.rec > .02 && !portal.active) {
    portal.active = true; portal.g.visible = true;
    const az = CHE[6].az * DEG, sx = Math.sin(az), cz = Math.cos(az), px = bird.pos.x - sx * 6.2 + cz * 1.9, pz = bird.pos.z - cz * 6.2 - sx * 1.9;
    portal.base.set(px, groundH(px, pz) - .1, pz); portal.g.rotation.y = az;
  }
  if (P.rec <= .01 && portal.active) { portal.active = false; portal.g.visible = false; }
  if (portal.active) { const r = P.rec; portal.g.position.set(portal.base.x, portal.base.y - (1 - r) * (portal.h + 1.4), portal.base.z); }
  if (P.end > .02 && !topS.active) {
    topS.active = true; topS.g.visible = true;
    const c = CHE[7], az = c.az * DEG, dT = 2.3, lat = -.34 * dT * Math.tan(c.fov * DEG / 2) * Math.min(camera.aspect, 1.6), r = c.dist - dT;
    const x = bird.pos.x + Math.sin(az) * r + Math.cos(az) * lat, z = bird.pos.z + Math.cos(az) * r - Math.sin(az) * lat;
    topS.g.position.set(x, groundH(x, z) + .02, z);
  }
  if (P.end <= .01 && topS.active) { topS.active = false; topS.g.visible = false; }
  if (topS.active) {
    topS.top.rotation.y = S.t * 31; const wob = .06 + .16 * P.e + .03 * Math.sin(S.t * .7);
    topS.tilt.rotation.set(wob * Math.sin(S.t * 2.3), 0, wob * Math.cos(S.t * 2.3));
  }
}

/* ---------------------------------------------------------------- camera */
const _up = V3(0, 1, 0), _bp = V3(0, 0, 0), _bl = V3(0, 0, 0), _tg = V3(0, 0, 0), _ct = V3(0, 0, 0), _far = V3(0, 0, 0);
function updateCamera(P, dt) {
  if (!S.camInit) S.follow.copy(bird.pos); else S.follow.lerp(bird.pos, 1 - Math.exp(-3 * dt));
  const F = S.follow, az = (P.az + (REDUCE ? 0 : Math.sin(S.t * .13) * P.drift)) * DEG, sx = Math.sin(az), cz = Math.cos(az);
  let dist = P.dist, fov = P.fov;
  if (P.dil > .001 && !REDUCE) {                                // slow dolly zoom: the world stretches, the bird does not
    const f2 = fov * (1 + .75 * (Math.sin(S.t * .33) * .5 + .5) * P.dil);
    dist *= Math.tan(fov * DEG / 2) / Math.tan(f2 * DEG / 2); fov = f2;
  }
  _ct.set(F.x + sx * dist + cz * P.truck, F.y + P.h, F.z + cz * dist - sx * P.truck);
  _tg.set(F.x + cz * (P.side + P.truck), F.y + P.look, F.z - sx * (P.side + P.truck));
  if (twin.active) { const w = P.inv * .5; _tg.x = lerp(_tg.x, (bird.pos.x + twin.pos.x) / 2, w); _tg.z = lerp(_tg.z, (bird.pos.z + twin.pos.z) / 2, w); }
  _ct.y = Math.max(_ct.y, groundH(_ct.x, _ct.z) + .3);
  const sh = REDUCE ? 0 : P.shake;
  _tg.x += (vn(S.t * .35, 1.3) - .5) * .10 * sh; _tg.y += (vn(S.t * .31, 7.7) - .5) * .08 * sh; _ct.y += (vn(S.t * .27, 3.1) - .5) * .06 * sh;
  if (!S.camInit) { S.camFlat.copy(_ct); S.camLook.copy(_tg); S.camFov = fov; S.camInit = true; }
  const k = 1 - Math.exp(-4.5 * dt);
  S.camFlat.lerp(_ct, k); S.camLook.lerp(_tg, k); S.camFov = lerp(S.camFov, fov, k);
  bend(S.camFlat, _bp); bend(S.camLook, _bl); bendUp(S.camFlat.x, _up);
  camera.position.copy(_bp); camera.up.copy(_up); camera.lookAt(_bl);
  camera.rotateZ((P.roll + (vn(S.t * .2, 9.9) - .5) * 1.2 * sh) * DEG);
  camera.fov = S.camFov; camera.setViewOffset(innerWidth, innerHeight, 0, innerHeight * P.shift, innerWidth, innerHeight); camera.updateMatrixWorld(true);
}

/* ---------------------------------------------------------------- page furniture */
const tcEl = $('#tc'), cdEl = $('#cd'), cd2El = $('#cd2'), hintEl = $('#hint'), btEl = $('#bt'), bbEl = $('#bb'), sndEl = $('#snd'), caps = [...document.querySelectorAll('.cap')];
const mainEl = $('#m');
const p2 = n => String(n).padStart(2, '0');
function timecode(t) { const a = Math.abs(t); return (t < 0 ? '-' : '') + p2(Math.floor(a / 3600)) + ':' + p2(Math.floor(a / 60) % 60) + ':' + p2(Math.floor(a) % 60) + ':' + p2(Math.floor(a * 24) % 24); }
function left() { let ms = new Date(2027, 0, 1) - new Date(); if (ms <= 0) return null; const d = Math.floor(ms / 864e5); ms -= d * 864e5; const h = Math.floor(ms / 36e5); ms -= h * 36e5; const m = Math.floor(ms / 6e4); return { d, h, m, s: Math.floor((ms - m * 6e4) / 1e3) }; }
const setText = (el, s) => { if (el && el.textContent !== s) el.textContent = s; };
let barPx = -1;
function updatePage(P, dt) {
  setText(tcEl, timecode(S.wt));
  S.hudT -= dt;
  if (S.hudT <= 0) {
    S.hudT = .2; const l = left();
    if (P.dil > .5) setText(cdEl, 'Below: ' + Math.floor(2026.94 + S.below));
    else setText(cdEl, l ? '2027 in ' + l.d + 'd ' + p2(l.h) + ':' + p2(l.m) + ':' + p2(l.s) : 'It is 2027');
    setText(cd2El, l ? l.d + ' days ' + p2(l.h) + ':' + p2(l.m) + ':' + p2(l.s) + ' to go' : 'It is 2027. Do you understand yet?');
    setText(hintEl, S.tapped ? (COARSE ? '' : 'W A S D also walks it') : S.scrolled ? (COARSE ? 'Tap the snow to move the bird' : 'Click the snow to move the bird') : 'Scroll to move the camera');
  }
  const px = Math.round(innerHeight * lerp(P.bars, .505, P.e * P.e));
  if (px !== barPx) { barPx = px; btEl.style.height = bbEl.style.height = px + 'px'; document.body.style.setProperty('--bar', px + 'px'); }
  caps.forEach((c, i) => {
    const o = (i === NCH - 1 ? sstep(.84, 1, P.e) : 1 - sstep(.2, .44, Math.abs(S.s - i))).toFixed(2);
    if (c._o === o && o === '0.00') return;
    c._o = o; c.style.opacity = o; c.style.visibility = o === '0.00' ? 'hidden' : 'visible';
    if (i < NCH - 1 && !REDUCE) c.style.transform = 'translateY(' + clamp((i - S.s) * 30, -30, 30).toFixed(1) + 'px)';
  });
  const cl = document.body.classList;
  cl.toggle('dark', P.inv > .5 || P.e > .7); cl.toggle('fin', P.e > .7); cl.toggle('gl', S.burst > 0 && !REDUCE);
  const z = P.e > .7 ? '5' : '2'; if (mainEl.style.zIndex !== z) mainEl.style.zIndex = z;
}

/* ---------------------------------------------------------------- sound: wind, a low drone, a clock, and a tone that climbs forever */
const AU = { ctx: null, on: false, nextTick: 0 };
const music = new Audio('music.mp3'); music.loop = true; music.preload = 'auto'; music.volume = .85;
if ('preservesPitch' in music) music.preservesPitch = false; else if ('webkitPreservesPitch' in music) music.webkitPreservesPitch = false;
function audioBuild() {
  const C = window.AudioContext || window.webkitAudioContext, ctx = AU.ctx = new C(), master = AU.master = ctx.createGain();
  master.gain.value = 0;
  const lim = ctx.createDynamicsCompressor(); lim.threshold.value = -10; lim.ratio.value = 8; master.connect(lim); lim.connect(ctx.destination);
  const nb = AU.noise = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate), d = nb.getChannelData(0);
  for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  const ws = ctx.createBufferSource(); ws.buffer = nb; ws.loop = true;
  const wf = AU.windF = ctx.createBiquadFilter(); wf.type = 'bandpass'; wf.frequency.value = 420; wf.Q.value = .6;
  const wg = AU.windG = ctx.createGain(); wg.gain.value = .14; ws.connect(wf); wf.connect(wg); wg.connect(master); ws.start();
  const dl = AU.droneF = ctx.createBiquadFilter(); dl.type = 'lowpass'; dl.frequency.value = 130;
  const dg = ctx.createGain(); dg.gain.value = 0; dl.connect(dg); dg.connect(master);
  [[55, 'sawtooth'], [55.5, 'sawtooth'], [82.6, 'triangle'], [27.5, 'sine']].forEach(([f, ty]) => { const o = ctx.createOscillator(); o.type = ty; o.frequency.value = f; o.connect(ty === 'sine' ? dg : dl); o.start(); });
  AU.shG = ctx.createGain(); AU.shG.gain.value = 0; AU.shG.connect(master);
  AU.sh = []; for (let k = 0; k < 7; k++) { const o = ctx.createOscillator(), g = ctx.createGain(); g.gain.value = 0; o.connect(g); g.connect(AU.shG); o.start(); AU.sh.push({ o, g }); }
}
function blip(t, freq, len, gain, rev) {
  const ctx = AU.ctx, s = ctx.createBufferSource(), f = ctx.createBiquadFilter(), g = ctx.createGain();
  s.buffer = AU.noise; f.type = 'bandpass'; f.frequency.value = freq; f.Q.value = 6;
  if (rev) { g.gain.setValueAtTime(.0001, t); g.gain.exponentialRampToValueAtTime(gain, t + len); g.gain.setValueAtTime(.0001, t + len + .005); }
  else { g.gain.setValueAtTime(gain, t); g.gain.exponentialRampToValueAtTime(.0001, t + len); }
  s.connect(f); f.connect(g); g.connect(AU.master); s.start(t, Math.random()); s.stop(t + len + .05);
}
function braam(t) {
  const ctx = AU.ctx, f = ctx.createBiquadFilter(), g = ctx.createGain();
  f.type = 'lowpass'; f.frequency.setValueAtTime(110, t); f.frequency.exponentialRampToValueAtTime(820, t + .3); f.frequency.exponentialRampToValueAtTime(130, t + 2.8);
  g.gain.setValueAtTime(.0001, t); g.gain.exponentialRampToValueAtTime(.13, t + .09); g.gain.exponentialRampToValueAtTime(.0001, t + 3.1);
  [41.2, 41.5, 61.7, 82.4, 123.5].forEach(fr => { const o = ctx.createOscillator(); o.type = 'sawtooth'; o.frequency.value = fr; o.connect(f); o.start(t); o.stop(t + 3.2); });
  f.connect(g); g.connect(AU.master);
}
function updateAudio(P) {
  if (!AU.on) return;
  const ctx = AU.ctx, t = ctx.currentTime, ph = ((S.s / 7 * 2 + S.t * .004) % 1 + 1) % 1, mv = clamp(Math.abs(S.sv) * 1.5, 0, 1);
  AU.sh.forEach((v, k) => { const x = (k / 7 + ph) % 1; v.o.frequency.setTargetAtTime(38 * Math.pow(2, x * 7), t, .04); v.g.gain.setTargetAtTime(Math.exp(-Math.pow((x - .5) / .16, 2) / 2) * .5, t, .04); });
  AU.shG.gain.setTargetAtTime(0, t, .2);
  const rate = clamp(lerp(1, .72, P.dil), .5, 1);              // time dilation slows the tape down
  if (Math.abs(music.playbackRate - rate) > .01) music.playbackRate = rate;
  music.volume = clamp(.85 * lerp(1, .6, P.e > .9 ? 1 : 0), 0, 1);
  AU.windF.frequency.setTargetAtTime(300 + 380 * vn(S.t * .25, 2.2) + 500 * P.fold, t, .3);
  AU.windG.gain.setTargetAtTime((.09 + .1 * vn(S.t * .18, 6.1)) * lerp(1, .35, P.dil), t, .3);
  AU.droneF.frequency.setTargetAtTime(110 + 260 * Math.max(P.inv, P.fold, P.rec, P.e) + 500 * (S.burst > 0 ? 1 : 0), t, .25);
  if (t >= AU.nextTick) { const slow = lerp(1, 3.4, P.dil); blip(t + .01, lerp(2300, 700, P.dil), P.inv > .5 ? .11 : .035, .16, P.inv > .5); AU.nextTick = t + slow; }
  const c = Math.round(clamp(S.s, 0, NCH - 1)); if (c !== S.chap) { S.chap = c; braam(t + .02); }
}
function setSound(on) {
  if (on && !AU.ctx) { try { audioBuild(); } catch (e) { return false; } }
  if (!AU.ctx) return false;
  const t = AU.ctx.currentTime; AU.on = on;
  if (on) { AU.ctx.resume(); S.chap = Math.round(S.s); AU.master.gain.setTargetAtTime(.55, t, .5); const p = music.play(); if (p && p.catch) p.catch(() => {}); }
  else { AU.master.gain.setTargetAtTime(0, t, .12); music.pause(); setTimeout(() => { if (!AU.on) AU.ctx.suspend(); }, 600); }
  return true;
}
sndEl.addEventListener('click', e => {
  e.stopPropagation(); const want = !AU.on;
  if (setSound(want) || !want) { sndEl.setAttribute('aria-pressed', String(AU.on)); sndEl.firstElementChild.textContent = AU.on ? 'Sound on' : 'Sound off'; }
});

/* ---------------------------------------------------------------- input */
document.addEventListener('click', e => {
  if (!S.started || e.target.closest('button,a')) return;
  let hit = pick(e.clientX, e.clientY);
  if (!hit) { _p.copy(ray.ray.origin).addScaledVector(ray.ray.direction, S.camFlat.distanceTo(bird.pos) + 4); hit = unbend(_p, _q).clone(); }   // tapped the sky: walk that way anyway
  clampWalk(hit); hit.y = groundH(hit.x, hit.z); bird.target = hit; marker.position.copy(hit); S.mark = 0; S.tapped = true; S.hudT = 0;
});
const keys = {};
addEventListener('keydown', e => { keys[e.code] = true; }); addEventListener('keyup', e => { keys[e.code] = false; });
$('#again').addEventListener('click', e => { e.stopPropagation(); window.scrollTo({ top: 0, behavior: REDUCE ? 'auto' : 'smooth' }); });

/* ---------------------------------------------------------------- one step of the world */
function tick(dt) {
  S.t += dt;
  const sT = S.sForce != null ? S.sForce : clamp(window.scrollY / SEC, 0, NCH - 1 + .34), sPrev = S.s;
  S.s = S.camInit ? damp(S.s, sT, 7, dt) : sT; S.sv = damp(S.sv, (S.s - sPrev) / dt, 6, dt);
  if (S.s > .25) S.scrolled = true;
  const P = S.P = params(S.s);
  const rate = lerp(1, .045, P.dil) * lerp(1, -1, P.inv) * (REDUCE ? .5 : 1);
  S.wt += dt * rate; S.snowT += dt * rate; S.below += dt * P.dil * 1.7;

  if (P.fold > .004 && !S.folding) { S.folding = true; S.foldX0 = bird.pos.x + 10; }
  if (P.fold <= .004 && S.folding) S.folding = false;
  S.foldK = S.folding ? P.fold / 11 : 0;

  const kx = (keys.KeyD ? 1 : 0) - (keys.KeyA ? 1 : 0), kz = (keys.KeyW ? 1 : 0) - (keys.KeyS ? 1 : 0);
  if (kx || kz) {
    const fx = S.camLook.x - S.camFlat.x, fz = S.camLook.z - S.camFlat.z, l = Math.hypot(fx, fz) || 1;
    bird.target = clampWalk(V3(bird.pos.x + (fx * kz - fz * kx) / l * 1.6, 0, bird.pos.z + (fz * kz + fx * kx) / l * 1.6)); S.tapped = true;
  }
  let look = S.camFlat;
  if (P.inv > .5 && twin.active) look = twin.pos; else if (P.rec > .5 && portal.active) look = portal.base; else if (P.fold > .5) look = _far.set(bird.pos.x + 40, 0, bird.pos.z);
  updateBird(bird, dt, look); updateTwin(P); updateWatcher(dt); updatePenguin(dt); updateProps(P);

  // reality slips now and then
  if (!REDUCE) {
    S.nextBurst -= dt;
    if (S.nextBurst <= 0 && S.t > 4) {
      S.burst = .16 + GR() * .34; S.burstAmp = .55 + GR() * .45; S.nextBurst = lerp(8, 2.4, clamp(P.glitch * 5, 0, 1)) + GR() * 3.5;
      if (GR() < .45 && AS.stills) { S.flash = 1; S.still = Math.floor(GR() * AS.stills.length); useStill(S.still); }
      if (GR() < .5) { S.jit = .07; S.jitX = (GR() - .5) * 1.6; }
      S.rollT = GR() < .25 ? .1 : 0;
      if (AU.on) blip(AU.ctx.currentTime + .01, 900 + GR() * 3000, .09, .12, false);
    }
  }
  S.burst = Math.max(0, S.burst - dt); S.flash = Math.max(0, S.flash - dt * 7); S.rollT = Math.max(0, S.rollT - dt);
  if (S.jit > 0) { S.jit -= dt; bird.g.position.x += S.jitX; }

  updateCamera(P, dt);

  const intro = REDUCE ? 0 : 1 - sstep(0, 4.5, S.t);
  U.uTime.value = S.wt; U.uCamPos.value.copy(camera.position); U.uCamFlat.value.copy(S.camFlat);
  U.uFoldK.value = S.foldK < 1e-4 ? 0 : S.foldK; U.uFoldX0.value = S.foldX0;
  U.uFogDensity.value = P.fog + .2 * intro; U.uFogColor.value.set(.80, .815, .845).multiplyScalar(1 - .11 * P.dim);
  backMat.uniforms.uBackHaze.value = Math.max(P.haze, intro);
  blobs[0].set(bird.pos.x, bird.pos.z, 1.3); blobs[1].set(watcher.pos.x, watcher.pos.z, .65);
  blobs[2].set(twin.pos.x, twin.pos.z, twin.active ? 1.3 * P.inv : 0); blobs[3].set(penguin.pos.x, penguin.pos.z, .3);
  snowMat.uniforms.uSnowT.value = S.snowT; snowMat.uniforms.uPx.value = (sceneRT ? sceneRT.height : 800) / (2 * Math.tan(camera.fov * DEG / 2));
  wispMat.uniforms.uWispT.value = S.wt; wispMat.uniforms.uCamRight.value.setFromMatrixColumn(camera.matrixWorld, 0); wispMat.uniforms.uCamUp.value.setFromMatrixColumn(camera.matrixWorld, 1);
  printMat.uniforms.uNow.value = S.t;
  S.mark = Math.min(1, S.mark + dt * 1.1); markMat.uniforms.uMark.value = S.mark; marker.visible = S.mark < 1;

  const live = S.frames > 2 ? 1 : 0, b = S.burst > 0 ? S.burstAmp : 0, kick = REDUCE ? 0 : clamp(Math.abs(S.sv) * .3, 0, .35);
  const a = matA.uniforms, c = matB.uniforms;
  a.uT.value = S.t; a.uGlitch.value = REDUCE ? 0 : P.glitch * .3 + b + kick; a.uSmear.value = REDUCE ? 0 : live * Math.min(.9, P.smear + kick * .5);
  a.uMosh.value = live * b * .3; a.uRoll.value = S.rollT > 0 ? .13 : 0; a.uBloom.value = P.bloom; a.uCA.value = .0012 + .004 * P.rec + .003 * P.inv;
  c.uT.value = S.t; c.uFlash.value = S.flash * .62; c.uInv.value = P.inv; c.uGrain.value = .05 + .05 * b;
  portalMat.uniforms.uStillMix.value = P.rec > .3 && S.burst > 0 ? .9 : 0;
  updatePage(P, dt); updateAudio(P);
}

/* ---------------------------------------------------------------- draw */
function render() {
  const cur = S.flip ? fbA : fbB, prev = S.flip ? fbB : fbA; S.flip = !S.flip;
  portalMat.uniforms.tPrev.value = S.frames > 0 ? prev.texture : blank;
  renderer.setRenderTarget(sceneRT); renderer.render(scene, camera);
  matA.uniforms.tScene.value = sceneRT.texture; matA.uniforms.tPrev.value = prev.texture;
  renderer.setRenderTarget(cur); renderer.render(sceneA, postCam);
  matB.uniforms.tFb.value = cur.texture;
  renderer.setRenderTarget(null); renderer.render(sceneB, postCam);
  S.frames++;
}
function resize() {
  Q.dpr = pickDpr();
  const w = innerWidth, h = innerHeight, W = Math.max(2, Math.floor(w * Q.dpr)), H = Math.max(2, Math.floor(h * Q.dpr));
  renderer.setPixelRatio(Q.dpr); renderer.setSize(w, h, false);
  for (const r of [sceneRT, fbA, fbB]) if (r) r.dispose();
  sceneRT = new T.WebGLRenderTarget(W, H, { samples: Q.msaa, depthBuffer: true, generateMipmaps: true, minFilter: T.LinearMipmapLinearFilter, magFilter: T.LinearFilter });
  fbA = new T.WebGLRenderTarget(W, H, { depthBuffer: false, minFilter: T.LinearFilter, magFilter: T.LinearFilter });
  fbB = new T.WebGLRenderTarget(W, H, { depthBuffer: false, minFilter: T.LinearFilter, magFilter: T.LinearFilter });
  camera.aspect = w / h; matA.uniforms.uRes.value.set(W, H); matB.uniforms.uRes.value.set(W, H);
  const a = w / h, sa = 960 / 537;
  if (a < sa) matB.uniforms.uStillScale.value.set(a / sa, 1); else matB.uniforms.uStillScale.value.set(1, sa / a);
  portalMat.uniforms.uStillScale.value.copy(matB.uniforms.uStillScale.value);
  buildChapters(); SEC = document.querySelector('section').offsetHeight || h * 1.5; layoutPortal(); S.frames = 0; barPx = -1; lastW = w; lastH = h;
}
let lastW = 0, lastH = 0, rzT = 0;
function onResize() {
  clearTimeout(rzT);
  rzT = setTimeout(() => {
    const w = innerWidth, h = innerHeight;
    if (w === lastW && Math.abs(h - lastH) < 130) { camera.aspect = w / h; SEC = document.querySelector('section').offsetHeight || h * 1.5; barPx = -1; return; }
    resize();
  }, 140);
}
function degrade() {                                             // slow device: fewer pixels, then thinner fur, then no extras
  Q.tier++;
  if (Q.tier === 2) { Q.msaa = 2; birdFurGeo.instanceCount = Math.floor(birdFurGeo.userData.full * .62); bird.fm.uniforms.uWidthMul.value = twin.fm.uniforms.uWidthMul.value = 1.35; }
  if (Q.tier === 3) { Q.msaa = 0; extras.forEach(m => { m.visible = false; }); extras.snow.geometry.setDrawRange(0, Math.floor(Q.snow / 2)); }
  resize();
}
let last = 0, t0 = 0;
function loop(now) {
  const raw = (now - last) / 1000; last = now;
  const dt = clamp(raw, .001, .05);
  tick(dt); render();
  if (now - t0 > 2500 && Q.tier < 3 && raw < 1.5) {              // watch real frame time in two-second windows
    S.acc += raw; S.accN++;
    if (S.acc >= 2 && S.accN >= 4) { if (S.acc / S.accN > .04) degrade(); S.acc = 0; S.accN = 0; }
  }
  requestAnimationFrame(loop);
}

/* ---------------------------------------------------------------- images, then go */
const stillTex = [];
function tex(src, cb) {
  const img = new Image();
  img.onload = () => { const t = new T.Texture(img); t.minFilter = t.magFilter = T.LinearFilter; t.generateMipmaps = false; t.needsUpdate = true; cb(t); };
  img.onerror = () => cb(null); img.src = src;
}
function useStill(i) { const t = stillTex[i]; if (t) { matB.uniforms.tStill.value = t; portalMat.uniforms.tStill.value = t; } }
function start() {
  if (S.started) return; S.started = true;
  resize(); addEventListener('resize', onResize);
  canvas.classList.add('on'); document.body.classList.add('live');
  if (loadEl) loadEl.textContent = COARSE ? 'Scroll down. Tap the snow and it walks there.' : 'Scroll down. Click the snow and it walks there.';
  window.__world.ready = true;
  if (!TEST) { last = t0 = performance.now(); requestAnimationFrame(loop); }
}
window.__world = {
  ready: false, music, S, Q, bird, twin, portal, tick, render, pick, groundH, renderer,
  burst(still) { S.burst = .4; S.burstAmp = 1; if (still != null) { S.flash = 1; useStill(still); } },
  shot(s, secs, frames) { S.sForce = s; window.scrollTo(0, s * SEC); const n = Math.max(1, Math.round(secs * 30)); for (let i = 0; i < n; i++) { tick(1 / 30); if (i >= n - (frames || 1)) render(); } },
};
canvas.addEventListener('webglcontextlost', e => { e.preventDefault(); fail(); });
if (AS.pano) tex(AS.pano, t => { if (t) { t.wrapS = T.RepeatWrapping; backMat.uniforms.tPano.value = t; backMat.uniforms.uHasPano.value = 1; } start(); }); else start();
(AS.stills || []).forEach((s, i) => tex(s, t => { stillTex[i] = t; if (i === 0) useStill(0); }));
setTimeout(start, 3500);

} catch (err) { console.error(err); fail(); }
})();
