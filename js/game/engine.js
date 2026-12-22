// Motor gráfico: pinta un circuito y sus coches con WebGL2 y nada más.
// Orden de cada fotograma: espejo del entorno, mundo y coches, asfalto (que refleja lo anterior),
// marcas y partículas, resplandor y revelado.
import * as shaders from './shaders.js';
import { IDENTITY, VERTEX_BYTES, invert, lookAt, multiply, perspective, place } from './mesh.js';
import { buildCity } from './city.js';
import { makeSigns } from './signs.js';
import { buildCar, WHEEL } from './carbody.js';
import { paintLivery } from './livery.js';
import { toRgb } from './util.js';

const [NEAR, FAR] = [0.25, 1100];
const MAX_CARS = 7; // seis pilotos y el fantasma
const MIRROR_SIZE = 128;
const BLOOM_LEVELS = 6;
const SPRITE_FLOATS = 12; // posición y tamaño, color, movimiento y forma
const MARK_FLOATS = 7;

/** Lo que cambia entre un ordenador y un móvil. */
export const TIERS = {
  pc: { samples: 4, reflectionSteps: 34, reflectionGrowth: 1.17, blurSamples: 9, lightCount: 7, skinScale: 2, maxPixels: 2_300_000, mirrorEvery: 1 },
  movil: { samples: 2, reflectionSteps: 13, reflectionGrowth: 1.42, blurSamples: 4, lightCount: 3, skinScale: 1, maxPixels: 900_000, mirrorEvery: 2 },
};

/** Color de pantalla a luz lineal. */
const linear = hex => toRgb(hex).map(v => (v / 255) ** 2);

export function makeEngine(canvas, tier) {
  const gl = canvas.getContext('webgl2', { antialias: false, alpha: false, depth: false, powerPreference: 'high-performance' });
  if (!gl) throw new Error('Este navegador no tiene WebGL2');
  if (!gl.getExtension('EXT_color_buffer_float') && !gl.getExtension('EXT_color_buffer_half_float')) {
    throw new Error('Esta tarjeta gráfica no puede pintar en alto rango');
  }
  const anisotropy = gl.getExtension('EXT_texture_filter_anisotropic');

  /* ---------- Programas ---------- */
  const constants = Object.entries({
    CARS: MAX_CARS,
    REFLECTION_STEPS: tier.reflectionSteps,
    REFLECTION_GROWTH: tier.reflectionGrowth.toFixed(3),
    BLUR_SAMPLES: tier.blurSamples,
  }).map(([name, value]) => `#define ${name} ${value}\n`).join('');

  function compile(type, source) {
    const shader = gl.createShader(type);
    gl.shaderSource(shader, source.replace('#version 300 es\n', `#version 300 es\n${constants}`));
    gl.compileShader(shader);
    return shader;
  }
  function link({ vertex, fragment }) {
    const program = gl.createProgram();
    const parts = [compile(gl.VERTEX_SHADER, vertex), compile(gl.FRAGMENT_SHADER, fragment)];
    parts.forEach(part => gl.attachShader(program, part));
    gl.linkProgram(program);
    return { program, parts };
  }
  /** Programa con un atajo `set` que elige la llamada según el tipo de cada uniforme. */
  function finish({ program, parts }) {
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
      throw new Error(parts.map(part => gl.getShaderInfoLog(part)).join('\n') || gl.getProgramInfoLog(program));
    }
    const uniforms = {};
    let unit = 0;
    for (let i = 0; i < gl.getProgramParameter(program, gl.ACTIVE_UNIFORMS); i++) {
      const { name, type } = gl.getActiveUniform(program, i);
      const isTexture = type === gl.SAMPLER_2D || type === gl.SAMPLER_CUBE;
      uniforms[name.replace('[0]', '')] = { at: gl.getUniformLocation(program, name), type, unit: isTexture ? unit++ : -1 };
    }
    const setters = {
      [gl.FLOAT]: (at, v) => (v.length ? gl.uniform1fv(at, v) : gl.uniform1f(at, v)),
      [gl.FLOAT_VEC2]: (at, v) => gl.uniform2fv(at, v),
      [gl.FLOAT_VEC3]: (at, v) => gl.uniform3fv(at, v),
      [gl.FLOAT_VEC4]: (at, v) => gl.uniform4fv(at, v),
      [gl.FLOAT_MAT4]: (at, v) => gl.uniformMatrix4fv(at, false, v),
      [gl.INT]: (at, v) => gl.uniform1i(at, v),
    };
    return {
      use: () => gl.useProgram(program),
      set(values) {
        for (const [name, value] of Object.entries(values)) {
          const uniform = uniforms[name];
          if (!uniform) continue; // el compilador quita los que no se usan
          if (uniform.unit < 0) {
            setters[uniform.type](uniform.at, value);
            continue;
          }
          gl.activeTexture(gl.TEXTURE0 + uniform.unit);
          gl.bindTexture(uniform.type === gl.SAMPLER_CUBE ? gl.TEXTURE_CUBE_MAP : gl.TEXTURE_2D, value);
          gl.uniform1i(uniform.at, uniform.unit);
        }
      },
    };
  }
  // se mandan todos a compilar antes de esperar por ninguno: así lo hacen en paralelo
  const linking = Object.entries(shaders).map(([name, source]) => [name, link(source)]);
  const programs = Object.fromEntries(linking.map(([name, linked]) => [name, finish(linked)]));

  /* ---------- Texturas y lienzos intermedios ---------- */
  function makeTexture({ width, height, format = gl.RGBA16F, levels = 1, filter = gl.LINEAR, target = gl.TEXTURE_2D }) {
    const texture = gl.createTexture();
    gl.bindTexture(target, texture);
    gl.texStorage2D(target, levels, format, width, height);
    gl.texParameteri(target, gl.TEXTURE_MIN_FILTER, levels > 1 ? gl.LINEAR_MIPMAP_LINEAR : filter);
    gl.texParameteri(target, gl.TEXTURE_MAG_FILTER, filter);
    gl.texParameteri(target, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(target, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    return texture;
  }
  function textureFrom(source) {
    const levels = Math.floor(Math.log2(Math.max(source.width, source.height))) + 1;
    const texture = makeTexture({ width: source.width, height: source.height, format: gl.RGBA8, levels });
    gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, gl.RGBA, gl.UNSIGNED_BYTE, source);
    gl.generateMipmap(gl.TEXTURE_2D);
    if (anisotropy) gl.texParameterf(gl.TEXTURE_2D, anisotropy.TEXTURE_MAX_ANISOTROPY_EXT, 8);
    return texture;
  }
  function makeFramebuffer(attach) {
    const framebuffer = gl.createFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, framebuffer);
    attach();
    return framebuffer;
  }
  function makeRenderbuffer(format, width, height, samples) {
    const buffer = gl.createRenderbuffer();
    gl.bindRenderbuffer(gl.RENDERBUFFER, buffer);
    gl.renderbufferStorageMultisample(gl.RENDERBUFFER, samples, format, width, height);
    return buffer;
  }

  /** Lienzos del tamaño de la imagen; se rehacen al cambiarlo. */
  let targets = null;
  function makeTargets(width, height) {
    const maxSamples = gl.getInternalformatParameter(gl.RENDERBUFFER, gl.RGBA16F, gl.SAMPLES)[0] ?? 0;
    const samples = Math.min(tier.samples, maxSamples);
    const colorBuffer = makeRenderbuffer(gl.RGBA16F, width, height, samples);
    const depthBuffer = makeRenderbuffer(gl.DEPTH_COMPONENT24, width, height, samples);
    const scene = makeFramebuffer(() => {
      gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.RENDERBUFFER, colorBuffer);
      gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.RENDERBUFFER, depthBuffer);
    });
    // la escena ya resuelta: una copia para reflejar y otra final
    const resolved = [6, 1].map(levels => {
      const color = makeTexture({ width, height, levels });
      const depth = makeTexture({ width, height, format: gl.DEPTH_COMPONENT24, filter: gl.NEAREST });
      const framebuffer = makeFramebuffer(() => {
        gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, color, 0);
        gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.TEXTURE_2D, depth, 0);
      });
      return { color, depth, framebuffer };
    });
    const bloom = Array.from({ length: BLOOM_LEVELS }, (_, i) => {
      const size = [width, height].map(v => Math.max(2, v >> (i + 1)));
      const color = makeTexture({ width: size[0], height: size[1] });
      const framebuffer = makeFramebuffer(() => gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, color, 0));
      return { color, framebuffer, size };
    });
    return {
      width, height, scene, resolved, bloom,
      free() {
        for (const buffer of [colorBuffer, depthBuffer]) gl.deleteRenderbuffer(buffer);
        for (const { color, depth, framebuffer } of [...resolved, ...bloom]) {
          gl.deleteTexture(color);
          if (depth) gl.deleteTexture(depth);
          gl.deleteFramebuffer(framebuffer);
        }
        gl.deleteFramebuffer(scene);
      },
    };
  }

  // dos espejos del entorno: uno se usa mientras el otro se va pintando, una cara cada vez
  const mirrorLevels = Math.log2(MIRROR_SIZE) + 1;
  const mirrorDepth = makeRenderbuffer(gl.DEPTH_COMPONENT24, MIRROR_SIZE, MIRROR_SIZE, 0);
  const mirrors = [0, 1].map(() => {
    const texture = makeTexture({ width: MIRROR_SIZE, height: MIRROR_SIZE, levels: mirrorLevels, target: gl.TEXTURE_CUBE_MAP });
    const faces = [0, 1, 2, 3, 4, 5].map(face =>
      makeFramebuffer(() => {
        gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_CUBE_MAP_POSITIVE_X + face, texture, 0);
        gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.RENDERBUFFER, mirrorDepth);
      }),
    );
    return { texture, faces };
  });
  // hacia dónde mira cada cara del cubo y qué eje queda arriba
  const MIRROR_FACES = [
    [[1, 0, 0], [0, -1, 0]], [[-1, 0, 0], [0, -1, 0]], [[0, 1, 0], [0, 0, 1]],
    [[0, -1, 0], [0, 0, -1]], [[0, 0, 1], [0, -1, 0]], [[0, 0, -1], [0, -1, 0]],
  ];
  let mirrorFace = 0;
  let readyMirror = 0;

  /* ---------- Geometría ---------- */
  function upload(mesh) {
    const array = gl.createVertexArray();
    const buffer = gl.createBuffer();
    gl.bindVertexArray(array);
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
    gl.bufferData(gl.ARRAY_BUFFER, mesh.buffer, gl.STATIC_DRAW);
    const attribute = (i, size, type, isNormalized, offset) => {
      gl.enableVertexAttribArray(i);
      gl.vertexAttribPointer(i, size, type, isNormalized, VERTEX_BYTES, offset);
    };
    attribute(0, 3, gl.FLOAT, false, 0);
    attribute(1, 2, gl.FLOAT, false, 12);
    attribute(2, 4, gl.BYTE, true, 20);
    attribute(3, 4, gl.UNSIGNED_BYTE, true, 24);
    attribute(4, 4, gl.UNSIGNED_BYTE, true, 28);
    gl.bindVertexArray(null);
    return {
      array,
      chunks: mesh.chunks,
      count: mesh.count,
      free() {
        gl.deleteVertexArray(array);
        gl.deleteBuffer(buffer);
      },
    };
  }
  function makeStream(floats, attributes, divisor) {
    const array = gl.createVertexArray();
    const buffer = gl.createBuffer();
    gl.bindVertexArray(array);
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
    let offset = 0;
    attributes.forEach((size, i) => {
      gl.enableVertexAttribArray(i);
      gl.vertexAttribPointer(i, size, gl.FLOAT, false, floats * 4, offset * 4);
      gl.vertexAttribDivisor(i, divisor);
      offset += size;
    });
    gl.bindVertexArray(null);
    return {
      array,
      fill(data, usage = gl.DYNAMIC_DRAW) {
        gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
        gl.bufferData(gl.ARRAY_BUFFER, data, usage);
      },
    };
  }
  const emptyArray = gl.createVertexArray();
  const spriteStream = makeStream(SPRITE_FLOATS, [4, 4, 4], 1);
  const haloStream = makeStream(SPRITE_FLOATS, [4, 4, 4], 1);
  const markStream = makeStream(MARK_FLOATS, [3, 4], 0);

  /** Los seis planos de lo que ve una cámara, para descartar trozos del mundo. */
  function frustumOf(m) {
    return [[0, 1], [0, -1], [1, 1], [1, -1], [2, 1], [2, -1]].map(([row, sign]) => {
      const plane = [0, 1, 2, 3].map(i => m[i * 4 + 3] + sign * m[i * 4 + row]);
      const size = Math.hypot(plane[0], plane[1], plane[2]);
      return plane.map(v => v / size);
    });
  }
  function drawChunks(mesh, frustum) {
    gl.bindVertexArray(mesh.array);
    for (const { start, count, center: [x, y, z], radius } of mesh.chunks) {
      if (frustum.every(([a, b, c, d]) => a * x + b * y + c * z + d > -radius)) gl.drawArrays(gl.TRIANGLES, start, count);
    }
  }
  function drawFullscreen() {
    gl.bindVertexArray(emptyArray);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }

  /* ---------- Circuito ---------- */
  let stage = null;
  function loadTrack(track) {
    if (stage) {
      stage.world.free();
      stage.asphalt.free();
      gl.deleteTexture(stage.signs);
    }
    const { map } = track;
    const { canvas: atlas, regions } = makeSigns(map);
    const city = buildCity(track, regions);
    const halos = new Float32Array(city.halos.flatMap(({ p, color, size }) => [...p, size, ...color.map(v => v * 0.5), 0, 0, 0, 0, 1]));
    haloStream.fill(halos, gl.STATIC_DRAW);
    stage = {
      map,
      world: upload(city.world),
      asphalt: upload(city.asphalt),
      signs: textureFrom(atlas),
      haloCount: city.halos.length,
      lampAt: city.lampAt,
      halfWidth: track.halfWidth,
      sky: map.sky.flatMap(linear),
      haze: [...linear(map.haze), map.fogDensity],
      ambient: linear(map.ambient).map(v => v * 2.2),
      // pintura del suelo: 0 calle, 0.3 autopista (tres carriles), 1 montaña (doble línea ámbar)
      style: map.id === 'touge' ? 1 : map.id === 'anillo' ? 0 : 0.3,
    };
  }

  /* ---------- Coches ---------- */
  const bodies = {};
  const skins = new Map(); // aspecto → texturas
  const wheelMesh = upload(buildCar.wheel().build());

  function bodyOf(car) {
    if (!bodies[car]) {
      const { mesh, shape } = buildCar(car);
      bodies[car] = { mesh: upload(mesh.build()), shape };
    }
    return bodies[car];
  }
  function skinOf(look, scale) {
    const key = [look.car, look.color, look.accent, look.vinyl, look.number, look.name, scale].join();
    if (!skins.has(key)) {
      const { paint, mask } = paintLivery(look, bodyOf(look.car).shape, scale);
      skins.set(key, { paint: textureFrom(paint), mask: textureFrom(mask) });
    }
    // el garaje genera muchas pinturas: se guardan las últimas
    if (skins.size > 16) {
      const [oldest, { paint, mask }] = skins.entries().next().value;
      gl.deleteTexture(paint);
      gl.deleteTexture(mask);
      skins.delete(oldest);
    }
    return skins.get(key);
  }

  /** Pinta un coche: carrocería y cuatro ruedas. `view` lleva lo común a todos. */
  function drawCar({ look, matrix, lamp, brake = 0, flame = 0, ghost = 0, wheelAngle = 0, steer = 0 }, view) {
    const { mesh, shape } = bodyOf(look.car);
    const skin = skinOf(look, look.player ? tier.skinScale : 1);
    const { car } = programs;
    car.use();
    car.set({
      ...view,
      uModel: matrix,
      uSkin: skin.paint,
      uMask: skin.mask,
      uLed: toRgb(look.led).map(v => v / 255),
      uPaint: toRgb(look.color).map(v => v / 255),
      uRim: toRgb(look.rim).map(v => v / 255),
      uLamp: lamp,
      uArches: [shape.front, shape.rear, WHEEL.arch, shape.inner],
      uBrake: brake,
      uFlame: flame,
      uGhost: ghost,
    });
    gl.bindVertexArray(mesh.array);
    gl.drawArrays(gl.TRIANGLES, 0, mesh.count);
    gl.bindVertexArray(wheelMesh.array);
    for (const x of [shape.front, shape.rear]) {
      for (const side of [-1, 1]) {
        const turn = x === shape.front ? steer : 0;
        const hub = place(x, WHEEL.radius, side * shape.track, { heading: turn + (side < 0 ? Math.PI : 0) });
        // girar sobre su eje: en local, la rueda rueda alrededor de z
        const spin = place(0, 0, 0, { pitch: -wheelAngle * side });
        car.set({ uModel: multiply(matrix, multiply(hub, spin)) });
        gl.drawArrays(gl.TRIANGLES, 0, wheelMesh.count);
      }
    }
  }

  /* ---------- Fotograma ---------- */
  let previousCamera = null;

  function drawWorld(camera, frustum, common, lights) {
    const { world } = programs;
    world.use();
    world.set({ ...common, ...lights, uCamera: camera, uModel: IDENTITY, uSigns: stage.signs });
    drawChunks(stage.world, frustum);
  }
  function drawSky(right, up, forward, common) {
    programs.sky.use();
    programs.sky.set({ ...common, uRight: right, uUp: up, uForward: forward });
    drawFullscreen();
  }

  /** Repinta una cara del espejo que rodea al jugador. */
  function updateMirror(eye, common, lights) {
    const face = mirrorFace;
    mirrorFace = (mirrorFace + 1) % 6;
    const next = mirrors[1 - readyMirror];
    const [forward, up] = MIRROR_FACES[face];
    // lookAt no sirve aquí porque también hay que mirar en vertical
    const right = [forward[1] * up[2] - forward[2] * up[1], forward[2] * up[0] - forward[0] * up[2], forward[0] * up[1] - forward[1] * up[0]];
    const along = v => -(v[0] * eye[0] + v[1] * eye[1] + v[2] * eye[2]);
    const view = new Float32Array([
      right[0], up[0], -forward[0], 0, right[1], up[1], -forward[1], 0, right[2], up[2], -forward[2], 0,
      along(right), along(up), -along(forward), 1,
    ]);
    const camera = multiply(perspective(Math.PI / 2, 1, 0.5, 400), view);
    gl.bindFramebuffer(gl.FRAMEBUFFER, next.faces[face]);
    gl.viewport(0, 0, MIRROR_SIZE, MIRROR_SIZE);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    const settings = { ...common, uEye: eye, uMirror: mirrors[readyMirror].texture };
    const frustum = frustumOf(camera);
    drawWorld(camera, frustum, settings, { ...lights, uLightCount: 0 });
    drawChunks(stage.asphalt, frustum);
    drawSky(right, up, forward, settings);
    if (mirrorFace) return;
    gl.bindTexture(gl.TEXTURE_CUBE_MAP, next.texture);
    gl.generateMipmap(gl.TEXTURE_CUBE_MAP);
    readyMirror = 1 - readyMirror;
  }

  /** Copia lo pintado hasta ahora a una textura que se pueda leer. */
  function resolve({ framebuffer, color }, withMips) {
    const { width, height, scene } = targets;
    gl.bindFramebuffer(gl.READ_FRAMEBUFFER, scene);
    gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, framebuffer);
    gl.blitFramebuffer(0, 0, width, height, 0, 0, width, height, gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT, gl.NEAREST);
    if (!withMips) return;
    gl.bindTexture(gl.TEXTURE_2D, color);
    gl.generateMipmap(gl.TEXTURE_2D);
  }

  function drawBloom(image) {
    const { bloom } = targets;
    gl.disable(gl.BLEND);
    programs.shrink.use();
    let source = { color: image, size: [targets.width, targets.height] };
    bloom.forEach((level, i) => {
      gl.bindFramebuffer(gl.FRAMEBUFFER, level.framebuffer);
      gl.viewport(0, 0, ...level.size);
      programs.shrink.set({ uImage: source.color, uPixel: source.size.map(v => 1 / v), uThreshold: i ? 0 : 0.7 });
      drawFullscreen();
      source = level;
    });
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE);
    programs.grow.use();
    for (let i = BLOOM_LEVELS - 1; i > 0; i--) {
      const [from, to] = [bloom[i], bloom[i - 1]];
      gl.bindFramebuffer(gl.FRAMEBUFFER, to.framebuffer);
      gl.viewport(0, 0, ...to.size);
      programs.grow.set({ uImage: from.color, uPixel: from.size.map(v => 1 / v), uAmount: 0.85 });
      drawFullscreen();
    }
    gl.disable(gl.BLEND);
  }

  /**
   * Pinta la escena. `view` es { eye, target, fov, roll }; `cars` son { look, matrix, position, heading… };
   * `lens` lleva desenfoque, aberración y nitro; `tint` tiñe la imagen (fundidos, garaje).
   */
  function render({ view, cars, sprites, marks, time, lens, tint = [1, 1, 1], mirrorAt }) {
    const { width, height } = canvas;
    if (targets?.width !== width || targets?.height !== height) {
      targets?.free();
      targets = makeTargets(width, height);
      previousCamera = null;
    }
    const looking = lookAt(view.eye, view.target, view.roll);
    const camera = multiply(perspective(view.fov, width / height, NEAR, FAR), looking);
    const frustum = frustumOf(camera);
    const right = [looking[0], looking[4], looking[8]];
    const up = [looking[1], looking[5], looking[9]];
    const forward = [-looking[2], -looking[6], -looking[10]];
    const { map } = stage;

    // luces de los coches, de más cerca a más lejos por si no caben todas
    const distance = c => (c.position[0] - view.eye[0]) ** 2 + (c.position[2] - view.eye[2]) ** 2;
    const lit = cars.filter(c => !c.ghost).sort((a, b) => distance(a) - distance(b)).slice(0, tier.lightCount);
    const pack = (size, get) => {
      const data = new Float32Array(MAX_CARS * size);
      lit.forEach((c, i) => data.set(get(c), i * size));
      return data;
    };
    const lights = {
      uLightCount: lit.length,
      uCarPlace: pack(4, c => [...c.position, c.heading]),
      uCarGlow: pack(4, c => [...linear(c.look.led), c.brake]),
      uCarFlame: pack(1, c => [c.flame]),
    };
    const common = {
      uTime: time,
      uEye: view.eye,
      uAmbient: stage.ambient,
      uHaze: stage.haze,
      uWet: map.wet,
      uSky: stage.sky,
      uSkyOptions: [map.skyline, map.moon ?? 0, time, view.eye[1]],
      uPlanes: [NEAR, FAR],
    };

    gl.enable(gl.DEPTH_TEST);
    gl.depthFunc(gl.LEQUAL);
    gl.disable(gl.BLEND);
    gl.disable(gl.CULL_FACE);
    if (Math.floor(time * 60) % tier.mirrorEvery === 0) updateMirror(mirrorAt, common, lights);
    common.uMirror = mirrors[readyMirror].texture;

    gl.bindFramebuffer(gl.FRAMEBUFFER, targets.scene);
    gl.viewport(0, 0, width, height);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    for (const c of cars) drawCar(c, { ...common, uCamera: camera });
    drawWorld(camera, frustum, common, lights);
    const wide = Math.tan(view.fov / 2);
    drawSky(right.map(v => (v * wide * width) / height), up.map(v => v * wide), forward, common);
    const [before, final] = targets.resolved;
    resolve(before, true);

    // el asfalto va aparte porque refleja todo lo anterior
    gl.bindFramebuffer(gl.FRAMEBUFFER, targets.scene);
    programs.road.use();
    programs.road.set({
      ...common, ...lights,
      uCamera: camera,
      uModel: IDENTITY,
      uScene: before.color,
      uDepth: before.depth,
      uRain: map.rain,
      uHalfWidth: stage.halfWidth,
      uStyle: stage.style,
    });
    drawChunks(stage.asphalt, frustum);

    gl.enable(gl.BLEND);
    gl.blendFuncSeparate(gl.ONE, gl.ONE_MINUS_SRC_ALPHA, gl.ZERO, gl.ONE);
    gl.depthMask(false);
    if (marks.count) {
      markStream.fill(marks.data);
      programs.mark.use();
      programs.mark.set({ uCamera: camera });
      gl.bindVertexArray(markStream.array);
      gl.drawArrays(gl.TRIANGLES, 0, marks.count);
    }
    resolve(final, false);
    gl.bindFramebuffer(gl.FRAMEBUFFER, targets.scene);
    programs.sprite.use();
    programs.sprite.set({ ...common, uCamera: camera, uRight: right, uUp: up, uDepth: final.depth, uPixel: [1 / width, 1 / height] });
    gl.bindVertexArray(haloStream.array);
    gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, stage.haloCount);
    if (sprites.count) {
      spriteStream.fill(sprites.data.subarray(0, sprites.count * SPRITE_FLOATS));
      gl.bindVertexArray(spriteStream.array);
      gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, sprites.count);
    }
    gl.depthMask(true);
    gl.disable(gl.BLEND);
    resolve(final, false);

    gl.disable(gl.DEPTH_TEST);
    drawBloom(final.color);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, width, height);
    programs.develop.use();
    programs.develop.set({
      uImage: final.color,
      uBloom: targets.bloom[0].color,
      uDepth: final.depth,
      uReproject: multiply(previousCamera ?? camera, invert(camera)),
      uLens: [previousCamera ? lens.blur : 0, lens.aberration, time % 100, lens.nitro],
      uTint: tint,
    });
    drawFullscreen();
    previousCamera = camera;
    lastCamera = camera;
  }

  let lastCamera = IDENTITY;
  /** Punto del mundo a la pantalla: { x, y } de 0 a 1 y la distancia, o null si queda detrás. */
  function project([x, y, z]) {
    const m = lastCamera;
    const w = m[3] * x + m[7] * y + m[11] * z + m[15];
    if (w < 0.5) return null;
    return {
      x: ((m[0] * x + m[4] * y + m[8] * z + m[12]) / w + 1) / 2,
      y: (1 - (m[1] * x + m[5] * y + m[9] * z + m[13]) / w) / 2,
      distance: w,
    };
  }
  return { loadTrack, render, project, lampAt: p => stage.lampAt(p) };
}
