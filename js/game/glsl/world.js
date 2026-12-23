// Sombreadores del mundo: edificios y objetos, y el asfalto mojado que los refleja.
import { FOG, HEAD, LIGHTING, MATERIALS, NOISE, SKY, VERTEX_INPUT } from './common.js';

const VERTEX = `${HEAD}${VERTEX_INPUT}
uniform mat4 uCamera;
out vec3 vWorld, vNormal, vColor, vLocal, vInward;
out vec2 vUv;
out float vShade;
flat out int vMaterial;
flat out vec4 vLook, vMore;
uniform vec3 uEye;
void main() {
  vWorld = placed();
  vNormal = turn(aNormal);
  vLocal = aPosition * uScale;
  // la mirada en los ejes de la pieza, para ver las habitaciones por dentro
  vec3 to = vWorld - uEye;
  float c = cos(iPlace.w), s = sin(iPlace.w);
  vInward = vec3(c * to.x + s * to.z, to.y, -s * to.x + c * to.z);
  vColor = aColor * aColor;
  vUv = aUv;
  vShade = aShade;
  vMaterial = int(aMaterial + .5);
  vLook = iLook;
  vMore = iMore;
  gl_Position = uCamera * vec4(vWorld, 1.);
}`;

/** Recorta los racimos de hojas para que no se vean las caras planas; de lejos ya no hace falta. */
const LEAVES = `
bool isLeafGap(vec3 local, float away) {
  vec2 q = local.xz * 6. + local.yy * vec2(4.6, -3.7);
  float close = smoothstep(26., 9., away); // de cerca, hojas sueltas en vez de racimos
  return noise(q) * .6 + mix(noise(q * 2.7 + 4.), noise(q * 5.3), close) * .4 + close * (noise(q * 2.1 + 9.) - .5) * .5 < .47 * smoothstep(60., 25., away) + close * .06;
}`;

/** Solo profundidad: sirve a la oclusión, a las sombras y para no sombrear lo que no se ve. */
export const depth = {
  vertex: `${HEAD}${VERTEX_INPUT}
uniform mat4 uCamera;
void main() { gl_Position = uCamera * vec4(placed(), 1.); }`,
  fragment: `${HEAD}
void main() {}`,
};

/** La misma pasada para los árboles, con sus huecos entre hojas. */
export const leafDepth = {
  vertex: VERTEX,
  fragment: `${HEAD}
in vec3 vWorld, vLocal;
flat in int vMaterial;
uniform vec3 uEye;
${NOISE}${LEAVES}
void main() { if (vMaterial == 17 && isLeafGap(vLocal, distance(vWorld, uEye))) discard; }`,
};

export const world = {
  vertex: VERTEX,
  fragment: `${HEAD}
in vec3 vWorld, vNormal, vColor, vLocal, vInward;
in vec2 vUv;
in float vShade;
flat in int vMaterial;
flat in vec4 vLook, vMore;
uniform sampler2D uSigns;
uniform vec4 uRegions[REGIONS]; // recortes del atlas de rótulos
uniform float uTime, uWet, uMoon;
out vec4 fragment;
${NOISE}${LIGHTING}${FOG}${MATERIALS}${LEAVES}
// material → capa de textura, metros por repetición, rugosidad si no hay textura y metal
const int LAYER[26] = int[26](0, 1, 2, 3, 4, 5, 6, 7, 6, -1, -1, -1, -1, -1, 8, 9, 10, -1, 11, 12, -1, -1, -1, -1, 13, 14);
const float METRES[26] = float[26](3., 2., 3., 3., 1.5, 2., 2., 2., 2., 1., 1., 1., 1., 1., 4., 3., 4., 1., 1.5, 2., 1., 1., 1., 1., 2., 3.);
const float METAL[26] = float[26](0., 0., 0., 0., 0., 0., .0, .75, .0, 0., 0., 0., 0., 0., 0., 0., 0., 0., 0., 0., 0., 0., 0., 1., 0., 0.);

/** Habitación detrás del cristal: el rayo entra y choca con suelo, techo, tabiques o fondo. */
vec3 room(vec2 at, vec3 ray, vec2 size, float deep, vec2 id, float lit, bool isShop) {
  vec3 inside = vec3(at, 0.);
  vec3 step3 = vec3((mix(vec2(0.), size, step(0., ray.xy)) - at) / ray.xy, deep / max(ray.z, .001));
  float t = min(step3.x, min(step3.y, step3.z));
  vec3 hit = inside + ray * t;
  float r = hash(id), q = hash(id + 7.3);
  vec3 wall = mix(vec3(.62, .5, .36), vec3(.5, .56, .58), step(.55, q)) * (.55 + .5 * r);
  vec3 color;
  if (t == step3.z) {
    color = wall;
    vec2 g = hit.xy / size;
    if (isShop) { // estanterías con género
      vec2 shelf = vec2(hit.x * 9., hit.y * 2.6);
      float row = step(.12, fract(shelf.y)) * step(hit.y, 2.3);
      vec3 goods = .25 + .75 * vec3(hash(floor(shelf) + id), hash(floor(shelf) + id + 3.), hash(floor(shelf) + id + 9.));
      color = mix(color * .6, goods * .8, row * step(.15, fract(shelf.x)));
    } else {
      float door = step(abs(g.x - .2 - .6 * r), .13) * step(g.y, .68);
      float frame = step(abs(g.x - .8 + .5 * q), .1) * step(abs(g.y - .58), .09);
      color = mix(color, color * .35, max(door, frame));
    }
  } else if (t == step3.y) color = ray.y > 0. ? vec3(.7) * (.6 + 1.6 * smoothstep(.5, .1, length((hit.xz - vec2(size.x, deep) * .5) / vec2(size.x, deep)))) : vec3(.24, .17, .11);
  else color = wall * .8;
  // muebles y gente a media habitación
  float middle = deep * (.35 + .3 * q);
  if (ray.z * t > middle) {
    vec2 m = at + ray.xy * (middle / ray.z);
    float low = step(m.y, .75 + .25 * r) * step(abs(m.x - size.x * (.25 + .5 * r)), .7);
    float body = step(length((m - vec2(size.x * (.2 + .6 * q), .95)) / vec2(.24, .62)), 1.) + step(length(m - vec2(size.x * (.2 + .6 * q), 1.62)), .13);
    color *= 1. - .82 * max(low, min(body, 1.) * step(isShop ? .3 : .68, r));
  }
  float fall = 1. / (1. + .09 * hit.z * hit.z);
  return color * fall * lit;
}
void main() {
  vec3 n = normalize(vNormal);
  vec3 toEye = normalize(uEye - vWorld);
  if (dot(n, toEye) < 0. && vMaterial == 17) n = -n; // las hojas se ven por las dos caras
  vec3 tint = vColor * vLook.rgb;
  vec3 glow = vec3(0.);
  Surface s = Surface(vWorld, n, toEye, tint, .7, 0., vShade);
  int layer = vMaterial < 26 ? LAYER[vMaterial] : -1;
  if (layer >= 0) {
    vec3 color; float rough;
    s.n = readMaterial(layer, vUv / METRES[vMaterial] + vLook.a * 7., n, vWorld, 1., color, rough);
    float macro = .72 + .56 * noise(vWorld.xz * .21 + vWorld.y * .17);
    s.albedo = min(color * tint * macro * 1.5, .85);
    s.rough = rough;
    s.metal = METAL[vMaterial];
    // el agua oscurece y pule lo que mira al cielo; en las paredes escurre a rachas
    float up = smoothstep(.55, .9, n.y);
    float wet = uWet * mix(.25 * smoothstep(.45, .8, noise(vec2(dot(vWorld.xz, vec2(1.)) * 1.3, vWorld.y * .16))), .55 + .45 * smoothstep(.4, .65, fbm(vWorld.xz * .4)), up);
    s.albedo *= 1. - .5 * wet;
    s.rough = mix(s.rough, .09, wet * .85);
    s.n = normalize(mix(s.n, n, wet * up * .75));
  } else if (vMaterial == 9 || vMaterial == 22) { // ventana o escaparate
    bool isShop = vMaterial == 22;
    vec2 size = vec2(3.6, isShop ? 4. : 3.3);
    vec2 id = vec2(floor(vLook.a * 997.), floor(vWorld.y * .3)) + vLook.a * 31.;
    float r = hash(id + 2.);
    float isLit = isShop ? 1. : step(1. - vMore.y, r);
    vec3 ray = normalize(vec3(vInward.z, vInward.y, -vInward.x)); // a la derecha, arriba y hacia dentro
    vec2 at = clamp(vec2(vLocal.z + 1.8, vLocal.y), vec2(.02), size - .02);
    vec3 warm = isShop ? mix(vec3(1., .82, .6), vec3(.86, .95, 1.), step(.5, r)) : mix(vec3(1., .62, .32), mix(vec3(1., .8, .55), vec3(.72, .86, 1.), step(.86, hash(id + 5.))), step(.45, hash(id + 11.)));
    vec3 inside = room(at, ray, size, isShop ? 5. : 4.2, id, 1., isShop) * warm * (isShop ? 1.15 : .55 + .5 * hash(id + 4.)) * isLit;
    if (!isShop) { // cortinas y estores
      float side = hash(id + 8.);
      float open = .5 * hash(id + 12.);
      float cloth = side < .35 ? step(.5 - open * .8, abs(at.x / size.x - .5)) : side < .7 ? step(size.y * (.3 + .9 * open), at.y) : 0.;
      float fold = .75 + .25 * sin(at.x * 60.);
      inside = mix(inside, warm * isLit * .16 * fold, cloth * .92);
    }
    s.albedo = vec3(.01);
    s.rough = .04 + .05 * noise(vWorld.xy * .8 + vWorld.z);
    s.n = normalize(n + (noise(vWorld.xy * .5 + vWorld.z * .5) - .5) * .02);
    glow = inside * (1. - .8 * pow(1. - max(dot(n, toEye), 0.), 4.)) * vShade;
  } else if (vMaterial == 10) { // lámpara o tubo
    glow = tint * 7.;
    s.albedo = tint;
  } else if (vMaterial == 11) { // rótulo del atlas
    int region = int(vMore.x + .5);
    vec3 image = vec3(0.);
    if (region > 0) {
      vec4 cut = uRegions[region - 1];
      image = texture(uSigns, mix(cut.xw, cut.zy, vUv)).rgb;
    }
    float flicker = fract(vLook.a * 57.) > .9 ? .3 + .7 * step(.12, fract(sin(floor(uTime * 14.) * 91.7 + vLook.a * 50.) * 437.)) : 1.;
    image *= image;
    s.albedo = image * .4 + .01;
    s.rough = .25;
    glow = image * 2. * flicker;
  } else if (vMaterial == 26) { // cartel suelto: las coordenadas ya son las del atlas
    vec3 image = texture(uSigns, vUv).rgb;
    float r = vColor.r;
    float flicker = r > .86 ? .3 + .7 * step(.12, fract(sin(floor(uTime * 14.) * 91.7 + r * 50.) * 437.)) : 1.;
    image *= image;
    s.albedo = image * (vColor.g > .5 ? .8 : .4) + .01;
    s.rough = vColor.g > .5 ? .6 : .25;
    glow = vColor.g > .5 ? vec3(0.) : image * 2.1 * flicker;
  } else if (vMaterial == 17) { // hojas: dejan pasar parte de la luz
    if (isLeafGap(vLocal, distance(vWorld, uEye))) discard;
    s.albedo = tint * (.6 + .8 * hash(floor(vWorld.xz * 6.) + floor(vWorld.y * 6.)));
    s.rough = .55;
    s.n = normalize(mix(n, vec3(0., 1., 0.), .35));
  } else if (vMaterial == 20) { // río y bahía
    vec2 p = vWorld.xz * .3;
    vec2 slope = vec2(noise(p * 1.3 + uTime * .5) + noise(p * 3.7 - uTime * .8) * .5 + noise(p * 9. + uTime) * .2, noise(p * 1.3 + 40. - uTime * .45) + noise(p * 3.7 + 9. + uTime * .7) * .5 + noise(p * 9. + 5. - uTime) * .2) - .85;
    s.n = normalize(vec3(slope.x * .16, 1., slope.y * .16));
    s.albedo = vec3(.006, .01, .012);
    s.rough = .06 + smoothstep(20., 300., distance(vWorld, uEye)) * .14;
  } else if (vMaterial == 12) s.rough = .35;
  else if (vMaterial == 21) s.rough = .8;
  else if (vMaterial == 23) { s.metal = 1.; s.rough = .3; }
  vec3 color = illuminate(s) + glow;
  color += s.albedo * vec3(.24, .33, .52) * uMoon * max(dot(s.n, vec3(.55, .57, .6)), 0.) * vShade;
  fragment = vec4(addHaze(color, vWorld, uEye), 1.);
}`,
};

/* ---------- Asfalto ---------- */
export const road = {
  vertex: VERTEX,
  fragment: `${HEAD}
in vec3 vWorld, vNormal;
in vec2 vUv; // metros: a lo ancho y a lo largo
uniform sampler2D uScene, uDepth; // lo ya pintado, para reflejarlo
uniform mat4 uCamera;
uniform vec2 uPlanes; // cerca y lejos
uniform vec4 uMarks;  // semiancho, estilo de la pintura, lluvia y circuito largo
uniform float uTime, uWet;
out vec4 fragment;
${NOISE}${LIGHTING}${FOG}${MATERIALS}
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
      float lod = clamp(1. + log2(1. + roughness * high * 6.), 1., 5.);
      return vec4(min(textureLod(uScene, uv, lod).rgb, vec3(3.)), // con tope: un neón fino no deja puntos sueltos
        edge.x * smoothstep(0., .06, 1. - uv.y));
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
  float x = vUv.x, z = vUv.y, half_ = uMarks.x, style = uMarks.y;
  vec3 toEye = normalize(uEye - vWorld);
  float away = distance(uEye, vWorld);
  vec3 flatNormal = normalize(vNormal);
  vec3 a, b; float ra, rb;
  // dos lecturas a escalas distintas, para que no se note la repetición
  bool isCobble = style > 1.5 && style < 2.5, isGarage = style > 2.5;
  vec3 na = readMaterial(isCobble ? 13 : 8, vWorld.xz / (isCobble ? 1.4 : 4.), flatNormal, vWorld, 1., a, ra);
  vec3 nb = readMaterial(8, vWorld.zx / 7.3 + .37, flatNormal, vWorld, .7, b, rb);
  float blend = isCobble ? 0. : smoothstep(.35, .65, fbm(vWorld.xz * .13));
  vec3 asphalt = mix(a, b, blend) * (.7 + .6 * fbm(vWorld.xz * .05));
  vec3 bumped = normalize(mix(na, nb, blend));
  float rough = mix(ra, rb, blend);
  if (isCobble) bumped = normalize(mix(flatNormal, bumped, mix(.7, .25, smoothstep(6., 40., away)))); // de lejos las juntas harían pana
  if (isGarage) { // hormigón pulido y sellado
    bumped = readMaterial(0, vWorld.xz / 3.7, flatNormal, vWorld, .5, asphalt, rough);
    asphalt *= .2 + .3 * fbm(vWorld.xz * .4);
    rough *= .4;
  }
  // rodadas pulidas y manchas de aceite en el centro de cada carril
  float lane = half_ * .5;
  float track = exp(-pow((abs(abs(x) - lane) - .85) * 2.2, 2.));
  asphalt *= 1. - .22 * track;
  asphalt *= 1. - .35 * exp(-pow(abs(abs(x) - lane) * 2.2, 2.)) * fbm(vec2(x * 2., z * .3));

  // pintura gastada
  float worn = smoothstep(.25, .6, fbm(vWorld.xz * 2.1) * .7 + fbm(vWorld.xz * 11.) * .4);
  float paint = stripe(abs(x), half_ - .38, .07);
  vec3 paintColor = vec3(.5);
  float dash = step(fract(z / 9.), .42);
  if (style < .5) paint = max(paint, stripe(abs(x), half_ / 3., .07) * dash); // autopista: tres carriles
  else if (style < 1.) paint = max(paint, max(stripe(x, 0., .07) * dash, stripe(abs(x), half_ * .5 + .4, .05) * step(fract(z / 60.), .3)));
  else if (style < 1.5) { // montaña: doble línea ámbar
    float middle = max(stripe(x, -.13, .055), stripe(x, .13, .055));
    paint = max(paint, middle);
    paintColor = mix(paintColor, vec3(.55, .3, .03), step(abs(x), 1.));
  } else if (isGarage) { // plazas de aparcamiento
    paint = max(stripe(mod(z + 1.6, 3.2), 1.6, .05) * step(5.2, abs(x)), stripe(abs(x), 5.2, .05));
    paintColor = vec3(.6, .42, .05);
  } else { // Londres: doble amarilla junto al bordillo y centro discontinuo
    float yellow = max(stripe(abs(x), half_ - .3, .05), stripe(abs(x), half_ - .52, .05));
    paint = max(yellow, stripe(x, 0., .05) * step(fract(z / 6.), .5));
    paintColor = mix(vec3(.5), vec3(.55, .36, .03), step(half_ - .8, abs(x)));
  }
  // pasos de cebra cada tanto y parrilla de salida
  float zebra = mod(z, 172.);
  if (style > .4 && style != 1. && !isGarage && zebra > 160. && zebra < 164.) { paint = max(paint, step(fract(x / 1.), .5) * step(abs(x), half_ - .8)); paintColor = vec3(.5); }
  if (style > .4 && style != 1. && !isGarage && zebra > 158. && zebra < 158.35) paint = step(abs(x), half_ - .6);
  if (z < 3.2 && !isGarage) { paint = mod(floor(x / .8) + floor(z / .8), 2.); paintColor = vec3(.36); }
  paint *= .25 + .75 * worn;
  asphalt = mix(asphalt, paintColor, paint);
  rough = mix(rough, .5, paint);

  // el agua llena lo hundido: charcos junto al bordillo y en las rodadas
  float low = fbm(vWorld.xz * .13 + 20.) * .75 + noise(vWorld.xz * .9) * .12 + track * .07 + smoothstep(half_ - 1.4, half_, abs(x)) * .22;
  float puddle = smoothstep(.72 - uWet * .3, .8 - uWet * .24, low);
  float film = uWet * (.5 + .5 * puddle);
  vec2 ripple = vec2(0.);
  if (uMarks.z > 0.) {
    vec2 cell = vWorld.xz * 2.4;
    vec2 id = floor(cell);
    float age = fract(uTime * 1.6 + hash(id) * 7.);
    vec2 drop = fract(cell) - .5 - (vec2(hash(id + 3.), hash(id + 5.)) - .5) * .5;
    float r = length(drop);
    ripple = normalize(drop + 1e-4) * sin((r - age * .5) * 46.) * smoothstep(.09, 0., abs(r - age * .45)) * (1. - age) * .08 * smoothstep(26., 6., away);
  }
  vec3 n = normalize(mix(bumped, flatNormal, clamp(film * .55 + puddle * .45, 0., .97)) + vec3(ripple.x, 0., ripple.y));
  rough = mix(rough, mix(.24, .035, puddle), film);
  rough = clamp(rough + smoothstep(20., 140., away) * .1, .03, 1.);
  asphalt *= 1. - .55 * film;

  Surface s = Surface(vWorld, n, toEye, asphalt, rough, 0., 1.);
  vec3 f0 = vec3(.03);
  float shade = 1.;
  vec3 cars = carLight(s, f0, asphalt, shade);
  float open = texture(uOcclusion, gl_FragCoord.xy * uPixel).r * shade;
  vec3 color = lampLight(s, f0, asphalt) * mix(open, 1., .4) * mix(shade, 1., .1) + cars * mix(open, 1., .4);
  color += asphalt * (uAmbient * .7 + min(textureLod(uMirror, flatNormal, 6.).rgb, vec3(.5)) * .6) * open;

  float jitter = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(.06711056, .00583715))));
  // el brillo rugoso se reparte moviendo un poco la normal en cada píxel
  vec2 wobble = (vec2(noise(vWorld.xz * 38.), noise(vWorld.xz * 38. + 70.)) - .5) * rough * .22 * smoothstep(60., 8., away);
  vec3 ray = reflect(-toEye, normalize(n + vec3(wobble.x, 0., wobble.y)));
  ray.y = abs(ray.y) + .002;
  float fresnel = .025 + .975 * pow(1. - max(dot(n, toEye), 0.), 5.);
  vec4 hit = vec4(0.);
  vec3 far = ray;
  if (isGarage) {
    // la sala es una caja: se busca dónde da el rayo en ella y solo el coche se traza en pantalla
    vec3 room = vec3(20., 2.25, 0.), size = vec3(18.8, 2.2, 12.8);
    vec3 walls = (room + size * sign(ray) - vWorld) / ray;
    far = vWorld + ray * min(walls.x, min(walls.y, walls.z)) - vec3(20., .95, 0.);
    float reach = (1.3 - vWorld.y) / ray.y;
    vec2 body = abs(vWorld.xz + ray.xz * min(reach, 2.) - room.xz);
    if (body.x < 3.4 && body.y < 2.2) hit = trace(vWorld + vec3(0., .04, 0.), ray, jitter * .3, rough);
  } else hit = trace(vWorld + vec3(0., .04, 0.), ray, jitter, rough);
  vec3 mirror = mix(textureLod(uMirror, far, 1. + rough * 6.).rgb * .8, hit.rgb, hit.a);
  color += min(mirror, vec3(7.)) * fresnel * mix(.12, 1., film) * mix(open, 1., .3);
  fragment = vec4(addHaze(color, vWorld, uEye), 1.);
}`,
};

export const sky = {
  vertex: `${HEAD}
out vec2 vUv;
void main() {
  vUv = vec2(gl_VertexID == 1 ? 2. : 0., gl_VertexID == 2 ? 2. : 0.);
  gl_Position = vec4(vUv * 2. - 1., 1., 1.);
}`,
  fragment: `${HEAD}
in vec2 vUv;
uniform vec3 uRight, uUp, uForward; // ejes de la cámara, ya escalados por el ángulo de visión
uniform vec4 uHaze;
out vec4 fragment;
${NOISE}${SKY}
void main() {
  vec2 p = vUv * 2. - 1.;
  vec3 d = normalize(uForward + uRight * p.x + uUp * p.y);
  vec3 color = skyColor(d);
  fragment = vec4(mix(color, uHaze.rgb, exp(-max(d.y, 0.) * 22.) * .7), 1.);
}`,
};
