// Sky course: a timed run through gates over the city and into the mountains.
'use strict';

const Course = { R: 95, gates: [], next: 0, time: 0, missed: 0, running: false, done: false };
{
  // Ground track of the course. Heights are worked out from the terrain below.
  const path = [[-1900, 5200], [900, 4300], [3300, 2300], [4700, -400], [4900, -3300], [4000, -6000], [1900, -8000], [-900, -8600], [-3500, -7400], [-5200, -5000], [-5400, -2100], [-4200, 600]];
  const y = path.map(([x, z], i) => {
    let top = 0; // highest ground on the way here and around the gate
    const [px, pz] = path[Math.max(0, i - 1)];
    for (let k = 0; k <= 24; k++) { const cx = lerp(px, x, k / 24), cz = lerp(pz, z, k / 24); for (const ox of [-350, 0, 350]) for (const oz of [-350, 0, 350]) top = Math.max(top, World.height(cx + ox, cz + oz)); }
    return Math.max(top + 190, 430);
  });
  const run = i => Math.hypot(path[i][0] - path[i - 1][0], path[i][1] - path[i - 1][1]), climb = .055, drop = .075;
  for (let i = y.length - 2; i >= 0; i--) y[i] = Math.max(y[i], y[i + 1] - run(i + 1) * climb);
  for (let i = 1; i < y.length; i++) y[i] = Math.max(y[i], y[i - 1] - run(i) * drop);
  Course.gates = path.map(([x, z], i) => {
    const a = path[Math.max(0, i - 1)], b = path[Math.min(path.length - 1, i + 1)], d = Math.hypot(b[0] - a[0], b[1] - a[1]);
    return { p: V3(x, y[i], z), dir: V3((b[0] - a[0]) / d, 0, (b[1] - a[1]) / d), state: 'ahead' };
  });
}
Course.start = () => { Object.assign(Course, { next: 0, time: 0, missed: 0, running: false, done: false, side: null }); for (const g of Course.gates) g.state = 'ahead'; };
// Call after each physics step. Returns 'hit', 'miss' or 'finish' when something happens.
Course.update = dt => {
  if (Course.done) return null; if (Course.running) Course.time += dt;
  const g = Course.gates[Course.next], dx = S.pos.x - g.p.x, dz = S.pos.z - g.p.z, side = dx * g.dir.x + dz * g.dir.z, was = Course.side; Course.side = side;
  if (was === null || was >= 0 || side < 0) return null;
  const hit = Math.hypot(dx - side * g.dir.x, S.pos.y - g.p.y, dz - side * g.dir.z) < Course.R; g.state = hit ? 'hit' : 'miss'; if (!hit) Course.missed++;
  Course.running = true; Course.next++; Course.side = null; if (Course.next === Course.gates.length) { Course.done = true; Course.running = false; return 'finish'; }
  return hit ? 'hit' : 'miss';
};
Course.score = () => Course.time + Course.missed * 10; // seconds, with ten added for each missed gate
