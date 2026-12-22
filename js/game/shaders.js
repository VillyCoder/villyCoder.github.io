// Sombreadores WebGL2 del motor. Todo se pinta en luz lineal de alto rango y el paso final la revela como
// una cámara: resplandor, desenfoque de movimiento, curva de película, viñeta y grano.
// Las constantes en mayúsculas (QUALITY…) las pone engine.js según el equipo.
const HEAD = `#version 300 es
precision highp float;
precision highp int;
precision highp sampler2D;
precision highp samplerCube;
`;

const COMMON = `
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

// Cielo de noche: resplandor de la ciudad, luna, estrellas y varias filas de rascacielos encendidos
const SKY = `
uniform vec3 uSky[3];
uniform vec4 uSkyOptions; // ciudad, luna, tiempo, altura de la cámara
vec3 skyColor(vec3 d) {
  float h = max(d.y, 0.);
  vec3 color = mix(uSky[2], uSky[1], smoothstep(0., .22, h));
  color = mix(color, uSky[0], smoothstep(.12, .65, h));
  float angle = atan(d.z, d.x);
  vec2 around = normalize(d.xz + 1e-5);
  float cloud = fbm(d.xz / (h + .35) * 2.2 + uSkyOptions.z * .006);
  color += uSky[2] * smoothstep(.45, .9, cloud) * .55 * smoothstep(.75, .05, h);
  vec2 cell = vec2(angle * 170., d.y * 220.);
  float star = hash(floor(cell));
  if (star > .993 && h > .08 && h < .6) color += vec3(.8, .9, 1.) * smoothstep(.35, .0, length(fract(cell) - .5)) * (.35 + .65 * hash(floor(cell) + 9.)) * smoothstep(.08, .4, h);
  if (uSkyOptions.y > 0.) {
    vec3 moon = normalize(vec3(.62, .34, .7));
    float a = distance(d, moon);
    float crater = fbm(d.xz * 38.);
    color += vec3(.62, .74, 1.) * (smoothstep(.062, .058, a) * (1.5 + crater) + .16 * exp(-a * 9.));
    // sierras a contraluz
    for (int i = 0; i < 3; i++) {
      float f = float(i);
      float ridge = .16 - f * .045 + .07 * (fbm(around * (2.4 + f * 1.3) + f * 9.) - .5) * 2.;
      color = mix(color, uSky[1] * (.35 + f * .16) + uSky[2] * (.42 - f * .12), smoothstep(ridge + .003, ridge - .003, d.y));
    }
  }
  if (uSkyOptions.x > 0.) {
    for (int i = 0; i < 3; i++) {
      float f = float(i);
      float width = 46. - f * 10.;
      float column = angle * width + f * 17.3;
      float id = floor(column);
      float tall = hash(vec2(id, f * 3.1));
      float top = (.05 + .2 * tall * tall) * (1.1 - f * .22) - .012;
      if (d.y > top) continue;
      vec2 window = vec2(fract(column) * 7., (d.y + .2) * 230.);
      float lit = step(.6, hash(floor(window) + id * 7.)) * step(.22, fract(window.x)) * step(.3, fract(window.y)) * step(.08, fract(column)) * step(fract(column), .92);
      vec3 tint = mix(vec3(1., .72, .4), vec3(.5, .8, 1.), step(.62, hash(vec2(id, f))));
      vec3 wall = mix(uSky[2] * .55, uSky[1] * .6, f / 3.);
      color = wall + tint * lit * (.34 + f * .16) * smoothstep(-.05, .02, d.y);
      if (tall > .8 && abs(fract(column) - .5) < .04 && d.y > top - .005) color += vec3(3., .12, .1) * step(.5, fract(uSkyOptions.z * .5 + tall * 9.));
    }
  }
  return color;
}`;

const FOG = `
uniform vec4 uHaze; // color y densidad
vec3 addHaze(vec3 color, vec3 world, vec3 eye) {
  float d = distance(world, eye);
  float amount = 1. - exp(-d * uHaze.a * (1. + .8 * exp(-max(world.y - eye.y + 2., 0.) * .12)));
  return mix(color, uHaze.rgb, amount);
}`;

// Luces de los coches: faros largos, neón bajo la carrocería y pilotos
const CAR_LIGHTS = `
uniform vec4 uCarPlace[CARS]; // posición y rumbo
uniform vec4 uCarGlow[CARS];  // color del neón y brillo del freno
uniform float uCarFlame[CARS];
vec3 carLights(vec3 p, vec3 n, int count) {
  vec3 sum = vec3(0.);
  for (int i = 0; i < count; i++) {
    vec3 to = p - uCarPlace[i].xyz;
    vec2 ahead = vec2(cos(uCarPlace[i].w), sin(uCarPlace[i].w));
    float along = dot(to.xz, ahead);
    float across = dot(to.xz, vec2(-ahead.y, ahead.x));
    float d2 = dot(to, to);
    if (d2 > 8100.) continue;
    // dos conos de luz que se abren hacia delante
    float reach = along - 2.1;
    if (reach > 0.) {
      float spread = .5 + reach * .2;
      float left = (across + .62) / spread, right = (across - .62) / spread;
      float beam = exp(-left * left) + exp(-right * right);
      float height = to.y - .4 + reach * .02;
      beam *= exp(-height * height / (.5 + reach * reach * .012));
      vec3 back = -normalize(to - vec3(ahead.x, .6, ahead.y) * vec3(2., 1., 2.));
      float facing = n.y > .7 ? .34 : max(dot(n, back), 0.);
      sum += vec3(1., .95, .84) * beam * facing * 60. * smoothstep(0., 3., reach) / (10. + reach * reach * .16) * smoothstep(85., 40., reach);
    }
    float low = max(0., 1. - abs(to.y) * .7);
    vec2 body = max(abs(vec2(along, across)) - vec2(1.55, .55), 0.);
    float under = exp(-dot(body, body) * 2.1) * low;
    sum += uCarGlow[i].rgb * under * 7.5;
    float behind = max(-along - 2.1, 0.);
    float tail = exp(-behind * .55 - across * across * .32) * step(along, -2.) * low;
    sum += (vec3(1.5, .05, .03) * (.35 + uCarGlow[i].a * 1.5) + vec3(.4, .7, 1.8) * uCarFlame[i] * 2.) * tail;
  }
  return sum;
}
/** Sombra de contacto bajo cada coche. */
float carShade(vec3 p, int count) {
  float shade = 1.;
  for (int i = 0; i < count; i++) {
    vec3 to = p - uCarPlace[i].xyz;
    if (dot(to, to) > 30.) continue;
    vec2 ahead = vec2(cos(uCarPlace[i].w), sin(uCarPlace[i].w));
    vec2 body = max(abs(vec2(dot(to.xz, ahead), dot(to.xz, vec2(-ahead.y, ahead.x)))) - vec2(1.85, .7), 0.);
    shade *= 1. - .82 * exp(-dot(body, body) * 9.);
  }
  return shade;
}`;

const VERTEX = `${HEAD}
layout(location=0) in vec3 aPosition;
layout(location=1) in vec2 aUv;
layout(location=2) in vec4 aNormal; // y material
layout(location=3) in vec4 aColor;
layout(location=4) in vec4 aLight;
uniform mat4 uCamera, uModel;
out vec3 vWorld, vLocal, vNormal, vColor, vLight;
out vec2 vUv;
flat out int vMaterial;
void main() {
  vec4 world = uModel * vec4(aPosition, 1.);
  vWorld = world.xyz;
  vLocal = aPosition;
  vNormal = mat3(uModel) * aNormal.xyz;
  vColor = aColor.rgb * aColor.rgb; // a luz lineal
  vLight = aLight.rgb * aLight.rgb * 6.;
  vUv = aUv;
  vMaterial = int(aNormal.w * 127. + .5);
  gl_Position = uCamera * world;
}`;

/* ---------- Mundo ---------- */
export const world = {
  vertex: VERTEX,
  fragment: `${HEAD}
in vec3 vWorld, vNormal, vColor, vLight;
in vec2 vUv;
flat in int vMaterial;
uniform sampler2D uSigns;
uniform samplerCube uMirror;
uniform vec3 uEye, uAmbient;
uniform vec4 uSkyOptions;
uniform float uTime, uWet;
uniform int uLightCount;
out vec4 fragment;
${COMMON}${FOG}${CAR_LIGHTS}
// fachada: ventanas calculadas, unas apagadas y otras con la luz de quien vive dentro
vec3 facade(vec3 wall, vec3 light, out vec3 glow) {
  vec2 cell = vec2(1.9, 3.1);
  vec2 grid = vUv / cell;
  vec2 id = floor(grid), f = fract(grid);
  float blur = clamp(max(fwidth(grid.x), fwidth(grid.y)) * 1.6, 0., 1.);
  float style = hash(vec2(floor(vUv.x / 500.), 4.));
  vec2 low = style < .5 ? vec2(.14, .3) : vec2(.04, .42);
  vec2 inside = smoothstep(low, low + .03 + blur * .3, f) * smoothstep(low, low + .03 + blur * .3, 1. - f);
  float window = inside.x * inside.y;
  float random = hash(id + 3.);
  float floorLit = hash(vec2(id.y, floor(vUv.x / 500.)));
  float isLit = step(.56 - .34 * step(.72, floorLit), random);
  vec3 warm = mix(vec3(1., .62, .28), vec3(.75, .92, 1.), step(.72, hash(id + 11.)));
  float blind = mix(.35, 1., step(hash(id + 21.) * .8, f.y));
  float person = 1. - .6 * smoothstep(.14, .1, length((f - vec2(.3 + .4 * random, .3)) * vec2(1., 1.6)));
  glow = warm * window * isLit * blind * mix(person, 1., blur) * (.5 + 1.3 * hash(id + 5.));
  glow = mix(glow, warm * isLit * .34, smoothstep(.5, 1., blur));
  vec3 view = normalize(vWorld - uEye);
  vec3 glass = textureLod(uMirror, reflect(view, vNormal), 2.).rgb * .35 + .004;
  float grime = .75 + .5 * noise(vUv * vec2(1.1, .35));
  float ledge = 1. - .45 * smoothstep(.06, 0., abs(f.y - .02));
  return mix(wall * light * grime * ledge, glass, window * (1. - isLit * .8));
}
void main() {
  vec3 n = normalize(vNormal);
  if (!gl_FrontFacing) n = -n;
  vec3 toEye = normalize(uEye - vWorld);
  vec3 light = vLight + uAmbient * (.55 + .45 * n.y) + carLights(vWorld, n, uLightCount);
  light += vec3(.16, .22, .38) * uSkyOptions.y * max(dot(n, vec3(.62, .34, .7)), 0.); // luna
  vec3 glow = vec3(0.);
  vec3 color;
  if (vMaterial == 1) color = facade(vColor, light, glow);
  else if (vMaterial == 2) { // rótulo del atlas
    vec4 image = texture(uSigns, vUv);
    float flicker = hash(vec2(floor(vColor.r * 255.), 1.)) > .86 ? step(.12, fract(sin(floor(uTime * 14.) * 91.7 + vColor.r * 50.) * 437.)) * .75 + .25 : 1.;
    vec3 lit = image.rgb * image.rgb;
    color = lit * .12 * light;
    glow = lit * vColor.g * 9. * flicker;
  } else if (vMaterial == 3) { color = vec3(0.); glow = vColor * 5.5; } // tubo de neón
  else if (vMaterial == 4) { // metal: quitamiedos, contenedores, grúas
    vec3 mirror = textureLod(uMirror, reflect(-toEye, n), 2.5).rgb;
    float fresnel = .16 + .7 * pow(1. - max(dot(n, toEye), 0.), 4.);
    float ribs = .82 + .18 * sin(vUv.x * 22.);
    color = vColor * light * ribs + mirror * fresnel * .55;
  } else if (vMaterial == 5) { // follaje
    // el borde de la copa se recorta en hojas y cada una recibe la luz a su manera
    vec2 p = vWorld.xz * 5. + vWorld.y * vec2(4.1, -3.3);
    float leaf = noise(p), clump = noise(p * .33);
    if (leaf * .7 + clump * .3 > .34 + abs(dot(n, toEye)) * 1.3) discard;
    color = vColor * (light * (.35 + 1.3 * leaf) + vLight * .3) * (.55 + .8 * clump);
  } else if (vMaterial == 6) { // terreno
    float patches = fbm(vWorld.xz * .35);
    color = vColor * light * (.5 + patches);
  } else if (vMaterial == 7) { // agua de la bahía
    vec2 p = vWorld.xz * .22;
    float wave = noise(p + uTime * .35) + noise(p * 2.7 - uTime * .5) * .5;
    vec3 wavy = normalize(vec3((noise(p * 3. + uTime * .6) - .5) * .22, 1., wave * .16 - .12));
    vec3 mirror = textureLod(uMirror, reflect(-toEye, wavy), 1.5).rgb;
    color = vec3(.004, .01, .016) + mirror * (.08 + .92 * pow(1. - max(dot(wavy, toEye), 0.), 4.));
  } else if (vMaterial == 8) { // azulejo de túnel, brillante
    vec2 tile = fract(vUv * vec2(.8, 1.6));
    float joint = smoothstep(.0, .04, tile.x) * smoothstep(.0, .06, tile.y);
    vec3 mirror = textureLod(uMirror, reflect(-toEye, n), 2.5).rgb;
    color = vColor * light * (.6 + .4 * joint) + mirror * (.05 + .5 * pow(1. - max(dot(n, toEye), 0.), 4.));
  } else { // hormigón y pintura mate
    float stain = .7 + .6 * noise(vWorld.xz * .7 + vWorld.y * .4);
    color = vColor * light * stain;
    if (uWet > .4 && n.y > .8) color += textureLod(uMirror, reflect(-toEye, n), 3.).rgb * .16 * uWet;
  }
  fragment = vec4(addHaze(color + glow, vWorld, uEye), 1.);
}`,
};

/* ---------- Asfalto ---------- */
export const road = {
  vertex: VERTEX,
  fragment: `${HEAD}
in vec3 vWorld, vNormal, vLight;
in vec2 vUv; // metros: a lo ancho y a lo largo
uniform sampler2D uScene, uDepth; // lo ya pintado, para reflejarlo
uniform samplerCube uMirror;
uniform mat4 uCamera;
uniform vec3 uEye, uAmbient;
uniform vec2 uPlanes; // cerca y lejos
uniform float uTime, uWet, uRain, uHalfWidth, uStyle;
uniform int uLightCount;
out vec4 fragment;
${COMMON}${FOG}${CAR_LIGHTS}
float sceneDistance(vec2 uv) {
  float z = textureLod(uDepth, uv, 0.).r * 2. - 1.;
  return 2. * uPlanes.x * uPlanes.y / (uPlanes.y + uPlanes.x - z * (uPlanes.y - uPlanes.x));
}
// reflejo en espacio de pantalla: el rayo avanza hasta chocar con lo que ya está pintado
vec4 trace(vec3 origin, vec3 direction, float jitter, float roughness) {
  float t = .25 + jitter * .4, last = 0.;
  for (int i = 0; i < REFLECTION_STEPS; i++) {
    vec4 clip = uCamera * vec4(origin + direction * t, 1.);
    vec2 uv = clip.xy / clip.w * .5 + .5;
    if (clip.w < .1 || uv.x < 0. || uv.x > 1. || uv.y > 1. || uv.y < 0.) break;
    float behind = clip.w - sceneDistance(uv);
    if (behind > 0. && behind < .9 + t * .22) {
      float low = last, high = t;
      for (int k = 0; k < 5; k++) {
        float middle = (low + high) * .5;
        clip = uCamera * vec4(origin + direction * middle, 1.);
        uv = clip.xy / clip.w * .5 + .5;
        if (clip.w > sceneDistance(uv)) high = middle; else low = middle;
      }
      vec2 edge = smoothstep(0., .1, uv) * smoothstep(0., .1, 1. - uv);
      float lod = clamp(log2(1. + roughness * high * 5.), 0., 5.);
      return vec4(textureLod(uScene, uv, lod).rgb, edge.x * smoothstep(0., .06, 1. - uv.y));
    }
    last = t;
    t *= REFLECTION_GROWTH;
  }
  return vec4(0.);
}
float stripe(float x, float at, float width) {
  float blur = fwidth(x);
  return smoothstep(width + blur, width - blur, abs(x - at));
}
void main() {
  float x = vUv.x, z = vUv.y;
  vec3 toEye = normalize(uEye - vWorld);
  float distance = distance(uEye, vWorld);
  float fine = noise(vWorld.xz * 24.) * smoothstep(40., 5., distance);
  float patches = fbm(vWorld.xz * .16);
  vec3 asphalt = vec3(.05, .052, .06) * (.62 + .5 * patches + .55 * fine);
  float seam = stripe(fract(z / 38.) * 38., .5, .05) * .5;
  asphalt *= 1. - seam;
  asphalt *= 1. - .25 * (stripe(abs(x), uHalfWidth * .42 - .8, .45) + stripe(abs(x), uHalfWidth * .42 + .8, .45));

  // pintura: bordes, carriles y, en la calle, paso de cebra en la salida
  float worn = smoothstep(.2, .55, fbm(vWorld.xz * 1.7));
  float paint = stripe(abs(x), uHalfWidth - .35, .075);
  vec3 paintColor = vec3(.62);
  if (uStyle < .5) paint = max(paint, stripe(abs(x), uHalfWidth * .5, .07) * step(fract(z / 10.), .5));
  float middle = uStyle > .5 ? max(stripe(x, -.13, .06), stripe(x, .13, .06)) : stripe(x, 0., .08) * (uStyle < .25 ? step(fract(z / 10.), .5) : 1.);
  if (middle > .5) paintColor = uStyle > .5 ? vec3(.75, .42, .05) : vec3(.62);
  paint = max(paint, middle);
  if (z < 4.) {
    paintColor = vec3(.7);
    paint = mod(floor(x / .7) + floor(z / .7), 2.) * step(.3, z);
  }
  paint *= .35 + .65 * worn;
  vec3 albedo = mix(asphalt, paintColor * .55, paint);

  // charcos: donde el agua cubre el grano el suelo es un espejo
  float puddle = smoothstep(.62 - uWet * .34, .74 - uWet * .2, fbm(vWorld.xz * .11 + 20.) * .8 + abs(x) / uHalfWidth * .12);
  float film = uWet * (.45 + .55 * puddle);
  vec2 bump = (vec2(noise(vWorld.xz * 9.), noise(vWorld.xz * 9. + 40.)) - .5) * mix(.034, .007, puddle) * smoothstep(90., 12., distance);
  bump += (vec2(noise(vWorld.xz * 31.), noise(vWorld.xz * 31. + 70.)) - .5) * mix(.03, .003, puddle) * smoothstep(34., 5., distance);
  if (uRain > 0.) {
    vec2 cell = vWorld.xz * 2.4;
    vec2 id = floor(cell);
    float age = fract(uTime * 1.6 + hash(id) * 7.);
    vec2 drop = fract(cell) - .5 - (vec2(hash(id + 3.), hash(id + 5.)) - .5) * .5;
    float r = length(drop);
    float ring = sin((r - age * .5) * 46.) * smoothstep(.09, 0., abs(r - age * .45)) * (1. - age);
    bump += normalize(drop + 1e-4) * ring * .09 * smoothstep(26., 6., distance) * uRain;
  }
  vec3 n = normalize(vNormal + vec3(bump.x, 0., bump.y));
  float fresnel = .03 + .97 * pow(1. - max(dot(n, toEye), 0.), 5.);
  vec3 ray = reflect(-toEye, n);
  ray.y = abs(ray.y);
  float roughness = mix(.4, .06, puddle) + smoothstep(15., 90., distance) * .25;
  float jitter = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(.06711056, .00583715))));
  vec4 hit = trace(vWorld + vec3(0., .04, 0.), ray, jitter, roughness);
  vec3 mirror = mix(textureLod(uMirror, ray, 1. + roughness * 6.).rgb * .7, hit.rgb, hit.a);
  mirror = min(mirror, vec3(9.));

  vec3 light = (vLight + uAmbient * .8) * carShade(vWorld, uLightCount) + carLights(vWorld, vec3(0., 1., 0.), uLightCount);
  vec3 color = albedo * light * (1. - .55 * film) + mirror * fresnel * mix(.12, 1., film);
  fragment = vec4(addHaze(color, vWorld, uEye), 1.);
}`,
};

/* ---------- Coches ---------- */
export const car = {
  vertex: VERTEX,
  fragment: `${HEAD}
in vec3 vWorld, vLocal, vNormal, vColor;
in vec2 vUv;
flat in int vMaterial;
uniform sampler2D uSkin, uMask; // pintura, y en la máscara: cristal, luz propia y piloto trasero
uniform samplerCube uMirror;
uniform vec3 uEye, uAmbient, uLed, uRim, uPaint, uLamp; // uLamp: luz de la calle en este punto
uniform vec4 uArches; // ejes delantero y trasero, radio del paso de rueda y ancho interior
uniform float uBrake, uFlame, uGhost, uTime;
out vec4 fragment;
${COMMON}${FOG}
void main() {
  if (vMaterial == 0 && abs(vLocal.z) > uArches.w) {
    vec2 front = vec2(vLocal.x - uArches.x, vLocal.y - .34), rear = vec2(vLocal.x - uArches.y, vLocal.y - .34);
    if (min(length(front), length(rear)) < uArches.z) discard;
  }
  vec3 n = normalize(vNormal);
  if (!gl_FrontFacing) n = -n;
  vec3 toEye = normalize(uEye - vWorld);
  float facing = max(dot(n, toEye), 0.);
  vec3 bounce = reflect(-toEye, n);
  vec3 light = uLamp * (.5 + .5 * n.y) + uAmbient * (.6 + .4 * n.y);
  light += uLed * uLed * max(0., -n.y * .5 + .35) * exp(-vLocal.y * 3.2) * 1.4; // el neón sube por los bajos
  // una tira de farola que barre la chapa al pasar
  vec3 color, glow = vec3(0.);
  float shine = 0., roughness = 0.;
  if (vMaterial == 0) {
    vec3 paint = texture(uSkin, vUv).rgb;
    vec4 mask = texture(uMask, vUv);
    paint *= paint;
    float flake = noise(vLocal.xy * 260. + vLocal.z * 170.) * smoothstep(9., 3., distance(uEye, vWorld));
    float metal = pow(facing, 3.);
    color = paint * light * (.75 + .5 * metal + .35 * flake * metal);
    shine = mix(.07 + .93 * pow(1. - facing, 4.), .14 + .86 * pow(1. - facing, 3.5), mask.r);
    color = mix(color, vec3(.004), mask.r);
    roughness = .3;
    glow = paint * mask.g * 5.;
    glow += vec3(1., .035, .02) * mask.b * (1.1 + uBrake * 6.);
  } else if (vMaterial == 1) { color = (vColor.r > .9 ? uPaint * uPaint : vColor) * light; shine = .05 + .4 * pow(1. - facing, 4.); roughness = 2.5; } // plástico y carbono
  else if (vMaterial == 2) color = vec3(.012) * light + .002; // goma
  else if (vMaterial == 3) { color = uRim * uRim * light * .8 * (.6 + .4 * facing); shine = .3; roughness = 1.8; } // llanta
  else if (vMaterial == 4) { color = vec3(0.); glow = uLed * uLed * 7.; }
  else if (vMaterial == 5) { color = vec3(.03) * light; glow = vec3(2.6, .5, .08) * uBrake * uBrake; shine = .06; roughness = 3.; } // disco
  else if (vMaterial == 6) { color = vec3(.3) * light; shine = .7; roughness = 1.; glow = vec3(.4, .7, 2.4) * uFlame; } // cromado
  else color = vColor * light;
  vec3 mirror = textureLod(uMirror, bounce, roughness).rgb;
  if (bounce.y < 0.) mirror = mirror * .4 + uLamp * .02 + uLed * uLed * .1 * exp(-vLocal.y * 2.); // el suelo reflejado abajo
  color = mix(color, vMaterial == 3 ? mirror * uRim : mirror, clamp(shine, 0., 1.)) + glow;
  if (uGhost > 0.) {
    float scan = .6 + .4 * sin(vWorld.y * 46. - uTime * 6.);
    if (hash(gl_FragCoord.xy) > .3 + pow(1. - facing, 1.5) * .7) discard;
    color = uLed * uLed * (.15 + 2.4 * pow(1. - facing, 2.)) * scan;
  }
  fragment = vec4(addHaze(color, vWorld, uEye), 0.); // alfa 0: el desenfoque no arrastra los coches
}`,
};

const FULLSCREEN = `${HEAD}
out vec2 vUv;
void main() {
  vUv = vec2(gl_VertexID == 1 ? 2. : 0., gl_VertexID == 2 ? 2. : 0.);
  gl_Position = vec4(vUv * 2. - 1., 1., 1.);
}`;

export const sky = {
  vertex: FULLSCREEN,
  fragment: `${HEAD}
in vec2 vUv;
uniform vec3 uRight, uUp, uForward; // ejes de la cámara, ya escalados por el ángulo de visión
uniform vec4 uHaze;
out vec4 fragment;
${COMMON}${SKY}
void main() {
  vec2 p = vUv * 2. - 1.;
  vec3 d = normalize(uForward + uRight * p.x + uUp * p.y);
  vec3 color = skyColor(d);
  fragment = vec4(mix(color, uHaze.rgb, exp(-max(d.y, 0.) * 26.) * .75), 1.);
}`,
};

/** Partículas, lluvia, halos y chispas. Alfa 0 suma luz; alfa 1 tapa. */
export const sprite = {
  vertex: `${HEAD}
layout(location=0) in vec4 aPlace; // posición y tamaño
layout(location=1) in vec4 aColor;
layout(location=2) in vec4 aMotion; // velocidad para estirarlas y forma
uniform mat4 uCamera;
uniform vec3 uRight, uUp, uEye;
out vec2 vUv;
out vec4 vColor;
flat out int vShape;
void main() {
  vec2 corner = vec2(gl_VertexID & 1, gl_VertexID >> 1) * 2. - 1.;
  vec3 offset;
  float stretch = length(aMotion.xyz);
  if (stretch > 0.) {
    vec3 along = aMotion.xyz / stretch;
    vec3 side = normalize(cross(along, aPlace.xyz - uEye));
    offset = side * corner.x * aPlace.w + aMotion.xyz * corner.y * .5;
  } else offset = (uRight * corner.x + uUp * corner.y) * aPlace.w;
  vUv = corner;
  vColor = aColor;
  vShape = int(aMotion.w);
  gl_Position = uCamera * vec4(aPlace.xyz + offset, 1.);
}`,
  fragment: `${HEAD}
in vec2 vUv;
in vec4 vColor;
flat in int vShape;
uniform sampler2D uDepth;
uniform vec2 uPlanes, uPixel;
out vec4 fragment;
${COMMON}
void main() {
  float r = length(vUv);
  float soft;
  if (vShape == 0) soft = pow(max(0., 1. - r), 1.5) * (.6 + .4 * noise(vUv * 2.6 + vColor.a * 40.)); // humo
  else if (vShape == 1) soft = pow(max(0., 1. - r), 3.); // halo
  else if (vShape == 2) soft = (1. - vUv.x * vUv.x) * smoothstep(1., .2, abs(vUv.y)); // trazo
  else soft = step(r, .8); // pétalo u hoja
  float z = texture(uDepth, gl_FragCoord.xy * uPixel).r * 2. - 1.;
  float behind = 2. * uPlanes.x * uPlanes.y / (uPlanes.y + uPlanes.x - z * (uPlanes.y - uPlanes.x));
  soft *= clamp((behind - 1. / gl_FragCoord.w) * (vShape == 2 ? 20. : 1.4), 0., 1.);
  fragment = vec4(vColor.rgb * soft, vColor.a * soft);
}`,
};

/** Marcas de goma pegadas al suelo. */
export const mark = {
  vertex: `${HEAD}
layout(location=0) in vec3 aPosition;
layout(location=1) in vec4 aColor;
uniform mat4 uCamera;
out vec4 vColor;
void main() {
  vColor = aColor;
  gl_Position = uCamera * vec4(aPosition, 1.);
  gl_Position.z -= .0004 * gl_Position.w;
}`,
  fragment: `${HEAD}
in vec4 vColor;
out vec4 fragment;
void main() { fragment = vec4(vColor.rgb * vColor.a, vColor.a); }`,
};

/* ---------- Revelado ---------- */
export const shrink = {
  vertex: FULLSCREEN,
  fragment: `${HEAD}
in vec2 vUv;
uniform sampler2D uImage;
uniform vec2 uPixel;
uniform float uThreshold;
out vec4 fragment;
void main() {
  vec3 sum = texture(uImage, vUv).rgb * 4.;
  for (int i = 0; i < 4; i++) {
    vec2 o = vec2(i & 1, i >> 1) * 2. - 1.;
    sum += texture(uImage, vUv + o * uPixel).rgb;
  }
  sum /= 8.;
  float peak = max(sum.r, max(sum.g, sum.b));
  if (uThreshold > 0.) sum *= smoothstep(uThreshold, uThreshold * 3., peak) * min(1., 14. / max(peak, .001));
  fragment = vec4(sum, 1.);
}`,
};
export const grow = {
  vertex: FULLSCREEN,
  fragment: `${HEAD}
in vec2 vUv;
uniform sampler2D uImage;
uniform vec2 uPixel;
uniform float uAmount;
out vec4 fragment;
void main() {
  vec3 sum = vec3(0.);
  for (int i = 0; i < 4; i++) {
    vec2 o = vec2(i & 1, i >> 1) * 2. - 1.;
    sum += texture(uImage, vUv + o * uPixel).rgb * 2.;
    sum += texture(uImage, vUv + (i < 2 ? vec2(o.x, 0.) : vec2(0., i == 2 ? 1. : -1.)) * uPixel * 2.).rgb;
  }
  fragment = vec4(sum / 12. * uAmount, 1.);
}`,
};

export const develop = {
  vertex: FULLSCREEN,
  fragment: `${HEAD}
in vec2 vUv;
uniform sampler2D uImage, uBloom, uDepth;
uniform mat4 uReproject; // de pantalla ahora a pantalla en el fotograma anterior
uniform vec2 uSize;
uniform vec4 uLens; // desenfoque, aberración, tiempo y nitro
uniform vec3 uTint;
out vec4 fragment;
float hash(vec2 p) {
  vec3 q = fract(vec3(p.xyx) * .1031);
  q += dot(q, q.yzx + 33.33);
  return fract((q.x + q.y) * q.z);
}
vec3 film(vec3 x) { // curva ACES aproximada
  return clamp((x * (2.51 * x + .03)) / (x * (2.43 * x + .59) + .14), 0., 1.);
}
void main() {
  vec2 middle = vUv - .5;
  vec4 center = texture(uImage, vUv);
  vec3 color = center.rgb;
  if (BLUR_SAMPLES > 0 && uLens.x > 0. && center.a > .5) {
    vec4 before = uReproject * vec4(vec3(vUv, texture(uDepth, vUv).r) * 2. - 1., 1.);
    vec2 motion = (vUv - (before.xy / before.w * .5 + .5)) * uLens.x;
    float size = length(motion);
    motion *= min(1., .05 / max(size, 1e-5));
    float jitter = hash(gl_FragCoord.xy + uLens.z) - .5;
    float weight = 1.;
    for (int i = 0; i < BLUR_SAMPLES; i++) {
      vec4 tap = texture(uImage, vUv + motion * ((float(i) + jitter) / float(BLUR_SAMPLES) - .5));
      color += tap.rgb * tap.a;
      weight += tap.a;
    }
    color /= weight;
  }
  float edge = dot(middle, middle);
  vec2 shift = middle * edge * uLens.y;
  color.r = mix(color.r, texture(uImage, vUv + shift).r, .6);
  color.b = mix(color.b, texture(uImage, vUv - shift).b, .6);
  color += texture(uBloom, vUv).rgb * (.85 + uLens.w * .4);
  color *= uTint * (1. - edge * 1.15);
  color = film(color * 1.4);
  // sombras hacia el azul y luces hacia el cálido, como una película nocturna
  float luma = dot(color, vec3(.21, .72, .07));
  color = mix(color * vec3(.9, 1., 1.13), color * vec3(1.05, 1., .95), smoothstep(.05, .6, luma));
  color = mix(vec3(luma), color, 1.14);
  color = pow(max(color, 0.), vec3(1. / 2.2));
  color += (hash(gl_FragCoord.xy + fract(uLens.z) * 100.) - .5) * .035 * (1. - luma * .7);
  fragment = vec4(color, 1.);
}`,
};
