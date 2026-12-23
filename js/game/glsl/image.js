// Sombreadores que trabajan sobre la imagen: oclusión, partículas, resplandor y revelado.
import { HEAD, NOISE } from './common.js';

const FULLSCREEN = `${HEAD}
out vec2 vUv;
void main() {
  vUv = vec2(gl_VertexID == 1 ? 2. : 0., gl_VertexID == 2 ? 2. : 0.);
  gl_Position = vec4(vUv * 2. - 1., 1., 1.);
}`;

/** Oclusión ambiental: cuánto tapan a cada punto los que tiene al lado. */
export const occlusion = {
  vertex: FULLSCREEN,
  fragment: `${HEAD}
in vec2 vUv;
uniform sampler2D uDepth;
uniform vec4 uView; // tangentes de medio ángulo, cerca y lejos
out vec4 fragment;
vec3 at(vec2 uv) {
  // al centro del píxel: a media resolución cae justo entre cuatro y salían bandas
  vec2 size = vec2(textureSize(uDepth, 0));
  uv = (floor(uv * size - .25) + .5) / size;
  float z = textureLod(uDepth, uv, 0.).r * 2. - 1.;
  float d = 2. * uView.z * uView.w / (uView.w + uView.z - z * (uView.w - uView.z));
  return vec3((uv * 2. - 1.) * uView.xy * d, -d);
}
void main() {
  vec3 p = at(vUv);
  if (-p.z > 120.) { fragment = vec4(1.); return; }
  vec2 texel = 1. / vec2(textureSize(uDepth, 0));
  vec3 r = at(vUv + vec2(texel.x, 0.)) - p, l = p - at(vUv - vec2(texel.x, 0.));
  vec3 u = at(vUv + vec2(0., texel.y)) - p, d = p - at(vUv - vec2(0., texel.y));
  vec3 n = normalize(cross(abs(r.z) < abs(l.z) ? r : l, abs(u.z) < abs(d.z) ? u : d));
  float spin = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(.06711056, .00583715)))) * 6.2832;
  float reach = 1.1, sum = 0.;
  vec2 size = reach / (uView.xy * -p.z) * .5;
  size *= min(1., .16 / max(size.x, size.y));
  for (int i = 0; i < OCCLUSION_SAMPLES; i++) {
    float t = (float(i) + .5) / float(OCCLUSION_SAMPLES), a = float(i) * 2.4 + spin;
    vec3 v = at(vUv + vec2(cos(a), sin(a)) * size * t) - p;
    float vv = dot(v, v);
    sum += max(dot(v, n) - .035 + p.z * .003, 0.) / (vv + .02) * max(0., 1. - vv / (reach * reach));
  }
  fragment = vec4(clamp(1. - sum * 2.1 / float(OCCLUSION_SAMPLES), 0., 1.));
}`,
};
export const soften = {
  vertex: FULLSCREEN,
  fragment: `${HEAD}
in vec2 vUv;
uniform sampler2D uImage;
uniform vec2 uPixel;
out vec4 fragment;
void main() {
  float sum = 0.;
  for (int i = 0; i < 16; i++) sum += texture(uImage, vUv + (vec2(i & 3, i >> 2) - 1.5) * uPixel).r;
  fragment = vec4(pow(sum / 16., 1.3));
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
${NOISE}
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
  if (vShape == 0) soft *= clamp((1. / gl_FragCoord.w - 1.5) * .22, 0., 1.); // el humo pegado a la cámara no vela la pantalla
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
  if (uThreshold > 0.) sum = peak >= 0. && peak < 6e4 ? sum * min(1., 26. / max(peak, .001)) : vec3(0.); // ni un punto muy brillante quema media imagen ni uno inválido la apaga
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
uniform vec4 uLens; // desenfoque, aberración, tiempo y nitro
uniform vec3 uTint;
uniform float uExposure;
uniform vec2 uPixel;
uniform mat4 uUnproject;      // de pantalla a mundo
uniform vec4 uCarPlace[CARS]; // posición y rumbo; el jugador, el primero
uniform int uCarCount;
out vec4 fragment;
/** ¿Cae este punto de la pantalla en alguno de los primeros coches? Van con la cámara: no se emborronan. */
bool isCar(vec2 uv, int count) {
  vec4 q = uUnproject * vec4(vec3(uv, texture(uDepth, uv).r) * 2. - 1., 1.);
  vec3 p = q.xyz / q.w;
  for (int i = 0; i < count; i++) {
    vec3 to = p - uCarPlace[i].xyz;
    vec2 ahead = vec2(cos(uCarPlace[i].w), sin(uCarPlace[i].w));
    if (abs(dot(to.xz, ahead)) < 2.4 && abs(dot(to.xz, vec2(-ahead.y, ahead.x))) < 1.1 && to.y > .035 && to.y < 1.7) return true;
  }
  return false;
}
vec3 squeeze(vec3 c) { return c / (1. + max(c.r, max(c.g, c.b))); }
float hash(vec2 p) {
  vec3 q = fract(vec3(p.xyx) * .1031);
  q += dot(q, q.yzx + 33.33);
  return fract((q.x + q.y) * q.z);
}
// película: curva ACES con mezcla de canales, para que lo muy brillante pierda color como en una foto
vec3 film(vec3 x) {
  x = mat3(.59719, .076, .0284, .35458, .90834, .13383, .04823, .01566, .83777) * x;
  x = (x * (x + .0245786) - .000090537) / (x * (.983729 * x + .4329510) + .238081);
  return clamp(mat3(1.60475, -.10208, -.00327, -.53108, 1.10813, -.07276, -.07367, -.00605, 1.07602) * x, 0., 1.);
}
void main() {
  vec2 middle = vUv - .5;
  vec3 color = texture(uImage, vUv).rgb;
  // afilado suave: devuelve el detalle que quita el suavizado de bordes
  vec3 around = texture(uImage, vUv + vec2(uPixel.x, 0.)).rgb + texture(uImage, vUv - vec2(uPixel.x, 0.)).rgb + texture(uImage, vUv + vec2(0., uPixel.y)).rgb + texture(uImage, vUv - vec2(0., uPixel.y)).rgb;
  color = max(color + clamp((color - around * .25) * .35, -.05 - color * .2, .05 + color * .2), 0.);
  if (BLUR_SAMPLES > 0 && uLens.x > 0. && !isCar(vUv, uCarCount)) {
    vec4 before = uReproject * vec4(vec3(vUv, texture(uDepth, vUv).r) * 2. - 1., 1.);
    vec2 motion = (vUv - (before.xy / before.w * .5 + .5)) * uLens.x;
    float size = length(motion);
    if (size > uPixel.x) {
      motion *= min(1., .05 / max(size, 1e-5));
      float jitter = hash(gl_FragCoord.xy + uLens.z) - .5;
      float weight = 1.;
      color = squeeze(color); // se promedia comprimido: un neón muy brillante no deja puntos sueltos
      for (int i = 0; i < BLUR_SAMPLES; i++) {
        vec2 uv = vUv + motion * ((float(i) + jitter) / float(BLUR_SAMPLES) - .5);
        if (isCar(uv, min(uCarCount, 1))) continue;
        color += squeeze(texture(uImage, uv).rgb);
        weight += 1.;
      }
      color /= weight;
      color /= max(1. - max(color.r, max(color.g, color.b)), .02);
    }
  }
  float edge = dot(middle, middle);
  vec2 shift = middle * edge * uLens.y;
  // solo la diferencia con la imagen nítida: así no deshace el desenfoque de un color y deja franjas
  vec3 sharp = texture(uImage, vUv).rgb;
  color.r = max(color.r + (texture(uImage, vUv + shift).r - sharp.r) * .5, 0.);
  color.b = max(color.b + (texture(uImage, vUv - shift).b - sharp.b) * .5, 0.);
  vec3 bloom = texture(uBloom, vUv).rgb;
  color = mix(color, bloom, .035) + bloom * (.055 + uLens.w * .05);
  color *= uTint * (1. - edge * .9);
  color = film(color * uExposure);
  // sombras hacia el azul verdoso y luces cálidas, como película nocturna
  float luma = dot(color, vec3(.21, .72, .07));
  color = mix(color * vec3(.93, 1., 1.07), color * vec3(1.04, 1., .95), smoothstep(.02, .5, luma));
  color = pow(max(color, 0.), vec3(1. / 2.2));
  color += (hash(gl_FragCoord.xy + fract(uLens.z) * 100.) - .5) * .03 * (1. - luma * .7);
  fragment = vec4(color, 1.);
}`,
};
