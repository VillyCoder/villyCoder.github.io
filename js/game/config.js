// Todas las cifras de ajuste del juego en un solo sitio.
export const CFG = {
  laps: 3,
  timeLimit: 90,          // s: si se acaba, gana quien vaya delante
  countdown: 3,           // s

  // Pista y cámara (unidades del mundo)
  segmentLength: 200,
  roadWidth: 2000,
  cameraHeight: 1000,
  fieldOfView: 100,
  drawDistance: 170,
  drawDistanceMobile: 120,
  lanes: 3,
  kartDrawWidth: 0.3,     // ancho dibujado del kart (fracción de la carretera)

  // Coche base (cada modelo lo multiplica)
  maxSpeed: 11000,        // u/s
  accel: 1300,            // punta en unos 10 s
  brake: -14000,
  offRoadDecel: -9000,
  offRoadLimit: 2600,     // velocidad máxima fuera de pista
  steer: 2.1,
  centrifugal: 0.32,
  xLimit: 2.2,
  kmh: 0.016,             // u/s a km/h del marcador

  // Caja de cambios: tope de cada marcha (fracción de la velocidad máxima) y empuje
  gearTop: [0.24, 0.44, 0.64, 0.83, 1.0],
  gearAccel: [1.7, 1.25, 0.95, 0.7, 0.5],
  shiftUpRpm: 0.95,
  shiftDownRpm: 0.55,     // baja si las vueltas caen de aquí (respecto al tope de la marcha inferior)
  shiftCut: 0.14,         // s sin empuje al cambiar
  lugRpm: 0.35,           // por debajo, la marcha larga empuja menos
  idleRpm: 0.16,

  // Turbo
  turboFillSeconds: 7,
  turboSeconds: 1.6,
  boostFactor: 1.38,
  padBoostSeconds: 0.9,

  // Rebufo: detrás de un rival, dentro del cono, se carga la barra y al llenarse empuja
  draftMin: 180,          // distancia mínima en z
  draftMax: 2200,         // distancia máxima en z (~11 segmentos)
  draftWidth: 0.3,        // ancho del cono en x
  draftCharge: 1.3,       // s para llenar
  draftDecay: 0.8,        // s para vaciarse fuera del cono
  draftBoost: 1.1,        // s de empujón
  draftMinSpeed: 0.45,    // hace falta ir rápido

  // Objetos
  itemBoxRespawn: 3,
  rocketSpeedFactor: 1.7,
  rocketLife: 4,
  bugOwnerImmunity: 1.5,  // s en los que el bug no afecta a quien lo suelta
  spinSeconds: 1.15,
  hitSpeedFactor: 0.35,
  aiItemDelayMin: 1.2,
  aiItemDelayMax: 4,

  // Peligros de cada mapa
  hazards: {
    oil:  { grip: 0.25, wobble: 1.4, speedCap: 1,    steer: 1 },    // aceite: resbala y culea
    sand: { grip: 1,    wobble: 0,   speedCap: 0.55, steer: 1 },    // arena: frena
    ice:  { grip: 0.2,  wobble: 0.4, speedCap: 1,    steer: 0.45 }, // hielo: casi no gira
  },

  // IA
  aiSkillMin: 0.84,
  aiSkillMax: 0.93,
  rubberAhead: 0.93,      // si va muy por delante del jugador, afloja
  rubberBehind: 1.05,     // si va muy por detrás, aprieta
  rubberGap: 4000,

  // Choques entre karts
  kartLength: 260,        // en z
  kartWidth: 0.32,        // en x (1 = medio ancho de carretera)
  bumpFactor: 0.82,
};

// Modelos de coche: multiplicadores sobre el coche base.
export const CARS = [
  { id: 'formula', name: 'Fórmula', speed: 1.0,  accel: 1.0,  steer: 1.0,  grip: 1.0 },
  { id: 'flecha',  name: 'Flecha',  speed: 1.06, accel: 0.9,  steer: 0.95, grip: 0.85 },
  { id: 'bloque',  name: 'Bloque',  speed: 1.02, accel: 0.86, steer: 0.86, grip: 1.2 },
  { id: 'burbuja', name: 'Burbuja', speed: 0.95, accel: 1.2,  steer: 1.18, grip: 1.0 },
];

export const BODY_COLORS = ['#ee1f66', '#f3e9d2', '#ffb347', '#27c08a', '#4f7cf7', '#7b5cff', '#2b2b2b', '#c4572a'];
export const DETAIL_COLORS = ['#141414', '#f3e9d2', '#ee1f66', '#ffd27a', '#4f7cf7', '#27f795'];

export const RACERS = [
  { id: 'villy',    name: 'VillyCoder', color: '#ee1f66', detail: '#141414', helmet: '#f3e9d2', car: 'formula', player: true },
  { id: 'chatgpt',  name: 'ChatGPT',    color: '#10a37f', detail: '#e8f5ef', helmet: '#e8f5ef', car: 'formula' },
  { id: 'claude',   name: 'Claude',     color: '#d97757', detail: '#fbe9df', helmet: '#fbe9df', car: 'burbuja' },
  { id: 'gemini',   name: 'Gemini',     color: '#4f7cf7', detail: '#e3ebff', helmet: '#e3ebff', car: 'flecha' },
  { id: 'deepseek', name: 'DeepSeek',   color: '#7b5cff', detail: '#ece7ff', helmet: '#ece7ff', car: 'bloque' },
  { id: 'grok',     name: 'Grok',       color: '#2b2b2b', detail: '#d9d9d9', helmet: '#d9d9d9', car: 'flecha' },
];
