// Sombreadores de los coches: pintura con barniz, cristales con reflejo, faros y pilotos.
import { FOG, HEAD, LIGHTING, NOISE } from './common.js';

const VERTEX = `${HEAD}
layout(location=0) in vec3 aPosition;
layout(location=1) in float aMaterial;
layout(location=2) in vec3 aNormal;
layout(location=3) in float aShade;
layout(location=4) in vec2 aUv;
layout(location=5) in vec3 aColor;
uniform mat4 uCamera, uModel;
uniform float uScale;
invariant gl_Position;
out vec3 vWorld, vLocal, vNormal, vColor;
out vec2 vUv;
out float vShade;
out float vMaterial; // sin «flat»: Safari copiaría los índices del coche en cada pintada; en un triángulo es siempre el mismo
void main() {
  vLocal = aPosition * uScale;
  vec4 world = uModel * vec4(vLocal, 1.);
  vWorld = world.xyz;
  vNormal = mat3(uModel) * aNormal;
  vColor = aColor * aColor;
  vUv = aUv;
  vShade = aShade;
  vMaterial = aMaterial;
  gl_Position = uCamera * world;
}`;

export const carDepth = { vertex: VERTEX, fragment: `${HEAD}
void main() {}` };

export const car = {
  vertex: VERTEX,
  fragment: `${HEAD}
in vec3 vWorld, vLocal, vNormal, vColor;
in vec2 vUv;
in float vShade;
in float vMaterial;
uniform sampler2D uSkin; // pintura, vinilos y juntas
uniform sampler2D uPlate;
uniform vec3 uLed, uRim, uPaint;
uniform float uBrake, uFlame, uGhost, uTime, uWet, uLampPower;
out vec4 fragment;
${NOISE}${LIGHTING}${FOG}
void main() {
  vec3 n = normalize(vNormal + 1e-6);
  vec3 toEye = normalize(uEye - vWorld);
  float facing = clamp(dot(n, toEye), 0., 1.);
  float away = distance(uEye, vWorld);
  if (uGhost > 0.) { // fantasma: solo el contorno, a rayas
    if (hash(gl_FragCoord.xy) > .16 + pow(1. - facing, 1.5) * .7) discard;
    fragment = vec4(uLed * (.1 + 1.6 * pow(1. - facing, 2.)) * (.6 + .4 * sin(vWorld.y * 46. - uTime * 6.)), 0.);
    return;
  }
  Surface s = Surface(vWorld, n, toEye, vColor, .5, 0., vShade);
  vec3 glow = vec3(0.);
  float coat = 0., opacity = 1.;
  int m = int(vMaterial + .5);
  if (m == 0) {
    vec4 skin = texture(uSkin, vUv);
    s.albedo = skin.rgb * skin.rgb;
    // laca metalizada: las escamas brillan al mirarlas de frente
    float flake = noise(vLocal.xy * 420. + vLocal.z * 310.) * smoothstep(7., 2., away);
    s.albedo *= .8 + .35 * pow(facing, 2.) + .5 * flake * pow(facing, 3.);
    s.metal = .35 * skin.a;
    s.rough = .36;
    coat = skin.a;
  } else if (m == 3) { s.albedo = uRim; s.metal = 1.; s.rough = .24; }
  else if (m == 4) glow = uLed * 9.;
  else if (m == 5) { s.metal = 1.; s.albedo = vec3(.4); s.rough = .32; glow = vec3(2.2, .4, .06) * uBrake * uBrake * smoothstep(.06, .14, length(vLocal.xy)); }
  else if (m == 6) { s.metal = 1.; s.albedo = vec3(.75); s.rough = .1; }
  else if (m == 7) { // cristal: refleja lo de fuera y deja ver lo de dentro
    s.albedo = vec3(.004);
    s.rough = .03;
    opacity = .42 + .58 * pow(1. - facing, 4.);
  } else if (m == 8) { // carbono con sarga
    vec2 weave = floor((abs(n.y) > .6 ? vLocal.xz : vLocal.xy) * 160.);
    s.albedo = vec3(.018) * (mod(weave.x + weave.y, 4.) < 2. ? 1.4 : .6);
    s.rough = .3;
    coat = .8;
  } else if (m == 10) glow = vec3(1., .97, .9) * 22. * uLampPower;
  else if (m == 11) glow = vec3(1., .03, .015) * (.25 + 1.5 * pow(facing, 6.)) * (1.3 + uBrake * 9.) * uLampPower; // el centro del piloto arde más que el borde
  else if (m == 12) { s.albedo = vec3(.5, .16, .01); s.rough = .2; }
  else if (m == 13) { vec3 plate = texture(uPlate, vec2(vUv.x, 1. - vUv.y)).rgb; s.albedo = plate * plate * .8; glow = s.albedo * .25; }
  else if (m == 14) { s.albedo = vec3(.02); s.metal = .6; s.rough = .45; }
  else if (m == 15) { s.albedo = vec3(.008); s.rough = .9; }
  else if (m == 16) { s.albedo = vec3(.01); glow = vec3(.5, .8, 2.6) * uFlame * 3.; }
  else if (m == 17) { s.albedo = uPaint; s.rough = .2; coat = 1.; }
  else if (m == 2) { s.albedo = vec3(.014); s.rough = mix(.75, .4, uWet); }
  else if (m == 1) s.rough = .42;
  // el neón de los bajos sube por la chapa
  glow += s.albedo * (1. - .9 * s.metal) * uLed * max(0., .4 - n.y * .6) * exp(-vLocal.y * 3.4) * 1.6 * step(float(m), 9.);
  vec3 color = illuminate(s);
  if (coat > 0.) {
    Surface top = s;
    top.albedo = vec3(0.);
    top.metal = 0.;
    top.rough = .045 + .03 * uWet * noise(vLocal.xy * 60. + vLocal.z * 40.);
    float shade = 1.;
    vec3 varnish = lampLight(top, vec3(.045), vec3(0.)) + mirrorLight(top, vec3(.045)) * (.35 + .65 * vShade);
    color = color * (1. - .05 * coat) + varnish * coat;
  }
  color += glow;
  color = addHaze(color, vWorld, uEye);
  fragment = vec4(color, opacity);
}`,
};
