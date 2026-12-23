// Motor gráfico: pinta un circuito y sus coches con WebGL2 y nada más.
// Orden de cada fotograma: espejo del entorno, sombras de los faros, profundidad y oclusión, mundo y coches,
// asfalto (que refleja lo anterior), cristales, partículas, resplandor y revelado.
import * as worldShaders from './glsl/world.js';
import * as carShaders from './glsl/car.js';
import * as imageShaders from './glsl/image.js';
import { IDENTITY, MESH_VERTEX_BYTES, invert, lookAt, multiply, perspective, place } from './mesh.js';
import { PIECE_VERTEX_BYTES, download, loadPack } from './pack.js';
import { buildLightGrid, lampSampler } from './lights.js';
import { buildCity } from './city.js';
import { INSTANCE_FLOATS } from './stage.js';
import { buildWorkshop } from './workshop.js';
import { makeSigns } from './signs.js';
import { paintLivery, paintPlate } from './livery.js';
import { toRgb } from './util.js';

const ASSETS = new URL('../../assets/juego/', import.meta.url);
const DOWNLOAD_BYTES = 9_750_000; // para la barra de carga; aproximado
const [NEAR, FAR] = [0.25, 1100];
const MAX_CARS = 7; // seis pilotos y el fantasma
const BLOOM_LEVELS = 6;
const SPRITE_FLOATS = 12; // posición y tamaño, color, movimiento y forma
const MARK_FLOATS = 7;
const REGIONS = 72; // recortes del atlas de rótulos que caben en el sombreador
const BEAM_SIZE = 1024;
const TREE = /^(cedro|arce|arbol)/;
const SMALL_THINGS_FAR = 130; // m: más allá no se pintan papeleras, conos y demás
const WHEEL_RADIUS = 0.335;
// el orden es el de las capas que espera glsl/world.js
const MATERIALS = ['hormigon', 'ladrillo', 'piedra', 'enlucido', 'azulejo', 'madera', 'metal_pintado', 'galvanizado', 'asfalto', 'acera', 'tierra', 'corteza', 'pizarra', 'hierba'];

/** Lo que cambia entre un ordenador y un móvil. */
export const TIERS = {
  pc: { samples: 4, lights: 8, reflectionSteps: 24, reflectionGrowth: 1.25, blurSamples: 9, occlusionSamples: 10, carLights: 7, skinScale: 2, materialSize: 1024, mirrorSize: 256, near: 36, carNear: 14, far: 520, maxPixels: 1_700_000, mirrorEvery: 1, beamShadows: true },
  movil: { samples: 2, lights: 4, reflectionSteps: 12, reflectionGrowth: 1.45, blurSamples: 4, occlusionSamples: 0, carLights: 3, skinScale: 1, materialSize: 512, mirrorSize: 128, near: 36, carNear: 10, far: 260, maxPixels: 850_000, mirrorEvery: 2, beamShadows: false },
};

/** Color de pantalla a luz lineal. */
const linear = hex => toRgb(hex).map(v => (v / 255) ** 2);

/** Crea el motor. `onProgress` recibe de 0 a 1 mientras se descargan modelos y texturas. */
export async function makeEngine(canvas, tier, onProgress = () => {}) {
  const gl = canvas.getContext('webgl2', { antialias: false, alpha: false, depth: false, powerPreference: 'high-performance' });
  if (!gl) throw new Error('Este navegador no tiene WebGL2');
  const hasFloat = gl.getExtension('EXT_color_buffer_float');
  if (!hasFloat && !gl.getExtension('EXT_color_buffer_half_float')) {
    throw new Error('Esta tarjeta gráfica no puede pintar en alto rango');
  }
  const anisotropy = gl.getExtension('EXT_texture_filter_anisotropic');

  /* ---------- Programas ---------- */
  const constants = Object.entries({
    CARS: MAX_CARS,
    LIGHTS: tier.lights,
    REGIONS,
    OCCLUSION_SAMPLES: Math.max(1, tier.occlusionSamples),
    REFLECTION_STEPS: tier.reflectionSteps,
    REFLECTION_GROWTH: tier.reflectionGrowth.toFixed(3),
    BLUR_SAMPLES: tier.blurSamples,
    ...(tier.beamShadows && { BEAM_SHADOWS: 1 }),
  }).map(([name, value]) => `#define ${name} ${value}\n`).join('');

  const TEXTURE_KINDS = {
    [gl.SAMPLER_2D]: gl.TEXTURE_2D, [gl.UNSIGNED_INT_SAMPLER_2D]: gl.TEXTURE_2D, [gl.SAMPLER_2D_SHADOW]: gl.TEXTURE_2D,
    [gl.SAMPLER_CUBE]: gl.TEXTURE_CUBE_MAP, [gl.SAMPLER_2D_ARRAY]: gl.TEXTURE_2D_ARRAY,
  };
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
      const isTexture = type in TEXTURE_KINDS;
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
          gl.bindTexture(TEXTURE_KINDS[uniform.type], value);
          gl.uniform1i(uniform.at, uniform.unit);
        }
      },
    };
  }
  // se mandan todos a compilar antes de esperar por ninguno: así lo hacen en paralelo
  const linking = Object.entries({ ...worldShaders, ...carShaders, ...imageShaders }).map(([name, source]) => [name, link(source)]);

  /* ---------- Descarga ---------- */
  let received = 0;
  const onBytes = bytes => onProgress(Math.min(1, (received += bytes) / DOWNLOAD_BYTES));
  const loading = Promise.all([
    loadPack(new URL('ciudad.pack', ASSETS), onBytes),
    loadPack(new URL('coches.pack', ASSETS), onBytes),
    ...MATERIALS.map(async name => (await download(new URL(`materiales/${name}.webp`, ASSETS), onBytes)).blob()),
  ]);
  const [cityPack, carPack, ...materialFiles] = await loading;
  const programs = Object.fromEntries(linking.map(([name, linked]) => [name, finish(linked)]));

  /* ---------- Texturas y lienzos intermedios ---------- */
  const LIGHT = hasFloat ? gl.R11F_G11F_B10F : gl.RGBA16F; // luz sin transparencia: la mitad de memoria que RGBA16F
  function makeTexture({ width, height, format = LIGHT, levels = 1, filter = gl.LINEAR, target = gl.TEXTURE_2D }) {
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
  /** Lista de texturas de los materiales: cada fichero trae el color a la izquierda y el relieve a la derecha. */
  async function makeMaterials() {
    const size = tier.materialSize;
    const texture = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D_ARRAY, texture);
    gl.texStorage3D(gl.TEXTURE_2D_ARRAY, Math.log2(size) + 1, gl.RGBA8, size, size, MATERIALS.length * 2);
    // de uno en uno: descomprimirlos todos a la vez agota la memoria de un móvil
    for (const [i, file] of materialFiles.entries()) {
      for (const half of [0, 1]) {
        const image = await createImageBitmap(file, half * 1024, 0, 1024, 1024, { resizeWidth: size, resizeHeight: size, resizeQuality: 'high' });
        gl.bindTexture(gl.TEXTURE_2D_ARRAY, texture);
        gl.texSubImage3D(gl.TEXTURE_2D_ARRAY, 0, 0, 0, i * 2 + half, size, size, 1, gl.RGBA, gl.UNSIGNED_BYTE, image);
        image.close();
      }
    }
    gl.generateMipmap(gl.TEXTURE_2D_ARRAY);
    gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
    if (anisotropy) gl.texParameterf(gl.TEXTURE_2D_ARRAY, anisotropy.TEXTURE_MAX_ANISOTROPY_EXT, 8);
    return texture;
  }
  const materials = await makeMaterials();
  const white = makeTexture({ width: 1, height: 1, format: gl.RGBA8 });
  gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array([255, 255, 255, 255]));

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
    const maxSamples = gl.getInternalformatParameter(gl.RENDERBUFFER, LIGHT, gl.SAMPLES)[0] ?? 0;
    const samples = Math.min(tier.samples, maxSamples);
    const colorBuffer = makeRenderbuffer(LIGHT, width, height, samples);
    const depthBuffer = makeRenderbuffer(gl.DEPTH_COMPONENT24, width, height, samples);
    const scene = makeFramebuffer(() => {
      gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.RENDERBUFFER, colorBuffer);
      gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.RENDERBUFFER, depthBuffer);
    });
    // la escena ya resuelta: una copia para reflejar, con su profundidad, y la final
    const resolved = [6, 1].map((levels, i) => {
      const color = makeTexture({ width, height, levels });
      const depth = i ? null : makeTexture({ width, height, format: gl.DEPTH_COMPONENT24, filter: gl.NEAREST });
      const framebuffer = makeFramebuffer(() => {
        gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, color, 0);
        if (depth) gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.TEXTURE_2D, depth, 0);
      });
      return { color, depth, framebuffer };
    });
    const bloom = Array.from({ length: BLOOM_LEVELS }, (_, i) => {
      const size = [width, height].map(v => Math.max(2, v >> (i + 1)));
      const color = makeTexture({ width: size[0], height: size[1] });
      const framebuffer = makeFramebuffer(() => gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, color, 0));
      return { color, framebuffer, size };
    });
    // oclusión a media resolución: cruda y suavizada
    const occlusion = [0, 1].map(() => {
      const size = [width, height].map(v => Math.max(2, v >> 1));
      const color = makeTexture({ width: size[0], height: size[1], format: gl.RGBA8 });
      const framebuffer = makeFramebuffer(() => gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, color, 0));
      return { color, framebuffer, size };
    });
    return {
      width, height, scene, resolved, bloom, occlusion,
      free() {
        for (const buffer of [colorBuffer, depthBuffer]) gl.deleteRenderbuffer(buffer);
        for (const { color, depth, framebuffer } of [...resolved, ...bloom, ...occlusion]) {
          gl.deleteTexture(color);
          if (depth) gl.deleteTexture(depth);
          gl.deleteFramebuffer(framebuffer);
        }
        gl.deleteFramebuffer(scene);
      },
    };
  }

  // dos espejos del entorno: uno se usa mientras el otro se va pintando, una cara cada vez
  const mirrorLevels = Math.log2(tier.mirrorSize) + 1;
  const mirrorDepth = makeRenderbuffer(gl.DEPTH_COMPONENT24, tier.mirrorSize, tier.mirrorSize, 0);
  const mirrors = [0, 1].map(() => {
    const texture = makeTexture({ width: tier.mirrorSize, height: tier.mirrorSize, levels: mirrorLevels, target: gl.TEXTURE_CUBE_MAP });
    const faces = [0, 1, 2, 3, 4, 5].map(face =>
      makeFramebuffer(() => {
        gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_CUBE_MAP_POSITIVE_X + face, texture, 0);
        gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.RENDERBUFFER, mirrorDepth);
      }),
    );
    return { texture, faces };
  });
  // sombras que echan los faros del jugador
  const beamDepth = makeTexture({ width: BEAM_SIZE, height: BEAM_SIZE, format: gl.DEPTH_COMPONENT24 });
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_COMPARE_MODE, gl.COMPARE_REF_TO_TEXTURE);
  const beamTarget = makeFramebuffer(() => gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.TEXTURE_2D, beamDepth, 0));

  // hacia dónde mira cada cara del cubo y qué eje queda arriba
  const MIRROR_FACES = [
    [[1, 0, 0], [0, -1, 0]], [[-1, 0, 0], [0, -1, 0]], [[0, 1, 0], [0, 0, 1]],
    [[0, -1, 0], [0, 0, -1]], [[0, 0, 1], [0, -1, 0]], [[0, 0, -1], [0, -1, 0]],
  ];
  let mirrorFace = 0;
  let readyMirror = 0;

  /* ---------- Geometría ---------- */
  const attribute = (i, size, type, isNormalized, stride, offset) => {
    gl.enableVertexAttribArray(i);
    gl.vertexAttribPointer(i, size, type, isNormalized, stride, offset);
  };
  /** Malla del circuito hecha al vuelo (mesh.js): suelo, vallas, túnel. No es una copia, va en su sitio. */
  function upload(mesh) {
    const array = gl.createVertexArray();
    const buffer = gl.createBuffer();
    gl.bindVertexArray(array);
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
    gl.bufferData(gl.ARRAY_BUFFER, mesh.buffer, gl.STATIC_DRAW);
    const stride = MESH_VERTEX_BYTES;
    attribute(0, 3, gl.FLOAT, false, stride, 0);
    attribute(1, 1, gl.UNSIGNED_SHORT, false, stride, 12);
    attribute(2, 3, gl.BYTE, true, stride, 16);
    attribute(3, 1, gl.UNSIGNED_BYTE, true, stride, 19);
    attribute(4, 2, gl.FLOAT, false, stride, 20);
    attribute(5, 3, gl.UNSIGNED_BYTE, true, stride, 28);
    gl.bindVertexArray(null);
    return {
      array,
      chunks: mesh.chunks,
      free() {
        gl.deleteVertexArray(array);
        gl.deleteBuffer(buffer);
      },
    };
  }
  /** Sube un .pack y deja cada pieza lista para pintarse. */
  function uploadPack({ pieces, body }) {
    const [vertices, indices] = [gl.createBuffer(), gl.createBuffer()];
    gl.bindVertexArray(null);
    gl.bindBuffer(gl.ARRAY_BUFFER, vertices);
    gl.bufferData(gl.ARRAY_BUFFER, body, gl.STATIC_DRAW);
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, indices);
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, body, gl.STATIC_DRAW);
    return Object.fromEntries(Object.entries(pieces).map(([name, piece]) => {
      const array = gl.createVertexArray();
      gl.bindVertexArray(array);
      gl.bindBuffer(gl.ARRAY_BUFFER, vertices);
      gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, indices);
      const [stride, start] = [PIECE_VERTEX_BYTES, piece.vertices];
      attribute(0, 3, gl.SHORT, false, stride, start);
      attribute(1, 1, gl.UNSIGNED_SHORT, false, stride, start + 6);
      attribute(2, 3, gl.BYTE, true, stride, start + 8);
      attribute(3, 1, gl.UNSIGNED_BYTE, true, stride, start + 11);
      attribute(4, 2, gl.FLOAT, false, stride, start + 12);
      attribute(5, 3, gl.UNSIGNED_BYTE, true, stride, start + 20);
      gl.bindVertexArray(null);
      return [name, { ...piece, array }];
    }));
  }
  const cityPieces = uploadPack(cityPack);
  const carPieces = uploadPack(carPack);

  /** Copias visibles desde una cámara: se eligen cada fotograma y se mandan juntas. */
  function makeCrowd() {
    const buffer = gl.createBuffer();
    let data = new Float32Array(INSTANCE_FLOATS * 4096);
    let draws = [];
    return {
      /** Junta las copias que ve `frustum`: a más de `near` metros, con menos detalle; lo menudo, solo de cerca. */
      gather(frustum, eye, near, far) {
        const groups = new Map();
        let total = 0;
        const add = (name, items) => {
          if (!groups.has(name)) groups.set(name, []);
          groups.get(name).push(items);
          total += items.length;
        };
        for (const cell of [...stage.cells, ...stage.moving]) {
          const [x, y, z] = cell.center;
          const distance = Math.hypot(x - eye[0], y - eye[1], z - eye[2]);
          if (distance - cell.radius > far || !frustum.every(([a, b, c, d]) => a * x + b * y + c * z + d > -cell.radius)) continue;
          for (const { name, items } of cell.groups) {
            const hasFar = `${name}_lejos` in cityPieces;
            const limit = hasFar ? near : name.endsWith('_lejos') ? Infinity : SMALL_THINGS_FAR;
            const rest = hasFar ? `${name}_lejos` : null;
            if (distance + cell.radius < limit) add(name, items);
            else if (distance - cell.radius > limit) rest && add(rest, items);
            else {
              for (let i = 0; i < items.length; i += INSTANCE_FLOATS) {
                const isNear = Math.hypot(items[i] - eye[0], items[i + 1] - eye[1], items[i + 2] - eye[2]) < limit;
                if (isNear || rest) add(isNear ? name : rest, items.subarray(i, i + INSTANCE_FLOATS));
              }
            }
          }
        }
        if (total > data.length) data = new Float32Array(total * 1.5);
        draws = [];
        let offset = 0;
        for (const [name, lists] of groups) {
          const start = offset;
          for (const items of lists) {
            data.set(items, offset);
            offset += items.length;
          }
          draws.push({ piece: cityPieces[name], isTree: TREE.test(name), start: start * 4, count: (offset - start) / INSTANCE_FLOATS });
        }
        gl.bindVertexArray(null);
        gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
        gl.bufferData(gl.ARRAY_BUFFER, data.subarray(0, offset), gl.STREAM_DRAW);
      },
      /** `leaves`: solo los árboles (true), solo lo demás (false) o todo. */
      draw(program, leaves) {
        for (const { piece, isTree, start, count } of draws) {
          if (leaves !== undefined && leaves !== isTree) continue;
          gl.bindVertexArray(piece.array);
          gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
          for (let i = 0; i < 3; i++) {
            attribute(6 + i, 4, gl.FLOAT, false, INSTANCE_FLOATS * 4, start + i * 16);
            gl.vertexAttribDivisor(6 + i, 1);
          }
          program.set({ uScale: piece.scale });
          gl.drawElementsInstanced(gl.TRIANGLES, piece.count, gl.UNSIGNED_INT, piece.indices, count);
        }
      },
      get size() { return draws.reduce((sum, d) => sum + (d.piece.count / 3) * d.count, 0); },
    };
  }
  const [crowd, mirrorCrowd, beamCrowd] = [makeCrowd(), makeCrowd(), makeCrowd()];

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
  function drawChunks(mesh, frustum, program) {
    gl.bindVertexArray(mesh.array);
    // la malla no es una copia: sin mover, sin tinte y sin rótulo
    gl.vertexAttrib4f(6, 0, 0, 0, 0);
    gl.vertexAttrib4f(7, 1, 1, 1, 0);
    gl.vertexAttrib4f(8, 0, 0, 1, 0);
    program.set({ uScale: 1 });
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
  function dataTexture(format, kind, type, width, height, data) {
    const texture = makeTexture({ width, height, format, filter: gl.NEAREST });
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
    gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, width, height, kind, type, data);
    return texture;
  }
  function loadTrack(track) {
    if (stage) {
      stage.ground.free();
      stage.asphalt.free();
      for (const texture of [stage.signs, stage.lights, stage.grid]) gl.deleteTexture(texture);
    }
    const { map } = track;
    const { canvas: atlas, regions } = makeSigns(map);
    const names = Object.keys(regions);
    const build = map.id === 'garaje' ? buildWorkshop : buildCity;
    const city = build(track, { data: cityPack.data, has: name => name in cityPieces, regions, signOf: name => names.indexOf(name) + 1 });
    const halos = new Float32Array(city.halos.flatMap(({ p, color, size }) => [...p, size, ...color.map(v => v * 0.3), 0, 0, 0, 0, 1]));
    haloStream.fill(halos, gl.STATIC_DRAW);
    const grid = buildLightGrid(city.lights, tier.lights);
    const cuts = new Float32Array(REGIONS * 4);
    names.forEach((name, i) => cuts.set(regions[name], i * 4));
    stage = {
      map,
      cells: city.cells,
      moving: [], // el tráfico: una casilla por vehículo, distinta en cada fotograma
      ground: upload(city.ground),
      asphalt: upload(city.asphalt),
      signs: textureFrom(atlas),
      lights: dataTexture(gl.RGBA32F, gl.RGBA, gl.FLOAT, grid.width, grid.height, grid.data),
      grid: dataTexture(gl.RGBA16UI, gl.RGBA_INTEGER, gl.UNSIGNED_SHORT, (grid.columns * tier.lights) / 4, grid.rows, grid.grid),
      gridArea: grid.area,
      haloCount: city.halos.length,
      lampAt: lampSampler(city.lights),
      cuts,
      sky: map.sky.flatMap(linear),
      haze: [...linear(map.haze), map.fogDensity],
      ambient: linear(map.ambient),
      marks: [track.halfWidth, { anillo: 0, touge: 1, londres: 1.7, garaje: 3 }[map.id] ?? 0.5, map.rain, 0],
    };
  }

  /* ---------- Coches ---------- */
  const skins = new Map(); // aspecto → textura
  const plates = new Map();
  function skinOf(look, scale) {
    const key = [look.car, look.color, look.accent, look.vinyl, look.number, look.name, scale].join();
    if (!skins.has(key)) skins.set(key, textureFrom(paintLivery(look, carPack.data[look.car], scale)));
    // el garaje genera muchas pinturas: se guardan las últimas
    if (skins.size > 16) {
      const [oldest, texture] = skins.entries().next().value;
      gl.deleteTexture(texture);
      skins.delete(oldest);
    }
    return skins.get(key);
  }
  function plateOf(look) {
    if (!plates.has(look.id)) plates.set(look.id, textureFrom(paintPlate(look)));
    return plates.get(look.id);
  }
  const STREET_LOOK = { led: '#000000' };
  /** Un vehículo del tráfico como copia de su pieza, en su propia casilla. */
  function packVehicle({ id, piece, position, heading }) {
    const seed = (Number(id.slice(5)) * 0.37) % 1;
    return { center: position, radius: cityPack.data[piece]?.radio ?? 7, groups: [{ name: piece, items: new Float32Array([...position, heading, 1, 1, 1, seed, 0, 0.4, 1, 0]) }] };
  }
  /** Las piezas de un coche y dónde va cada una. */
  function partsOf({ look, matrix, wheelAngle = 0, steer = 0 }, isFar) {
    const { front, rear, track } = carPack.data[look.car];
    const piece = name => carPieces[`${look.car}${name}`];
    const parts = [{ piece: isFar ? piece('_lejos') : piece(''), matrix }];
    for (const x of [front, rear]) {
      for (const side of [-1, 1]) {
        // la cara buena de la rueda mira a la derecha: la izquierda va girada
        const hub = multiply(matrix, place(x, WHEEL_RADIUS, side * track, { heading: (x === front ? steer : 0) + (side < 0 ? Math.PI : 0), roll: 0.03 }));
        parts.push({ piece: piece(isFar ? '_rueda_lejos' : '_rueda'), matrix: multiply(hub, place(0, 0, 0, { pitch: -wheelAngle * side })) });
        if (!isFar) parts.push({ piece: piece('_pinza'), matrix: hub });
      }
    }
    return parts;
  }
  function drawPart(program, { piece, matrix }) {
    program.set({ uModel: matrix, uScale: piece.scale });
    gl.bindVertexArray(piece.array);
    gl.drawElements(gl.TRIANGLES, piece.count, gl.UNSIGNED_INT, piece.indices);
  }
  function dressCar({ look, brake = 0, flame = 0, ghost = 0, order = -1 }, view) {
    const { car } = programs;
    car.use();
    car.set({
      ...view,
      uSkin: skinOf(look, look.player ? tier.skinScale : 1),
      uPlate: plateOf(look),
      uLed: linear(look.led),
      uPaint: linear(look.color),
      uRim: linear(look.rim),
      uBrake: brake,
      uFlame: flame,
      uGhost: ghost,
      uSelf: order,
    });
    return car;
  }

  /* ---------- Fotograma ---------- */
  let previousCamera = null;

  function drawWorld(camera, frustum, view, people) {
    const { world } = programs;
    world.use();
    world.set({ ...view, uCamera: camera });
    drawChunks(stage.ground, frustum, world);
    people.draw(world);
  }
  function drawSky(right, up, forward, view) {
    programs.sky.use();
    programs.sky.set({ ...view, uRight: right, uUp: up, uForward: forward });
    drawFullscreen();
  }

  /** Repinta una cara del espejo que rodea al jugador. */
  function updateMirror(eye, view) {
    const face = mirrorFace;
    mirrorFace = (mirrorFace + 1) % 6;
    const next = mirrors[1 - readyMirror];
    const [forward, up] = MIRROR_FACES[face];
    // lookAt no sirve aquí porque también hay que mirar en vertical
    const right = [forward[1] * up[2] - forward[2] * up[1], forward[2] * up[0] - forward[0] * up[2], forward[0] * up[1] - forward[1] * up[0]];
    const along = v => -(v[0] * eye[0] + v[1] * eye[1] + v[2] * eye[2]);
    const looking = new Float32Array([
      right[0], up[0], -forward[0], 0, right[1], up[1], -forward[1], 0, right[2], up[2], -forward[2], 0,
      along(right), along(up), -along(forward), 1,
    ]);
    const camera = multiply(perspective(Math.PI / 2, 1, 0.5, 400), looking);
    gl.bindFramebuffer(gl.FRAMEBUFFER, next.faces[face]);
    gl.viewport(0, 0, tier.mirrorSize, tier.mirrorSize);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    const settings = { ...view, uEye: eye, uMirror: mirrors[readyMirror].texture, uOcclusion: white, uCarCount: 0, uLightLimit: 4 };
    const frustum = frustumOf(camera);
    mirrorCrowd.gather(frustum, eye, 0, 180);
    drawWorld(camera, frustum, settings, mirrorCrowd);
    drawChunks(stage.asphalt, frustum, programs.world);
    drawSky(right, up, forward, settings);
    if (mirrorFace) return;
    gl.bindTexture(gl.TEXTURE_CUBE_MAP, next.texture);
    gl.generateMipmap(gl.TEXTURE_CUBE_MAP);
    readyMirror = 1 - readyMirror;
  }

  /** Profundidad vista desde los faros del jugador: lo que tapan queda en sombra. */
  function updateBeam(player, cars) {
    const [x, y, z] = player.position;
    const [c, s] = [Math.cos(player.heading), Math.sin(player.heading)];
    const eye = [x + c * 2.15, y + 0.62, z + s * 2.15];
    const camera = multiply(perspective(0.95, 1.7, 0.4, 75), lookAt(eye, [eye[0] + c * 10, eye[1] - 0.25, eye[2] + s * 10]));
    const frustum = frustumOf(camera);
    gl.bindFramebuffer(gl.FRAMEBUFFER, beamTarget);
    gl.viewport(0, 0, BEAM_SIZE, BEAM_SIZE);
    gl.clear(gl.DEPTH_BUFFER_BIT);
    beamCrowd.gather(frustum, eye, 12, 75);
    drawDepth(camera, eye, frustum, beamCrowd, cars.filter(other => other !== player), true);
    return camera;
  }
  function drawDepth(camera, eye, frustum, people, cars, isFar) {
    const { depth, leafDepth, carDepth } = programs;
    gl.colorMask(false, false, false, false);
    depth.use();
    depth.set({ uCamera: camera });
    if (!isFar) drawChunks(stage.asphalt, frustum, depth);
    drawChunks(stage.ground, frustum, depth);
    people.draw(depth, false);
    leafDepth.use();
    leafDepth.set({ uCamera: camera, uEye: eye });
    people.draw(leafDepth, true);
    carDepth.use();
    carDepth.set({ uCamera: camera });
    for (const c of cars) if (!c.ghost) for (const part of isFar ? partsOf(c, true) : c.parts) drawPart(carDepth, part);
    gl.colorMask(true, true, true, true);
  }
  /** Oscurece rincones y juntas a partir de la profundidad de la escena. */
  function updateOcclusion(view, aspect) {
    const [raw, smooth] = targets.occlusion;
    gl.disable(gl.DEPTH_TEST);
    gl.viewport(0, 0, ...raw.size);
    gl.bindFramebuffer(gl.FRAMEBUFFER, raw.framebuffer);
    const tangent = Math.tan(view.fov / 2);
    programs.occlusion.use();
    programs.occlusion.set({ uDepth: targets.resolved[0].depth, uView: [tangent * aspect, tangent, NEAR, FAR] });
    drawFullscreen();
    gl.bindFramebuffer(gl.FRAMEBUFFER, smooth.framebuffer);
    programs.soften.use();
    programs.soften.set({ uImage: raw.color, uPixel: raw.size.map(v => 1 / v) });
    drawFullscreen();
    gl.enable(gl.DEPTH_TEST);
    return smooth.color;
  }

  /** Copia lo pintado hasta ahora a una textura que se pueda leer. */
  function resolve({ framebuffer, color }, { withMips = false, buffers = gl.COLOR_BUFFER_BIT } = {}) {
    const { width, height, scene } = targets;
    gl.bindFramebuffer(gl.READ_FRAMEBUFFER, scene);
    gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, framebuffer);
    gl.blitFramebuffer(0, 0, width, height, 0, 0, width, height, buffers, gl.NEAREST);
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
      programs.shrink.set({ uImage: source.color, uPixel: source.size.map(v => 1 / v), uThreshold: i ? 0 : 1 });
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
   * `traffic`, copias de piezas de la ciudad en movimiento: { piece, position, heading, brake };
   * `lens` lleva desenfoque, aberración y nitro; `tint` tiñe la imagen (fundidos, garaje).
   */
  function render({ view, cars, traffic = [], sprites, marks, time, lens, tint = [1, 1, 1], mirrorAt }) {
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

    // el jugador va el primero (sus faros echan sombra) y luego los demás de cerca a lejos
    const distance = c => Math.hypot(c.position[0] - view.eye[0], c.position[2] - view.eye[2]);
    // el tráfico también lleva faros, pilotos y sombra debajo
    stage.moving = traffic.map(packVehicle);
    const street = traffic.map(v => ({ ...v, look: STREET_LOOK, flame: 0 }));
    const lit = [...cars.filter(c => !c.ghost), ...street].sort((a, b) => Number(Boolean(b.look.player)) - Number(Boolean(a.look.player)) || distance(a) - distance(b)).slice(0, tier.carLights);
    const pack = (size, get) => {
      const data = new Float32Array(MAX_CARS * size);
      lit.forEach((c, i) => data.set(get(c), i * size));
      return data;
    };
    const common = {
      uTime: time,
      uEye: view.eye,
      uAmbient: stage.ambient,
      uHaze: stage.haze,
      uWet: map.wet,
      uMoon: map.moon ?? 0,
      uSky: stage.sky,
      uSkyOptions: [map.skyline, map.moon ?? 0, time, view.eye[1]],
      uPlanes: [NEAR, FAR],
      uPixel: [1 / width, 1 / height],
      uSigns: stage.signs,
      uRegions: stage.cuts,
      uMaterials: materials,
      uLights: stage.lights,
      uGrid: stage.grid,
      uGridArea: stage.gridArea,
      uLightLimit: tier.lights,
      uCarCount: lit.length,
      uCarPlace: pack(4, c => [...c.position, c.heading]),
      uCarGlow: pack(4, c => [...linear(c.look.led), c.brake]),
      uCarFlame: pack(1, c => [c.flame]),
      uLampPower: 1,
      uSelf: -1,
      uBeam: IDENTITY,
      uBeamDepth: beamDepth,
      uOcclusion: white,
    };

    gl.enable(gl.DEPTH_TEST);
    gl.depthFunc(gl.LEQUAL);
    gl.disable(gl.BLEND);
    gl.disable(gl.CULL_FACE);
    if (Math.floor(time * 60) % tier.mirrorEvery === 0) updateMirror(mirrorAt, common);
    common.uMirror = mirrors[readyMirror].texture;
    if (tier.beamShadows && lit.length) common.uBeam = updateBeam(lit[0], cars);

    for (const c of cars) {
      c.order = lit.indexOf(c);
      c.isFar = distance(c) > tier.carNear;
      c.parts = partsOf(c, c.isFar);
    }
    crowd.gather(frustum, view.eye, tier.near, tier.far);
    const [before, final] = targets.resolved;
    gl.bindFramebuffer(gl.FRAMEBUFFER, targets.scene);
    gl.viewport(0, 0, width, height);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    drawDepth(camera, view.eye, frustum, crowd, cars, false);
    // esta profundidad ya es la definitiva y sirve a todo lo que viene después
    resolve(before, { buffers: gl.DEPTH_BUFFER_BIT });
    if (tier.occlusionSamples) {
      common.uOcclusion = updateOcclusion(view, width / height);
    }
    gl.bindFramebuffer(gl.FRAMEBUFFER, targets.scene);
    gl.viewport(0, 0, width, height);

    for (const c of cars) {
      const program = dressCar(c, { ...common, uCamera: camera });
      for (const part of c.parts) drawPart(program, part);
    }
    drawWorld(camera, frustum, common, crowd);
    const wide = Math.tan(view.fov / 2);
    drawSky(right.map(v => (v * wide * width) / height), up.map(v => v * wide), forward, common);
    resolve(before, { withMips: true });

    // el asfalto va aparte porque refleja todo lo anterior
    gl.bindFramebuffer(gl.FRAMEBUFFER, targets.scene);
    programs.road.use();
    programs.road.set({ ...common, uCamera: camera, uScene: before.color, uDepth: before.depth, uMarks: stage.marks });
    drawChunks(stage.asphalt, frustum, programs.road);

    // cristales: dejan ver el interior y reflejan la calle
    gl.enable(gl.BLEND);
    gl.blendFuncSeparate(gl.ONE, gl.ONE_MINUS_SRC_ALPHA, gl.ZERO, gl.ONE);
    gl.depthMask(false);
    for (const c of cars) {
      if (c.isFar || c.ghost) continue;
      drawPart(dressCar(c, { ...common, uCamera: camera }), { piece: carPieces[`${c.look.car}_cristal`], matrix: c.matrix });
    }
    gl.depthMask(true);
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
    programs.sprite.use();
    programs.sprite.set({ ...common, uCamera: camera, uRight: right, uUp: up, uDepth: before.depth, uPixel: [1 / width, 1 / height] });
    gl.bindVertexArray(haloStream.array);
    gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, stage.haloCount);
    if (sprites.count) {
      spriteStream.fill(sprites.data.subarray(0, sprites.count * SPRITE_FLOATS));
      gl.bindVertexArray(spriteStream.array);
      gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, sprites.count);
    }
    gl.depthMask(true);
    gl.disable(gl.BLEND);
    resolve(final);

    gl.disable(gl.DEPTH_TEST);
    drawBloom(final.color);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, width, height);
    programs.develop.use();
    programs.develop.set({
      uImage: final.color,
      uBloom: targets.bloom[0].color,
      uDepth: before.depth,
      uReproject: multiply(previousCamera ?? camera, invert(camera)),
      uUnproject: invert(camera),
      uCarPlace: common.uCarPlace,
      uCarCount: lit.length,
      uLens: [previousCamera ? lens.blur : 0, lens.aberration, time % 100, lens.nitro],
      uTint: tint,
      uExposure: map.exposure ?? 2,
      uPixel: [1 / width, 1 / height],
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
  return { loadTrack, render, project, lampAt: p => stage.lampAt(p), carData: carPack.data };
}
