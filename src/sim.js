// Flightlab app: scene, cameras, instruments, missions, controls, sound and the frame loop.
'use strict';

const $ = id => document.getElementById(id);
const touch = matchMedia('(pointer: coarse)').matches;

// ================================================================ scene
const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
renderer.outputEncoding = THREE.sRGBEncoding; renderer.toneMapping = THREE.ACESFilmicToneMapping; renderer.toneMappingExposure = .82;
renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFSoftShadowMap; renderer.autoClear = false;
$('view').appendChild(renderer.domElement);
const scene = new THREE.Scene(); scene.fog = new THREE.FogExp2(0, .0001);
const cam = new THREE.PerspectiveCamera(55, 1, 2, 90000), deckCam = new THREE.PerspectiveCamera(60, 1, .02, 10);
World.buildSky(scene); World.buildTerrain(scene); World.buildAirports(scene); World.buildCity(scene); World.buildTrees(scene); World.buildClouds(scene);
const sunL = new THREE.DirectionalLight(0xffffff, 1); sunL.castShadow = true; sunL.shadow.mapSize.set(2048, 2048);
Object.assign(sunL.shadow.camera, { left: -36, right: 36, top: 36, bottom: -36, near: 10, far: 700 }); sunL.shadow.bias = -.0012; sunL.shadow.normalBias = .1; scene.add(sunL, sunL.target);
const fill = new THREE.HemisphereLight(0xffffff, 0x50584a, .3); scene.add(fill);
const plane = Aircraft.build(); scene.add(plane);
{ // a parked aircraft at the terminal
  const p = Aircraft.build(); p.position.set(372, 12 - GEAR_Y, -26); p.rotation.y = -Math.PI / 2; scene.add(p);
  Aircraft.animate(p, { flap: 0, aileron: 0, elevator: 0, rudder: 0, spoiler: 0, n1: 0, gear: 1, wheel: 0 }, 0, .5); for (const l of p.userData.parts.landing) l.visible = false;
  const p2 = Aircraft.build(); p2.position.set(372, 12 - GEAR_Y, 146); p2.rotation.y = -Math.PI / 2; scene.add(p2); Aircraft.animate(p2, { flap: 0, aileron: 0, elevator: 0, rudder: 0, spoiler: 0, n1: 0, gear: 1, wheel: 0 }, 0, .5); for (const l of p2.userData.parts.landing) l.visible = false;
}

const dispCv = document.createElement('canvas'); dispCv.width = 2048; dispCv.height = 512; const dg = dispCv.getContext('2d');
const dispT = new THREE.CanvasTexture(dispCv); dispT.encoding = THREE.sRGBEncoding; dispT.generateMipmaps = false; dispT.minFilter = THREE.LinearFilter;
const deck = Aircraft.buildCockpit(dispT);

// reflections come from a small copy of the sky with dark ground under it
const envScene = new THREE.Scene(); { const s = World.sky.clone(); envScene.add(s); }
const envGround = new THREE.Mesh(new THREE.SphereGeometry(8, 24, 12, 0, Math.PI * 2, Math.PI / 2, Math.PI / 2), new THREE.MeshBasicMaterial({ side: THREE.BackSide, toneMapped: false })); envScene.add(envGround);
let pmrem = null, envRT = null, look = { time: 'day', weather: 'clear' }, wx = WEATHER.clear;
function setAtmosphere(time, weather) {
  look = { time, weather }; const { t, w } = World.setAtmosphere(time, weather); wx = w; windBase = w.wind; gustK = w.gust;
  const sc = U.sunCol.value, m = Math.max(sc.r, sc.g, sc.b, 1e-4); sunL.color.setRGB(sc.r / m, sc.g / m, sc.b / m); sunL.intensity = m;
  const h = U.hor.value; envGround.material.color.setRGB(h.r * .22, h.g * .24, h.b * .17); fill.color.copy(h); fill.intensity = time === 'night' ? 1.7 : .25;
  if (envRT) envRT.dispose(); envRT = pmrem.fromScene(envScene, 0, .1, 100); scene.environment = envRT.texture; deck.scene.environment = envRT.texture;
  deck.amb.intensity = time === 'night' ? .05 : .32; deck.flood.intensity = time === 'night' ? .22 : .12; deck.sun.color.copy(sunL.color); deck.sun.intensity = sunL.intensity * .8;
  rain.visible = weather === 'storm'; document.querySelectorAll('[data-time]').forEach(b => b.setAttribute('aria-pressed', b.dataset.time === time)); document.querySelectorAll('[data-weather]').forEach(b => b.setAttribute('aria-pressed', b.dataset.weather === weather));
}

// rain streaks around the camera
const RN = 1300, rp = new Float32Array(RN * 6), rs = Float32Array.from({ length: RN * 3 }, () => Math.random() * 60);
const rain = new THREE.LineSegments(new THREE.BufferGeometry().setAttribute('position', new THREE.BufferAttribute(rp, 3)), new THREE.LineBasicMaterial({ color: 0xb8c6d4, transparent: true, opacity: .32, depthWrite: false, fog: false }));
rain.frustumCulled = false; rain.visible = false; scene.add(rain);
const camV = V3(), camPrev = V3();
function updateRain(dt) {
  const vx = -camV.x, vy = -11 - camV.y, vz = -camV.z, md = (v, c) => ((v - c) % 60 + 60) % 60 - 30, l = .035;
  for (let i = 0; i < RN; i++) {
    rs[i * 3 + 1] -= 11 * dt; const x = cam.position.x + md(rs[i * 3], cam.position.x), y = cam.position.y + md(rs[i * 3 + 1], cam.position.y), z = cam.position.z + md(rs[i * 3 + 2], cam.position.z);
    rp.set([x, y, z, x - vx * l, y - vy * l, z - vz * l], i * 6);
  } rain.geometry.attributes.position.needsUpdate = true;
}
// tyre smoke
const smokeT = canvasTexture(64, 64, g => { const r = g.createRadialGradient(32, 32, 0, 32, 32, 32); r.addColorStop(0, 'rgba(255,255,255,.8)'); r.addColorStop(1, 'rgba(255,255,255,0)'); g.fillStyle = r; g.fillRect(0, 0, 64, 64); });
const smoke = [...Array(24)].map(() => { const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: smokeT, transparent: true, depthWrite: false, opacity: 0, color: 0xc9ccd0, fog: false })); s.visible = false; scene.add(s); return { s, life: 0 }; });
function puff(k, p) { let n = 0; for (const o of smoke) if (o.life <= 0 && n < k) { n++; o.life = 1; o.s.visible = true; o.s.position.copy(p).add(V3((Math.random() - .5) * 2, .5, (Math.random() - .5) * 5)); } }

// ================================================================ Flight Lab overlays: forces and airflow
const lab = { forces: false, air: false, arrows: {} };
for (const [k, name, col] of [['lift', 'Lift', 0x3f9bff], ['weight', 'Weight', 0xffffff], ['thrust', 'Thrust', 0x9fd0ff], ['drag', 'Drag', 0xff6b57]]) {
  const g = new THREE.Group(), m = new THREE.MeshBasicMaterial({ color: srgb(col), depthTest: false, transparent: true, opacity: .95, toneMapped: false, fog: false });
  const shaft = new THREE.Mesh(new THREE.CylinderGeometry(.22, .22, 1, 12), m), tip = new THREE.Mesh(new THREE.ConeGeometry(.7, 1.9, 18), m); shaft.renderOrder = tip.renderOrder = 20;
  const lt = canvasTexture(256, 64, c => { c.font = '600 40px Archivo, Arial, sans-serif'; c.textAlign = 'center'; c.textBaseline = 'middle'; c.lineWidth = 8; c.strokeStyle = 'rgba(0,0,0,.65)'; c.strokeText(name, 128, 32); c.fillStyle = '#fff'; c.fillText(name, 128, 32); });
  const label = new THREE.Sprite(new THREE.SpriteMaterial({ map: lt, depthTest: false, transparent: true, toneMapped: false, fog: false })); label.scale.set(9, 2.25, 1); label.renderOrder = 21;
  g.add(shaft, tip, label); g.visible = false; scene.add(g); lab.arrows[k] = { g, shaft, tip, label, len: 0 };
}
function arrow(k, dir, force) {
  const a = lab.arrows[k]; a.len += (clamp(force / (SPEC.mass * G) * 12, 0, 24) - a.len) * .15; const l = a.len; a.g.visible = lab.forces && view !== 'cockpit' && l > .3; if (!a.g.visible) return;
  a.g.position.copy(plane.position); a.g.quaternion.setFromUnitVectors(V3(0, 1, 0), dir); a.shaft.scale.y = l; a.shaft.position.y = l / 2; a.tip.position.y = l + .9; a.label.position.y = l + 3.6;
}
const AN = 520, ap3 = new Float32Array(AN * 6), ac = new Float32Array(AN * 6), as = [...Array(AN)].map((_, i) => ({ x: (i % 2 ? 1 : -1) * (2.6 + Math.random() * 14), z: Math.random() * 30 - 14, y: (Math.random() * 2 - 1), v: .8 + Math.random() * .4, k: Math.random() * 9 }));
const airL = new THREE.LineSegments(new THREE.BufferGeometry().setAttribute('position', new THREE.BufferAttribute(ap3, 3)).setAttribute('color', new THREE.BufferAttribute(ac, 3)), new THREE.LineBasicMaterial({ vertexColors: true, transparent: true, opacity: .8, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false, fog: false }));
airL.frustumCulled = false; airL.visible = false; plane.add(airL);
function updateAir(dt) {
  airL.visible = lab.air && view !== 'cockpit'; if (!airL.visible) return;
  const path = (p, z) => { // illustrative path past the wing: rises ahead, bends over the camber, leaves with downwash
    const x = Math.abs(p.x), le = -4.4 + x * .5, c = x < 5.8 ? lerp(7.9, 5.05, x / 5.8) : lerp(5.05, 1.65, (x - 5.8) / 11.4), wy = -1.25 + x * .092, t = (z - le) / c, up = p.y > 0, off = (.12 + Math.abs(p.y) * 1.7) * (up ? 1 : -1), cl = clamp(S.CL, 0, 2.6);
    let y = wy + off; if (t > -.0 && t < 1) y += (up ? .42 * Math.sin(Math.PI * Math.pow(t, .6)) * (.4 + cl * .35) : -.1 * Math.sin(Math.PI * t)); if (t < 0) y += -cl * .25 * Math.min(1, -t * .7) - S.alpha * (le - z) * .9 * 0; if (t > .7) y -= (t - .7) * c * cl * .09;
    if (S.stalled && up && t > .15) { const q = Math.min(1.8, t - .15); y += (Math.sin(p.k * 7 + z * 1.9 + S.time * 9) * .55 + .7) * q; } return y;
  };
  for (let i = 0; i < AN; i++) {
    const p = as[i], up = p.y > 0, sp = (up ? 1.18 : .9) * p.v * clamp(S.speed * .32, 0, 34); p.z += sp * dt; if (p.z > 15) { p.z = -14 - Math.random() * 3; p.y = Math.random() * 2 - 1; }
    const l = .35 + sp * .05, k = i * 6, f = clamp(Math.min((p.z + 14) / 4, (15 - p.z) / 5), 0, 1); ap3[k] = ap3[k + 3] = p.x; ap3[k + 1] = path(p, p.z - l); ap3[k + 2] = p.z - l; ap3[k + 4] = path(p, p.z); ap3[k + 5] = p.z;
    const c = S.stalled && up ? [1, .45, .35] : up ? [.35, .72, 1] : [.95, .97, 1]; for (let j = 0; j < 3; j++) { ac[k + j] = c[j] * f * .2; ac[k + 3 + j] = c[j] * f; }
  } airL.geometry.attributes.position.needsUpdate = airL.geometry.attributes.color.needsUpdate = true;
}

// ================================================================ sky course gates
const gateG = new THREE.Group(); gateG.visible = false; scene.add(gateG);
const gates = Course.gates.map(g => {
  const m = new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: .9, toneMapped: false, fog: false, depthWrite: false }), o = new THREE.Mesh(new THREE.TorusGeometry(Course.R, 6, 10, 72), m);
  o.position.copy(g.p); o.rotation.y = Math.atan2(g.dir.x, g.dir.z); gateG.add(o); return o;
});
function updateGates(t) {
  gateG.visible = mission === 'course'; if (!gateG.visible) return;
  gates.forEach((o, i) => { const g = Course.gates[i], k = i - Course.next; o.visible = k >= 0 && k < 4 || k === -1; o.material.color.setHex(g.state === 'hit' ? 0x35e07a : g.state === 'miss' ? 0xff5a4f : k === 0 ? 0x4da6ff : 0xffffff); o.material.opacity = k === 0 ? .8 + .2 * Math.sin(t * 5) : k < 0 ? .5 : .42 - k * .09; });
}

// ================================================================ cameras
const VIEWS = [['chase', 'Chase'], ['cockpit', 'Cockpit'], ['wing', 'Window seat'], ['orbit', 'Orbit'], ['flyby', 'Flyby'], ['top', 'Overhead']];
let view = 'orbit', lookX = 0, lookY = 0, zoom = 1, blend = 1, lastDrag = -9; const bp = V3(), bq = new THREE.Quaternion(), cp = V3(), cq = new THREE.Quaternion(), flyP = V3(0, 1e9, 0), chaseQ = new THREE.Quaternion(), M4 = new THREE.Matrix4();
let bf = 55, cf = 55;
function setView(v) {
  const hard = v === 'cockpit' || view === 'cockpit' || v === 'wing' || view === 'wing'; bp.copy(cam.position); bq.copy(cam.quaternion); bf = cam.fov; blend = hard ? 1 : 0; view = v; lookX = lookY = 0; zoom = 1; if (v === 'flyby') flyP.y = 1e9; if (v === 'chase') chaseQ.copy(S.q);
  document.body.dataset.view = v; $('viewName').textContent = VIEWS.find(x => x[0] === v)[1];
}
const lookAt = (from, to, up) => cq.setFromRotationMatrix(M4.lookAt(from, to, up || V3(0, 1, 0)));
function updateCamera(dt) {
  const P = plane.position; cf = 52;
  if (performance.now() / 1000 - lastDrag > 4 && (view === 'chase')) { lookX += ((lab.forces ? .65 : 0) - lookX) * (1 - Math.exp(-dt * 1.5)); lookY *= Math.exp(-dt * 1.5); }
  if (view === 'cockpit') { cp.set(-.52, .92, -16.5).applyQuaternion(S.q).add(P); cq.setFromEuler(new THREE.Euler(clamp(lookY - .16, -1.2, .9), clamp(lookX, -2.2, 2.2), 0, 'YXZ')); deckCam.quaternion.copy(cq); cq.premultiply(S.q); cf = clamp(62 / zoom, 25, 75); }
  else if (view === 'wing') { cp.set(2.14, .85, 8.6).applyQuaternion(S.q).add(P); cq.setFromEuler(new THREE.Euler(clamp(lookY - .2, -1, .6), clamp(lookX - .88, -2.7, -.35), 0, 'YXZ')).premultiply(S.q); cf = 58; }
  else if (view === 'chase') {
    const e = new THREE.Euler(S.theta * .6, -S.hdg, -S.phi * .25, 'YXZ'), t = new THREE.Quaternion().setFromEuler(e); chaseQ.slerp(t, 1 - Math.exp(-dt * 2.6));
    const d = 47 / zoom, yw = lookX, pt = clamp(.17 - lookY, -.3, 1.4); cp.set(Math.sin(yw) * Math.cos(pt), Math.sin(pt), Math.cos(yw) * Math.cos(pt)).multiplyScalar(d).applyQuaternion(chaseQ).add(P);
    lookAt(cp, _a.copy(P).add(_b.set(0, 4.5, 0)), _b.set(0, 1, 0)); cf = 52 + clamp((S.speed - 60) * .05, 0, 8);
  } else if (view === 'orbit') { if (performance.now() / 1000 - lastDrag > 3) lookX += dt * .09; const pt = clamp(.13 - lookY, -.25, 1.45), a = lookX + 2.45, d = 50 / zoom; cp.set(Math.sin(a) * Math.cos(pt), Math.sin(pt), Math.cos(a) * Math.cos(pt)).multiplyScalar(d).add(P); lookAt(cp, _a.copy(P).add(_b.set(0, 1, 0))); cf = 42; }
  else if (view === 'flyby') {
    const far = flyP.distanceTo(P); if (far > clamp(S.speed * 7, 350, 900)) { _a.copy(S.vel); _a.y *= .9; if (_a.length() < 12) _a.copy(_f).multiplyScalar(12); const ahead = clamp(S.speed * 4.2, 90, 520); flyP.copy(P).addScaledVector(_a.normalize(), ahead).addScaledVector(_r, 45 + Math.random() * 35); flyP.y = Math.max(P.y - 8 - Math.random() * 18, World.height(flyP.x, flyP.z) + 4, 4); }
    cp.copy(flyP); lookAt(cp, P); cf = clamp(2 * Math.atan(34 / Math.max(30, cp.distanceTo(P))) / RAD, 7, 60);
  } else { cp.copy(P).add(_a.set(0, 520 / zoom, 1)); lookAt(cp, P, V3(0, 0, -1)); cf = 50; }
  if (view !== 'cockpit' && view !== 'wing') { const g = Math.max(World.height(cp.x, cp.z) + 2.5, 2.5); if (cp.y < g) { cp.y = g; if (view !== 'top') lookAt(cp, _a.copy(P).add(_b.set(0, 1, 0))); } }
  if (gustK > .5 && !S.ground && (view === 'cockpit' || view === 'wing')) cp.y += World.noise(S.time * 6, 2) * .02;
  if (blend < 1) { blend = Math.min(1, blend + dt / 1.1); const k = blend * blend * (3 - 2 * blend); cam.position.lerpVectors(bp, cp, k); cam.quaternion.copy(bq).slerp(cq, k); cam.fov = lerp(bf, cf, k); } else { cam.position.copy(cp); cam.quaternion.copy(cq); cam.fov = lerp(cam.fov, cf, view === 'flyby' || view === 'cockpit' || view === 'wing' ? 1 : .1); }
  if (cam.aspect < 1 && view !== 'cockpit') cam.fov = Math.min(88, cam.fov * 1.35);
  cam.near = view === 'wing' ? .5 : 2; cam.updateProjectionMatrix(); cam.updateMatrixWorld();
  camV.copy(cam.position).sub(camPrev).divideScalar(Math.max(dt, .001)); if (camV.length() > 400) camV.set(0, 0, 0); camPrev.copy(cam.position);
}

// ================================================================ instruments
const FONT = 'Archivo, Arial, sans-serif', rr = Aircraft.roundRect;
function drawFlight(g, X, Y, W) { // primary flight display on a 512 unit square
  g.save(); g.translate(X, Y); g.scale(W / 512, W / 512); g.beginPath(); g.rect(0, 0, 512, 512); g.clip(); g.fillStyle = '#05080b'; g.fillRect(0, 0, 512, 512);
  const kt = S.speed * KT, ft = (S.pos.y + GEAR_Y) * FT, vs = S.vel.y * FT * 60, cx = 250, cy = 222, pp = 7.2; g.textBaseline = 'middle';
  // artificial horizon
  g.save(); rr(g, 112, 62, 276, 320, 26); g.clip(); g.translate(cx, cy); g.rotate(-S.phi); g.translate(0, S.theta / RAD * pp);
  g.fillStyle = '#2a7fd6'; g.fillRect(-500, -900, 1000, 900); g.fillStyle = '#7a5230'; g.fillRect(-500, 0, 1000, 900); g.fillStyle = '#fff'; g.fillRect(-500, -1.5, 1000, 3);
  g.font = '600 17px ' + FONT; g.textAlign = 'center'; for (let d = -40; d <= 40; d += 2.5) if (d) { const w = d % 10 === 0 ? 48 : d % 5 === 0 ? 26 : 12; g.fillRect(-w, -d * pp - 1, w * 2, 2); if (d % 10 === 0) { g.fillText(Math.abs(d), -w - 18, -d * pp); g.fillText(Math.abs(d), w + 18, -d * pp); } } g.restore();
  g.save(); g.translate(cx, cy); g.strokeStyle = '#fff'; g.lineWidth = 2; for (const a of [-60, -45, -30, -20, -10, 0, 10, 20, 30, 45, 60]) { g.save(); g.rotate(a * RAD); g.beginPath(); g.moveTo(0, -140); g.lineTo(0, a % 30 ? -148 : -153); g.stroke(); g.restore(); }
  g.rotate(-S.phi); g.fillStyle = '#ffe14a'; g.beginPath(); g.moveTo(0, -138); g.lineTo(-9, -122); g.lineTo(9, -122); g.fill(); g.restore();
  if (S.speed > 25) { const k = S.gamma - S.theta, sx = clamp(wrap(Math.atan2(S.vel.x, -S.vel.z) - S.hdg) / RAD, -12, 12) * pp, c = Math.cos(S.phi), s = Math.sin(S.phi), dy = -k / RAD * pp; g.strokeStyle = '#4dff8e'; g.lineWidth = 3; g.save(); g.translate(cx + sx * c + dy * s, cy - sx * s + dy * c); g.beginPath(); g.arc(0, 0, 8, 0, 7); g.moveTo(-8, 0); g.lineTo(-22, 0); g.moveTo(8, 0); g.lineTo(22, 0); g.moveTo(0, -8); g.lineTo(0, -17); g.stroke(); g.restore(); }
  g.fillStyle = '#05080b'; g.strokeStyle = '#ffe14a'; g.lineWidth = 3; for (const s of [-1, 1]) { g.beginPath(); g.moveTo(cx + s * 96, cy - 5); g.lineTo(cx + s * 44, cy - 5); g.lineTo(cx + s * 44, cy + 14); g.lineTo(cx + s * 53, cy + 14); g.lineTo(cx + s * 53, cy + 5); g.lineTo(cx + s * 96, cy + 5); g.closePath(); g.fill(); g.stroke(); } g.fillStyle = '#ffe14a'; g.fillRect(cx - 4, cy - 4, 8, 8);
  // tapes
  const tape = (x, w, val, step, px, right, fmt) => { g.save(); g.beginPath(); g.rect(x, 62, w, 320); g.clip(); g.fillStyle = '#1b2229'; g.fillRect(x, 62, w, 320); g.fillStyle = '#e8ecef'; g.font = '600 19px ' + FONT; g.textAlign = right ? 'left' : 'right'; const b = Math.floor(val / step) * step; for (let i = -9; i <= 10; i++) { const v = b + i * step; if (v < 0 && !right) continue; const y = cy - (v - val) * px, big = Math.round(v / step) % 2 === 0; g.fillRect(right ? x : x + w - (big ? 12 : 7), y - 1, big ? 12 : 7, 2); if (big) g.fillText(fmt(v), right ? x + 17 : x + w - 17, y); } return () => g.restore(); };
  let done = tape(18, 80, kt, 10, 3.1, false, v => v); const vStall = Math.sqrt(2 * SPEC.mass * G * Math.max(1, Math.abs(S.load) > .1 ? 1 / Math.max(.3, Math.cos(S.phi)) : 1) / (1.225 * SPEC.area * (.22 + S.flap * .82 + 5.1 * CRIT()))) * KT; if (!S.ground) { g.fillStyle = '#ff3b30'; const y = cy - (vStall - kt) * 3.1; g.fillRect(91, y, 7, 900); } if (S.auto.on) { g.fillStyle = '#e07bff'; g.fillRect(90, clamp(cy - (S.auto.spd * KT - kt) * 3.1, 66, 378) - 5, 8, 10); } done();
  done = tape(402, 88, ft, 100, .36, true, v => v); if (S.auto.on) { g.fillStyle = '#e07bff'; g.fillRect(402, clamp(cy - (S.auto.alt * FT - ft) * .36, 66, 378) - 5, 8, 10); } done();
  g.font = '700 25px ' + FONT; for (const [x, w, t] of [[12, 80, Math.round(kt)], [408, 92, Math.round(ft)]]) { g.fillStyle = '#000'; g.strokeStyle = '#fff'; g.lineWidth = 2; g.fillRect(x, cy - 21, w, 42); g.strokeRect(x, cy - 21, w, 42); g.fillStyle = '#fff'; g.textAlign = 'right'; g.fillText(t, x + w - 9, cy + 1); }
  g.font = '600 23px ' + FONT; g.fillStyle = '#9fc9ff'; g.textAlign = 'center'; g.fillText('Knots', 58, 44); g.fillText('Feet', 446, 44); g.fillText(S.auto.on ? 'Autopilot' : 'Manual flight', cx, 44);
  g.fillStyle = '#fff'; g.font = '600 18px ' + FONT; const r = Math.round(vs / 50) * 50; g.fillText((r > 0 ? '▲ ' : r < 0 ? '▼ ' : '') + Math.abs(r), 446, 400); g.fillStyle = '#9fc9ff'; g.font = '500 17px ' + FONT; g.fillText('feet a minute', 448, 422);
  if (S.agl < 300 && !S.ground) { g.fillStyle = '#fff'; g.font = '700 22px ' + FONT; const rt = Math.max(0, Math.round(S.agl * FT)); g.textAlign = 'center'; g.fillStyle = '#000'; g.fillRect(cx - 34, 318, 68, 30); g.fillStyle = '#fff'; g.fillText(rt, cx, 334); }
  // approach guidance
  const a = approach(); if (a) { const dm = (x, y) => { g.save(); g.translate(x, y); g.rotate(Math.PI / 4); g.fillStyle = '#e07bff'; g.fillRect(-6, -6, 12, 12); g.restore(); }; g.strokeStyle = '#fff'; g.lineWidth = 2; for (const k of [-2, -1, 1, 2]) { g.beginPath(); g.arc(cx + k * 38, 372, 3.5, 0, 7); g.stroke(); g.beginPath(); g.arc(380, cy + k * 46, 3.5, 0, 7); g.stroke(); } g.fillStyle = '#ffe14a'; g.fillRect(cx - 1.5, 364, 3, 16); g.fillRect(372, cy - 1.5, 16, 3); dm(cx + clamp(-a.lat / 1.1, -2, 2) * 38, 372); dm(380, cy + clamp(a.vert / .4, -2, 2) * 46); }
  // heading strip
  const hd = (S.hdg / RAD + 360) % 360; g.save(); g.beginPath(); g.rect(112, 440, 276, 54); g.clip(); g.fillStyle = '#1b2229'; g.fillRect(112, 440, 276, 54); g.fillStyle = '#fff'; g.font = '600 17px ' + FONT; for (let d = Math.floor(hd / 5) * 5 - 35; d <= hd + 35; d += 5) { const x = cx + (d - hd) * 5; g.fillRect(x - 1, 440, 2, d % 10 ? 7 : 12); if (d % 10 === 0) { const n = ((d % 360) + 360) % 360; g.fillText({ 0: 'North', 90: 'East', 180: 'South', 270: 'West' }[n] || n, x, 465); } } if (S.auto.on) { g.fillStyle = '#e07bff'; g.fillRect(cx + clamp(wrap(S.auto.hdg - S.hdg) / RAD, -27, 27) * 5 - 6, 440, 12, 6); } g.restore();
  g.fillStyle = '#fff'; g.beginPath(); g.moveTo(cx, 440); g.lineTo(cx - 8, 428); g.lineTo(cx + 8, 428); g.fill(); g.font = '700 20px ' + FONT; g.textAlign = 'center'; g.fillText(String(Math.round(hd) % 360).padStart(3, '0') + '°', cx, 412);
  if (S.stallWarn) { g.fillStyle = '#ff3b30'; rr(g, cx - 58, 86, 116, 36, 6); g.fill(); g.fillStyle = '#fff'; g.font = '700 22px ' + FONT; g.fillText('Stall', cx, 105); }
  g.restore();
}
function approach() { // offset from the ideal approach to whichever runway end is ahead, in degrees
  const north = Math.abs(S.hdg) < 1.0, south = Math.abs(wrap(S.hdg - Math.PI)) < 1.0; if (!north && !south || S.ground) return null;
  for (const a of AIRPORTS) { const s = north ? 1 : -1, d = (S.pos.z - (a.z + s * (a.half - 310))) * s; if (d < 60 || d > 16000) continue; const lat = Math.atan2((S.pos.x - a.x) * s, d + 1500) / RAD, vert = Math.atan2(S.pos.y + GEAR_Y - a.elev, d) / RAD - 3; if (Math.abs(lat) > 12) continue; return { lat, vert, d, a }; } return null;
}

// shaded map of the island
const mapCv = document.createElement('canvas'); mapCv.width = mapCv.height = 1025; {
  const g = mapCv.getContext('2d'), im = g.createImageData(1025, 1025), W = 1025;
  for (let j = 0; j < W; j++) for (let i = 0; i < W; i++) { const k = j * W + i, h = heights[k], l = heights[j * W + Math.max(0, i - 1)], u = heights[Math.max(0, j - 1) * W + i], sh = clamp(1 + (h - l + h - u) * .009, .55, 1.5); let c = h < 0 ? [14, 32 + Math.max(-20, h) * .4, 52 + Math.max(-30, h) * .5] : h < 150 ? [44, 62, 46] : h < 700 ? [58, 66, 50] : h < 1300 ? [88, 84, 76] : [190, 196, 202]; if (h < 0) im.data.set([...c, 255], k * 4); else im.data.set([c[0] * sh, c[1] * sh, c[2] * sh, 255], k * 4); }
  g.putImageData(im, 0, 0); const px = x => (x - X0) / CELL, pz = z => (z - Z0) / CELL; g.fillStyle = 'rgba(150,158,166,.75)'; g.beginPath(); g.arc(px(CITY.x), pz(CITY.z), (CITY.r - 250) / CELL, 0, 7); g.fill();
}
const trail = []; let trailT = 0;
function drawMap(g, X, Y, W, H, range, round) {
  g.save(); g.beginPath(); if (round) g.arc(X + W / 2, Y + H / 2, W / 2, 0, 7); else g.rect(X, Y, W, H); g.clip(); g.fillStyle = '#0a1a2a'; g.fillRect(X, Y, W, H);
  const k = H / 2 / range, cx = X + W / 2, cy = Y + H * (round ? .5 : .66); g.translate(cx, cy); g.rotate(-S.hdg); g.scale(k, k); g.translate(-S.pos.x, -S.pos.z); g.globalAlpha = .9; g.drawImage(mapCv, X0 - CELL / 2, Z0 - CELL / 2, 1025 * CELL, 1025 * CELL); g.globalAlpha = 1; const px = 1 / k;
  for (const a of AIRPORTS) { g.strokeStyle = 'rgba(224,123,255,.75)'; g.lineWidth = 1.5 * px; g.setLineDash([8 * px, 7 * px]); g.beginPath(); g.moveTo(a.x, a.z - a.half); g.lineTo(a.x, a.z - a.half - 9000); g.moveTo(a.x, a.z + a.half); g.lineTo(a.x, a.z + a.half + 9000); g.stroke(); g.setLineDash([]); g.strokeStyle = '#fff'; g.lineWidth = Math.max(60, 4.5 * px); g.beginPath(); g.moveTo(a.x, a.z - a.half); g.lineTo(a.x, a.z + a.half); g.stroke(); }
  if (mission === 'course') Course.gates.forEach((q, i) => { g.fillStyle = q.state === 'hit' ? '#35e07a' : q.state === 'miss' ? '#ff5a4f' : i === Course.next ? '#4da6ff' : 'rgba(255,255,255,.75)'; g.beginPath(); g.arc(q.p.x, q.p.z, (i === Course.next ? 6.5 : 4) * px, 0, 7); g.fill(); });
  if (trail.length > 1) { g.strokeStyle = '#4da6ff'; g.lineWidth = 2.6 * px; g.lineJoin = 'round'; g.beginPath(); trail.forEach((p, i) => g[i ? 'lineTo' : 'moveTo'](p[0], p[1])); g.lineTo(S.pos.x, S.pos.z); g.stroke(); }
  g.restore(); g.save(); g.translate(cx, cy); const s = H / 190; g.scale(s, s); g.fillStyle = '#fff'; g.strokeStyle = '#000'; g.lineWidth = 1; g.beginPath(); for (const [i, p] of [[0, -9], [1.6, -3], [9, 2], [9, 4], [1.6, 2], [1.2, 6.5], [4, 9], [0, 8], [-4, 9], [-1.2, 6.5], [-1.6, 2], [-9, 4], [-9, 2], [-1.6, -3]].entries()) g[i ? 'lineTo' : 'moveTo'](p[0], p[1]); g.closePath(); g.fill(); g.stroke();
  const nx = Math.sin(-S.hdg), ny = -Math.cos(-S.hdg), R = round ? 80 : 88; g.font = '700 11px ' + FONT; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillStyle = '#fff'; g.fillText('North', nx * R * (round ? .94 : 1), ny * R); g.restore();
}
function drawEngines(g, X, Y, W) {
  g.save(); g.translate(X, Y); g.scale(W / 512, W / 512); g.fillStyle = '#05080b'; g.fillRect(0, 0, 512, 512); g.textAlign = 'center'; g.textBaseline = 'middle';
  for (const [i, x] of [[0, 140], [1, 372]]) { const v = clamp(S.n1 * .82 + .18 + Math.sin(S.time * 3 + i) * .002, 0, 1), a0 = Math.PI * .8, a1 = a0 + Math.PI * 1.25; g.lineWidth = 9; g.strokeStyle = '#2a333c'; g.beginPath(); g.arc(x, 130, 84, a0, a1); g.stroke(); g.strokeStyle = '#eaf2fa'; g.beginPath(); g.arc(x, 130, 84, a0, lerp(a0, a1, v)); g.stroke(); g.fillStyle = '#fff'; g.font = '700 38px ' + FONT; g.fillText(Math.round(v * 100) + '%', x, 130); g.font = '500 20px ' + FONT; g.fillStyle = '#9fc9ff'; g.fillText(i ? 'Right engine' : 'Left engine', x, 206); }
  const line = (y, n, v, c) => { g.font = '500 25px ' + FONT; g.textAlign = 'left'; g.fillStyle = '#9fc9ff'; g.fillText(n, 40, y); g.textAlign = 'right'; g.fillStyle = c || '#fff'; g.font = '700 25px ' + FONT; g.fillText(v, 472, y); };
  line(268, 'Throttle', Math.round(S.throttle * 100) + '%'); line(312, 'Landing gear', S.gear > .98 ? 'Down' : S.gear < .02 ? 'Up' : 'Moving', S.gear > .98 ? '#4dff8e' : S.gear < .02 ? '#fff' : '#ffb020'); line(356, 'Flaps', S.flapStep ? Math.round(S.flap * 40) + '°' : S.flap > .02 ? Math.round(S.flap * 40) + '°' : 'Up'); line(400, 'Speed brakes', S.spoiler > .05 ? 'Out' : 'In', S.spoiler > .05 ? '#ffb020' : '#fff'); line(444, 'Wheel brakes', S.brake ? 'On' : 'Off', S.brake ? '#ffb020' : '#fff'); line(486, 'Angle of attack', (S.alpha / RAD).toFixed(1) + '°', S.stallWarn ? '#ff5a4f' : '#fff'); g.restore();
}
function drawDeck() {
  drawFlight(dg, 0, 0, 512); drawMap(dg, 512, 0, 512, 512, 7000, false); drawEngines(dg, 1024, 0, 512); dg.fillStyle = '#080b0e'; dg.fillRect(1536, 0, 512, 34); dg.font = '600 17px ' + FONT; dg.textBaseline = 'middle'; dg.textAlign = 'center'; const A = S.auto;
  dg.fillStyle = A.on ? '#4dff8e' : '#8a949d'; dg.fillText('Autopilot ' + (A.on ? 'on' : 'off'), 1605, 18); dg.fillStyle = '#ffc861'; dg.fillText(Math.round(A.spd * KT) + ' knots', 1735, 18); dg.fillText('Heading ' + Math.round((A.hdg / RAD + 360) % 360), 1856, 18); dg.fillText(Math.round(A.alt * FT / 100) * 100 + ' feet', 1985, 18); dispT.needsUpdate = true;
}
function drawLiftCurve() {
  const c = $('curve'), g = c.getContext('2d'), W = c.width, H = c.height, x = a => lerp(34, W - 12, (a + 6) / 32), y = l => lerp(H - 30, 12, (l + .4) / 3); g.clearRect(0, 0, W, H); g.font = '500 20px ' + FONT;
  g.strokeStyle = 'rgba(255,255,255,.18)'; g.lineWidth = 2; g.beginPath(); g.moveTo(34, y(0)); g.lineTo(W - 12, y(0)); g.moveTo(x(0), 12); g.lineTo(x(0), H - 30); g.stroke(); const cr = CRIT() / RAD; g.fillStyle = 'rgba(255,90,79,.16)'; g.fillRect(x(cr), 12, W - 12 - x(cr), H - 42);
  g.strokeStyle = '#4da6ff'; g.lineWidth = 5; g.beginPath(); for (let a = -6; a <= 26; a += .5) g[a > -6 ? 'lineTo' : 'moveTo'](x(a), y(liftCurve(a * RAD, S.flap))); g.stroke();
  const a = clamp(S.alpha / RAD, -6, 26); g.fillStyle = '#fff'; g.beginPath(); g.arc(x(a), y(liftCurve(a * RAD, S.flap)), 9, 0, 7); g.fill(); g.fillStyle = 'rgba(255,255,255,.7)'; g.textAlign = 'center'; for (const d of [0, 10, 20]) g.fillText(d + '°', x(d), H - 9); g.fillStyle = '#ff9a90'; g.fillText('Stall', (x(cr) + W - 12) / 2, 34); g.textAlign = 'left';
  $('labAlpha').textContent = (S.alpha / RAD).toFixed(1) + '°'; $('labLift').textContent = S.load.toFixed(2) + ' × weight'; $('labThrust').textContent = Math.round(S.thrust / 1000) + ' kilonewtons'; $('labDrag').textContent = Math.round(S.drag / 1000) + ' kilonewtons';
}

// ================================================================ missions
let crashId = 0, choice = 'takeoff', mission = 'takeoff', flying = false, paused = false, score = null, step = '', toastT = 0;
function place(x, y, z, h, v, th = 0) { S.pos.set(x, y, z); setAttitude(h, th, 0); S.vel.copy(_f).multiplyScalar(v); S.w.set(0, 0, 0); S.speed = v; S.gi = 0; S.gamma = 0; S.alpha = v ? 5 * RAD : 0; S.agl = y + GEAR_Y - AIRPORTS[0].elev; S.load = v ? 1 : 0; S.lift = v ? SPEC.mass * G : 0; }
function start(m) {
  mission = m === 'storm' ? 'landing' : m; choice = m; endReplay(); tape.length = 0; profile.length = 0; if (m === 'storm' && look.weather !== 'storm') setAtmosphere(look.time, 'storm'); Object.assign(S, { throttle: 0, n1: .05, flapStep: 0, flap: 0, gearCmd: true, gear: 1, spoilerCmd: false, spoiler: 0, autoSpoil: false, crashed: false, ground: true, sinceStick: 9, climbHelp: false, stalled: false, stallWarn: false, vPrev: null, dv: 0, aileron: 0, elevator: 0, rudder: 0 }); S.stick.x = S.stick.y = S.stick.r = 0; S.auto.on = false; score = null; trail.length = 0; const A = AIRPORTS[0];
  if (m === 'takeoff') { place(A.x, A.elev - GEAR_Y, A.z + A.half - 90, 0, 0); S.flapStep = 2; S.flap = .5; }
  else if (m === 'landing') { const d = 7600, z = A.z + A.half - 310 + d; place(A.x + 25, A.elev - GEAR_Y + d * Math.tan(3 * RAD), z, 0, 73, 2.5 * RAD); S.vel.set(0, -74 * Math.sin(3 * RAD), -74); S.gammaRef = -3 * RAD; S.flapStep = 4; S.flap = 1; S.throttle = S.n1 = .27; S.ground = false; S.autoSpoil = true; }
  else if (m === 'course') { const g = Course.gates[0].p; place(g.x - 2900, g.y, g.z + 950, 72 * RAD, 108, 2 * RAD); S.gearCmd = false; S.gear = 0; S.throttle = S.n1 = .38; S.ground = false; Course.start(); }
  else { place(-3400, 1050, 3600, 38 * RAD, 118, 2 * RAD); S.gearCmd = false; S.gear = 0; S.throttle = S.n1 = .42; S.gammaRef = 0; S.ground = false; }
  S.auto.alt = Math.round(Math.max(900, S.pos.y) * FT / 500) * 500 / FT; S.auto.hdg = S.hdg; S.auto.spd = 115; attitude(); chaseQ.copy(S.q); syncPlane(); $('result').hidden = true; syncButtons();
}
function fly(m) { start(m || choice); flying = true; paused = false; document.body.classList.add('flying'); $('menu').hidden = true; setView(view === 'cockpit' ? 'cockpit' : 'chase'); if (view === 'chase') blend = 0; Sound.start(); renderer.domElement.focus(); }
function openMenu() { paused = true; $('menu').hidden = false; document.body.classList.remove('flying'); $('resume').hidden = !flying || S.crashed; }
function resume() { paused = false; $('menu').hidden = true; document.body.classList.add('flying'); }
Object.assign(Events, { toast: (...a) => toast(...a), crash: w => crash(w), liftoff: () => liftoff(), touchdown: s => touchdown(s) });
function toast(t, s = 3.5) { $('toast').textContent = t; $('toast').classList.add('on'); toastT = s; }
function crash(why) { if (S.crashed) return; S.crashed = true; S.auto.on = false; Sound.thump(1); const sea = World.height(S.pos.x, S.pos.z) < 0; puff(24, S.pos); if (view === 'cockpit' || view === 'wing') setView('orbit'); { const tk = ++crashId; setTimeout(() => S.crashed && tk === crashId && showResult('Flight over', why, sea ? 'Watch your altitude over open water, and keep some speed in hand.' : 'Watch the approach slope lights: two white and two red means the right height.'), 900); } }
function liftoff() { S.climbHelp = true; S.autoSpoil = false; toast('Airborne'); }
function touchdown(sink) {
  S.autoSpoil = true; Sound.thump(clamp(sink / 5, .25, 1)); Sound.screech(); const p = S.pos.clone(); p.y += GEAR_Y; puff(12, p); const a = World.onRunway(S.pos.x, S.pos.z); const fpm = Math.round(sink * FT * 60);
  if (!score) score = { fpm, flaps: S.flapStep * 10, off: Math.abs(S.pos.x - (a || AIRPORTS[0]).x), kt: Math.round(S.speed * KT), runway: !!a }; toast((sink < 1.2 ? 'Smooth touchdown, ' : sink < 3 ? 'Touchdown, ' : 'Firm touchdown, ') + fpm + ' feet per minute');
}
// Every completed landing goes in a small logbook kept in this browser, so approaches can be compared.
let logbook = []; try { logbook = JSON.parse(localStorage.getItem('flightlab-log')) || []; } catch (e) { }
const profile = []; let profT = 0;
function drawReview() {
  const show = !!(score && score.done && profile.length > 4); $('review').hidden = !show; if (!show) return;
  const c = $('approachC'), g = c.getContext('2d'), W = c.width, H = c.height, far = Math.min(7600, profile[0][0]), top = Math.max(120, ...profile.map(p => p[1])) * 1.08, x = d => lerp(W - 16, 16, clamp(d / far, 0, 1)), y = h => lerp(H - 34, 12, h / top);
  g.clearRect(0, 0, W, H); g.strokeStyle = 'rgba(255,255,255,.3)'; g.lineWidth = 2; g.beginPath(); g.moveTo(16, y(0)); g.lineTo(W - 16, y(0)); g.stroke(); g.setLineDash([10, 9]); g.strokeStyle = '#e07bff'; g.lineWidth = 3; g.beginPath(); g.moveTo(x(far), y(far * Math.tan(3 * RAD))); g.lineTo(x(0), y(0)); g.stroke(); g.setLineDash([]);
  g.strokeStyle = '#4da6ff'; g.lineWidth = 5; g.lineJoin = 'round'; g.beginPath(); profile.forEach((p, i) => g[i ? 'lineTo' : 'moveTo'](x(p[0]), y(p[1]))); g.stroke(); g.font = '500 21px ' + FONT; g.fillStyle = 'rgba(255,255,255,.75)'; g.textAlign = 'left'; g.fillText((far / 1852).toFixed(1) + ' nautical miles out', 16, H - 9); g.textAlign = 'right'; g.fillText('Runway', W - 16, H - 9); g.fillStyle = '#4da6ff'; g.fillText('Your path', W - 16, 28); g.fillStyle = '#e07bff'; g.fillText('Ideal path', W - 126, 28);
  const T = $('logT'); T.textContent = ''; const row = (cells, tag) => { const r = document.createElement('tr'); for (const v of cells) { const d = document.createElement(tag); d.textContent = v; r.append(d); } T.append(r); }; row(['Flaps', 'Speed', 'Descent', 'Score'], 'th'); logbook.slice(-5).reverse().forEach(l => row([l.flaps + '°', l.kt + ' knots', l.fpm + ' feet a minute', l.pts], 'td'));
}
// Replay: the last 45 seconds, filmed from the ground.
const tape = []; let tapeT = 0, replay = null; const REC = ['flap', 'gear', 'spoiler', 'n1', 'aileron', 'elevator', 'rudder', 'speed', 'wheel', 'throttle', 'alpha', 'CL', 'lift', 'drag', 'thrust', 'load'];
function record(dt) { tapeT += dt; if (tapeT < .1) return; tapeT = 0; tape.push({ p: S.pos.clone(), q: S.q.clone(), v: S.vel.clone(), g: S.ground, n: REC.map(k => S[k]) }); if (tape.length > 450) tape.shift(); }
function startReplay() { if (tape.length < 10) return; replay = { t: 0, end: { p: S.pos.clone(), q: S.q.clone(), v: S.vel.clone(), g: S.ground, n: REC.map(k => S[k]) } }; $('result').hidden = true; document.body.classList.add('replay'); stepReplay(0); syncPlane(); setView('flyby'); blend = 1; }
function endReplay() { if (!replay) return; showFrame(replay.end, replay.end, 0); replay = null; document.body.classList.remove('replay'); setView('orbit'); }
function showFrame(a, b, k) { S.pos.lerpVectors(a.p, b.p, k); S.q.copy(a.q).slerp(b.q, k); S.vel.copy(a.v); S.ground = a.g; REC.forEach((n, i) => S[n] = lerp(a.n[i], b.n[i], k)); }
function stepReplay(dt) { replay.t += dt; const f = replay.t / .1, i = Math.floor(f); if (i >= tape.length - 1) { endReplay(); $('result').hidden = false; return; } showFrame(tape[i], tape[i + 1], f - i); }
function showResult(h, p, tip) { $('replayB').hidden = tape.length < 10; drawReview(); $('resH').textContent = h; $('resP').textContent = p; $('resTip').textContent = tip; $('result').hidden = false; }
function missionTick() {
  if (score && S.ground && S.vel.length() < 1.2 && $('result').hidden && !score.done) { score.done = true; const pts = clamp(Math.round(100 - Math.max(0, score.fpm - 120) * .09 - score.off * 2 - Math.abs(score.kt - 138) * .5 - (score.runway ? 0 : 40)), 0, 100); logbook.push({ flaps: score.flaps, kt: score.kt, fpm: score.fpm, pts }); if (logbook.length > 30) logbook.shift(); try { localStorage.setItem('flightlab-log', JSON.stringify(logbook)); } catch (e) { } showResult(!score.runway ? 'Landed off the runway' : pts > 84 ? 'Beautiful landing' : pts > 60 ? 'Good landing' : 'Landed safely', `Score ${pts} of 100`, `You touched down at ${score.fpm} feet per minute, ${score.kt} knots, ${Math.round(score.off * FT)} feet from the centre line.`); }
  // coaching line
  const kt = S.speed * KT, ft = S.agl * FT, K = touch ? { thr: 'Slide the throttle to the top', up: 'pull the stick down', gear: 'Tap Gear', flapU: 'Tap Flaps up', flapD: 'tap Flaps down', brake: 'Hold Brakes' } : { thr: 'Hold W for full throttle', up: 'hold ' + (invert ? '↓' : '↑'), gear: 'Press G', flapU: 'Press V', flapD: 'press F', brake: 'Hold B' }; let t = '';
  if (S.crashed) t = ''; else if (S.stalled) t = touch ? 'Stall. Push the stick up to lower the nose, then add throttle' : `Stall. Press ${invert ? '↑' : '↓'} to lower the nose, then add throttle`;
  else if (mission === 'course' && !S.ground) {
    if (!Course.done) { const g = Course.gates[Course.next], e = wrap(Math.atan2(g.p.x - S.pos.x, S.pos.z - g.p.z) - S.hdg) / RAD, up = g.p.y - S.pos.y; t = `Gate ${Course.next + 1} of ${gates.length}: ${Math.abs(e) < 4 ? 'straight ahead' : `turn ${e > 0 ? 'right' : 'left'} ${Math.round(Math.abs(e))}°`}${up > 60 ? ', climb' : up < -60 ? ', descend' : ''}  ·  ${Course.score().toFixed(1)} seconds`; } }
  else if (S.ground && !score) t = S.throttle < .85 && kt < 100 ? K.thr : kt < 132 ? `Keep it straight. Lift the nose at 135 knots (now ${Math.round(kt)})` : `Now ${K.up} to lift the nose`;
  else if (S.ground) t = S.vel.length() > 2 ? K.brake + ' to stop' + (S.throttle > .1 ? ', and close the throttle' : '') : '';
  else { const a = approach(), down = a && (mission === 'landing' || S.flapStep > 1) && a.d < 9500 && S.vel.y < 1;
    if (down) { const fix = []; if (a.vert > .45) fix.push('too high, lower the nose'); if (a.vert < -.45) fix.push('too low, raise the nose'); if (a.lat > .45) fix.push('drift left'); if (a.lat < -.45) fix.push('drift right'); if (kt > 158) fix.push('reduce throttle'); if (kt < 126) fix.push('add throttle'); if (S.gear < .9 && !S.gearCmd) fix.unshift(K.gear.toLowerCase() + ' for landing gear'); t = ft < 60 ? `Close the throttle and gently ${K.up}` : fix.length ? fix.slice(0, 2).join(', ') : `On the approach path, ${(a.d / 1852).toFixed(1)} nautical miles to go`; t = t[0].toUpperCase() + t.slice(1); }
    else if (S.gear > .9 && S.gearCmd && ft > 120 && S.vel.y > 1) t = K.gear + ' to raise the landing gear'; else if (S.flapStep && kt > 175 && S.vel.y > -2) t = K.flapU + ' to raise the flaps, one step at a time'; else if (kt > 330) t = 'Too fast. Reduce throttle'; else if (S.agl < 150 && S.vel.y < -8) t = 'Pull up'; }
  if (t !== step) { step = t; $('coach').textContent = t; $('coach').classList.toggle('on', !!t); }
}

// ================================================================ input
const keys = new Set(); let invert = false; try { invert = localStorage.getItem('flightlab-invert') === '1'; } catch (e) { }
const stickT = { x: 0, y: 0 }; let brakeT = false;
function readInput() {
  const k = c => keys.has(c) ? 1 : 0, py = (k('ArrowUp') - k('ArrowDown')) * (invert ? -1 : 1); input.x = clamp(k('ArrowRight') - k('ArrowLeft') + stickT.x, -1, 1); input.y = clamp(py + stickT.y, -1, 1); input.r = k('KeyD') - k('KeyA'); input.thr = k('KeyW') - k('KeyS'); input.brake = !!k('KeyB') || brakeT;
  const pad = navigator.getGamepads && [...navigator.getGamepads()].find(p => p && p.connected); if (pad) { const dz = v => Math.abs(v) < .12 ? 0 : v; input.x = clamp(input.x + dz(pad.axes[0] || 0), -1, 1); input.y = clamp(input.y + dz(pad.axes[1] || 0), -1, 1); input.r = clamp(input.r + dz(pad.axes[2] || 0), -1, 1); if (pad.buttons[7]) input.thr += pad.buttons[7].value; if (pad.buttons[6]) input.thr -= pad.buttons[6].value; if (pad.buttons[1] && pad.buttons[1].pressed) input.brake = true; }
}
const ACT = {
  gear() { if (S.ground) return toast('The gear stays down on the ground'); S.gearCmd = !S.gearCmd; toast('Landing gear ' + (S.gearCmd ? 'down' : 'up')); Sound.clunk(); },
  flapDown() { if (S.flapStep < 4) { S.flapStep++; toast('Flaps ' + S.flapStep * 10 + '°'); } }, flapUp() { if (S.flapStep > 0) { S.flapStep--; toast(S.flapStep ? 'Flaps ' + S.flapStep * 10 + '°' : 'Flaps up'); } },
  spoiler() { S.spoilerCmd = !S.spoilerCmd; toast('Speed brakes ' + (S.spoilerCmd ? 'out' : 'in')); },
  auto() { if (S.ground) return toast('Autopilot works once you are airborne'); S.auto.on = !S.auto.on; if (S.auto.on) { S.auto.hdg = Math.round(S.hdg / RAD) * RAD; S.auto.alt = Math.round(Math.max(S.pos.y, 450) * FT / 100) * 100 / FT; S.auto.spd = Math.max(S.speed, 85 - S.flap * 12); } $('autoP').hidden = !S.auto.on; toast('Autopilot ' + (S.auto.on ? 'on: holding heading, altitude and speed' : 'off')); },
  view() { const i = VIEWS.findIndex(v => v[0] === view); setView(VIEWS[(i + 1) % VIEWS.length][0]); toast(VIEWS[(i + 1) % VIEWS.length][1] + ' view', 1.6); },
  lab() { const on = !(lab.forces || lab.air); lab.forces = lab.air = on; $('labP').hidden = !on; },
  hud() { document.body.classList.toggle('clean'); if (document.body.classList.contains('clean')) { toast(touch ? '' : 'Press H to bring the display back', 2); } },
  sound() { Sound.mute(!Sound.muted); toast('Sound ' + (Sound.muted ? 'off' : 'on')); }, restart() { fly(choice); }, menu() { $('menu').hidden ? openMenu() : flying && !S.crashed && resume(); },
  full() { document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen?.().catch(() => toast('Full screen is not available here')); }
};
const KEYMAP = { KeyG: 'gear', KeyF: 'flapDown', KeyV: 'flapUp', Space: 'spoiler', KeyZ: 'auto', KeyC: 'view', KeyL: 'lab', KeyH: 'hud', KeyM: 'sound', KeyR: 'restart', Escape: 'menu', KeyP: 'menu' };
addEventListener('keydown', e => { if (e.ctrlKey || e.metaKey || e.altKey) return; if (replay) { if (e.code === 'Escape') $('replayEnd').click(); return; } if (paused || !flying) { if (e.code === 'Escape' && flying) ACT.menu(); return; } if (/^Arrow|^Space$/.test(e.code)) e.preventDefault(); if (e.repeat) return; keys.add(e.code); if (KEYMAP[e.code]) { ACT[KEYMAP[e.code]](); syncButtons(); } const n = +e.key; if (n >= 1 && n <= VIEWS.length) setView(VIEWS[n - 1][0]); });
addEventListener('keyup', e => keys.delete(e.code)); addEventListener('blur', () => keys.clear());
document.querySelectorAll('[data-act]').forEach(b => b.addEventListener('click', () => { ACT[b.dataset.act](); syncButtons(); if (b.dataset.act !== 'menu') b.blur(); }));
document.querySelectorAll('[data-mission]').forEach(b => b.addEventListener('click', () => { choice = b.dataset.mission; if (choice === 'storm') setAtmosphere(look.time, 'storm'); else if (look.weather === 'storm') setAtmosphere(look.time, 'clear'); if (!flying || S.crashed) start(choice); syncButtons(); }));
document.querySelectorAll('[data-time]').forEach(b => b.addEventListener('click', () => setAtmosphere(b.dataset.time, look.weather))); document.querySelectorAll('[data-weather]').forEach(b => b.addEventListener('click', () => setAtmosphere(look.time, b.dataset.weather)));
$('go').addEventListener('click', () => fly(choice)); $('resume').addEventListener('click', resume); $('again').addEventListener('click', () => fly(choice)); $('replayB').addEventListener('click', () => { startReplay(); }); $('replayEnd').addEventListener('click', () => { endReplay(); $('result').hidden = false; }); $('resMenu').addEventListener('click', () => { $('result').hidden = true; openMenu(); });
$('invert').checked = invert; $('invert').addEventListener('change', e => { invert = e.target.checked; try { localStorage.setItem('flightlab-invert', invert ? '1' : '0'); } catch (x) { } });
$('tForces').addEventListener('change', e => lab.forces = e.target.checked); $('tAir').addEventListener('change', e => lab.air = e.target.checked);
document.querySelectorAll('[data-ap]').forEach(b => b.addEventListener('click', () => { const [k, d] = b.dataset.ap.split(','), A = S.auto; if (k === 'hdg') A.hdg = wrap(A.hdg + d * RAD); if (k === 'alt') A.alt = clamp(A.alt + d / FT, 1000 / FT, 12000 / FT); if (k === 'spd') A.spd = clamp(A.spd + d / KT, 125 / KT, 300 / KT); syncButtons(); }));
function syncButtons() { document.querySelectorAll('[data-mission]').forEach(b => b.setAttribute('aria-pressed', b.dataset.mission === choice)); const A = S.auto; $('autoP').hidden = !A.on; $('apH').textContent = String(Math.round((A.hdg / RAD + 360) % 360)).padStart(3, '0') + '°'; $('apA').textContent = (Math.round(A.alt * FT / 100) * 100).toLocaleString('en') + ' feet'; $('apS').textContent = Math.round(A.spd * KT) + ' knots'; $('tForces').checked = lab.forces; $('tAir').checked = lab.air; }
{ // look around by dragging, zoom with the wheel, thumb stick and throttle on touch screens
  const el = renderer.domElement; el.tabIndex = -1; const drag = new Map(); let pinch = 0;
  el.addEventListener('pointerdown', e => { el.setPointerCapture(e.pointerId); drag.set(e.pointerId, [e.clientX, e.clientY]); });
  el.addEventListener('pointermove', e => { const d = drag.get(e.pointerId); if (!d) return; const dx = e.clientX - d[0], dy = e.clientY - d[1]; drag.set(e.pointerId, [e.clientX, e.clientY]); if (drag.size === 2) { const [a, b] = [...drag.values()], l = Math.hypot(a[0] - b[0], a[1] - b[1]); if (pinch) zoom = clamp(zoom * l / pinch, .4, 2.6); pinch = l; return; } const k = view === 'cockpit' || view === 'wing' ? .0028 : -.005; lookX += dx * k; lookY += dy * (k > 0 ? k : k * .8) * (k > 0 ? 1 : 1); lookY = clamp(lookY, -1.3, 1.2); lastDrag = performance.now() / 1000; });
  const end = e => { drag.delete(e.pointerId); pinch = 0; }; el.addEventListener('pointerup', end); el.addEventListener('pointercancel', end); el.addEventListener('wheel', e => { e.preventDefault(); zoom = clamp(zoom * Math.exp(-e.deltaY * .001), .4, 2.6); }, { passive: false });
  const pad = $('stick'), nub = $('nub'); const mv = e => { const r = pad.getBoundingClientRect(), R = r.width / 2; let x = (e.clientX - r.left - R) / R, y = (e.clientY - r.top - R) / R; const l = Math.hypot(x, y); if (l > 1) { x /= l; y /= l; } stickT.x = Math.abs(x) < .1 ? 0 : x; stickT.y = Math.abs(y) < .1 ? 0 : y; nub.style.transform = `translate(${x * R * .6}px,${y * R * .6}px)`; };
  pad.addEventListener('pointerdown', e => { pad.setPointerCapture(e.pointerId); mv(e); }); pad.addEventListener('pointermove', e => { if (pad.hasPointerCapture(e.pointerId)) mv(e); }); const rel = () => { stickT.x = stickT.y = 0; nub.style.transform = ''; }; pad.addEventListener('pointerup', rel); pad.addEventListener('pointercancel', rel);
  const th = $('thr'); const tm = e => { const r = th.getBoundingClientRect(); S.throttle = clamp(1 - (e.clientY - r.top) / r.height, 0, 1); if (S.throttle < .04) S.throttle = 0; if (S.throttle > .96) S.throttle = 1; }; th.addEventListener('pointerdown', e => { th.setPointerCapture(e.pointerId); tm(e); }); th.addEventListener('pointermove', e => { if (th.hasPointerCapture(e.pointerId)) tm(e); });
  const br = $('brakeB'); br.addEventListener('pointerdown', () => brakeT = true); for (const n of ['pointerup', 'pointerleave', 'pointercancel']) br.addEventListener(n, () => brakeT = false);
}

// ================================================================ sound, all synthesised
const Sound = { muted: false, c: null,
  start() { if (this.c) { this.c.resume(); return; } try { const c = this.c = new (window.AudioContext || window.webkitAudioContext)(), out = this.out = c.createGain(); out.gain.value = .5; out.connect(c.destination); const nb = this.nb = c.createBuffer(1, c.sampleRate * 3, c.sampleRate), d = nb.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    const loop = (type, f, q) => { const s = c.createBufferSource(); s.buffer = nb; s.loop = true; const b = c.createBiquadFilter(); b.type = type; b.frequency.value = f; b.Q.value = q; const g = c.createGain(); g.gain.value = 0; s.connect(b).connect(g).connect(out); s.start(); return { b, g }; }; this.roar = loop('lowpass', 260, .6); this.hiss = loop('bandpass', 1600, .5); this.air = loop('bandpass', 700, .4); this.roll = loop('lowpass', 90, 1);
    const osc = (t) => { const o = c.createOscillator(), g = c.createGain(); o.type = t; g.gain.value = 0; o.connect(g).connect(out); o.start(); return { o, g }; }; this.whine = osc('sine'); this.buzz = osc('triangle'); this.warn = osc('square'); this.warn.o.frequency.value = 430; } catch (e) { this.c = null; } },
  update(on) { const c = this.c; if (!c) return; const t = c.currentTime, s = (p, v) => p.setTargetAtTime(v, t, .08), n = S.n1, inside = view === 'cockpit' ? .5 : view === 'wing' ? .7 : 1, k = on ? 1 : 0; s(this.out.gain, this.muted ? 0 : .5); s(this.roar.g.gain, k * (.12 + n * .75) * inside); s(this.roar.b.frequency, 130 + n * 380); s(this.hiss.g.gain, k * n * .1 * inside); s(this.whine.g.gain, k * (.012 + n * .012) * inside); s(this.whine.o.frequency, 520 + n * 1900); s(this.buzz.g.gain, k * n * .05 * inside); s(this.buzz.o.frequency, 48 + n * 62); s(this.air.g.gain, k * clamp((S.speed - 30) / 170, 0, 1) * .4); s(this.air.b.frequency, 380 + S.speed * 4); s(this.roll.g.gain, k * (S.ground ? clamp(S.speed / 70, 0, 1) * 1.1 : 0)); s(this.warn.g.gain, k * (S.stallWarn && t % .3 < .17 ? .05 : 0)); },
  burst(f, dur, vol, type = 'lowpass') { const c = this.c; if (!c || this.muted) return; const s = c.createBufferSource(), b = c.createBiquadFilter(), g = c.createGain(); s.buffer = this.nb; b.type = type; b.frequency.value = f; g.gain.setValueAtTime(vol, c.currentTime); g.gain.exponentialRampToValueAtTime(.001, c.currentTime + dur); s.connect(b).connect(g).connect(this.out); s.start(0, Math.random()); s.stop(c.currentTime + dur); },
  chime() { const c = this.c; if (!c || this.muted) return; [660, 990].forEach((f, i) => { const o = c.createOscillator(), g = c.createGain(), t = c.currentTime + i * .09; o.frequency.value = f; g.gain.setValueAtTime(.16, t); g.gain.exponentialRampToValueAtTime(.001, t + .5); o.connect(g).connect(this.out); o.start(t); o.stop(t + .5); }); },
  thump(v) { this.burst(120, .7, 2.4 * v); }, screech() { this.burst(2300, .35, .35, 'bandpass'); }, clunk() { this.burst(240, .25, .8); }, thunder() { this.burst(110, 3.2, 1.8); }, mute(m) { this.muted = m; } };

// ================================================================ preparing shaders
// Three.js r128 asks the graphics card for each shader's result as soon as it has sent it, which freezes the page until
// that shader is built. This sends them all first, waits without blocking, then fills in the answers Three.js needed.
// `send` makes Three.js build the shaders and returns the materials it used.
async function prepareShaders(send) {
  const gl = renderer.getContext(), done = gl.getExtension('KHR_parallel_shader_compile'); if (!done) { if (!pmrem) send(); return; } // older browsers build the rest as they draw
  const before = new Set(renderer.info.programs), ask = gl.getProgramParameter; let materials;
  renderer.debug.checkShaderErrors = false; gl.getProgramParameter = (p, what) => what === gl.ACTIVE_UNIFORMS ? 0 : ask.call(gl, p, what);
  try { materials = send(); } finally { delete gl.getProgramParameter; renderer.debug.checkShaderErrors = true; }
  const sent = renderer.info.programs.filter(p => !before.has(p));
  for (const p of sent) p.usedTimes++; // keep them when their materials are reset below
  const giveUp = performance.now() + 15000;
  while (performance.now() < giveUp && !sent.every(p => gl.getProgramParameter(p.program, done.COMPLETION_STATUS_KHR))) await new Promise(r => setTimeout(r, 16));
  for (const p of sent) {
    if (!gl.getProgramParameter(p.program, gl.LINK_STATUS)) console.error('Shader failed to build:', p.name, gl.getProgramInfoLog(p.program));
    const list = p.getUniforms(), full = new list.constructor(gl, p.program); list.seq = full.seq; list.map = full.map;
  }
  for (const m of materials) m.dispose(); // forget the empty answers; the next draw finds the finished shaders
}
function compileScenes() {
  const used = new Set(); renderer.compile(scene, cam); renderer.compile(deck.scene, deckCam);
  for (const s of [scene, deck.scene]) s.traverse(o => { for (const m of [o.material || []].flat()) used.add(m); });
  return used;
}

// ================================================================ frame loop
let flashT = 9, uiT = 0, slowT = 0, dpr = Math.min(devicePixelRatio || 1, 2), avg = 16, calm = 0;
function resize() { const w = innerWidth, h = innerHeight; renderer.setPixelRatio(dpr); renderer.setSize(w, h); cam.aspect = deckCam.aspect = w / h; World.vh.value = h * dpr; for (const id of ['hudF', 'hudM']) { const c = $(id), r = Math.round((c.clientWidth || 200) * Math.min(2, devicePixelRatio || 1)); c.width = c.height = Math.max(200, r); } }
addEventListener('resize', resize);
function syncPlane() { plane.position.copy(S.pos); plane.quaternion.copy(S.q); if (S.ground) plane.position.y += .0; plane.updateMatrixWorld(); }
let acc = 0; const H = 1 / 120;
function courseEvent(e) {
  if (e === 'hit') { toast('Gate ' + Course.next + ' cleared', 1.4); Sound.chime(); } else if (e === 'miss') toast('Missed gate ' + Course.next + ', ten seconds added', 2);
  else { const s = Course.score(); let best = null; try { best = +localStorage.getItem('flightlab-course') || null; if (!best || s < best) localStorage.setItem('flightlab-course', s); } catch (x) { } Sound.chime(); S.auto.on = false; ACT.auto(); toast(''); showResult('Course complete', `${s.toFixed(1)} seconds, ${gates.length - Course.missed} of ${gates.length} gates`, !best || s < best ? 'That is your best time in this browser.' : `Your best time in this browser is ${best.toFixed(1)} seconds.`); }
}
function simulate(dt) {
  readInput(); acc += dt; while (acc >= H) { acc -= H; if (!S.crashed) { physics(H); if (mission === 'course') { const e = Course.update(H); if (e) courseEvent(e); } } }
  if (!S.crashed && !(score && score.done)) record(dt);
  profT += dt; if (!S.ground && !score && profT > .5) { profT = 0; const a = approach(); if (a && a.d < 9500) profile.push([a.d, S.agl]); }
  trailT += dt; if (trailT > 1.5) { trailT = 0; trail.push([S.pos.x, S.pos.z]); if (trail.length > 1200) trail.shift(); } }
function render(dt) {
  const t = U.time.value += dt; attitude(); syncPlane(); plane.position.addScaledVector(S.vel, flying && !paused && !S.crashed && !replay ? acc : 0); Aircraft.animate(plane, S, dt, t); updateCamera(dt);
  plane.visible = view !== 'cockpit';
  sunL.position.copy(plane.position).addScaledVector(U.sunDir.value, 320); sunL.target.position.copy(plane.position); sunL.target.updateMatrixWorld();
  World.updateTerrain(cam.position); World.updateSea(cam.position); World.updateClouds(cam.position, t); World.updateTrees(cam.position); World.updateSlopeLights(cam.position); updateGates(t); if (rain.visible) updateRain(dt);
  _a.copy(S.vel); const hv = _a.length() > 5 ? _a.normalize() : _a.copy(_f); arrow('lift', _b.crossVectors(_r, hv).normalize(), S.lift); arrow('weight', V3(0, -1, 0), SPEC.mass * G); arrow('thrust', _f, S.thrust * 2.2); arrow('drag', hv.clone().negate(), S.drag * 2.2); updateAir(paused ? 0 : dt);
  for (const o of smoke) if (o.life > 0) { o.life -= dt * .7; o.s.material.opacity = Math.max(0, o.life * .5); o.s.scale.setScalar(2 + (1 - o.life) * 9); o.s.position.y += dt * 1.2; if (o.life <= 0) o.s.visible = false; }
  if (look.weather === 'storm') { flashT -= dt; if (flashT < 0) { flashT = 5 + Math.random() * 11; U.flash.value = .8; setTimeout(() => Sound.thunder(), 700 + Math.random() * 1800); } } U.flash.value *= Math.exp(-dt * 7);
  renderer.shadowMap.enabled = U.overcast.value < .9; renderer.clear(); renderer.render(scene, cam);
  if (view === 'cockpit') { deckCam.fov = cam.fov; deckCam.updateProjectionMatrix(); const q = S.q.clone().invert(); deck.sun.position.copy(U.sunDir.value).applyQuaternion(q).multiplyScalar(5); deck.animate(S); renderer.clearDepth(); renderer.render(deck.scene, deckCam); }
}
function ui(dt) {
  uiT += dt; if (toastT > 0) { toastT -= dt; if (toastT <= 0) $('toast').classList.remove('on'); } if (uiT < .05) return; uiT = 0; if (!flying) return; if (!replay) missionTick();
  if (view === 'cockpit') drawDeck(); const hf = $('hudF'), hm = $('hudM'); if (hf.clientWidth) drawFlight(hf.getContext('2d'), 0, 0, hf.width); if (hm.clientWidth) { const g = hm.getContext('2d'); g.clearRect(0, 0, hm.width, hm.width); drawMap(g, 0, 0, hm.width, hm.width, 5200, true); }
  $('thrFill').style.height = $('thrBar').style.height = S.throttle * 100 + '%'; $('stT').textContent = Math.round(S.throttle * 100) + '%'; $('stG').textContent = S.gear > .98 ? 'Down' : S.gear < .02 ? 'Up' : 'Moving'; $('stF').textContent = S.flapStep ? S.flapStep * 10 + '°' : 'Up'; $('stB').textContent = S.brake ? 'On' : S.spoiler > .1 ? 'Air' : 'Off'; $('autoP').hidden = !S.auto.on; if (!$('labP').hidden) drawLiftCurve();
}
let last = performance.now(), running = true;
function frame(now) {
  if (!running) return; requestAnimationFrame(frame); const raw = now - last; last = now; const dt = Math.min(.05, raw / 1000); if (replay) stepReplay(dt); else if (flying && !paused) simulate(dt); render(dt); ui(dt); Sound.update(flying && !paused && (!S.crashed || !!replay));
  if (raw < 200) avg = lerp(avg, raw, .04); calm += dt; if (calm > 4 && avg > 27 && dpr > .75) { dpr = Math.max(.75, dpr * .82); calm = 0; avg = 20; resize(); } // lower the resolution if the computer is struggling
}
async function boot() {
  $('menu').inert = true; resize(); await prepareShaders(() => { pmrem = new THREE.PMREMGenerator(renderer); return [pmrem._blurMaterial]; });
  setAtmosphere('day', 'clear'); start('takeoff'); setView('orbit'); blend = 1; syncButtons(); await prepareShaders(compileScenes);
  render(0); await new Promise(r => setTimeout(r, 50)); // draw once behind the loading screen, so the menu responds as soon as it shows
  $('load').remove(); $('menu').hidden = false; $('go').disabled = false; $('menu').inert = false; last = performance.now(); requestAnimationFrame(frame);
}
document.fonts?.ready.then(() => 0); boot();
