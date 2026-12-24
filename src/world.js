// Flightlab world: island terrain, ocean, sky, clouds, airports, city and trees.
// Units are metres. North is -z, east is +x, sea level is y = 0.
'use strict';

const RAD = Math.PI / 180;
const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
const lerp = (a, b, t) => a + (b - a) * t;
const smooth = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
const srgb = hex => new THREE.Color(hex).convertSRGBToLinear();

// Two airports, both with a north-south runway.
const AIRPORTS = [
  { name: 'Harbour International', x: 0, z: 0, elev: 12, half: 1600 },
  { name: 'Northpoint', x: -4200, z: -16200, elev: 16, half: 1300 }
];
const CITY = { x: 4300, z: 700, r: 1500, elev: 14 };
const TOWER = new THREE.Vector3(330, 58, 150);

// ---------------------------------------------------------------- height field
const N = 1024, CELL = 40, SIZE = N * CELL, MID_X = 0, MID_Z = -8000;
const X0 = MID_X - SIZE / 2, Z0 = MID_Z - SIZE / 2;
const heights = new Float32Array((N + 1) * (N + 1));

const World = {};
{
  const perm = new Uint8Array(512);
  let seed = 1337;
  const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const p = [...Array(256).keys()];
  for (let i = 255; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [p[i], p[j]] = [p[j], p[i]]; }
  for (let i = 0; i < 512; i++) perm[i] = p[i & 255];
  const GX = new Float32Array(256), GY = new Float32Array(256);
  for (let i = 0; i < 256; i++) { const a = rnd() * 6.2832; GX[i] = Math.cos(a); GY[i] = Math.sin(a); }
  const noise = (x, y) => {
    const xi = Math.floor(x), yi = Math.floor(y), fx = x - xi, fy = y - yi, X = xi & 255, Y = yi & 255;
    const u = fx * fx * fx * (fx * (fx * 6 - 15) + 10), v = fy * fy * fy * (fy * (fy * 6 - 15) + 10);
    const a = perm[perm[X] + Y], b = perm[perm[X + 1] + Y], c = perm[perm[X] + Y + 1], d = perm[perm[X + 1] + Y + 1];
    const n0 = GX[a] * fx + GY[a] * fy, n1 = GX[b] * (fx - 1) + GY[b] * fy;
    const n2 = GX[c] * fx + GY[c] * (fy - 1), n3 = GX[d] * (fx - 1) + GY[d] * (fy - 1);
    return 1.5 * (n0 + (n1 - n0) * u + (n2 + (n3 - n2) * u - n0 - (n1 - n0) * u) * v);
  };
  const fbm = (x, y, o) => { let s = 0, a = .5; for (let i = 0; i < o; i++) { s += a * noise(x, y); x = x * 2.03 + 17; y = y * 2.03 + 9; a *= .5; } return s; };
  const ridged = (x, y, o) => {
    let s = 0, a = .55, w = 1;
    for (let i = 0; i < o; i++) { let n = 1 - Math.abs(noise(x, y)); n *= n * w; w = clamp(n * 1.8, 0, 1); s += n * a; x = x * 2.07 + 31; y = y * 2.07 + 11; a *= .5; }
    return s;
  };
  World.noise = noise; World.fbm = fbm;

  const rawHeight = (x, z) => {
    const wx = fbm(x / 5200, z / 5200, 4) * 4200, wz = fbm(x / 5200 + 40, z / 5200 + 80, 4) * 4200;
    const r = Math.hypot((x + wx) * .92, z + wz * .8 + 8200);
    const land = smooth(13400, 9800, r);
    let h = lerp(-90, 16, land);
    if (land > 0) {
      const dA = Math.hypot(x / 1.35, z), dB = Math.hypot((x + 4200) / .9, (z + 16200) / 1.1);
      const mt = smooth(3300, 7800, dA) * smooth(1900, 5200, dB) * smooth(.35, 1, land);
      const hill = (fbm(x / 1500, z / 1500, 5) + .42) * 150 * smooth(1500, 5200, dA) * land;
      h += Math.max(0, hill);
      if (mt > 0) h += mt * Math.pow(ridged(x / 5200 + 3, z / 5200 + 7, 7), 1.7) * 2650;
    }
    for (const a of AIRPORTS) {
      const d = Math.hypot(Math.max(0, Math.abs(x - a.x) - 520), Math.max(0, Math.abs(z - a.z) - a.half - 420));
      h = lerp(a.elev - .7, h, smooth(0, 1100, d));
    }
    const dc = Math.hypot(x - CITY.x, z - CITY.z);
    return lerp(CITY.elev, h, smooth(CITY.r, CITY.r + 1100, dc));
  };
  for (let j = 0, k = 0; j <= N; j++) for (let i = 0; i <= N; i++) heights[k++] = rawHeight(X0 + i * CELL, Z0 + j * CELL);
}

// Ground height matching the drawn triangles.
World.height = (x, z) => {
  const fx = (x - X0) / CELL, fz = (z - Z0) / CELL;
  if (fx < 0 || fz < 0 || fx >= N || fz >= N) return -90;
  const i = Math.floor(fx), j = Math.floor(fz), u = fx - i, v = fz - j, k = j * (N + 1) + i;
  const a = heights[k], b = heights[k + 1], c = heights[k + N + 1], d = heights[k + N + 2];
  return u + v < 1 ? a + (b - a) * u + (c - a) * v : d + (c - d) * (1 - u) + (b - d) * (1 - v);
};
World.airportAt = (x, z) => AIRPORTS.find(a => Math.abs(x - a.x) < 560 && Math.abs(z - a.z) < a.half + 440);
World.onRunway = (x, z) => AIRPORTS.find(a => Math.abs(x - a.x) < 30 && Math.abs(z - a.z) < a.half + 60);

// ---------------------------------------------------------------- shared shading
const U = {
  sunDir: { value: new THREE.Vector3(0, 1, 0) }, sunCol: { value: new THREE.Color() },
  zen: { value: new THREE.Color() }, hor: { value: new THREE.Color() }, glow: { value: new THREE.Color() },
  time: { value: 0 }, night: { value: 0 }, overcast: { value: 0 }, haze: { value: 5e-5 }, flash: { value: 0 },
  noiseT: { value: null }, landT: { value: null }
};

{ // tiling noise texture: four independent channels
  const S = 256, d = new Uint8Array(S * S * 4);
  for (let c = 0; c < 4; c++) {
    const g = [8, 16, 32, 64, 128].map(n => { const a = new Float32Array(n * n); for (let i = 0; i < a.length; i++) a[i] = Math.random(); return [n, a]; });
    for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
      let s = 0, amp = .5;
      for (const [n, a] of g) {
        const fx = x / S * n, fy = y / S * n, i = Math.floor(fx), j = Math.floor(fy);
        let u = fx - i, v = fy - j; u = u * u * (3 - 2 * u); v = v * v * (3 - 2 * v);
        const i1 = (i + 1) % n, j1 = (j + 1) % n;
        s += amp * lerp(lerp(a[j * n + i], a[j * n + i1], u), lerp(a[j1 * n + i], a[j1 * n + i1], u), v); amp *= .55;
      }
      d[(y * S + x) * 4 + c] = clamp((s / 1.05 - .5) * 1.7 + .5, 0, 1) * 255;
    }
  }
  const t = new THREE.DataTexture(d, S, S, THREE.RGBAFormat);
  t.wrapS = t.wrapT = THREE.RepeatWrapping; t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearMipmapLinearFilter;
  t.generateMipmaps = true; t.anisotropy = 4; t.needsUpdate = true; U.noiseT.value = t;
}
{ // land texture: normal x, normal z, height near sea level, broad height
  const S = N + 1, d = new Uint8Array(S * S * 4);
  for (let j = 0; j < S; j++) for (let i = 0; i < S; i++) {
    const k = j * S + i, l = heights[k - (i ? 1 : 0)], r = heights[k + (i < N ? 1 : 0)], u = heights[k - (j ? S : 0)], b = heights[k + (j < N ? S : 0)];
    const nx = (l - r) / (2 * CELL), nz = (u - b) / (2 * CELL), q = 1 / Math.hypot(nx, 1, nz);
    d[k * 4] = (nx * q * .5 + .5) * 255; d[k * 4 + 1] = (nz * q * .5 + .5) * 255;
    d[k * 4 + 2] = clamp(heights[k] / 80 + .5, 0, 1) * 255; d[k * 4 + 3] = 255;
  }
  const t = new THREE.DataTexture(d, S, S, THREE.RGBAFormat);
  t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearMipmapLinearFilter; t.generateMipmaps = true; t.anisotropy = 4; t.needsUpdate = true;
  U.landT.value = t;
}

const SKY_GLSL = `
uniform vec3 sunDir,sunCol,zen,hor,glow; uniform float time,night,overcast,haze,flash; uniform sampler2D noiseT;
vec3 skyBase(vec3 d){
  float y=max(d.y,0.), s=max(dot(d,sunDir),0.);
  vec3 hh=hor; float dusk=clamp((glow.r-1.)*1.5,0.,1.); hh*=mix(vec3(1.),mix(vec3(.42,.72,1.35),vec3(1.05,.95,.85),smoothstep(-.7,.9,dot(normalize(d.xz+1e-4),normalize(sunDir.xz+1e-4)))),dusk);
  vec3 c=mix(hh,zen,1.-exp(-y*3.6));
  c+=glow*(pow(s,6.)*.35*exp(-y*3.)+pow(s,48.)*.45)*(1.-overcast);
  return c+flash*vec3(.7,.75,1.);
}
vec3 addHaze(vec3 c,vec3 world,vec3 cam){
  vec3 v=world-cam; float d=length(v); float k=d*haze; vec3 dir=v/d;
  return mix(c,skyBase(vec3(dir.x,max(dir.y,0.)*.4,dir.z)),1.-exp(-k*k));
}`;
const skyUniforms = extra => Object.assign({
  sunDir: U.sunDir, sunCol: U.sunCol, zen: U.zen, hor: U.hor, glow: U.glow, time: U.time, night: U.night,
  overcast: U.overcast, haze: U.haze, flash: U.flash, noiseT: U.noiseT
}, extra || {});

// Every built-in material gets the same distance haze as the sky, so far things sink into the horizon.
THREE.ShaderChunk.fog_pars_vertex = '#ifdef USE_FOG\nvarying vec3 vHazeW;\n#endif';
THREE.ShaderChunk.fog_vertex = `#ifdef USE_FOG
vec4 hzw=vec4(transformed,1.);
#ifdef USE_INSTANCING
hzw=instanceMatrix*hzw;
#endif
vHazeW=(modelMatrix*hzw).xyz;
#endif`;
THREE.ShaderChunk.fog_pars_fragment = '#ifdef USE_FOG\nvarying vec3 vHazeW; uniform vec3 fogColor;' + SKY_GLSL + '\n#endif';
// Haze has to go on before tone mapping, so it replaces the start of that step.
THREE.ShaderChunk.tonemapping_fragment = '#ifdef USE_FOG\ngl_FragColor.rgb=addHaze(gl_FragColor.rgb,vHazeW,cameraPosition);\n#endif\n' + THREE.ShaderChunk.tonemapping_fragment;
THREE.ShaderChunk.fog_fragment = '';
function hazy(mat, more) {
  mat.fog = true;
  mat.onBeforeCompile = s => { Object.assign(s.uniforms, skyUniforms()); if (more) more(s); };
  mat.customProgramCacheKey = () => 'hazy' + (more ? more.toString().length + (mat.userData.key || '') : '');
  return mat;
}
const std = (hex, rough, metal, extra) => hazy(new THREE.MeshStandardMaterial(Object.assign({ color: srgb(hex), roughness: rough ?? .8, metalness: metal || 0 }, extra)));

function rng(seed) { return () => { seed |= 0; seed = seed + 0x6D2B79F5 | 0; let t = Math.imul(seed ^ seed >>> 15, 1 | seed); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }

// ---------------------------------------------------------------- terrain
World.buildTerrain = scene => {
  const T = 64, tiles = [], V = T + 1;
  const indexFor = step => {
    const a = [], id = (i, j) => j * V + i;
    for (let j = 0; j < T; j += step) for (let i = 0; i < T; i += step) {
      const p = id(i, j), q = id(i + step, j), r = id(i, j + step), s = id(i + step, j + step);
      a.push(p, r, q, q, r, s);
    }
    const base = V * V, edge = [i => id(i, 0), i => id(T, i), i => id(T - i, T), i => id(0, T - i)];
    edge.forEach((f, e) => { for (let i = 0; i < T; i += step) { const p = f(i), q = f(i + step), ps = base + e * V + i, qs = base + e * V + i + step; a.push(p, q, ps, q, qs, ps); } });
    return new THREE.BufferAttribute(new Uint16Array(a), 1);
  };
  const LOD = [1, 2, 4, 8].map(indexFor);
  const mat = new THREE.MeshStandardMaterial({ roughness: 1, metalness: 0 });
  mat.userData.key = 'terrain'; mat.envMapIntensity = .5;
  hazy(mat, s => {
    s.uniforms.landT = U.landT;
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vW;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvW=(modelMatrix*vec4(position,1.)).xyz;');
    s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vW; uniform sampler2D landT; vec3 terrN;')
      .replace('#include <color_fragment>', `
        vec2 luv=(vW.xz-vec2(${X0.toFixed(1)},${Z0.toFixed(1)}))/${CELL.toFixed(1)};
        vec3 ln=texture2D(landT,(luv+.5)/${(N + 1).toFixed(1)}).xyz; vec2 nn=ln.xy*2.-1.;
        float dist=distance(vW,cameraPosition);
        vec4 n1=texture2D(noiseT,vW.xz/2600.), n2=texture2D(noiseT,vW.xz/410.), n3=texture2D(noiseT,vW.xz/47.), n4=texture2D(noiseT,vW.xz/6.3);
        float near=exp(-dist/1500.), close=exp(-dist/220.);
        float up=sqrt(max(0.,1.-dot(nn,nn))), slope=1.-up;
        float rockN=(n2.r-.5)*.5+(n3.r-.5)*.35*near;
        float rocky=smoothstep(.13,.3,slope+rockN*.16+smoothstep(700.,1500.,vW.y)*.12);
        vec3 grass=mix(vec3(.075,.12,.032),vec3(.15,.165,.055),smoothstep(.3,.7,n1.g*.6+n2.g*.4));
        // farmland patchwork on the plains
        vec2 fp=mat2(.94,.34,-.34,.94)*vW.xz/vec2(420.,290.); vec2 fc=floor(fp), ff=fract(fp);
        float fr=texture2D(noiseT,(fc+.5)*.137).b, edge=min(min(ff.x,1.-ff.x)*420.,min(ff.y,1.-ff.y)*290.);
        vec3 field=mix(mix(vec3(.09,.15,.035),vec3(.27,.24,.09),smoothstep(.35,.65,fr)),vec3(.17,.12,.065),smoothstep(.68,.76,fr));
        field*=.82+.36*n3.r; field=mix(vec3(.045,.075,.022),field,smoothstep(3.,9.,edge));
        float farm=smoothstep(.5,.56,n1.b)*(1.-smoothstep(40.,130.,vW.y))*(1.-smoothstep(.02,.06,slope));
        vec3 c=mix(grass,field,farm);
        float forest=smoothstep(.46,.56,n1.r*.55+n2.b*.45+smoothstep(30.,300.,vW.y)*.16)*(1.-smoothstep(900.,1250.,vW.y+n2.r*250.))*(1.-farm);
        vec3 wood=mix(vec3(.018,.042,.016),vec3(.045,.08,.026),n3.g*.6+n2.a*.4);
        c=mix(c,wood,forest*.93);
        c=mix(c,vec3(.2,.17,.115),smoothstep(850.,1350.,vW.y+n2.g*350.)*.75);
        vec3 rock=mix(vec3(.062,.058,.055),vec3(.2,.183,.163),n2.a*.5+n3.b*.5*near+.25*(1.-near));
        rock*=.72+.5*n2.b+.25*(n1.a-.5);
        c=mix(c,rock,rocky);
        float snow=smoothstep(1180.,1560.,vW.y+(n2.g-.5)*420.+(n3.a-.5)*90.*near)*(1.-smoothstep(.34,.5,slope+rockN*.2));
        c=mix(c,vec3(.8,.84,.9),snow);
        float beach=1.-smoothstep(2.5,7.,vW.y+(n3.r-.5)*3.); c=mix(c,vec3(.46,.39,.26),beach*(1.-rocky));
        // airfields are mown grass, the city is paved
        vec2 a0=abs(vW.xz-vec2(${AIRPORTS[0].x}.,${AIRPORTS[0].z}.)), a1=abs(vW.xz-vec2(${AIRPORTS[1].x}.,${AIRPORTS[1].z}.));
        float field0=(1.-smoothstep(480.,560.,a0.x))*(1.-smoothstep(1950.,2060.,a0.y))+(1.-smoothstep(480.,560.,a1.x))*(1.-smoothstep(1650.,1760.,a1.y));
        c=mix(c,vec3(.105,.15,.05)*(.86+.28*n3.g)*(.95+.1*step(.5,fract(vW.x/36.))),clamp(field0,0.,1.));
        vec2 cp=vW.xz-vec2(${CITY.x}.,${CITY.z}.); float cd=length(cp)+(n2.r-.5)*420.;
        vec2 st=abs(fract(cp/vec2(110.,130.))-.5); float road=max(smoothstep(.42,.44,st.x),smoothstep(.43,.45,st.y));
        vec3 paved=mix(vec3(.15,.15,.145)*(.8+.4*n3.r),vec3(.05,.052,.055),road);
        float town=1.-smoothstep(${CITY.r - 350}.,${CITY.r - 150}.,cd); c=mix(c,paved,town);
        c*=mix(1.,.72+.56*n4.r,close*(1.-town*.6))*(.86+.28*n3.r*near+.14*(1.-near));
        c=mix(vec3(dot(c,vec3(.3,.55,.15))),c,1.12); diffuseColor.rgb=c*.8;
        vec2 bump=(n3.rg-.5)*(.18+rocky*.9)*near+(n2.ba-.5)*(rocky*.75+forest*.35)+(n4.gb-.5)*.35*close;
        nn+=bump*(1.-beach)*(1.-clamp(field0+town,0.,1.)*.85); 
        terrN=normalize(vec3(nn.x,max(.12,sqrt(max(0.,1.-min(1.,dot(nn,nn))))),nn.y));`)
      .replace('#include <normal_fragment_begin>', '#include <normal_fragment_begin>\nnormal=normalize((viewMatrix*vec4(terrN,0.)).xyz); geometryNormal=normal;');
  });
  for (let tj = 0; tj < N / T; tj++) for (let ti = 0; ti < N / T; ti++) {
    const pos = new Float32Array((V * V + 4 * V) * 3); let k = 0, hi = -1e9;
    const put = (i, j, drop) => { const h = heights[(tj * T + j) * (N + 1) + ti * T + i]; if (h > hi) hi = h; pos[k++] = i * CELL; pos[k++] = h - drop; pos[k++] = j * CELL; };
    for (let j = 0; j < V; j++) for (let i = 0; i < V; i++) put(i, j, 0);
    for (let i = 0; i < V; i++) put(i, 0, 70);
    for (let i = 0; i < V; i++) put(T, i, 70);
    for (let i = 0; i < V; i++) put(T - i, T, 70);
    for (let i = 0; i < V; i++) put(0, T - i, 70);
    if (hi < -12) continue;
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    const nor = new Int8Array(pos.length); for (let i = 1; i < nor.length; i += 3) nor[i] = 127;
    g.setAttribute('normal', new THREE.BufferAttribute(nor, 3, true));
    g.setIndex(LOD[2]); g.computeBoundingSphere();
    const m = new THREE.Mesh(g, mat);
    m.position.set(X0 + ti * T * CELL, 0, Z0 + tj * T * CELL);
    m.receiveShadow = true; m.matrixAutoUpdate = false; m.updateMatrix(); scene.add(m);
    tiles.push({ m, cx: m.position.x + T * CELL / 2, cz: m.position.z + T * CELL / 2, lod: 2 });
  }
  World.updateTerrain = cam => {
    for (const t of tiles) {
      const d = Math.hypot(cam.x - t.cx, cam.y, cam.z - t.cz), l = d < 4300 ? 0 : d < 8800 ? 1 : d < 17000 ? 2 : 3;
      if (l !== t.lod) { t.lod = l; t.m.geometry.setIndex(LOD[l]); }
    }
  };
};

// ---------------------------------------------------------------- sky and ocean
World.buildSky = scene => {
  const mat = new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false, depthTest: false, uniforms: skyUniforms(),
    vertexShader: 'varying vec3 vD; void main(){ vD=position; gl_Position=projectionMatrix*vec4(mat3(modelViewMatrix)*position,1.); }',
    fragmentShader: `varying vec3 vD; ${SKY_GLSL}
      float hash(vec3 p){ p=fract(p*.3183+.1); p*=17.; return fract(p.x*p.y*p.z*(p.x+p.y+p.z)); }
      void main(){ vec3 d=normalize(vD); vec3 c=skyBase(d); float s=dot(d,sunDir);
        if(d.y>0.){
          vec2 p=d.xz/(d.y+.12); float w=time*.0012;
          float n=texture2D(noiseT,p*.09+w).r*.6+texture2D(noiseT,p*vec2(.31,.2)+w*1.7).g*.3+texture2D(noiseT,p*.9+w).b*.1;
          float ci=smoothstep(mix(.52,.2,overcast),mix(.86,.62,overcast),n)*smoothstep(.02,.3,d.y);
          vec3 cc=mix(hor*1.05+sunCol*.10,hor*.8*(.65+.6*n),overcast);
          c=mix(c,cc,ci*mix(.42,.9,overcast));
          vec3 gp=d*210.,g=floor(gp); float st=step(.996,hash(g))*hash(g+7.)*(1.-smoothstep(.05,.3,length(fract(gp)-.5)));
          c+=st*smoothstep(.5,1.,night)*2.*(1.-overcast)*(1.-ci)*smoothstep(.02,.25,d.y)*.9;
        }
        float disc=smoothstep(.99985,.99993,s);
        c+=sunCol*disc*mix(9.,1.2,night)*(1.-overcast);
        gl_FragColor=vec4(c,1.);
        #include <tonemapping_fragment>
        #include <encodings_fragment>
      }`
  });
  const sky = new THREE.Mesh(new THREE.SphereGeometry(10, 48, 32), mat);
  sky.renderOrder = -10; sky.frustumCulled = false; scene.add(sky); World.sky = sky;

  const sea = new THREE.Mesh(new THREE.CircleGeometry(90000, 96), new THREE.ShaderMaterial({
    uniforms: skyUniforms({ landT: U.landT, amb: { value: 1 } }),
    vertexShader: 'varying vec3 vW; void main(){ vec4 w=modelMatrix*vec4(position,1.); vW=w.xyz; gl_Position=projectionMatrix*viewMatrix*w; }',
    fragmentShader: `varying vec3 vW; uniform sampler2D landT; ${SKY_GLSL}
      void main(){
        vec3 v=cameraPosition-vW; float d=length(v); v/=d; vec2 p=vW.xz;
        float f1=exp(-d/900.), f2=exp(-d/6000.);
        vec2 w=(texture2D(noiseT,p/610.+time*.004).rg-.5)*.9*exp(-d/22000.)
              +(texture2D(noiseT,p/173.-time*.011).gb-.5)*.9*f2
              +(texture2D(noiseT,p/41.+vec2(time*.03,-time*.021)).ra-.5)*.9*f1+(texture2D(noiseT,p/13.-time*.05).bg-.5)*.7*exp(-d/260.);
        vec3 n=normalize(vec3(w.x*.2,1.,w.y*.2));
        vec2 uv=((p-vec2(${X0.toFixed(1)},${Z0.toFixed(1)}))/${CELL.toFixed(1)}+.5)/${(N + 1).toFixed(1)};
        float h=(uv.x<0.||uv.y<0.||uv.x>1.||uv.y>1.)?-40.:(texture2D(landT,uv).b-.5)*80.;
        float light=clamp(dot(hor,vec3(.33))*1.5,0.,1.3);
        vec3 deep=vec3(.006,.030,.055), shal=vec3(.02,.135,.145);
        vec3 body=mix(deep,shal,smoothstep(-34.,-1.,h))*light;
        float fr=.02+.98*pow(1.-max(dot(n,v),0.),5.); fr=min(fr,.72);
        vec3 r=reflect(-v,n); r.y=abs(r.y); vec3 c=mix(body,skyBase(r),fr);
        float rough=mix(900.,120.,1.-f2); vec3 hv=normalize(v+sunDir);
        c+=sunCol*pow(max(dot(n,hv),0.),rough)*mix(2.6,.9,1.-f2)*(1.-overcast)*smoothstep(-.02,.05,sunDir.y);
        float foam=smoothstep(-5.,-.5,h+(texture2D(noiseT,p/70.+time*.012).r-.5)*7.)*smoothstep(.16,.42,texture2D(noiseT,p/67.-time*.006).g*texture2D(noiseT,p.yx/219.+time*.003).r);
        foam+=smoothstep(.8,1.25,texture2D(noiseT,p/61.+time*.006).b*texture2D(noiseT,p/37.-time*.009).a*2.1*texture2D(noiseT,p/700.).r)*.3*f2;
        c=mix(c,vec3(.75,.8,.84)*light,clamp(foam,0.,1.)*.55);
        gl_FragColor=vec4(addHaze(c,vW,cameraPosition),1.);
        #include <tonemapping_fragment>
        #include <encodings_fragment>
      }`
  }));
  sea.rotation.x = -Math.PI / 2; sea.frustumCulled = false; scene.add(sea);
  World.updateSea = cam => { sea.position.set(cam.x, 0, cam.z); };
};

// ---------------------------------------------------------------- clouds: soft puffs sorted back to front
World.buildClouds = scene => {
  const MAX = 1500, geo = new THREE.InstancedBufferGeometry(), quad = new THREE.PlaneGeometry(1, 1);
  geo.index = quad.index; geo.setAttribute('position', quad.attributes.position); geo.setAttribute('uv', quad.attributes.uv);
  const a = new THREE.InstancedBufferAttribute(new Float32Array(MAX * 4), 4), b = new THREE.InstancedBufferAttribute(new Float32Array(MAX * 4), 4);
  a.setUsage(THREE.DynamicDrawUsage); b.setUsage(THREE.DynamicDrawUsage); geo.setAttribute('pa', a); geo.setAttribute('pb', b);
  const mat = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, uniforms: skyUniforms(),
    vertexShader: `attribute vec4 pa,pb; varying vec2 vU; varying vec4 vB; varying vec3 vW; varying float vNear;
      void main(){ vU=uv*2.-1.; vB=pb; vec4 mv=viewMatrix*vec4(pa.xyz,1.); float c=cos(pb.x),s=sin(pb.x);
        vNear=-mv.z/pa.w; vec2 q=mat2(c,s,-s,c)*position.xy; mv.xy+=q*pa.w*vec2(1.,.72); vW=pa.xyz; gl_Position=projectionMatrix*mv; }`,
    fragmentShader: `varying vec2 vU; varying vec4 vB; varying vec3 vW; varying float vNear; ${SKY_GLSL}
      void main(){ float r=dot(vU,vU); if(r>1.) discard;
        float n=texture2D(noiseT,vU*.17+vB.yz).r*.6+texture2D(noiseT,vU*.42+vB.zy).g*.4;
        float al=smoothstep(.0,.62,(1.-r)*1.15-(1.-n)*.72); al*=.8*smoothstep(.12,.75,vNear);
        vec3 view=normalize(vW-cameraPosition); float s=pow(max(dot(view,sunDir),0.),8.);
        float lit=clamp(vB.w*.75+n*.4,0.,1.);
        vec3 shade=mix(hor,zen,.35)*.62+hor*.12, top=hor*.42+sunCol*.23;
        vec3 c=mix(shade,top,lit)+glow*s*.35*(1.-al*.6); c=mix(c,hor*(.42+.5*lit),overcast*.85); c+=flash*vec3(.8,.85,1.)*.7;
        gl_FragColor=vec4(addHaze(c,vW,cameraPosition),al);
        #include <tonemapping_fragment>
        #include <encodings_fragment>
      }`
  });
  const mesh = new THREE.Mesh(geo, mat); mesh.frustumCulled = false; mesh.renderOrder = 5; scene.add(mesh);
  let puffs = [];
  World.setClouds = (count, base, dark) => {
    const r = rng(42); puffs = [];
    for (let i = 0; i < count; i++) {
      const cx = (r() - .5) * 38000, cz = -7000 + (r() - .5) * 38000, w = 500 + r() * 1100, hgt = w * (.32 + r() * .2), cy = base + r() * 350, n = 10 + Math.floor(r() * 9);
      for (let j = 0; j < n && puffs.length < MAX; j++) {
        const a = r() * 6.283, q = Math.sqrt(r()), y = Math.pow(r(), 1.4) * (1 - q * .75);
        puffs.push([cx + Math.cos(a) * q * w, cy + y * hgt, cz + Math.sin(a) * q * w * .8, (300 + r() * 420) * (1.15 - q * .45) * (w / 900), r() * 6.28, r(), r(), clamp(.25 + y * 1.1 + r() * .15, 0, 1)]);
      }
    }
    geo.instanceCount = puffs.length; last = -9;
  };
  let last = -9;
  World.updateClouds = (cam, t) => {
    if (Math.abs(t - last) < .25) return; last = t;
    for (const p of puffs) p.d = (p[0] - cam.x) ** 2 + (p[1] - cam.y) ** 2 + (p[2] - cam.z) ** 2;
    puffs.sort((x, y) => y.d - x.d);
    puffs.forEach((p, i) => { a.setXYZW(i, p[0], p[1], p[2], p[3]); b.setXYZW(i, p[4], p[5], p[6], p[7]); });
    a.needsUpdate = b.needsUpdate = true;
  };
};

// ---------------------------------------------------------------- lights drawn as glowing points
const lightGroups = [];
function lightPoints(scene, pts, size, always) {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pts.flatMap(p => p.slice(0, 3)), 3));
  g.setAttribute('col', new THREE.Float32BufferAttribute(pts.flatMap(p => { const c = srgb(p[3]); return [c.r, c.g, c.b]; }), 3));
  const m = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    uniforms: { size: { value: size }, k: { value: 1 }, haze: U.haze, vh: World.vh },
    vertexShader: `attribute vec3 col; uniform float size,k,haze,vh; varying vec3 vC; varying float vK; void main(){ vC=col; vec4 mv=modelViewMatrix*vec4(position,1.); gl_Position=projectionMatrix*mv;
      float d=-mv.z, s=size*vh*projectionMatrix[1][1]*.5/d; float h=d*haze; vK=k*exp(-h*h*.6)*min(1.,.35+s*.3); gl_PointSize=clamp(s,2.2,60.); }`,
    fragmentShader: 'varying vec3 vC; varying float vK; void main(){ float r=length(gl_PointCoord-.5)*2.; float a=exp(-r*r*5.)*(1.-smoothstep(.8,1.,r)); gl_FragColor=vec4((vC*1.3+a*a*.5)*a*vK,1.); }'
  });
  const p = new THREE.Points(g, m); p.frustumCulled = false; p.renderOrder = 6; scene.add(p);
  lightGroups.push({ m, always }); return p;
}
World.vh = { value: 800 };

// ---------------------------------------------------------------- airports
World.buildAirports = scene => {
  const cv = (w, h, f) => { const c = document.createElement('canvas'); c.width = w; c.height = h; f(c.getContext('2d'), w, h); const t = new THREE.CanvasTexture(c); t.encoding = THREE.sRGBEncoding; t.anisotropy = 16; return t; };
  const speck = (g, w, h, n, a) => { for (let i = 0; i < n; i++) { const v = Math.random() * 90 | 0; g.fillStyle = `rgba(${v},${v},${v + 3},${a})`; g.fillRect(Math.random() * w, Math.random() * h, 1 + Math.random() * 3, 1 + Math.random() * 12); } };
  const ground = (w, l, x, y, z, mat, lift) => { const m = new THREE.Mesh(new THREE.PlaneGeometry(w, l), mat); m.rotation.x = -Math.PI / 2; m.position.set(x, y + lift, z); m.receiveShadow = true; scene.add(m); return m; };
  const paveMat = (opt, off) => hazy(new THREE.MeshStandardMaterial(Object.assign({ roughness: .95, envMapIntensity: .5, polygonOffset: true, polygonOffsetFactor: -off, polygonOffsetUnits: -off * 4 }, opt)));
  const asphalt = cv(256, 256, (g, w, h) => { g.fillStyle = '#4b4d50'; g.fillRect(0, 0, w, h); speck(g, w, h, 2600, .06); });
  asphalt.wrapS = asphalt.wrapT = THREE.RepeatWrapping;
  const box = (w, h, d, x, y, z, mat) => { const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat); m.position.set(x, y + h / 2, z); m.castShadow = true; m.receiveShadow = true; scene.add(m); return m; };
  const wall = std('#c9ced4', .7), wallDark = std('#59626c', .6), glass = std('#1b2a38', .12, .5), roof = std('#8b949d', .8), hangar = std('#aab3bb', .6, .2);
  const glow = [], runwayLights = [];

  AIRPORTS.forEach((a, ai) => {
    const L = a.half * 2, W = 52, y = a.elev;
    // Runway is painted in three pieces so that the markings stay sharp.
    const end = (num, flip) => cv(512, 4096, (g, w, h) => { // 52 m by 416 m, threshold at the bottom
      const X = m => m / W * w, Y = m => h - m / 416 * h;
      g.fillStyle = '#3f4144'; g.fillRect(0, 0, w, h); speck(g, w, h, 26000, .05);
      for (let i = 0; i < 260; i++) { g.fillStyle = `rgba(12,12,13,${.03 + Math.random() * .05})`; const m = 230 + Math.random() * 180; g.fillRect(X(26 + (Math.random() < .5 ? -1 : 1) * (3 + Math.random() * 4)), Y(m), 3 + Math.random() * 5, Math.random() * 900); }
      g.fillStyle = '#e9ebec';
      g.fillRect(X(1.4), 0, X(.9), h); g.fillRect(X(W - 2.3), 0, X(.9), h);
      g.fillRect(X(2), Y(3), X(W - 4), Y(0) - Y(1.6));
      for (let i = 0; i < 6; i++) for (const s of [-1, 1]) g.fillRect(X(26 + s * (3.3 + i * 3.5) - .9), Y(38), X(1.8), Y(0) - Y(30));
      g.save(); g.translate(X(26), Y(56)); g.scale(1, 2.6 * (h / 416) / (w / W) * .62); g.font = '700 130px Arial, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(num, 0, 0); g.restore();
      for (let m = 90; m < 416; m += 50) g.fillRect(X(25.6), Y(m + 30), X(.8), Y(0) - Y(30));
      for (const s of [-1, 1]) { g.fillRect(X(26 + s * 10 - 3), Y(345), X(6), Y(0) - Y(45)); for (let k = 0; k < 3; k++) g.fillRect(X(26 + s * (7.5 + k * 2.8) - .9), Y(172), X(1.8), Y(0) - Y(22)); for (let k = 0; k < 2; k++) g.fillRect(X(26 + s * (7.5 + k * 2.8) - .9), Y(240), X(1.8), Y(0) - Y(22)); }
    });
    const midT = cv(512, 1024, (g, w, h) => { g.fillStyle = '#434548'; g.fillRect(0, 0, w, h); speck(g, w, h, 9000, .05); g.fillStyle = '#e9ebec'; const X = m => m / W * w; g.fillRect(X(1.4), 0, X(.9), h); g.fillRect(X(W - 2.3), 0, X(.9), h); g.fillRect(X(25.6), h * .2, X(.8), h * .6); });
    const midL = L - 832; midT.wrapT = THREE.RepeatWrapping; midT.repeat.set(1, Math.round(midL / 50));
    ground(W, midL, a.x, y, a.z, paveMat({ map: midT }, 3), .03);
    ground(W, 416, a.x, y, a.z + a.half - 208, paveMat({ map: end('36') }, 3), .03);
    ground(W, 416, a.x, y, a.z - a.half + 208, paveMat({ map: end('18') }, 3), .03).rotation.z = Math.PI;
    const pave = (w, l, x, z, off) => { const t = asphalt.clone(); t.needsUpdate = true; t.repeat.set(w / 24, l / 24); return ground(w, l, x, y, z, paveMat({ map: t, color: srgb('#c8cacc') }, off || 1), .012); };
    pave(74, L + 120, a.x, a.z, 1); pave(24, L - 40, a.x + 170, a.z, 1);
    for (const z of [-a.half + 32, -a.half / 2, 0, a.half / 2, a.half - 32]) pave(150, 24, a.x + 95, a.z + z, 1);
    pave(230, ai ? 420 : 900, a.x + 290, a.z + 60, 1);
    const yel = paveMat({ color: srgb('#d8a417') }, 4);
    ground(.5, L - 40, a.x + 170, y, a.z, yel, .04);
    for (const z of [-a.half + 32, -a.half / 2, 0, a.half / 2, a.half - 32]) ground(144, .5, a.x + 98, y, a.z + z, yel, .04);

    // buildings
    const bx = a.x + 440;
    if (!ai) {
      box(46, 16, 430, bx, y, a.z + 60, wall); box(47, 7, 426, bx - .6, y + 5, a.z + 60, glass); box(58, 1.6, 446, bx, y + 16, a.z + 60, roof);
      for (let i = -2; i <= 2; i++) { box(56, 5, 5, bx - 48, y + 4.2, a.z + 60 + i * 86, wallDark); box(4, 4.2, 4, bx - 72, y, a.z + 60 + i * 86, wallDark); }
    } else box(30, 9, 90, bx, y, a.z + 60, wall);
    for (let i = 0; i < (ai ? 2 : 4); i++) {
      const m = new THREE.Mesh(new THREE.CylinderGeometry(34, 34, 62, 28, 1, false, 0, Math.PI), hangar); m.rotation.set(Math.PI / 2, -Math.PI / 2, 0, 'YXZ'); m.rotation.set(0, 0, Math.PI / 2); m.scale.y = 1;
      m.position.set(bx + 10, y, a.z + (ai ? 260 : 420) + i * 84); m.castShadow = true; scene.add(m);
      box(1, 21, 46, bx - 21.3, y, m.position.z, wallDark);
    }
    const tx = a.x + 330, tz = a.z + (ai ? -160 : 150) - (ai ? 0 : 290);
    const shaft = new THREE.Mesh(new THREE.CylinderGeometry(4.5, 6, 40, 16), wall); shaft.position.set(tx + 60, y + 20, tz); shaft.castShadow = true; scene.add(shaft);
    const cab = new THREE.Mesh(new THREE.CylinderGeometry(9.5, 7, 7, 12), glass); cab.position.set(tx + 60, y + 43, tz); scene.add(cab);
    const cap = new THREE.Mesh(new THREE.CylinderGeometry(10.5, 10.5, 1.2, 12), roof); cap.position.set(tx + 60, y + 47, tz); scene.add(cap);
    glow.push([tx + 60, y + 50, tz, '#ff4030']);

    // runway, taxiway and approach lights
    for (let z = -a.half; z <= a.half; z += 60) { const amber = Math.abs(z) > a.half - 600; for (const s of [-1, 1]) runwayLights.push([a.x + s * 27.5, y + .5, a.z + z, amber ? '#ffd890' : '#fff2d8']); runwayLights.push([a.x + 157, y + .4, a.z + z, '#3a6cff'], [a.x + 183, y + .4, a.z + z, '#3a6cff']); }
    for (const s of [-1, 1]) {
      for (let x = -26; x <= 26; x += 4) runwayLights.push([a.x + x, y + .5, a.z + s * (a.half + 4), '#38ff7a']);
      for (let d = 60; d <= 900; d += 30) { const gy = Math.max(World.height(a.x, a.z + s * (a.half + d)), 0) + 1.5, wide = d === 300 ? 7 : 2; for (let x = -wide; x <= wide; x++) runwayLights.push([a.x + x * 3, Math.max(gy, y), a.z + s * (a.half + d), '#ffffff']); }
    }
  });
  lightPoints(scene, runwayLights, 5); lightPoints(scene, glow, 5, true);

  // Four approach slope lights beside each threshold: red means low, white means high.
  const slope = [];
  for (const a of AIRPORTS) for (const s of [-1, 1]) for (let i = 0; i < 4; i++) slope.push([a.x - s * (42 + i * 9), a.elev + 1, a.z + s * (a.half - 300), '#ffffff']);
  const sp = lightPoints(scene, slope, 4.2, true), col = sp.geometry.attributes.col;
  World.updateSlopeLights = cam => {
    let k = 0;
    for (const a of AIRPORTS) for (const s of [-1, 1]) {
      const ang = Math.atan2(cam.y - a.elev, Math.max(1, (cam.z - (a.z + s * (a.half - 300))) * s)) / RAD;
      for (let i = 0; i < 4; i++) { const w = ang > 2.5 + i * .33; col.setXYZ(k++, w ? 1 : 1, w ? .95 : .03, w ? .85 : .02); }
    }
    col.needsUpdate = true;
  };
};

// ---------------------------------------------------------------- city
World.buildings = [];
World.buildCity = scene => {
  const r = rng(7), list = [];
  for (let i = -13; i <= 13; i++) for (let j = -11; j <= 11; j++) {
    const bx = CITY.x + (i + .5) * 110, bz = CITY.z + (j + .5) * 130, d = Math.hypot(bx - CITY.x, bz - CITY.z);
    if (d > CITY.r - 380 || r() < .07) continue;
    const core = Math.exp(-((d / 420) ** 2)), split = r() < .3 + core * .4 ? 1 : 2;
    for (let k = 0; k < split; k++) {
      const w = split === 1 ? 45 + r() * 32 : 26 + r() * 14, dp = 40 + r() * 48, h = 10 + r() * 24 + core * (30 + r() * r() * 190);
      list.push([bx + (split === 1 ? 0 : (k ? 22 : -22)), bz + (r() - .5) * 12, w, dp, h, r()]);
      if (h > 90) list.push([bx, bz, w * .6, dp * .6, h * 1.22, r()]);
    }
  }
  for (let k = 0; k < 420; k++) { const a = r() * 6.283, d = CITY.r - 350 + r() * 1000, x = CITY.x + Math.cos(a) * d, z = CITY.z + Math.sin(a) * d, h = World.height(x, z); if (h > 5 && h < 90) list.push([x, z, 9 + r() * 9, 9 + r() * 9, 5 + r() * 6, r()]); }
  const mat = new THREE.MeshStandardMaterial({ roughness: .55, metalness: .05 }); mat.userData.key = 'city';
  hazy(mat, s => {
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vP,vN2; varying float vS;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvec3 sc=vec3(length(instanceMatrix[0].xyz),length(instanceMatrix[1].xyz),length(instanceMatrix[2].xyz)); vP=position*sc; vN2=normal; vS=instanceMatrix[3].x*.137+instanceMatrix[3].z*.071;');
    s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vP,vN2; varying float vS; float h2(vec2 p){return fract(sin(dot(p,vec2(12.98,78.23)))*43758.5);} float win,lit;')
      .replace('#include <color_fragment>', `#include <color_fragment>
        float u=abs(vN2.x)>.5?vP.z:vP.x; vec2 q=vec2(u/3.4,vP.y/3.7), f=fract(q); float wall=step(abs(vN2.y),.5);
        float fade=1.-smoothstep(900.,2600.,distance(vHazeW,cameraPosition));
        win=wall*step(.14,f.x)*step(f.x,.86)*step(.22,f.y)*step(f.y,.84)*step(3.,vP.y); win=mix(wall*.42,win,fade);
        lit=mix(step(.55,h2(floor(q/vec2(4.,2.))+floor(vS)))*1.5,step(.6,h2(floor(q)+floor(vS))),fade);
        diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.035,.055,.075),win*.88); diffuseColor.rgb*=1.-.6*night;`)
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor=mix(roughnessFactor,.12,win*fade);')
      .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance+=win*lit*night*vec3(1.,.66,.32)*1.3;');
  });
  const g = new THREE.BoxGeometry(1, 1, 1); g.translate(0, .5, 0);
  const m = new THREE.InstancedMesh(g, mat, list.length), M = new THREE.Matrix4(), c = new THREE.Color();
  const tones = ['#b9b4aa', '#8e979f', '#a58f7c', '#6f7d8a', '#cfd2d2', '#7f6a5c'], red = [];
  list.forEach((b, i) => {
    const y = World.height(b[0], b[1]) - .5; M.makeScale(b[2], b[4], b[3]); M.setPosition(b[0], y, b[1]); m.setMatrixAt(i, M);
    m.setColorAt(i, c.copy(srgb(tones[Math.floor(b[5] * 6)]))); if (b[4] > 95) red.push([b[0], y + b[4] + 3, b[1], '#ff3020']);
    World.buildings.push([b[0], b[1], b[2] / 2, b[3] / 2, y + b[4]]);
  });
  m.frustumCulled = false; scene.add(m); lightPoints(scene, red, 7, true);
};
World.hitsBuilding = p => p.y < 320 && Math.hypot(p.x - CITY.x, p.z - CITY.z) < 3000 && World.buildings.some(b => p.y < b[4] + 3 && Math.abs(p.x - b[0]) < b[2] + 12 && Math.abs(p.z - b[1]) < b[3] + 12);

// ---------------------------------------------------------------- trees, replanted around the camera from fixed seeds
World.buildTrees = scene => {
  const MAX = 9000, C = 260, R = 2100;
  const cone = (r, h, y) => { const g = new THREE.ConeGeometry(r, h, 6, 1, true); g.translate(0, y, 0); return g; };
  const merge = gs => { const p = [], n = [], ix = []; let o = 0; for (const g of gs) { p.push(...g.attributes.position.array); n.push(...g.attributes.normal.array); ix.push(...[...g.index.array].map(i => i + o)); o += g.attributes.position.count; } const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(n, 3)); g.setIndex(ix); return g; };
  const m = new THREE.InstancedMesh(merge([cone(.34, .62, .42), cone(.23, .5, .75)]), std('#ffffff', 1, 0, { side: THREE.DoubleSide }), MAX);
  m.instanceMatrix.setUsage(THREE.DynamicDrawUsage); m.frustumCulled = false; m.setColorAt(0, new THREE.Color()); scene.add(m);
  let ci = 1e9, cj = 1e9; const cells = new Map(), M = new THREE.Matrix4(), c = new THREE.Color();
  const plant = (i, j) => {
    const key = i + ',' + j; if (cells.has(key)) return cells.get(key);
    const r = rng(i * 7919 + j * 104729), out = [], cx = (i + .5) * C, cz = (j + .5) * C;
    const f = World.fbm(cx / 1400 + 5, cz / 1400 + 2, 3), n = Math.round(clamp(12 + f * 95, 2, 44));
    for (let k = 0; k < n; k++) {
      const x = (i + r()) * C, z = (j + r()) * C, h = World.height(x, z), s = 7 + r() * 10, t = r();
      if (h < 7 || h > 1050) continue;
      if (AIRPORTS.some(a => Math.abs(x - a.x) < 540 && Math.abs(z - a.z) < a.half + 1000 && (Math.abs(z - a.z) < a.half + 400 || Math.abs(x - a.x) < 170))) continue;
      if (Math.hypot(x - CITY.x, z - CITY.z) < CITY.r - 250) continue;
      if (Math.abs(World.height(x + 20, z) - h) + Math.abs(World.height(x, z + 20) - h) > 24) continue;
      out.push([x, h - .5, z, s, t]);
    }
    if (cells.size > 900) cells.clear(); cells.set(key, out); return out;
  };
  World.updateTrees = cam => {
    const i0 = Math.floor(cam.x / C), j0 = Math.floor(cam.z / C); if (i0 === ci && j0 === cj) return; ci = i0; cj = j0;
    let k = 0; const w = Math.ceil(R / C);
    for (let ring = 0; ring <= w; ring++) for (let i = -ring; i <= ring; i++) for (let j = -ring; j <= ring; j++) {
      if (Math.max(Math.abs(i), Math.abs(j)) !== ring || i * i + j * j > w * w) continue;
      for (const t of plant(i0 + i, j0 + j)) { if (k >= MAX) break; M.makeScale(t[3] * .85, t[3], t[3] * .85); M.setPosition(t[0], t[1], t[2]); m.setMatrixAt(k, M); m.setColorAt(k++, c.setRGB(.028 + t[4] * .035, .062 + t[4] * .05, .02 + t[4] * .012)); }
    }
    m.count = k; m.instanceMatrix.needsUpdate = true; m.instanceColor.needsUpdate = true;
  };
};

// ---------------------------------------------------------------- light and weather presets
const TIMES = {
  day: { el: 38, az: 130, sun: [3.5, 3.25, 2.9], zen: [.045, .16, .50], hor: [.44, .62, .84], glow: [.7, .6, .42], night: 0 },
  sunset: { el: 5.5, az: 236, sun: [3.6, 1.75, .72], zen: [.075, .13, .30], hor: [.80, .43, .24], glow: [1.7, .68, .2], night: .3 },
  night: { el: 34, az: 150, sun: [.42, .52, .8], zen: [.004, .009, .026], hor: [.022, .036, .068], glow: [.02, .025, .04], night: 1 }
};
const WEATHER = {
  clear: { haze: 4.6e-5, over: 0, clouds: 34, base: 1500, wind: 3, gust: .15 },
  cloudy: { haze: 7.5e-5, over: .35, clouds: 92, base: 1050, wind: 6, gust: .4 },
  fog: { haze: 5.5e-4, over: .8, clouds: 0, base: 900, wind: 1, gust: .05 },
  storm: { haze: 1.9e-4, over: 1, clouds: 100, base: 800, wind: 11, gust: 1.25 }
};
World.setAtmosphere = (timeKey, weatherKey) => {
  const t = TIMES[timeKey], w = WEATHER[weatherKey], e = t.el * RAD, a = t.az * RAD, o = w.over;
  U.sunDir.value.set(Math.sin(a) * Math.cos(e), Math.sin(e), -Math.cos(a) * Math.cos(e));
  const grey = c => { const l = c[0] * .3 + c[1] * .5 + c[2] * .2; return c.map(v => lerp(v, l * (weatherKey === 'storm' ? .5 : .85), o)); };
  U.zen.value.setRGB(...lerp3(grey(t.zen), grey(t.hor), o * .55)); U.hor.value.setRGB(...grey(t.hor));
  U.sunCol.value.setRGB(...t.sun.map(v => v * (1 - o * .82))); U.glow.value.setRGB(...t.glow.map(v => v * (1 - o)));
  U.night.value = Math.max(t.night, weatherKey === 'storm' ? .35 : weatherKey === 'fog' ? .25 : 0); U.overcast.value = o; U.haze.value = w.haze;
  World.setClouds(w.clouds, w.base);
  for (const l of lightGroups) l.m.uniforms.k.value = l.always ? 1 : lerp(.1, 2.2, clamp(U.night.value * 1.6, 0, 1));
  return { t, w };
};
const lerp3 = (a, b, k) => a.map((v, i) => lerp(v, b[i], k));
