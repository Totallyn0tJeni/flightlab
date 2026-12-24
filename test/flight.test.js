const { test } = require('node:test'), assert = require('node:assert/strict');
const { World, AIRPORTS, Course, S, input, Events, physics, setAttitude, liftCurve, KT, FT, RAD, V3 } = require('./load.js');

const home = AIRPORTS[0]; let log;
Events.crash = why => { if (!S.crashed) { S.crashed = true; log.crash = why; } };
Events.touchdown = sink => { S.autoSpoil = true; log.touchdown ??= { feetPerMinute: sink * FT * 60, offset: Math.abs(S.pos.x - home.x), z: S.pos.z }; };
Events.liftoff = () => { S.climbHelp = true; S.autoSpoil = false; log.liftoff ??= { knots: S.speed * KT, z: S.pos.z }; };

function set(o) {
  log = {}; Object.assign(input, { x: 0, y: 0, r: 0, thr: 0, brake: false });
  Object.assign(S, { time: 0, throttle: 0, n1: .05, flapStep: 0, flap: 0, gearCmd: true, gear: 1, spoiler: 0, spoilerCmd: false, autoSpoil: false, ground: true, crashed: false, climbHelp: false, sinceStick: 9, gammaRef: 0, gi: 0, vPrev: null, dv: 0 });
  S.stick.x = S.stick.y = S.stick.r = 0; S.auto.on = false; S.w.set(0, 0, 0); Object.assign(S, o.state); S.n1 = S.throttle;
  S.pos.set(...o.pos); setAttitude(o.heading || 0, o.pitch || 0, 0); S.vel.set(Math.sin(o.heading || 0) * o.speed, o.sink ? -o.sink : 0, -Math.cos(o.heading || 0) * o.speed); S.speed = o.speed;
}
const run = (seconds, pilot) => { for (let i = 0; i < seconds * 120 && !S.crashed; i++) { if (pilot && pilot() === 'stop') return; physics(1 / 120); } };
const approach = extra => set({ pos: [home.x, home.elev + 4.05 + 7600 * Math.tan(3 * RAD), home.half - 310 + 7600], speed: 73, sink: 73 * Math.sin(3 * RAD), pitch: 2.5 * RAD, state: { ground: false, autoSpoil: true, flap: 1, flapStep: 4, throttle: .27, gammaRef: -3 * RAD, ...extra } });
const holdSpeed = () => { input.thr = S.speed < 71 ? 1 : S.speed > 74 ? -1 : 0; };

test('runways are flat', () => { for (const a of AIRPORTS) for (let z = -a.half; z <= a.half; z += 50) assert.ok(Math.abs(World.height(a.x, a.z + z) - (a.elev - .7)) < .05); });

test('lift grows with angle of attack, then falls after the stall', () => {
  assert.ok(liftCurve(10 * RAD, 0) > liftCurve(5 * RAD, 0)); assert.ok(liftCurve(22 * RAD, 0) < liftCurve(15 * RAD, 0)); assert.ok(liftCurve(5 * RAD, 1) > liftCurve(5 * RAD, 0));
});

test('takes off at a sensible speed with runway to spare', () => {
  set({ pos: [home.x, home.elev + 4.05, home.half - 90], speed: 0, state: { flap: .5, flapStep: 2 } });
  run(45, () => { input.thr = 1; input.y = S.speed * KT > 135 && S.theta < 9 * RAD ? 1 : 0; });
  assert.equal(log.crash, undefined); assert.ok(log.liftoff.knots > 125 && log.liftoff.knots < 170, `lifted off at ${log.liftoff.knots}`); assert.ok(log.liftoff.z > -home.half + 1000); assert.ok(S.agl > 80);
});

test('stays on the ground without enough speed', () => { set({ pos: [home.x, home.elev + 4.05, 1500], speed: 0, state: {} }); run(10, () => { input.y = 1; }); assert.ok(S.ground && !log.liftoff); });

test('lands and stops from a stable approach', () => {
  approach(); run(200, () => { if (S.ground) { input.thr = -1; input.brake = true; if (S.vel.length() < 1) return 'stop'; } else if (S.agl < 10) input.thr = -1; else holdSpeed(); });
  assert.equal(log.crash, undefined); assert.ok(log.touchdown.feetPerMinute < 700, `touched down at ${log.touchdown.feetPerMinute}`); assert.ok(log.touchdown.offset < 26); assert.ok(S.vel.length() < 1);
});

test('landing with the gear up is a crash', () => { approach({ gearCmd: false, gear: 0 }); run(200, holdSpeed); assert.match(log.crash, /gear/); });

test('holding the nose up at idle stalls, and lowering it recovers', () => {
  set({ pos: [0, 2500, 9000], heading: Math.PI, speed: 95, state: { ground: false, gear: 0, gearCmd: false } }); let stalled = false;
  run(60, () => { input.y = 1; if (S.stalled) { stalled = true; return 'stop'; } }); assert.ok(stalled);
  run(6, () => { input.y = -1; input.thr = 1; }); run(25, () => { input.y = 0; }); assert.ok(!S.stalled && !S.crashed && S.speed > 90);
});

test('autopilot reaches the selected heading and altitude', () => {
  set({ pos: [0, 1000, 9000], heading: Math.PI, speed: 115, state: { ground: false, gear: 0, gearCmd: false, throttle: .4 } }); Object.assign(S.auto, { on: true, alt: 1500, hdg: Math.PI / 2, spd: 115 }); run(180);
  assert.ok(Math.abs(S.hdg - Math.PI / 2) < 2 * RAD); assert.ok(Math.abs(S.pos.y - 1500) < 25); assert.ok(Math.abs(S.speed - 115) < 5);
});

test('every sky course gate is clear of the ground and the course can be flown', () => {
  for (const g of Course.gates) assert.ok(g.p.y - World.height(g.p.x, g.p.z) > 120);
  const a = Course.gates[0].p; set({ pos: [a.x - 2300, a.y, a.z + 760], heading: 72 * RAD, speed: 105, state: { ground: false, gear: 0, gearCmd: false, throttle: .45 } }); Course.start(); let hits = 0;
  run(600, () => { const g = Course.gates[Course.next]; if (!g) return 'stop'; const to = V3().copy(g.p).sub(S.pos), flat = Math.hypot(to.x, to.z); Object.assign(S.auto, { on: true, hdg: Math.atan2(to.x, -to.z), alt: g.p.y, spd: 100 }); if (Course.update(1 / 120) === 'hit') hits++; });
  assert.equal(log.crash, undefined); assert.ok(Course.done); assert.ok(hits >= 9, `only ${hits} gates`);
});
