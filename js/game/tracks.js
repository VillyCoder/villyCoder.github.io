// Los circuitos, a escala reducida e inspirados en sitios reales. `path` son las esquinas
// [x, z, altura, radio] en metros: rectas unidas por arcos de ese radio.
// La salida está en la primera esquina-recta, en (0, 0), mirando hacia +x.
// Se escriben en pequeño y `grow` los lleva a su tamaño.
// `zones` reparte la vuelta (0 a 1) en ambientes; cada uno trae su decorado y sus luces (ver city.js).
const DRAWINGS = {
  // manzanas de barrio comercial japonés: calles estrechas, esquinas de 90 grados y un gran cruce
  neon: {
    id: 'neon',
    name: 'Distrito Neón',
    desc: 'Callejones, lluvia y esquinas de 90 grados',
    place: 'Inspirado en Shibuya',
    rivals: 1.01, // aquí el jugador saca más partido que ellos
    kanji: '電光街',
    banked: 0, // calles de ciudad, sin peralte
    halfWidth: 9.5,
    path: [
      [0, 0, 0, 0], [250, 0, 0, 30], [250, 125, 1, 26], [390, 125, 2, 34], [390, 330, 4, 60], [255, 330, 3, 24],
      [255, 232, 2, 24], [118, 232, 1, 26], [118, 350, 0, 34], [-80, 350, 0, 46], [-80, 215, 0, 26], [10, 135, 0, 32],
      [-120, 60, 0, 30], [-120, 0, 0, 30],
    ],
    zones: [[0, 'street'], [0.27, 'arcade'], [0.42, 'street'], [0.62, 'market'], [0.76, 'street']],
    wet: 1,
    rain: 1,
    sky: ['#04050a', '#0b0c18', '#2a2030'],
    haze: '#1c1720',
    fogDensity: 0.0048,
    ambient: '#1a1d30',
    skyline: 1,
  },
  // vuelta al río: paseo del Támesis, dos puentes, orilla sur y avenida de ministerios
  londres: {
    id: 'londres',
    name: 'Vuelta al Támesis',
    desc: 'Dos puentes, asfalto mojado y ladrillo viejo',
    place: 'Inspirado en el centro de Londres',
    rivals: 1.003, // aquí el jugador saca más partido que ellos
    kanji: '霧の都',
    banked: 0, // calles de ciudad, sin peralte
    halfWidth: 9.5,
    path: [
      [0, 0, 0, 0], [262, 0, 0, 28], [262, 120, 5, 0], [250, 262, 0, 30], [90, 285, 0, 110], [-120, 250, 0, 150], [-292, 270, 0, 32],
      [-280, 120, 5, 0], [-292, -40, 0, 60], [-262, -170, 0, 26], [-120, -190, 0, 90], [-52, -150, 0, 30], [-60, 0, 0, 26],
    ],
    zones: [[0, 'embankment'], [0.135, 'riverbridge'], [0.235, 'southbank'], [0.55, 'riverbridge'], [0.66, 'whitehall']],
    exposure: 2.5,
    wet: 0.85,
    rain: 0,
    sky: ['#05070c', '#10141c', '#352c26'],
    haze: '#1d1e20',
    fogDensity: 0.0058,
    ambient: '#2a3140',
    skyline: 0.6,
    moon: 0,
  },
  // el ocho de Suzuka subido a una autopista: curvas enlazadas, horquilla, doble izquierda y cruce por encima
  anillo: {
    id: 'anillo',
    name: 'Anillo C-7',
    desc: 'Autopista elevada con cruce en ocho y túnel',
    place: 'Trazado inspirado en Suzuka',
    kanji: '環状線',
    halfWidth: 10,
    path: [
      [0, 0, 11, 0], [330, 0, 10, 75], [372, 150, 9, 52], [272, 172, 9, 40], [215, 108, 9, 40], [150, 165, 9, 40], [88, 112, 9, 40],
      [5, 130, 9, 55], [-28, 238, 9, 40], [-98, 250, 9, 34], [-160, 110, 9, 90], [-232, -62, 9, 24], [-320, 5, 10, 70],
      [-450, 20, 11, 90], [-575, 85, 12, 55], [-560, 205, 14, 55], [-330, 150, 18, 300], [-150, 78, 19, 90], [-92, 0, 14, 60],
    ],
    zones: [[0, 'highway'], [0.36, 'tunnel'], [0.47, 'highway'], [0.74, 'bridge'], [0.86, 'highway']],
    exposure: 2.3,
    wet: 0.55,
    rain: 0,
    sky: ['#04060b', '#0c1226', '#44363a'],
    haze: '#151a28',
    fogDensity: 0.003,
    ambient: '#3a4668',
    skyline: 1,
    ground: 0,
  },
  // carretera de volcán japonesa con sus horquillas seguidas
  touge: {
    id: 'touge',
    name: 'Paso Kurogane',
    desc: 'Puerto de montaña con horquillas y niebla',
    place: 'Inspirado en el monte Haruna',
    rivals: 1.01, // aquí el jugador saca más partido que ellos
    kanji: '黒鉄峠',
    halfWidth: 7.8,
    path: [
      [0, 0, 0, 0], [190, 0, 4, 60], [300, 60, 10, 50], [290, 170, 17, 17], [150, 130, 24, 17], [130, 210, 29, 17],
      [285, 240, 36, 30], [300, 330, 42, 40], [200, 385, 47, 17], [160, 290, 52, 17], [60, 300, 55, 40], [20, 390, 52, 40],
      [-90, 380, 45, 45], [-110, 280, 37, 17], [-10, 215, 29, 18], [-60, 140, 20, 40], [-160, 130, 11, 40], [-170, 0, 1, 50],
    ],
    zones: [[0, 'village'], [0.09, 'forest'], [0.44, 'shrine'], [0.52, 'forest'], [0.93, 'village']],
    exposure: 3.4,
    wet: 0.35,
    rain: 0,
    sky: ['#03060c', '#081020', '#1a2436'],
    haze: '#121a28',
    fogDensity: 0.0085,
    ambient: '#33456a',
    skyline: 0,
    moon: 1,
  },
  // Mónaco entre contenedores: cuesta, casino, horquilla lenta, túnel, chicane y puerto
  puerto: {
    id: 'puerto',
    name: 'Muelle 13',
    desc: 'Horquilla, túnel y chicane entre grúas',
    place: 'Trazado inspirado en Mónaco',
    trafficGap: 95, // el doble de tráfico que en los demás
    rivals: 1.012, // aquí el jugador saca más partido que ellos
    kanji: '十三埠頭',
    banked: 0, // muelle llano, sin peralte
    halfWidth: 9.5,
    path: [
      [0, 0, 0, 0], [250, 0, 0, 24], [318, 140, 7, 60], [410, 158, 9, 30], [440, 262, 7, 22], [340, 290, 5, 17], [372, 392, 2, 24],
      [290, 440, 0, 40], [150, 420, 0, 150], [62, 352, 0, 24], [8, 372, 0, 24], [-52, 318, 0, 34], [-62, 214, 0, 34], [-128, 176, 0, 30], [-140, 96, 0, 26],
      [-214, 62, 0, 22], [-200, 0, 0, 24],
    ],
    zones: [[0, 'docks'], [0.16, 'warehouse'], [0.3, 'docks'], [0.52, 'tunnel'], [0.63, 'cranes'], [0.86, 'docks']],
    exposure: 2.7,
    wet: 0.8,
    rain: 0,
    sky: ['#04070b', '#0c151f', '#463a30'],
    haze: '#161b1e',
    fogDensity: 0.0042,
    ambient: '#3c4c5a',
    skyline: 1,
    ground: 0,
  },
};
export const SIZE = 1.6;
const CORNER_SIZE = 1.25; // las esquinas crecen menos que las rectas: siguen pidiendo freno
const HEIGHT = 1.35;
const grow = map => ({ ...map, fogDensity: map.fogDensity / CORNER_SIZE, path: map.path.map(([x, z, y, radius]) => [x * SIZE, z * SIZE, y * HEIGHT, radius * CORNER_SIZE]) });
export const MAPS = Object.fromEntries(Object.entries(DRAWINGS).map(([id, map]) => [id, grow(map)]));
export const MAP_IDS = Object.keys(MAPS);

/** El garaje se monta sobre una recta cualquiera: así el coche se coloca igual que en carrera (ver workshop.js). */
export const GARAGE = {
  id: 'garaje',
  name: 'Garaje',
  kanji: '地下駐車場',
  halfWidth: 9,
  path: [[0, 0, 0, 0], [120, 0, 0, 30], [120, 90, 0, 30], [-40, 90, 0, 30], [-40, 0, 0, 30]],
  zones: [[0, 'garage']],
  wet: 0.8,
  rain: 0,
  sky: ['#050608', '#07080a', '#0a0b0d'],
  haze: '#14161a',
  fogDensity: 0.004,
  ambient: '#2c3038',
  skyline: 0,
};
