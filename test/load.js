// Loads the world and the flight model outside the browser and returns their globals.
const fs = require('node:fs'), path = require('node:path'), vm = require('node:vm');
const THREE = require('three');
const read = f => fs.readFileSync(path.join(__dirname, '..', 'src', f), 'utf8');
const names = 'World, AIRPORTS, Course, S, SPEC, input, Events, physics, setAttitude, liftCurve, KT, FT, RAD, V3';
module.exports = vm.runInNewContext(['world.js', 'flight.js', 'course.js'].map(read).join('\n') + `\n;({ ${names} });`, { THREE, console, Math });
