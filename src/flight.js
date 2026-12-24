// Flightlab flight model: forces, wheels, control laws and autopilot. No drawing code lives here,
// so the tests can fly the aircraft without a browser.
// Distances are metres, speeds metres per second, angles radians.
'use strict';

const V3 = (x, y, z) => new THREE.Vector3(x, y, z);
const KT = 1.94384, FT = 3.28084, G = 9.81;          // to knots, to feet, gravity
const GEAR_Y = -4.05;                                // bottom of the wheels below the aircraft's origin
const input = { x: 0, y: 0, r: 0, thr: 0, brake: false }; // what the pilot is asking for, -1 to 1
const Events = { toast() { }, crash() { }, liftoff() { }, touchdown() { } }; // the interface replaces these

const SPEC = { mass: 62000, area: 122, thrust: 244000, flapSteps: [0, .25, .5, .75, 1] };
const S = {
  pos: V3(0, 20, 0), vel: V3(), q: new THREE.Quaternion(), w: V3(),       // w: roll right, pitch up, yaw right (radians per second)
  throttle: 0, n1: .2, flapStep: 0, flap: 0, gearCmd: true, gear: 1, spoilerCmd: false, spoiler: 0, brake: false,
  stick: { x: 0, y: 0, r: 0 }, aileron: 0, elevator: 0, rudder: 0, ground: true, wheel: 0,
  gammaRef: 0, sinceStick: 9, alpha: 0, beta: 0, speed: 0, theta: 0, phi: 0, hdg: 0, gamma: 0, load: 1, CL: 0, lift: 0, drag: 0, thrust: 0, stalled: false, stallWarn: false, agl: 0,
  auto: { on: false, alt: 1200, hdg: 0, spd: 110 }, crashed: false, time: 0
};
const wind = V3(), gustV = V3(); let windBase = 3, gustK = .15;
const _f = V3(), _r = V3(), _u = V3(), _a = V3(), _b = V3(), _lift = V3(), _dq = new THREE.Quaternion();
const wrap = a => { while (a > Math.PI) a -= 2 * Math.PI; while (a < -Math.PI) a += 2 * Math.PI; return a; };
const CRIT = () => (15.5 - S.flap * 2) * RAD;
const liftCurve = (a, flap) => { // lift coefficient against angle of attack, with a stall
  const crit = (15.5 - flap * 2) * RAD, base = .22 + flap * .82, peak = base + 5.1 * crit;
  if (a < crit) return Math.max(-.9, base + 5.1 * a);
  return Math.max(.55, peak - (a - crit) * 6.5);
};

function attitude() {
  _f.set(0, 0, -1).applyQuaternion(S.q); _r.set(1, 0, 0).applyQuaternion(S.q); _u.set(0, 1, 0).applyQuaternion(S.q);
  S.theta = Math.asin(clamp(_f.y, -1, 1)); S.hdg = Math.atan2(_f.x, -_f.z); S.phi = Math.atan2(-_r.y, _u.y);
}
function setAttitude(h, th, ph) { S.q.setFromEuler(new THREE.Euler(th, -h, -ph, 'YXZ')); attitude(); }

function physics(dt) {
  S.time += dt; const t = S.time, inp = input;
  // pilot inputs ease in and out so that keys feel like a stick
  const ease = (cur, tgt) => { const rate = Math.abs(tgt) > Math.abs(cur) && tgt * cur >= 0 ? 2.6 : 5.5; return cur + clamp(tgt - cur, -rate * dt, rate * dt); };
  S.stick.x = ease(S.stick.x, inp.x); S.stick.y = ease(S.stick.y, inp.y); S.stick.r = ease(S.stick.r, inp.r);
  S.throttle = clamp(S.throttle + inp.thr * .45 * dt, 0, 1); S.brake = inp.brake;
  if (S.auto.on && (Math.abs(inp.x) > .3 || Math.abs(inp.y) > .3)) { S.auto.on = false; Events.toast('Autopilot off. You have control.'); }

  attitude();
  const alt = S.pos.y, rho = 1.225 * Math.exp(-alt / 9000);
  const ap = World.airportAt(S.pos.x, S.pos.z), gy = ap ? ap.elev : Math.max(0, World.height(S.pos.x, S.pos.z));
  S.agl = S.pos.y + GEAR_Y - gy;

  // wind and turbulence
  const gk = gustK * (clamp(S.agl / 60, .25, 1)), wn = World.noise;
  gustV.set(wn(t * .45, 3.3) * 5, wn(t * .6, 9.1) * 4.5 + wn(t * 1.7, 5.7) * 1.6, wn(t * .45, 17.7) * 5).multiplyScalar(gk);
  wind.set(windBase * .28, 0, windBase * .96).multiplyScalar(clamp(.55 + S.agl / 400, .55, 1.3)).add(gustV);
  if (S.ground && S.speed < 25) wind.multiplyScalar(S.speed / 25);

  // airflow in body axes
  _a.copy(S.vel).sub(wind); const V = _a.length(); S.speed = V;
  const u = _a.dot(_f), side = _a.dot(_r), down = -_a.dot(_u);
  S.alpha = V > 4 ? Math.atan2(down, Math.max(u, .1)) : S.theta; S.beta = V > 4 ? Math.asin(clamp(side / V, -1, 1)) : 0;
  const hs = Math.hypot(S.vel.x, S.vel.z); S.gamma = Math.atan2(S.vel.y, Math.max(hs, 1));
  const qb = .5 * rho * V * V, crit = CRIT();
  S.stalled = !S.ground && S.alpha > crit; S.stallWarn = !S.ground && S.alpha > crit - 3 * RAD;

  // forces
  const near = Math.exp(-Math.max(0, S.agl) / 9);
  const CL = (liftCurve(S.alpha, S.flap) + near * .07) * (1 - S.spoiler * (S.ground ? .75 : .3));
  const CD = .021 + .043 * CL * CL * (1 - near * .3) + S.flap * .058 + S.gear * .018 + S.spoiler * .07 + (S.stalled ? (S.alpha - crit) * 1.4 + .05 : 0) + S.beta * S.beta * .8;
  S.CL = CL; S.n1 += clamp(S.throttle - S.n1, -.32 * dt, .26 * dt);
  const lift = qb * SPEC.area * CL, drag = qb * SPEC.area * CD, thrust = SPEC.thrust * (.03 + .97 * Math.pow(S.n1, 1.25)) * (1 - V / 520) * Math.pow(rho / 1.225, .7);
  S.lift = lift; S.drag = drag; S.thrust = thrust;
  const acc = _b.set(0, -G, 0).addScaledVector(_f, thrust / SPEC.mass);
  if (V > 1) { _a.divideScalar(V); _lift.crossVectors(_r, _a).normalize(); acc.addScaledVector(_lift, lift / SPEC.mass).addScaledVector(_a, -drag / SPEC.mass).addScaledVector(_r, -qb * SPEC.area * S.beta * .95 / SPEC.mass); }
  S.load = lift / (SPEC.mass * G);

  // wheels: spring and damper, tyres resist sliding sideways
  const pen = gy - GEAR_Y + .25 - S.pos.y, wasGround = S.ground; let normal = 0;
  if (pen > 0) {
    const safe = ap || World.height(S.pos.x, S.pos.z) > 0 && false;
    if (!wasGround) {
      const sink = -S.vel.y;
      if (!safe) return Events.crash(World.height(S.pos.x, S.pos.z) < 0 ? 'The aircraft came down in the sea.' : 'The aircraft hit the ground away from an airport.');
      if (S.gear < .9) return Events.crash('The landing gear was still up.');
      if (sink > 7) return Events.crash('Touchdown was too hard, at ' + Math.round(sink * FT * 60) + ' feet per minute.');
      if (Math.abs(S.phi) > 14 * RAD) return Events.crash('A wingtip struck the runway.');
      if (S.theta < -4 * RAD) return Events.crash('The nose wheel hit first.');
      Events.touchdown(sink);
    }
    normal = Math.max(0, 40 * pen - 9.5 * S.vel.y); acc.y += normal; S.ground = true;
  } else if (pen < -.12) { if (S.ground) Events.liftoff(); S.ground = false; }
  if (S.ground && !World.airportAt(S.pos.x, S.pos.z)) return Events.crash('The aircraft ran off the airfield.');
  if (!S.ground && !ap && S.pos.y - 2.2 < gy) return Events.crash(gy <= 0 ? 'The aircraft came down in the sea.' : 'The aircraft flew into terrain.');
  if (World.hitsBuilding(S.pos)) return Events.crash('The aircraft struck a building.');

  if (S.ground) {
    const grip = clamp(normal / G, 0, 1.4), fwd = S.vel.dot(_f), lat = S.vel.dot(_r);
    S.vel.addScaledVector(_r, -lat * Math.min(1, 5 * dt * grip));
    const grass = World.onRunway(S.pos.x, S.pos.z) || Math.abs(S.pos.x - (ap ? ap.x : 0) - 170) < 180 ? 0 : .05;
    const dec = G * grip * (.014 + grass + (S.brake ? .34 : 0)) + (S.brake && V > 18 ? .9 : 0);
    S.vel.addScaledVector(_f, -Math.sign(fwd) * Math.min(Math.abs(fwd), dec * dt));
    S.wheel = fwd / .58;
  } else S.wheel *= Math.exp(-dt * .5);
  S.vel.addScaledVector(acc, dt);
  if (S.ground && S.brake && S.vel.length() < .25 && S.throttle < .3) S.vel.multiplyScalar(.5);
  S.pos.addScaledVector(S.vel, dt);

  // autopilot chooses a bank angle, a climb angle and a throttle setting
  const A = S.auto, st = S.stick; let bankCmd = null;
  if (A.on) {
    const e = wrap(A.hdg - S.hdg); bankCmd = clamp(e * 1.1, -25 * RAD, 25 * RAD);
    const climb = clamp((A.alt - S.pos.y) * .07, -9, S.speed < A.spd - 14 ? 2 : 11); S.gammaRef += clamp(Math.atan2(climb, Math.max(V, 40)) - S.gammaRef, -.03 * dt, .03 * dt);
    const dv = (V - (S.vPrev ?? V)) / dt; S.dv = lerp(S.dv || 0, dv, .02); S.throttle = clamp(S.throttle + clamp((A.spd - V) * .012 - S.dv * .09, -.2, .2) * dt, .0, 1);
  } S.vPrev = V;

  // fly-by-wire style control laws: the stick commands rates, letting go holds the flight path
  const auth = clamp(qb / 1700, 0, 1), cosT = Math.max(.2, Math.cos(S.theta)); let p, q, r;
  if (S.ground) {
    const canRotate = qb > 1500;
    q = st.y > .05 && canRotate ? st.y * .062 * (S.theta < 10.5 * RAD ? 1 : 0) : clamp(-S.theta * .9, -.07, .07);
    p = -S.phi * 4; const steer = clamp(st.r + st.x, -1, 1), vg = S.vel.dot(_f);
    r = steer * clamp(vg * .06, 0, .3) * lerp(1, .16, smooth(15, 60, vg)) + S.beta * .03 * clamp(vg / 60, 0, 1);
    S.gammaRef = Math.max(0, S.gamma); S.sinceStick = 0;
  } else {
    const psi = G * Math.tan(clamp(S.phi, -1.2, 1.2)) / Math.max(V, 45);
    if (bankCmd !== null) p = clamp((bankCmd - S.phi) * 1.1, -.16, .16);
    else if (Math.abs(st.x) > .03) { p = st.x * .36; if (Math.abs(S.phi) > lerp(7, 46, clamp(S.agl / 60, 0, 1)) * RAD && p * S.phi > 0) p = 0; }
    else p = Math.abs(S.phi) < 5 * RAD ? -S.phi * .9 : Math.abs(S.phi) > 33 * RAD ? -Math.sign(S.phi) * Math.min(.2, Math.abs(S.phi) - 32 * RAD) : 0;
    if (Math.abs(st.y) > .03 && !A.on) { S.gi = 0; q = st.y * .105; if (S.theta > 27 * RAD && q > 0 || S.theta < -22 * RAD && q < 0) q = 0; S.sinceStick = 0; }
    else {
      S.sinceStick += dt; if (S.sinceStick < .7 && !A.on) S.gammaRef = S.gamma;
      if (S.climbHelp) { if (S.agl > 90 || S.throttle < .6) S.climbHelp = false; else S.gammaRef = Math.max(S.gammaRef, 4 * RAD); }
      S.gammaRef = clamp(S.gammaRef, -10 * RAD, 18 * RAD); const flare = S.agl < 17 && S.gear > .9 && S.throttle < .6 && !S.climbHelp; // gentle flare assistance close to the runway
      if (flare) S.gammaRef = -clamp(.9 + S.agl * .2, .9, 4) / Math.max(V, 50); const ge = S.gammaRef - S.gamma; S.gi = clamp((S.gi || 0) + ge * .07 * dt, -.02, .02); q = clamp(ge * (flare ? 1.1 : .42) + S.gi, -.075, flare ? .11 : .075);
    }
    q += psi * Math.sin(S.phi) * cosT; r = psi * Math.cos(S.phi) * cosT + S.beta * 1.4 * auth + st.r * .1;
    q = q * auth - (1 - auth) * .16 * cosT; p *= .3 + .7 * auth;
    if (S.stalled) { q -= .1 + (S.alpha - crit) * 1.6; p = p * .35 + wn(t * .9, 31) * .35; }
    q += wn(t * 1.3, 51) * .035 * gk; p += wn(t * 1.1, 71) * .16 * gk;
  }
  S.w.x += (p - S.w.x) * Math.min(1, 3.4 * dt); S.w.y += (q - S.w.y) * Math.min(1, 3 * dt); S.w.z += (r - S.w.z) * Math.min(1, 3 * dt);
  _dq.set(S.w.y * dt / 2, -S.w.z * dt / 2, -S.w.x * dt / 2, 1); S.q.multiply(_dq).normalize();

  // moving parts follow what the control laws are doing
  const mv = (c, tgt, k) => c + (tgt - c) * Math.min(1, k * dt);
  S.aileron = mv(S.aileron, clamp(st.x + (p - S.w.x) * 2.2, -1, 1), 9); S.elevator = mv(S.elevator, clamp(st.y * .8 + (q - S.w.y) * 6, -1, 1), 9); S.rudder = mv(S.rudder, clamp(st.r + (S.ground ? st.x : 0) + (r - S.w.z) * 2, -1, 1), 8);
  S.flap += clamp(SPEC.flapSteps[S.flapStep] - S.flap, -.11 * dt, .11 * dt); S.gear += clamp((S.gearCmd ? 1 : 0) - S.gear, -.2 * dt, .2 * dt);
  const sp = S.spoilerCmd || S.ground && S.autoSpoil && S.throttle < .15 ? 1 : 0; S.spoiler += clamp(sp - S.spoiler, -1.6 * dt, 1.6 * dt);
}
