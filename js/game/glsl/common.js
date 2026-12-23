// Trozos de GLSL que comparten los sombreadores: ruido, cielo, niebla, luces y materiales físicos.
// Las constantes en mayúsculas (CARS, LIGHTS…) las pone engine.js según el equipo.
export const HEAD = `#version 300 es
precision highp float;
precision highp int;
precision highp sampler2D;
precision highp usampler2D;
precision highp samplerCube;
precision highp sampler2DArray;
precision highp sampler2DShadow;
`;

export const NOISE = `
float hash(vec2 p) {
  vec3 q = fract(vec3(p.xyx) * .1031);
  q += dot(q, q.yzx + 33.33);
  return fract((q.x + q.y) * q.z);
}
float noise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  f = f * f * (3. - 2. * f);
  return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + 1.), f.x), f.y);
}
float fbm(vec2 p) {
  return noise(p) * .53 + noise(p * 2.13 + 7.1) * .29 + noise(p * 4.41 + 3.7) * .18;
}`;

/** Geometría del mundo y de los coches: la misma en la pasada de profundidad y en la de color. */
export const VERTEX_INPUT = `
layout(location=0) in vec3 aPosition;
layout(location=1) in float aMaterial;
layout(location=2) in vec3 aNormal;
layout(location=3) in float aShade; // oclusión calculada en Blender
layout(location=4) in vec2 aUv;
layout(location=5) in vec3 aColor;
layout(location=6) in vec4 iPlace; // posición y rumbo de la copia
layout(location=7) in vec4 iLook;  // tinte y semilla
layout(location=8) in vec4 iMore;  // rótulo, parte de ventanas encendidas y escala vertical
uniform float uScale; // las piezas guardan la posición en enteros
invariant gl_Position;
vec3 turn(vec3 v) {
  float c = cos(iPlace.w), s = sin(iPlace.w);
  return vec3(c * v.x - s * v.z, v.y, s * v.x + c * v.z);
}
vec3 placed() { return iPlace.xyz + turn(aPosition * uScale * vec3(1., iMore.z, 1.)); }`;

// Cielo de noche en ciudad: nubes bajas iluminadas desde abajo y, a lo lejos, torres entre la bruma
export const SKY = `
uniform vec3 uSky[3];
uniform vec4 uSkyOptions; // ciudad, luna, tiempo, altura de la cámara
vec3 skyColor(vec3 d) {
  float h = max(d.y, 0.);
  vec3 color = mix(uSky[2], uSky[1], smoothstep(0., .2, h));
  color = mix(color, uSky[0], smoothstep(.1, .6, h));
  float angle = atan(d.z, d.x);
  vec2 around = normalize(d.xz + 1e-5);
  vec2 drift = d.xz / (h + .28) * 1.5 + uSkyOptions.z * .004;
  float cloud = fbm(drift) * .7 + fbm(drift * 3.1 + 5.) * .3;
  float cover = smoothstep(.42, .78, cloud);
  color = mix(color, uSky[2] * (.35 + .9 * smoothstep(.5, .0, h)) * (.6 + .8 * fbm(drift * 2. + 9.)), cover * .75 * smoothstep(.0, .12, h));
  vec2 cell = vec2(angle * 170., d.y * 220.);
  float star = hash(floor(cell));
  if (star > .991 && h > .1) color += vec3(.5, .58, .7) * .5 * smoothstep(.3, .0, length(fract(cell) - .5)) * (.2 + .8 * hash(floor(cell) + 9.)) * smoothstep(.1, .4, h) * (1. - cover);
  if (uSkyOptions.y > 0.) {
    vec3 moon = normalize(vec3(.62, .34, .7));
    float a = distance(d, moon);
    color += vec3(.7, .76, .9) * (smoothstep(.031, .029, a) * (1.1 + fbm(d.xz * 60.)) * (1. - cover * .7) + .07 * exp(-a * 11.));
    for (int i = 0; i < 3; i++) { // sierras a contraluz
      float f = float(i);
      float ridge = .16 - f * .045 + .07 * (fbm(around * (2.4 + f * 1.3) + f * 9.) - .5) * 2. + .008 * noise(around * 90.);
      color = mix(color, uSky[1] * (.5 + f * .1) + uSky[2] * (.3 - f * .08), smoothstep(ridge + .002, ridge - .002, d.y));
    }
  }
  if (uSkyOptions.x > 0.) {
    for (int i = 0; i < 3; i++) {
      float f = float(i);
      float column = angle * (62. - f * 14.) + f * 17.3;
      float id = floor(column);
      float tall = hash(vec2(id, f * 3.1));
      float top = (.03 + .15 * tall * tall * tall + .02 * hash(vec2(id, 7.))) * (1.1 - f * .2) * uSkyOptions.x - .01;
      if (d.y > top) continue;
      vec2 window = vec2(fract(column) * 11., (d.y + .2) * 420.);
      float lit = step(.72, hash(floor(window) + id * 7.)) * step(.3, fract(window.x)) * step(.35, fract(window.y)) * step(.05, fract(column)) * step(fract(column), .95);
      vec3 tint = mix(vec3(1., .7, .42), vec3(.75, .88, 1.), step(.6, hash(vec2(id, f))));
      vec3 wall = mix(uSky[2] * .62, uSky[1] * .7, f / 3.);
      color = wall + tint * lit * (.05 + f * .05) * (.3 + hash(floor(window) + 3.));
      if (tall > .86 && abs(fract(column) - .5) < .03 && d.y > top - .003) color += vec3(1.6, .06, .05) * step(.5, fract(uSkyOptions.z * .4 + tall * 9.));
    }
  }
  return color;
}`;

export const FOG = `
uniform vec4 uHaze; // color y densidad
vec3 addHaze(vec3 color, vec3 world, vec3 eye) {
  float d = distance(world, eye);
  float amount = 1. - exp(-d * uHaze.a * (1. + .8 * exp(-max(world.y - eye.y + 2., 0.) * .12)));
  // la bruma cercana toma el color de lo que hay alrededor; la lejana, el del horizonte
  vec3 glow = textureLod(uMirror, (world - eye) / max(d, .01), 5.).rgb;
  return mix(color, mix(uHaze.rgb, min(glow, vec3(.3)), .45 * (1. - amount)), amount);
}`;

/** Luz física: lámparas fijas por rejilla, coches en marcha y espejo del entorno. */
export const LIGHTING = `
uniform sampler2D uLights;  // dos téxeles por luz: posición y alcance; color y cuánto apunta hacia abajo
uniform usampler2D uGrid;   // índices de las luces de cada casilla, de más a menos importante
uniform vec4 uGridArea;     // esquina, casillas por metro y columnas
uniform samplerCube uMirror;
uniform sampler2D uOcclusion;
uniform vec3 uEye, uAmbient;
uniform vec2 uPixel;
uniform int uLightLimit;
uniform vec4 uCarPlace[CARS]; // posición y rumbo
uniform vec4 uCarGlow[CARS];  // color del neón y brillo del freno
uniform float uCarFlame[CARS];
uniform int uCarCount, uSelf; // uSelf: el coche que se está pintando, que no se alumbra a sí mismo
uniform mat4 uBeam;           // lo que ven los faros del jugador, para sus sombras
uniform sampler2DShadow uBeamDepth;

struct Surface { vec3 p, n, v, albedo; float rough, metal, shade; };

vec3 specular(Surface s, vec3 l, vec3 f0, float spread) {
  float a = clamp(s.rough * s.rough + spread, .002, 1.);
  float tight = s.rough * s.rough / a; // una luz con tamaño reparte el brillo
  vec3 h = normalize(l + s.v + 1e-5);
  float nh = clamp(dot(s.n, h), 0., 1.), nl = max(dot(s.n, l), 0.), nv = max(dot(s.n, s.v), .02), lh = clamp(dot(l, h), 0., 1.);
  float a2 = a * a, d = nh * nh * (a2 - 1.) + 1.;
  float k = a * .5;
  float visible = .25 / ((nl * (1. - k) + k) * (nv * (1. - k) + k));
  return (f0 + (1. - f0) * pow(1. - lh, 5.)) * min(a2 / (3.1416 * d * d) * visible * max(tight * tight, .04), 60.);
}
float beamShadow(vec3 p, vec3 n) {
#ifdef BEAM_SHADOWS
  vec4 q = uBeam * vec4(p + n * .06, 1.);
  vec3 at = q.xyz / q.w * .5 + .5;
  if (q.w < 0. || any(lessThan(at, vec3(0.))) || any(greaterThan(at, vec3(1.)))) return 1.;
  at.z -= .0004;
  float sum = 0.;
  for (int i = 0; i < 4; i++) sum += texture(uBeamDepth, at + vec3((vec2(i & 1, i >> 1) - .5) * .0016, 0.));
  return sum * .25;
#else
  return 1.;
#endif
}
/** Faros largos, neón bajo la carrocería, pilotos y sombra de contacto de cada coche. */
vec3 carLight(Surface s, vec3 f0, vec3 diffuse, inout float shade) {
  vec3 sum = vec3(0.);
  for (int i = 0; i < uCarCount; i++) {
    if (i == uSelf) continue;
    vec3 to = s.p - uCarPlace[i].xyz;
    float d2 = dot(to, to);
    if (d2 > 8100.) continue;
    vec2 ahead = vec2(cos(uCarPlace[i].w), sin(uCarPlace[i].w));
    float along = dot(to.xz, ahead), across = dot(to.xz, vec2(-ahead.y, ahead.x));
    float reach = along - 2.1;
    if (reach > 0. && abs(across) < 2.2 + reach * .5) {
      float spread = .55 + reach * .2;
      float left = (across + .62) / spread, right = (across - .62) / spread;
      float beam = exp(-left * left) + exp(-right * right);
      float height = to.y - .45 + reach * .016;
      beam *= exp(-height * height / (.4 + reach * reach * (height > 0. ? .006 : .03)));
      if (beam > .002) {
        vec3 l = -normalize(to - vec3(ahead.x * 2., .6, ahead.y * 2.));
        float nl = max(dot(s.n, l), 0.);
        float power = 1300. * smoothstep(0., 2., reach) / (9. + reach * reach) * smoothstep(90., 45., reach);
        if (i == 0) power *= beamShadow(s.p, s.n);
        if (uSelf >= 0) power = min(power, 1.2); // un coche pegado detrás no quema la pintura del de delante
        sum += vec3(1., .96, .88) * beam * power * (diffuse * .3183 * (nl * .8 + .2) + specular(s, l, f0, .02) * nl);
      }
    }
    if (d2 > 110.) continue;
    float low = max(0., 1. - abs(to.y) * .7);
    vec2 body = max(abs(vec2(along, across)) - vec2(1.7, .62), 0.);
    float under = exp(-dot(body, body) * 2.4) * low;
    sum += diffuse * uCarGlow[i].rgb * under * 3.6;
    float behind = max(-along - 2.1, 0.);
    float tail = exp(-behind * .6 - across * across * .32) * (1. - smoothstep(-2.8, -1.4, along)) * low;
    sum += diffuse * (vec3(1.5, .05, .03) * (.3 + uCarGlow[i].a * 2.2) + vec3(.4, .7, 1.8) * uCarFlame[i] * 2.5) * tail;
    if (d2 < 30.) {
      vec2 floorPart = max(abs(vec2(along, across)) - vec2(1.9, .74), 0.);
      shade *= 1. - .88 * exp(-dot(floorPart, floorPart) * 8.) * smoothstep(.7, .1, abs(to.y));
    }
  }
  return sum;
}
vec3 lampLight(Surface s, vec3 f0, vec3 diffuse) {
  vec3 sum = vec3(0.);
  ivec2 cell = ivec2((s.p.xz - uGridArea.xy) * uGridArea.z);
  if (cell.x < 0 || cell.y < 0 || cell.x >= int(uGridArea.w) || cell.y >= textureSize(uGrid, 0).y) return sum;
  uvec4 four;
  for (int k = 0; k < min(LIGHTS, uLightLimit); k++) {
    if ((k & 3) == 0) four = texelFetch(uGrid, ivec2(cell.x * (LIGHTS / 4) + (k >> 2), cell.y), 0);
    int id = int(four[k & 3]);
    if (id == 0) break;
    ivec2 at = ivec2((id & 511) * 2, id >> 9);
    vec4 place = texelFetch(uLights, at, 0);
    vec3 to = place.xyz - s.p;
    float d2 = dot(to, to), edge = d2 / (place.w * place.w);
    if (edge > 1.) continue;
    vec4 glow = texelFetch(uLights, at + ivec2(1, 0), 0);
    float inverse = inversesqrt(max(d2, 1e-4));
    vec3 l = to * inverse;
    float nl = dot(s.n, l);
    if (nl < -.1) continue;
    float window = 1. - edge * edge;
    vec3 radiance = glow.rgb * window * window * mix(1., .03 + .97 * smoothstep(.12, .7, l.y), glow.a) / (d2 + .5);
    sum += radiance * (diffuse * .3183 * max(nl * .92 + .08, 0.) + specular(s, l, f0, .16 * inverse) * max(nl, 0.));
  }
  return sum;
}
vec3 mirrorLight(Surface s, vec3 f0) {
  vec3 r = reflect(-s.v, s.n);
  float nv = clamp(dot(s.n, s.v), 0., 1.); // un pelo por encima de 1, pow() daría un píxel inválido
  vec3 f = f0 + (max(vec3(1. - s.rough), f0) - f0) * pow(1. - nv, 5.);
  return min(textureLod(uMirror, r, sqrt(s.rough) * 7.).rgb, vec3(12.)) * f;
}
vec3 illuminate(Surface s) {
  vec3 f0 = mix(vec3(.04), s.albedo, s.metal), diffuse = s.albedo * (1. - s.metal);
  float shade = 1.;
  vec3 cars = carLight(s, f0, diffuse, shade);
  float open = texture(uOcclusion, gl_FragCoord.xy * uPixel).r * s.shade * shade;
  float near = exp(-distance(s.p, uEye) * .012);
  vec3 around = mix(uAmbient, uAmbient * .6 + min(textureLod(uMirror, s.n, 6.).rgb, vec3(.5)) * .8, near);
  // la oclusión apaga del todo lo que llega de todas partes y solo en parte lo directo
  return lampLight(s, f0, diffuse) * mix(open, 1., .35) * mix(shade, 1., .15) + cars * mix(open, 1., .5) + (diffuse * around + mirrorLight(s, f0) * mix(.35, 1., near)) * open;
}`;

/** Texturas repetidas de los materiales: color, normal y rugosidad en la misma lista. */
export const MATERIALS = `
uniform sampler2DArray uMaterials; // capas pares: color; impares: normal y rugosidad
mat3 frameOf(vec3 n, vec3 p, vec2 uv) {
  vec3 dx = dFdx(p), dy = dFdy(p);
  vec2 ux = dFdx(uv), uy = dFdy(uv);
  vec3 a = cross(dy, n), b = cross(n, dx);
  vec3 t = a * ux.x + b * uy.x, bi = a * ux.y + b * uy.y;
  float size = inversesqrt(max(dot(t, t), dot(bi, bi)) + 1e-20);
  return mat3(t * size, bi * size, n);
}
/** Lee un material: escribe color y rugosidad y devuelve la normal con su relieve. */
vec3 readMaterial(int layer, vec2 uv, vec3 n, vec3 p, float bump, out vec3 color, out float rough) {
  vec3 c = texture(uMaterials, vec3(uv, float(layer * 2))).rgb;
  vec3 d = texture(uMaterials, vec3(uv, float(layer * 2 + 1))).rgb;
  color = c * c;
  vec2 slope = (d.xy * 2. - 1.) * bump;
  // el relieve que ya no se distingue se vuelve rugosidad
  float lost = clamp(length(fwidth(uv)) * 60., 0., 1.);
  rough = clamp(d.z + lost * .08, .05, 1.);
  return normalize(frameOf(n, p, uv) * vec3(slope, sqrt(max(1. - dot(slope, slope), .1))));
}`;
