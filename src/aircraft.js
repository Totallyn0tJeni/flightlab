// Flightlab aircraft: an original twin-engine airliner built from lofted sections, plus the flight deck.
// Body axes: nose is -z, right wing is +x, up is +y. Origin is near the centre of gravity.
'use strict';

const Aircraft = {};

function canvasTexture(w, h, draw) {
  const c = document.createElement('canvas'); c.width = w; c.height = h; draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c); t.encoding = THREE.sRGBEncoding; t.anisotropy = 8; return t;
}

{
  // Fuselage stations: z, radius, vertical offset
  const ST = [[-19, .02, -.62], [-18.85, .32, -.6], [-18.5, .62, -.56], [-17.9, .95, -.48], [-17, 1.29, -.35], [-16, 1.55, -.22], [-14.8, 1.77, -.1], [-13, 1.94, -.02], [-11, 2, 0], [-4, 2, 0], [4, 2, 0], [8, 1.99, .01], [10.5, 1.84, .15], [13, 1.53, .43], [15.3, 1.13, .78], [17.3, .72, 1.1], [18.7, .38, 1.33], [19.3, .16, 1.42]];
  const station = z => {
    let i = 1; while (i < ST.length - 1 && ST[i][0] < z) i++;
    const a = ST[i - 1], b = ST[i], p = ST[Math.max(0, i - 2)], n = ST[Math.min(ST.length - 1, i + 1)], t = clamp((z - a[0]) / (b[0] - a[0]), 0, 1), L = b[0] - a[0];
    const her = k => { const ma = (b[k] - p[k]) / Math.max(.01, b[0] - p[0]) * L, mb = (n[k] - a[k]) / Math.max(.01, n[0] - a[0]) * L, t2 = t * t, t3 = t2 * t; return (2 * t3 - 3 * t2 + 1) * a[k] + (t3 - 2 * t2 + t) * ma + (-2 * t3 + 3 * t2) * b[k] + (t3 - t2) * mb; };
    return [Math.max(.01, her(1)), her(2)];
  };
  const LEN = 38.3;
  const livery = canvasTexture(4096, 1024, (g, w, h) => { // across: nose to tail. down: top, right side, belly, left side
    const X = z => (z + 19) / LEN * w;
    g.fillStyle = '#f3f5f7'; g.fillRect(0, 0, w, h);
    const side = (fn) => { g.save(); fn(1); g.restore(); g.save(); g.translate(0, h); g.scale(1, -1); fn(-1); g.restore(); };
    side(s => { // y = 0 is the top of the fuselage, y = h/2 the belly
      const H = h / 2;
      g.fillStyle = '#c3cad1'; g.fillRect(0, H * .74, w, H * .27);
      // tail sweep
      g.fillStyle = '#0d3b8c'; g.beginPath(); g.moveTo(X(7.5), H); g.bezierCurveTo(X(10), H * .8, X(11), H * .4, X(13.6), 0); g.lineTo(w, 0); g.lineTo(w, H); g.fill();
      g.fillStyle = '#3f9bff'; g.beginPath(); g.moveTo(X(6.4), H); g.bezierCurveTo(X(9), H * .8, X(10), H * .4, X(12.4), 0); g.lineTo(X(13.2), 0); g.bezierCurveTo(X(10.8), H * .4, X(9.7), H * .8, X(7.2), H); g.fill();
      // cabin windows and doors
      for (let z = -12.4; z < 10.6; z += .52) { if (Math.abs(z + .4) < .3) continue; g.fillStyle = '#8f9aa5'; rr(g, X(z) - 13, H * .405, 26, 44, 12); g.fill(); g.fillStyle = '#121a22'; rr(g, X(z) - 10, H * .412, 20, 37, 10); g.fill(); }
      g.strokeStyle = '#8b949d'; g.lineWidth = 3;
      for (const z of [-13.6, 11.4]) { rr(g, X(z) - 46, H * .36, 92, 170, 14); g.stroke(); }
      rr(g, X(-.4) - 30, H * .37, 60, 100, 12); g.stroke();
      g.lineWidth = 1.5; g.strokeStyle = 'rgba(90,100,112,.35)'; for (const z of [-15.4, -11, -6, 0, 5, 9.6]) { g.beginPath(); g.moveTo(X(z), 0); g.lineTo(X(z), H); g.stroke(); }
      // name
      g.fillStyle = '#0d3b8c'; g.font = '700 98px "Archivo", Arial, sans-serif'; g.textBaseline = 'middle'; g.save(); g.translate(X(-7.4), H * .285); g.scale(s > 0 ? -1.15 : 1.15, 1); g.textAlign = 'center'; g.fillText('Flightlab', 0, 0); g.restore();
      // flight deck windows
      g.fillStyle = '#0b1118';
      const quad = p => { g.beginPath(); p.forEach(([z, v], i) => g[i ? 'lineTo' : 'moveTo'](X(z), v * H)); g.closePath(); g.fill(); };
      quad([[-17.42, .035], [-16.72, .03], [-16.42, .2], [-17.28, .25]]);
      quad([[-17.2, .275], [-16.35, .225], [-15.85, .275], [-15.95, .39], [-16.95, .4]]);
      quad([[-15.75, .285], [-15.2, .3], [-15.32, .385], [-15.84, .39]]);
    });
  });
  function rr(g, x, y, w, h, r) { g.beginPath(); g.moveTo(x + r, y); g.arcTo(x + w, y, x + w, y + h, r); g.arcTo(x + w, y + h, x, y + h, r); g.arcTo(x, y + h, x, y, r); g.arcTo(x, y, x + w, y, r); g.closePath(); }
  Aircraft.roundRect = rr;

  const fuselageGeo = () => {
    const A = 48, zs = []; for (let z = -19; z < -12; z += .22) zs.push(z); for (let z = -12; z < 8; z += 2) zs.push(z); for (let z = 8; z <= 19.3; z += .5) zs.push(z); zs.push(19.3);
    const p = [], uv = [], ix = [];
    zs.forEach((z, i) => { const [r, y] = station(z); for (let k = 0; k <= A; k++) { const a = k / A * Math.PI * 2; p.push(Math.sin(a) * r, y + Math.cos(a) * r * 1.03, z); uv.push((z + 19) / LEN, 1 - k / A); if (i && k < A) { const c = i * (A + 1) + k, b = c - A - 1; ix.push(b, b + 1, c, c, b + 1, c + 1); } } });
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setIndex(ix); g.computeVertexNormals();
    const n = g.attributes.normal; for (let i = 0; i < zs.length; i++) { const a = i * (A + 1), b = a + A; const x = n.getX(a) + n.getX(b), y = n.getY(a) + n.getY(b), z = n.getZ(a) + n.getZ(b), l = Math.hypot(x, y, z) || 1; n.setXYZ(a, x / l, y / l, z / l); n.setXYZ(b, x / l, y / l, z / l); }
    return g;
  };

  // Piece of a flying surface between span positions s0..s1 and chord fractions c0..c1.
  // section(s) returns leading edge point, chord, thickness and the direction of "up" across the thickness.
  const surface = (section, s0, s1, c0, c1, pivot) => {
    const S = Math.max(2, Math.ceil(Math.abs(s1 - s0) / 1.2)), C = 12, p = [], ix = [];
    const at = (s, t, side) => { const q = section(s), th = 5 * q.th * q.c * (.2969 * Math.sqrt(t) - .126 * t - .3516 * t * t + .2843 * t ** 3 - .1036 * t ** 4), cam = (q.cam || 0) * q.c * 4 * t * (1 - t); return [q.p[0] + q.up[0] * (cam + side * th), q.p[1] + q.up[1] * (cam + side * th), q.p[2] + t * q.c]; };
    const grid = side => { const o = p.length / 3; for (let i = 0; i <= S; i++) for (let j = 0; j <= C; j++) { const e = j / C, t = c0 + (c1 - c0) * (c0 === 0 ? e * e : e); p.push(...at(lerp(s0, s1, i / S), t, side)); if (i && j) { const d = o + i * (C + 1) + j, c = d - 1, b = d - C - 1, a = b - 1; side > 0 ? ix.push(a, c, b, b, c, d) : ix.push(a, b, c, b, d, c); } } };
    grid(1); grid(-1);
    const quad = (a, b, c, d) => { const o = p.length / 3; p.push(...a, ...b, ...c, ...d); ix.push(o, o + 1, o + 2, o + 2, o + 1, o + 3); };
    for (let i = 0; i < S; i++) { const u = lerp(s0, s1, i / S), v = lerp(s0, s1, (i + 1) / S); if (c0 > 0) quad(at(u, c0, 1), at(u, c0, -1), at(v, c0, 1), at(v, c0, -1)); if (c1 < 1) quad(at(u, c1, 1), at(u, c1, -1), at(v, c1, 1), at(v, c1, -1)); }
    for (const s of [s0, s1]) for (let j = 0; j < C; j++) { const t = c0 + (c1 - c0) * j / C, v = c0 + (c1 - c0) * (j + 1) / C; quad(at(s, t, 1), at(s, t, -1), at(s, v, 1), at(s, v, -1)); }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3)); g.setIndex(ix);
    let axis = null, P = null;
    if (pivot) { const a = at(s0, c0, 0), b = at(s1, c0, 0); P = new THREE.Vector3(...a); axis = new THREE.Vector3(...b).sub(P).normalize(); g.translate(-a[0], -a[1], -a[2]); }
    g.computeVertexNormals(); return { g, axis, P };
  };

  Aircraft.build = env => {
    const plane = new THREE.Group(), parts = { fans: [], flaps: [], ail: [], elev: [], rud: null, gear: [], spoil: [], strobes: [], blur: [] };
    const M = (hex, rough, metal, ex) => { const m = std(hex, rough, metal, ex); m.envMapIntensity = 1; return m; };
    const skin = M('#ffffff', .28, .05, { map: livery, side: THREE.DoubleSide }), wingM = M('#cfd5da', .38, .25, { side: THREE.DoubleSide }), blueM = M('#0d3b8c', .3, .05, { side: THREE.DoubleSide }), metal = M('#c9ced2', .22, .9), dark = M('#14171a', .7, .1, { side: THREE.DoubleSide }), tyre = M('#17181a', .95), strut = M('#a9b0b6', .4, .6), flapM = M('#bcc3c9', .45, .2, { side: THREE.DoubleSide });
    const add = (g, m, parent) => { const o = new THREE.Mesh(g, m); o.castShadow = o.receiveShadow = true; (parent || plane).add(o); return o; };
    add(fuselageGeo(), skin);
    // wing to body fairing
    const fair = new THREE.SphereGeometry(1, 24, 16); fair.scale(2.25, 1.0, 6.2); add(fair, M('#c3cad1', .35, .05)).position.set(0, -1.35, .4);

    const hinge = (r, mat, list, extra) => { const o = add(r.g, mat); o.position.copy(r.P); list.push(Object.assign({ o, axis: r.axis }, extra)); return o; };
    for (const s of [-1, 1]) {
      const span = 17.2;
      const wing = x => { const k = x / span, kink = clamp((x - 5.8) / (span - 5.8), 0, 1), inner = clamp(x / 5.8, 0, 1); return { p: [s * x, -1.25 + x * .092 + k * k * .55, -4.4 + x * .5], c: x < 5.8 ? lerp(7.9, 5.05, inner) : lerp(5.05, 1.65, kink), th: lerp(.135, .1, k), cam: .018, up: [0, 1, 0] }; };
      add(surface(wing, 1, span, 0, .72).g, wingM);
      add(surface(wing, 1, 2.2, .72, 1).g, wingM); add(surface(wing, 11.2, 11.5, .72, 1).g, wingM); add(surface(wing, 15.9, span, .72, 1).g, wingM);
      hinge(surface(wing, 2.25, 6.3, .72, 1, 1), flapM, parts.flaps, { s }); hinge(surface(wing, 6.4, 11.15, .72, 1, 1), flapM, parts.flaps, { s });
      hinge(surface(wing, 11.55, 15.85, .72, 1, 1), flapM, parts.ail, { s });
      // spoilers sit on the upper skin
      const sp = new THREE.BoxGeometry(5.6, .06, .95); sp.translate(0, 0, .47); const so = add(sp, flapM), q = wing(7.6); so.position.set(s * 7.6, q.p[1] + .24, q.p[2] + q.c * .53); so.rotation.order = 'YXZ'; so.userData.y = -s * .3; so.rotation.set(0, so.userData.y, s * .1); parts.spoil.push(so);
      for (const x of [4.2, 8, 10.6]) { const w = wing(x), f = new THREE.SphereGeometry(1, 12, 8); f.scale(.16, .22, 1.5); add(f, wingM).position.set(s * x, w.p[1] - .3, w.p[2] + w.c * .86); }
      // winglet
      const tip = wing(span), wl = y => ({ p: [tip.p[0] + s * (.1 + y * .3 + .12 * Math.sin(y)), tip.p[1] + y, tip.p[2] + .1 + y * .62], c: lerp(1.55, .6, y / 2.3), th: .08, up: [s, 0, 0] });
      add(surface(wl, 0, 2.3, 0, 1).g, blueM);
      // tailplane
      const tail = x => ({ p: [s * x, 1.05 + x * .1, 13.1 + x * .62], c: lerp(3.9, 1.35, x / 6.4), th: .09, up: [0, 1, 0] });
      add(surface(tail, .3, 6.4, 0, .7).g, wingM); hinge(surface(tail, .9, 6.35, .7, 1, 1), flapM, parts.elev, { s });
      // engine
      const e = new THREE.Group(); e.position.set(s * 5.8, -2.12, -4.5); plane.add(e);
      const lathe = (pts, mat) => { const g = new THREE.LatheGeometry(pts.map(q => new THREE.Vector2(q[1], q[0])), 40); g.rotateX(Math.PI / 2); return add(g, mat, e); };
      lathe([[-2.25, .87], [-2.38, .94], [-2.4, 1.0], [-2.3, 1.08], [-2.05, 1.13]], M('#dfe4e8', .12, 1, { side: THREE.DoubleSide }));
      lathe([[-2.05, 1.13], [-1.2, 1.2], [0, 1.18], [1.0, 1.04], [1.55, .9]], M('#0d3b8c', .3, .1, { side: THREE.DoubleSide }));
      lathe([[-2.25, .87], [-1.6, .9], [-1.4, .92]], dark); lathe([[1.55, .9], [1.0, .86], [.6, .8]], dark);
      lathe([[.6, .74], [1.6, .6], [2.35, .42]], M('#7d7770', .35, .9, { side: THREE.DoubleSide })); lathe([[1.9, .36], [2.5, .2], [2.95, .02]], M('#5d5853', .4, .9));
      const back = add(new THREE.CircleGeometry(.92, 32), dark, e); back.position.z = -1.2; back.rotation.y = Math.PI;
      const fan = new THREE.Group(); fan.position.z = -1.55; e.add(fan);
      for (let i = 0; i < 22; i++) { const b = new THREE.PlaneGeometry(.17, .66); b.rotateY(.75); b.translate(0, .55, 0); b.rotateZ(i / 22 * Math.PI * 2); const o = add(b, M('#5b636a', .3, .8, { side: THREE.DoubleSide }), fan); o.castShadow = false; }
      const spin = new THREE.ConeGeometry(.27, .5, 20); spin.rotateX(-Math.PI / 2); add(spin, M('#22272b', .4, .3), fan).position.z = -.2;
      const sw = new THREE.TorusGeometry(.12, .025, 6, 14, 3.6); const swirl = add(sw, M('#e8ebee', .6), fan); swirl.position.z = -.3; parts.fans.push(fan);
      const py = new THREE.BoxGeometry(.34, .95, 3.6); py.translate(0, 0, 0); const pyl = add(py, wingM); pyl.position.set(s * 5.8, -1.02, -2.9); pyl.rotation.x = -.09;
      // main gear
      const gm = new THREE.Group(); gm.position.set(s * 2.9, -1.35, 1.55); plane.add(gm);
      const cyl = (r, l) => new THREE.CylinderGeometry(r, r, l, 14);
      add(cyl(.17, 2.1), strut, gm).position.y = -1.05; const br = add(cyl(.08, 1.7), strut, gm); br.position.set(-s * .6, -.75, 0); br.rotation.z = -s * .75;
      const wheels = (g, y, r, w, d) => { const out = []; for (const q of [-1, 1]) { const t = cyl(r, w); t.rotateZ(Math.PI / 2); const o = add(t, tyre, g); o.position.set(q * d, y, 0); const hb = cyl(r * .5, w + .03); hb.rotateZ(Math.PI / 2); add(hb, strut, o); out.push(o); } return out; };
      const mw = wheels(gm, -2.12, .58, .4, .43); const door = add(new THREE.BoxGeometry(.06, 1.35, 1.1), wingM, gm); door.position.set(s * .42, -.6, 0);
      parts.gear.push({ g: gm, side: s, wheels: mw });
    }
    // fin and rudder
    const fin = y => ({ p: [0, 1.5 + y, 10.4 + y * .78], c: lerp(5.9, 2.15, y / 6.6), th: .1, up: [1, 0, 0] });
    add(surface(fin, 0, 6.6, 0, .7).g, blueM); const rl = []; hinge(surface(fin, .5, 6.5, .7, 1, 1), M('#3f9bff', .35, .05, { side: THREE.DoubleSide }), rl); parts.rud = rl[0];
    // nose gear
    const ng = new THREE.Group(); ng.position.set(0, -1.75, -13.4); plane.add(ng);
    add(new THREE.CylinderGeometry(.12, .12, 1.9, 12), strut, ng).position.y = -.95;
    const nw = []; for (const q of [-1, 1]) { const t = new THREE.CylinderGeometry(.4, .4, .26, 18); t.rotateZ(Math.PI / 2); const o = add(t, tyre, ng); o.position.set(q * .27, -1.9, 0); nw.push(o); }
    for (const q of [-1, 1]) { const d = add(new THREE.BoxGeometry(.05, .6, 2), wingM, ng); d.position.set(q * .5, -.35, .3); }
    parts.gear.push({ g: ng, side: 0, wheels: nw });
    // lights
    const glowT = canvasTexture(64, 64, (g) => { const r = g.createRadialGradient(32, 32, 0, 32, 32, 32); r.addColorStop(0, '#fff'); r.addColorStop(.18, 'rgba(255,255,255,.75)'); r.addColorStop(.5, 'rgba(255,255,255,.14)'); r.addColorStop(1, 'rgba(255,255,255,0)'); g.fillStyle = r; g.fillRect(0, 0, 64, 64); });
    const light = (x, y, z, col, size) => { const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowT, color: col, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, fog: false })); s.position.set(x, y, z); s.scale.setScalar(size); plane.add(s); return s; };
    const tipX = 17.9, tipY = 2.7, tipZ = 6.7;
    light(-tipX, tipY - 1.8, tipZ - 1.5, 0xff1a10, 1.5); light(tipX, tipY - 1.8, tipZ - 1.5, 0x10ff50, 1.5); light(0, 1.45, 19.6, 0xffffff, 1.2);
    parts.strobes = [light(-tipX, tipY, tipZ, 0xffffff, 5), light(tipX, tipY, tipZ, 0xffffff, 5)]; parts.beacon = [light(0, 2.25, -1, 0xff2010, 3.2), light(0, -2.5, 0, 0xff2010, 3.2)];
    parts.landing = [light(-2.6, -1.1, -3.9, 0xfff3dc, 3.4), light(2.6, -1.1, -3.9, 0xfff3dc, 3.4)];
    plane.userData.parts = parts; return plane;
  };

  Aircraft.animate = (plane, s, dt, t) => {
    const P = plane.userData.parts, Q = (h, a) => h.o.quaternion.setFromAxisAngle(h.axis, a);
    for (const f of P.flaps) { Q(f, f.s * s.flap * .62); f.o.position.z = (f.z0 ??= f.o.position.z) + s.flap * .75; f.o.position.y = (f.y0 ??= f.o.position.y) - s.flap * .14; }
    for (const a of P.ail) Q(a, a.s * (a.s * -s.aileron * .38 + s.flap * .12));
    for (const e of P.elev) Q(e, -e.s * s.elevator * .38);
    Q(P.rud, s.rudder * .42);
    for (const o of P.spoil) o.rotation.set(s.spoiler * .85, o.userData.y, o.rotation.z);
    for (const f of P.fans) f.rotation.z += dt * (6 + s.n1 * 34);
    for (const g of P.gear) { const k = 1 - s.gear; g.g.visible = s.gear > .04; if (g.side) g.g.rotation.z = -g.side * k * 1.5; else g.g.rotation.x = -k * 1.7; for (const w of g.wheels) w.rotation.x -= s.wheel * dt; }
    P.gear[2].g.rotation.y = s.ground ? -s.rudder * .5 : 0;
    const st = (t % 1.2) < .06 || ((t + .14) % 1.2) < .05; for (const o of P.strobes) o.visible = st;
    for (const o of P.beacon) o.visible = (t % 1.1) < .12;
    for (const o of P.landing) o.visible = s.gear > .5;
  };

  // ---------------------------------------------------------------- flight deck
  // Built around the left seat pilot's eye at the origin, in its own scene so it never clips into the world.
  Aircraft.buildCockpit = (displayTex) => {
    const sc = new THREE.Scene(), g = new THREE.Group(); sc.add(g);
    const mat = (hex, r, m, ex) => new THREE.MeshStandardMaterial(Object.assign({ color: srgb(hex), roughness: r ?? .85, metalness: m || 0 }, ex));
    const shell = mat('#4d555d', .9, 0, { side: THREE.DoubleSide }), panel = mat('#4c535a', .85), black = mat('#121416', .95), knob = mat('#1d2023', .5, .2), trim = mat('#8c949b', .6);
    const box = (w, h, d, x, y, z, m, parent) => { const o = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m || panel); o.position.set(x, y, z); (parent || g).add(o); return o; };
    const CX = .52; // centre line of the aircraft, seen from the left seat
    // instrument panel, tilted slightly back
    const ip = new THREE.Group(); ip.position.set(CX, -.5, -.98); ip.rotation.x = -.2; g.add(ip);
    box(2.5, .56, .05, 0, -.06, -.03, panel, ip);
    const screens = [];
    const screen = (x, y, w, h, u0, u1) => { box(w + .03, h + .03, .02, x, y, 0, black, ip); const pg = new THREE.PlaneGeometry(w, h), uv = pg.attributes.uv; for (let i = 0; i < 4; i++) uv.setX(i, lerp(u0, u1, uv.getX(i))); const o = new THREE.Mesh(pg, new THREE.MeshBasicMaterial({ map: displayTex, toneMapped: false })); o.position.set(x, y, .0125); ip.add(o); screens.push(o); };
    screen(-CX - .19, .005, .345, .345, 0, .25); screen(-CX + .19, .005, .345, .345, .25, .5); screen(0, .005, .3, .345, .5, .75);
    screen(CX - .19, .005, .345, .345, .25, .5); screen(CX + .19, .005, .345, .345, 0, .25);
    for (const x of [-.93, -.6, -.23, .23, .6, .93]) for (let i = 0; i < 4; i++) { const k = new THREE.Mesh(new THREE.CylinderGeometry(.009, .011, .02, 12), knob); k.rotation.x = Math.PI / 2; k.position.set(x + (i - 1.5) * .045, -.225, .01); ip.add(k); }
    // glareshield with the autopilot panel in its front edge
    const gs = new THREE.Shape(); gs.moveTo(-1.32, 0); gs.quadraticCurveTo(0, .1, 1.32, 0); gs.lineTo(1.32, -.41); gs.lineTo(-1.32, -.41);
    const gg = new THREE.ExtrudeGeometry(gs, { depth: .05, bevelEnabled: true, bevelSize: .012, bevelThickness: .012, bevelSegments: 3 }); gg.rotateX(-Math.PI / 2);
    const gl = new THREE.Mesh(gg, black); gl.position.set(CX, -.235, -1.29); gl.rotation.x = .05; g.add(gl);
    box(.86, .075, .05, CX, -.222, -.875, panel); const apT = new THREE.Mesh(new THREE.PlaneGeometry(.83, .055), new THREE.MeshBasicMaterial({ map: displayTex, toneMapped: false })); { const uv = apT.geometry.attributes.uv; for (let i = 0; i < 4; i++) { uv.setX(i, lerp(.75, 1, uv.getX(i))); uv.setY(i, lerp(1 - 34 / 512, 1, uv.getY(i))); } } apT.position.set(CX, -.222, -.849); g.add(apT);
    // centre console, throttles and levers
    box(.36, .5, 1.0, CX, -1.0, -.42, panel); box(.3, .02, .5, CX, -.745, -.4, black);
    const lever = (x, z, len, w, m) => { const p = new THREE.Group(); p.position.set(CX + x, -.76, z); g.add(p); box(.014, len, .022, 0, len / 2, 0, trim, p); box(w, .034, .046, 0, len, 0, m || knob, p); return p; };
    const thr = [lever(-.035, -.52, .15, .056, mat('#d6dade', .5)), lever(.035, -.52, .15, .056, mat('#d6dade', .5))], flap = lever(.115, -.52, .11, .05, mat('#e3e7ea', .5)), spd = lever(-.115, -.52, .11, .05, knob);
    // landing gear lever on the panel
    const gearL = new THREE.Group(); gearL.position.set(CX + .24, -.715, -.93); g.add(gearL); box(.012, .012, .1, 0, 0, .05, trim, gearL); const gw = new THREE.Mesh(new THREE.CylinderGeometry(.027, .027, .02, 18), mat('#e9ecee', .5)); gw.rotation.z = Math.PI / 2; gw.position.z = .11; gearL.add(gw);
    // control columns
    const yokes = [0, CX * 2].map(x => {
      const c = new THREE.Group(); c.position.set(x, -.875, -.5); g.add(c); const col = new THREE.Mesh(new THREE.CylinderGeometry(.022, .03, .5, 14), black); col.position.y = .22; c.add(col);
      const w = new THREE.Group(); w.position.set(0, .46, .03); w.rotation.order = 'XYZ'; c.add(w);
      const pts = [[-.15, .1], [-.165, .02], [-.13, -.045], [-.05, -.05], [.05, -.05], [.13, -.045], [.165, .02], [.15, .1]].map(q => new THREE.Vector3(q[0], q[1], 0));
      w.add(new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 40, .0135, 10), black)); box(.1, .06, .03, 0, -.048, 0, black, w); return { c, w };
    });
    // window frames: thin posts so the view stays open
    const post = (a, b, r, m) => { const A = new THREE.Vector3(...a), B = new THREE.Vector3(...b), d = B.clone().sub(A), o = new THREE.Mesh(new THREE.BoxGeometry(r, d.length(), r * 1.5), m || shell); o.position.copy(A).addScaledVector(d, .5); o.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.normalize()); g.add(o); };
    const L = CX - 1.42, R = CX + 1.42, y0 = -.27, y1 = .47;
    post([CX, y0, -1.5], [CX, y1, -1.02], .046); post([CX - 1.1, y0, -1.18], [CX - .98, y1, -.8], .055); post([CX + 1.1, y0, -1.18], [CX + .98, y1, -.8], .075);
    post([L, y0, -.35], [CX - 1.18, y1, -.25], .07); post([R, y0, -.35], [CX + 1.18, y1, -.25], .07);
    const poly = (pts, m) => { const q = new THREE.BufferGeometry(), v = []; for (let i = 1; i < pts.length - 1; i++) v.push(...pts[0], ...pts[i], ...pts[i + 1]); q.setAttribute('position', new THREE.Float32BufferAttribute(v, 3)); q.computeVertexNormals(); g.add(new THREE.Mesh(q, m || shell)); };
    // header, overhead panel, side walls and sills
    poly([[CX, y1 - .02, -1.03], [CX - 1, y1 - .02, -.8], [CX - 1.2, y1, .8], [CX, y1 + .3, .8]]); poly([[CX, y1 - .02, -1.03], [CX + 1, y1 - .02, -.8], [CX + 1.2, y1, .8], [CX, y1 + .3, .8]]);
    const oh = box(.62, .04, .9, CX, y1 + .015, -.3, panel); oh.rotation.x = .2; for (let i = 0; i < 6; i++) for (let j = 0; j < 7; j++) box(.03, .02, .03, CX - .24 + i * .096, y1 - .03 + j * .024 - .06, -.66 + j * .115, (i + j) % 4 ? knob : trim);
    for (const s of [-1, 1]) { const X = CX + s * 1.42, Xf = CX + s * 1.12; poly([[Xf, y0, -1.2], [X, y0, -.3], [X, y0, 1], [X, -1.5, 1], [X, -1.5, -.3], [Xf, -1.5, -1.2]]); poly([[X, y0, -.02], [CX + s * 1.19, y1, -.02], [CX + s * 1.19, y1, 1], [X, y0, 1]]); box(.13, .04, 1.2, X - s * .05, y0 - .005, .1, black); }
    poly([[L, -1.45, -1.2], [L, -1.45, 1], [R, -1.45, 1], [R, -1.45, -1.2]], black); poly([[L, -1.5, 1], [L, 1, 1], [R, 1, 1], [R, -1.5, 1]]);
    // right seat
    box(.46, .1, .46, CX * 2, -.92, .1, mat('#23364f', .95)); const bk = box(.46, .8, .1, CX * 2, -.5, .36, mat('#23364f', .95)); bk.rotation.x = .12;
    const amb = new THREE.HemisphereLight(0xffffff, 0x555a60, .6), sun = new THREE.DirectionalLight(0xffffff, 1), flood = new THREE.PointLight(0xffe2b8, .25, 3); flood.position.set(CX, .35, -.4); sc.add(amb, sun, sun.target, flood);
    return { scene: sc, amb, sun, flood, animate: s => {
      thr.forEach(o => o.rotation.x = .55 - s.throttle * 1.0); flap.rotation.x = -.5 + s.flap * 1; spd.rotation.x = -.5 + s.spoiler * 1; gearL.rotation.x = s.gearCmd ? .5 : -.5;
      for (const y of yokes) { y.c.rotation.x = s.elevator * .13; y.w.rotation.z = -s.aileron * .85; }
    } };
  };
}
