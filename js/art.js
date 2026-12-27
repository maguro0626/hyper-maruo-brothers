// ============================================================
// art.js — visual system: per-world atmosphere, toon materials
// with rim light, procedural canvas textures, gradient sky shader,
// faceted/jittered geometry helpers, glow sprites, outlines.
// Techniques mapped from research in RESEARCH.md (graphics section).
// ============================================================
import * as THREE from 'three';

// Semantic colours are constant across worlds (readability):
export const SEMANTIC = { gold: 0xffc93d, danger: 0xff5c5c, mint: 0x2ee6a8, ink: 0x2e2440 };

// Per-world atmosphere. zenith/mid/horizon drive the sky dome,
// fog == horizon so distant geometry melts into the sky.
export const ATMOSPHERES = {
  1: { zenith: 0x2f96e0, mid: 0x6fc7ee, horizon: 0xc9f2dc, fog: 0xbfe8d8,
       top: 0x6ed67a, side: 0x9c6b45, under: 0x5e4a6b, accent: 0xff6b6b,
       sun: 0xfff3d6, sunI: 2.7, hemiSky: 0xbfe9ff, hemiGround: 0x7a6a9e, hemiI: 0.95,
       fill: 0x9fd4ff, exposure: 1.05, cloudLit: 0xffffff, cloudMid: 0xd6ecfa, cloudShade: 0x8fb8d8,
       leaf: 0x2fae5f, leaf2: 0x7ed957, trunk: 0x7a5230, ambient: 0xfff6b8, ambientKind: 'pollen',
       surface: 'grass', bodyTex: 'dirt', night: 0, tint: 'rgba(120,220,255,0.05)' },
  2: { zenith: 0x5b4b9e, mid: 0xe86a7a, horizon: 0xffb36b, fog: 0xffb36b,
       top: 0xf2c078, side: 0xb85c48, under: 0x6b3a5a, accent: 0x2ec4b6,
       sun: 0xffc98a, sunI: 2.6, hemiSky: 0xffc4a8, hemiGround: 0x6b4a7a, hemiI: 0.9,
       fill: 0x8a7ae0, exposure: 1.14, cloudLit: 0xffe3c2, cloudMid: 0xffb3a0, cloudShade: 0xc97a9e,
       leaf: 0xe87a4e, leaf2: 0xf2a65a, trunk: 0x6b4230, ambient: 0xffd9a0, ambientKind: 'petals',
       surface: 'sand', bodyTex: 'rock', night: 0, tint: 'rgba(255,150,90,0.07)' },
  3: { zenith: 0x6fb7e8, mid: 0xbdebfa, horizon: 0xeffcff, fog: 0xeffcff,
       top: 0xf7fdff, side: 0x7fc8e8, under: 0x4a6fa5, accent: 0xff7a9e,
       sun: 0xffffff, sunI: 2.5, hemiSky: 0xd8f4ff, hemiGround: 0x8a9ec9, hemiI: 1.0,
       fill: 0xa8d8ff, exposure: 1.1, cloudLit: 0xffffff, cloudMid: 0xe4f4ff, cloudShade: 0xaecfe8,
       leaf: 0x3a7ca8, leaf2: 0xdff4ff, trunk: 0x5a4632, ambient: 0xffffff, ambientKind: 'snow',
       surface: 'snow', bodyTex: 'ice', night: 0, tint: 'rgba(170,225,255,0.06)' },
  4: { zenith: 0x2e8fc7, mid: 0x7fd1d8, horizon: 0xffe8c2, fog: 0xffe8c2,
       top: 0xe8b87a, side: 0x7a4e35, under: 0x3a5a6b, accent: 0xe94f4f,
       sun: 0xfff0d0, sunI: 2.7, hemiSky: 0xbdeeda, hemiGround: 0x5a7a8a, hemiI: 0.95,
       fill: 0x8fd8e8, exposure: 1.12, cloudLit: 0xffffff, cloudMid: 0xd8f2ec, cloudShade: 0x9ec9c9,
       leaf: 0x2fae7a, leaf2: 0x58c96b, trunk: 0x8a6238, ambient: 0xfff2c9, ambientKind: 'pollen',
       surface: 'wood', bodyTex: 'wood', night: 0, tint: 'rgba(110,220,210,0.05)', water: 0x1fa8b8 },
  5: { zenith: 0x7fb2e5, mid: 0xc9b8f0, horizon: 0xffe3f0, fog: 0xffe3f0,
       top: 0xfff7ec, side: 0xb8a6d9, under: 0x6b5e9e, accent: 0xffb340,
       sun: 0xfff2e0, sunI: 2.55, hemiSky: 0xe3dcff, hemiGround: 0x7a6a9e, hemiI: 0.95,
       fill: 0xb8c9ff, exposure: 1.12, cloudLit: 0xffffff, cloudMid: 0xf0e8ff, cloudShade: 0xb8aed9,
       leaf: 0x9a7fd0, leaf2: 0xffb3d9, trunk: 0x6b5e7a, ambient: 0xffe9b8, ambientKind: 'embers',
       surface: 'metal', bodyTex: 'metal', night: 0, tint: 'rgba(220,190,255,0.06)' },
  6: { zenith: 0x141b4d, mid: 0x3a3670, horizon: 0x7a5ea8, fog: 0x463e7a,
       top: 0x4fae9b, side: 0x3d4470, under: 0x23284d, accent: 0xffd166,
       sun: 0xbcd2ff, sunI: 1.9, hemiSky: 0x5a6ab8, hemiGround: 0x2e2a55, hemiI: 0.85,
       fill: 0x7a8ae0, exposure: 1.16, cloudLit: 0x8a94c9, cloudMid: 0x5a5e9e, cloudShade: 0x353a6b,
       leaf: 0x3a8a7a, leaf2: 0x7a6fd0, trunk: 0x3d3555, ambient: 0xffe98a, ambientKind: 'fireflies',
       surface: 'stone', bodyTex: 'stone', night: 1, tint: 'rgba(90,80,200,0.08)' },
};
export const atmoOf = world => ATMOSPHERES[world] || ATMOSPHERES[1];

// ---------- toon gradient ramps ----------
function rampTexture(values) {
  const data = new Uint8Array(values);
  const tex = new THREE.DataTexture(data, values.length, 1, THREE.RedFormat);
  tex.minFilter = tex.magFilter = THREE.NearestFilter;
  tex.generateMipmaps = false;
  tex.needsUpdate = true;
  return tex;
}
export const RAMPS = {
  main: rampTexture([95, 95, 165, 255]),
  soft: rampTexture([150, 150, 205, 255]),
  character: rampTexture([80, 155, 255]),
};

const rimUniform = { value: new THREE.Color(0xcfe9ff) };
export const sharedTime = { value: 0 };

// Toon material factory: cel ramp + fresnel rim via onBeforeCompile.
// opts: { ramp:'main'|'soft'|'character', rim:0..1, map, emissive,
//         emissiveIntensity, transparent, opacity, vertexColors, flat }
export function toon(color, opts = {}) {
  const { ramp = 'main', rim = 0.22, ...rest } = opts;
  const m = new THREE.MeshToonMaterial({
    color, gradientMap: RAMPS[ramp] || RAMPS.main, ...rest,
  });
  if (rim > 0) {
    m.onBeforeCompile = shader => {
      shader.uniforms.uRimColor = rimUniform;
      shader.uniforms.uRimStrength = { value: rim };
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>',
          '#include <common>\nuniform vec3 uRimColor; uniform float uRimStrength;')
        .replace('#include <opaque_fragment>', `
          {
            vec3 rimViewDir = normalize( vViewPosition );
            float rimF = pow( 1.0 - saturate( dot( normal, rimViewDir ) ), 3.0 );
            outgoingLight += uRimColor * rimF * uRimStrength;
          }
          #include <opaque_fragment>`);
    };
    m.customProgramCacheKey = () => 'toon-rim';
  }
  return m;
}
export function setRimColor(hex) { rimUniform.value.set(hex); }

// Wind sway patch for instanced grass (bend by local Y + instance pos).
export function addWindSway(material, amount = 0.09) {
  material.onBeforeCompile = shader => {
    shader.uniforms.uTime = sharedTime;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nuniform float uTime;')
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        #ifdef USE_INSTANCING
          float swayPhase = instanceMatrix[3][0] * 1.7 + instanceMatrix[3][2] * 2.3;
          transformed.x += sin( uTime * 2.6 + swayPhase ) * ${amount.toFixed(3)}
            * smoothstep( 0.0, 0.55, position.y );
        #endif`);
  };
  material.customProgramCacheKey = () => 'toon-wind';
  return material;
}

// ---------- procedural canvas textures (256px, tintable) ----------
// Drawn mostly light/grey so instance/material colour tints them.
function makeTexture(draw) {
  const c = document.createElement('canvas'); c.width = c.height = 256;
  draw(c.getContext('2d'), 256);
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}
let _seed = 7;
const rnd = () => { _seed = (_seed * 16807) % 2147483647; return (_seed - 1) / 2147483646; };
function speckle(ctx, s, n, colors, rMin, rMax) {
  for (let i = 0; i < n; i++) {
    ctx.fillStyle = colors[Math.floor(rnd() * colors.length)];
    const r = rMin + rnd() * (rMax - rMin);
    ctx.beginPath(); ctx.arc(rnd() * s, rnd() * s, r, 0, 7); ctx.fill();
  }
}
export const TEXTURES = {};
export function initTextures() {
  if (TEXTURES.grass) return TEXTURES;
  _seed = 1234;
  TEXTURES.grass = makeTexture((x, s) => {
    x.fillStyle = '#f4fff0'; x.fillRect(0, 0, s, s);
    speckle(x, s, 900, ['rgba(30,110,40,.20)', 'rgba(255,255,255,.5)', 'rgba(20,90,30,.16)'], 1, 3.4);
    x.strokeStyle = 'rgba(25,100,35,.35)'; x.lineWidth = 1.6;
    for (let i = 0; i < 260; i++) {
      const px = rnd() * s, py = rnd() * s;
      x.beginPath(); x.moveTo(px, py); x.lineTo(px + (rnd() - 0.5) * 5, py - 5 - rnd() * 6); x.stroke();
    }
  });
  TEXTURES.dirt = makeTexture((x, s) => {
    x.fillStyle = '#f7ead9'; x.fillRect(0, 0, s, s);
    speckle(x, s, 520, ['rgba(90,55,25,.28)', 'rgba(255,255,255,.4)', 'rgba(70,40,20,.2)'], 1.5, 5);
    x.fillStyle = 'rgba(80,50,25,.16)';
    for (let y = 30; y < s; y += 52) x.fillRect(0, y, s, 9);
  });
  TEXTURES.rock = makeTexture((x, s) => {
    x.fillStyle = '#f2e8e2'; x.fillRect(0, 0, s, s);
    speckle(x, s, 380, ['rgba(80,45,35,.26)', 'rgba(255,255,255,.45)'], 2, 7);
    x.strokeStyle = 'rgba(70,40,30,.3)'; x.lineWidth = 2.4;
    for (let i = 0; i < 15; i++) {
      x.beginPath(); let px = rnd() * s, py = rnd() * s; x.moveTo(px, py);
      for (let j = 0; j < 4; j++) { px += (rnd() - 0.5) * 70; py += rnd() * 42; x.lineTo(px, py); }
      x.stroke();
    }
  });
  TEXTURES.snow = makeTexture((x, s) => {
    x.fillStyle = '#ffffff'; x.fillRect(0, 0, s, s);
    speckle(x, s, 420, ['rgba(150,200,235,.28)', 'rgba(255,255,255,.9)'], 1, 3);
  });
  TEXTURES.sand = makeTexture((x, s) => {
    x.fillStyle = '#fff6e0'; x.fillRect(0, 0, s, s);
    speckle(x, s, 1000, ['rgba(180,120,50,.22)', 'rgba(255,255,255,.5)'], 0.8, 2.2);
    x.strokeStyle = 'rgba(190,130,60,.22)'; x.lineWidth = 3;
    for (let y = 18; y < s; y += 42) {
      x.beginPath();
      for (let px = 0; px <= s; px += 16) x.lineTo(px, y + Math.sin(px * 0.09) * 5);
      x.stroke();
    }
  });
  TEXTURES.wood = makeTexture((x, s) => {
    x.fillStyle = '#f8ecd8'; x.fillRect(0, 0, s, s);
    for (let p = 0; p < 4; p++) {
      x.fillStyle = p % 2 ? 'rgba(150,100,55,.14)' : 'rgba(255,255,255,.16)';
      x.fillRect(0, p * 64, s, 64);
      x.fillStyle = 'rgba(90,55,25,.55)'; x.fillRect(0, p * 64, s, 4);
      x.strokeStyle = 'rgba(130,85,45,.3)'; x.lineWidth = 1.6;
      for (let i = 0; i < 7; i++) {
        const y = p * 64 + 9 + rnd() * 48;
        x.beginPath(); x.moveTo(0, y);
        x.bezierCurveTo(s * 0.3, y + (rnd() - 0.5) * 7, s * 0.7, y + (rnd() - 0.5) * 7, s, y);
        x.stroke();
      }
      x.fillStyle = 'rgba(70,45,25,.7)';
      x.beginPath(); x.arc(18, p * 64 + 32, 3.4, 0, 7); x.arc(s - 18, p * 64 + 32, 3.4, 0, 7); x.fill();
    }
  });
  TEXTURES.stone = makeTexture((x, s) => {
    x.fillStyle = '#e9e7f4'; x.fillRect(0, 0, s, s);
    const bh = 42, bw = 84;
    for (let row = 0; row * bh < s; row++) {
      for (let col = -1; col * bw < s; col++) {
        const ox = col * bw + (row % 2 ? bw / 2 : 0);
        x.fillStyle = `rgba(${120 + rnd() * 50},${115 + rnd() * 40},${165 + rnd() * 45},.28)`;
        x.fillRect(ox + 3, row * bh + 3, bw - 6, bh - 6);
      }
    }
    x.strokeStyle = 'rgba(45,40,80,.45)'; x.lineWidth = 4;
    for (let y = 0; y <= s; y += bh) { x.beginPath(); x.moveTo(0, y); x.lineTo(s, y); x.stroke(); }
    speckle(x, s, 260, ['rgba(60,55,110,.2)', 'rgba(255,255,255,.4)'], 1, 3);
  });
  TEXTURES.metal = makeTexture((x, s) => {
    x.fillStyle = '#f4f1fa'; x.fillRect(0, 0, s, s);
    x.strokeStyle = 'rgba(90,80,140,.5)'; x.lineWidth = 4;
    x.strokeRect(4, 4, s - 8, s - 8);
    x.beginPath(); x.moveTo(s / 2, 0); x.lineTo(s / 2, s); x.stroke();
    x.fillStyle = 'rgba(80,70,130,.65)';
    for (const [px, py] of [[24, 24], [s - 24, 24], [24, s - 24], [s - 24, s - 24], [s / 2, 24], [s / 2, s - 24]]) {
      x.beginPath(); x.arc(px, py, 6, 0, 7); x.fill();
    }
    speckle(x, s, 200, ['rgba(120,110,170,.18)', 'rgba(255,255,255,.5)'], 1, 3);
  });
  TEXTURES.ice = makeTexture((x, s) => {
    x.fillStyle = '#f4fcff'; x.fillRect(0, 0, s, s);
    x.strokeStyle = 'rgba(90,170,220,.5)'; x.lineWidth = 2;
    for (let i = 0; i < 12; i++) {
      x.beginPath(); let px = rnd() * s, py = rnd() * s; x.moveTo(px, py);
      for (let j = 0; j < 5; j++) { px += (rnd() - 0.5) * 90; py += (rnd() - 0.5) * 90; x.lineTo(px, py); }
      x.stroke();
    }
    speckle(x, s, 240, ['rgba(255,255,255,.9)', 'rgba(140,205,245,.3)'], 1, 3.4);
  });
  return TEXTURES;
}

// ---------- glow sprite texture ----------
let _glowTex = null;
export function glowTexture() {
  if (_glowTex) return _glowTex;
  const c = document.createElement('canvas'); c.width = c.height = 128;
  const x = c.getContext('2d');
  const g = x.createRadialGradient(64, 64, 2, 64, 64, 64);
  g.addColorStop(0, 'rgba(255,255,255,1)');
  g.addColorStop(0.32, 'rgba(255,255,255,.55)');
  g.addColorStop(1, 'rgba(255,255,255,0)');
  x.fillStyle = g; x.fillRect(0, 0, 128, 128);
  _glowTex = new THREE.CanvasTexture(c);
  _glowTex.colorSpace = THREE.SRGBColorSpace;
  return _glowTex;
}
export function makeGlow(color, scale, opacity = 0.75) {
  const sp = new THREE.Sprite(new THREE.SpriteMaterial({
    map: glowTexture(), color, transparent: true, opacity,
    blending: THREE.AdditiveBlending, depthWrite: false, fog: false,
  }));
  sp.scale.setScalar(scale);
  return sp;
}

// ---------- geometry helpers ----------
const hash3 = (x, y, z) => {
  const s = Math.sin(x * 127.1 + y * 311.7 + z * 74.7) * 43758.5453;
  return s - Math.floor(s);
};
// Faceted jitter: same rounded position => same offset (seam-safe).
export function jitterGeometry(geo, amount, keepY = null) {
  const g = geo.index ? geo.toNonIndexed() : geo;
  const pos = g.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i);
    if (keepY !== null && y > keepY) continue;
    const rx = Math.round(x * 40) / 40, ry = Math.round(y * 40) / 40, rz = Math.round(z * 40) / 40;
    pos.setXYZ(i,
      x + (hash3(rx, ry, rz) - 0.5) * amount,
      y + (hash3(ry, rz, rx) - 0.5) * amount * 0.7,
      z + (hash3(rz, rx, ry) - 0.5) * amount);
  }
  g.computeVertexNormals();
  return g;
}
// Vertex-colour gradient by local Y (top..bottom multipliers, greyscale
// so material/instance colour tints it). Optional warm-top/cool-bottom.
export function shadeByY(geo, topMul, bottomMul, warm = null, cool = null) {
  const pos = geo.attributes.position;
  geo.computeBoundingBox();
  const { min, max } = geo.boundingBox;
  const colors = new Float32Array(pos.count * 3);
  const cTop = new THREE.Color(warm ?? 0xffffff).multiplyScalar(topMul);
  const cBot = new THREE.Color(cool ?? 0xffffff).multiplyScalar(bottomMul);
  const c = new THREE.Color();
  for (let i = 0; i < pos.count; i++) {
    const t = THREE.MathUtils.clamp((pos.getY(i) - min.y) / Math.max(0.001, max.y - min.y), 0, 1);
    c.copy(cBot).lerp(cTop, t);
    colors[i * 3] = c.r; colors[i * 3 + 1] = c.g; colors[i * 3 + 2] = c.b;
  }
  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  return geo;
}
// Tapered floating-island underside (lathe, strata shading, faceted).
export function islandUndersideGeometry() {
  const pts = [];
  const profile = [[0.5, 0], [0.47, -0.16], [0.4, -0.34], [0.3, -0.55], [0.19, -0.74], [0.09, -0.9], [0.001, -1]];
  for (const [r, y] of profile) pts.push(new THREE.Vector2(r, y));
  let g = new THREE.LatheGeometry(pts, 9);
  g = jitterGeometry(g, 0.045, -0.02);
  // strata bands + AO darkening toward the tip (greyscale multipliers)
  const pos = g.attributes.position;
  const colors = new Float32Array(pos.count * 3);
  for (let i = 0; i < pos.count; i++) {
    const y = pos.getY(i);
    const band = Math.floor(-y * 5) % 2 ? 0.86 : 1.0;
    const ao = 0.42 + 0.58 * THREE.MathUtils.clamp(1 + y, 0, 1);
    const v = band * ao;
    colors[i * 3] = v; colors[i * 3 + 1] = v * 0.96; colors[i * 3 + 2] = v * 1.06;
  }
  g.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  return g;
}
// Puffy faceted cloud blob.
export function cloudGeometry() {
  const g = jitterGeometry(new THREE.IcosahedronGeometry(1, 1), 0.22);
  return shadeByY(g, 1.0, 0.6, 0xffffff, 0xa9c2e4);
}
// Inverted-hull outline child for hero/enemies/pickups.
const outlineMat = new THREE.MeshBasicMaterial({ color: SEMANTIC.ink, side: THREE.BackSide });
export function addOutline(mesh, scale = 1.08) {
  const o = new THREE.Mesh(mesh.geometry, outlineMat);
  o.scale.setScalar(scale);
  o.castShadow = o.receiveShadow = false;
  mesh.add(o);
  return o;
}

// ---------- sky dome shader ----------
export function makeSkyMaterial() {
  return new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false, fog: false,
    uniforms: {
      uZenith: { value: new THREE.Color(0x3fa7e8) },
      uMid: { value: new THREE.Color(0x8fd8f2) },
      uHorizon: { value: new THREE.Color(0xd8f6e8) },
      uSunDir: { value: new THREE.Vector3(0.45, 0.42, -0.79).normalize() },
      uSunColor: { value: new THREE.Color(0xfff3d6) },
      uNight: { value: 0 },
      uTime: sharedTime,
    },
    vertexShader: `
      varying vec3 vDir;
      void main() {
        vDir = normalize(position);
        vec4 mv = modelViewMatrix * vec4(position, 1.0);
        gl_Position = projectionMatrix * mv;
      }`,
    fragmentShader: `
      varying vec3 vDir;
      uniform vec3 uZenith; uniform vec3 uMid; uniform vec3 uHorizon;
      uniform vec3 uSunDir; uniform vec3 uSunColor;
      uniform float uNight; uniform float uTime;
      float hash(vec2 p){ return fract(sin(dot(p, vec2(127.1,311.7))) * 43758.5453); }
      void main() {
        vec3 d = normalize(vDir);
        float h = clamp(d.y, -1.0, 1.0);
        vec3 col = mix(uHorizon, uMid, smoothstep(-0.38, 0.04, h));
        col = mix(col, uZenith, pow(smoothstep(0.05, 0.72, h), 0.8));
        float sunAmt = max(dot(d, normalize(uSunDir)), 0.0);
        col += uSunColor * (pow(sunAmt, 220.0) * 1.5          // disc
                          + pow(sunAmt, 18.0) * 0.38          // halo
                          + pow(sunAmt, 3.0) * 0.12);         // warm wash
        if (uNight > 0.5) { // crescent moon opposite-ish the key light
          vec3 moonDir = normalize(vec3(-0.42, 0.5, -0.76));
          float md = dot(d, moonDir);
          float disc = smoothstep(0.9993, 0.99965, md);
          float bite = smoothstep(0.9993, 0.99965,
            dot(d, normalize(moonDir + vec3(0.028, 0.012, 0.0))));
          col += vec3(0.98, 0.96, 0.88) * max(disc - bite * 0.92, 0.0) * 1.4;
          col += vec3(0.75, 0.8, 1.0) * pow(max(md, 0.0), 60.0) * 0.22;
        }
        col += (hash(gl_FragCoord.xy) - 0.5) / 255.0; // dither anti-banding
        gl_FragColor = vec4(col, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  });
}
export function applyAtmosphere(skyMat, atmo) {
  skyMat.uniforms.uZenith.value.set(atmo.zenith);
  skyMat.uniforms.uMid.value.set(atmo.mid);
  skyMat.uniforms.uHorizon.value.set(atmo.horizon);
  skyMat.uniforms.uSunColor.value.set(atmo.sun);
  skyMat.uniforms.uNight.value = atmo.night;
  setRimColor(atmo.night ? 0xaec4ff : 0xd8f2ff);
}

// Aurora ribbons (night / ice worlds): additive shader planes.
export function makeAuroraMaterial() {
  return new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, fog: false,
    blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
    uniforms: { uTime: sharedTime, uStrength: { value: 0.5 } },
    vertexShader: `
      varying vec2 vUv;
      void main(){ vUv = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
    fragmentShader: `
      varying vec2 vUv;
      uniform float uTime; uniform float uStrength;
      void main(){
        float wave = sin(vUv.x * 14.0 + uTime * 0.35) * 0.5
                   + sin(vUv.x * 5.0 - uTime * 0.22) * 0.5;
        float band = smoothstep(0.0, 0.45, vUv.y + wave * 0.14)
                   * smoothstep(1.0, 0.55, vUv.y + wave * 0.14);
        vec3 col = mix(vec3(0.15, 0.95, 0.6), vec3(0.55, 0.4, 1.0), vUv.y);
        float a = band * uStrength * (0.55 + 0.45 * sin(vUv.x * 40.0 + uTime * 0.8));
        gl_FragColor = vec4(col, a * 0.5);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  });
}

// Water surface shader (fresnel-ish sheen + moving sparkle stripes).
export function makeWaterMaterial(color) {
  return new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, fog: true,
    uniforms: THREE.UniformsUtils.merge([
      THREE.UniformsLib.fog,
      { uColor: { value: new THREE.Color(color) }, uTime: sharedTime },
    ]),
    vertexShader: `
      varying vec2 vUv; varying float vFogDepth;
      void main(){ vUv = uv;
        vec4 mv = modelViewMatrix * vec4(position, 1.0);
        vFogDepth = -mv.z;
        gl_Position = projectionMatrix * mv; }`,
    fragmentShader: `
      varying vec2 vUv; varying float vFogDepth;
      uniform vec3 uColor; uniform float uTime;
      uniform vec3 fogColor; uniform float fogNear; uniform float fogFar;
      void main(){
        float stripes = sin((vUv.x * 90.0) + sin(vUv.y * 60.0 + uTime * 0.7) * 2.0 + uTime * 1.4);
        float sparkle = smoothstep(0.86, 1.0, stripes) * 0.55;
        vec3 col = uColor * (0.82 + 0.18 * sin(vUv.y * 40.0 - uTime * 0.5)) + sparkle;
        float fogF = smoothstep(fogNear, fogFar, vFogDepth);
        col = mix(col, fogColor, fogF);
        gl_FragColor = vec4(col, 0.88);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  });
}
