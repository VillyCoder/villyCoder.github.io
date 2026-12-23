// Todas las cifras de ajuste del juego en un solo sitio. Distancias en metros y tiempos en segundos.
export const CFG = {
  laps: 2,
  step: 1 / 60,           // la simulación siempre avanza a este paso, para que las repeticiones cuadren
  timeLimit: 300,         // si se acaba, gana quien vaya delante
  countdown: 3,
  gravity: 24,
  kmh: 4.2,               // m/s a km/h del marcador

  // Coche base (cada modelo lo multiplica)
  maxSpeed: 56,
  accel: 7.6,             // punta en unos 9 s
  brake: 34,
  engineBrake: 5,         // m/s² que se pierden al soltar el acelerador; a tope, el aire suma otro tanto
  slopePull: 8,           // cuánto frenan las subidas y empujan las bajadas

  // Dirección: el giro lo limita el volante a baja velocidad y el agarre a alta
  turnMax: 1.75,          // rad/s
  lateralGrip: 40,        // m/s²
  brakeGrip: 0.72,        // parte del agarre que queda para girar mientras se frena a fondo
  liftGrip: 1.1,          // al soltar el acelerador el morro entra mejor
  cornerDrag: 5,          // m/s² que se pierden con el volante a fondo
  steerResponse: 9,       // rapidez con la que las ruedas siguen al mando
  selfAlign: 1.5,         // con el mando suelto el coche se endereza solo

  // Derrape: el morro se cruza con inercia; cuanto más cruzado, más cierra la curva
  driftMinSpeed: 15,
  driftAngle: 0.74,       // rad que se cruza con el volante a fondo
  driftSpring: 21,
  driftDamping: 5.4,
  driftHold: 0.45,        // con el volante recto conserva parte del ángulo
  driftKick: 1.9,         // rad/s que mete el freno de mano al entrar
  driftSteer: 0.3,        // giro que da el volante mientras derrapa (fracción del agarre)
  driftTurn: 1.35,        // giro que da ir cruzado del todo
  driftDrag: 4.2,         // m/s² que se pierden yendo cruzado del todo
  handbrakeDrag: 4,       // m/s² que quita además el freno de mano

  // Caja de cambios: tope de cada marcha (fracción de la velocidad máxima) y empuje
  gearTop: [0.2, 0.37, 0.54, 0.7, 0.86, 1.0],
  gearAccel: [1.75, 1.4, 1.1, 0.85, 0.66, 0.5], // la caja cambia sola
  shiftUpRpm: 1,          // apura hasta el corte…
  warnRpm: 0.93,          // …el cuentavueltas avisa un poco antes…
  limiterSeconds: 0.32,   // …y se queda un momento a tope, petardeando, sin dejar de empujar
  shiftDownRpm: 0.62,     // baja si las vueltas caen de aquí (respecto al tope de la marcha inferior)
  shiftCut: 0.16,         // sin empuje al cambiar
  lugRpm: 0.4,            // por debajo, la marcha larga empuja menos
  idleRpm: 0.14,

  // Nitro: se rellena despacio solo y bastante más rápido derrapando
  nitroStart: 0.4,
  nitroSeconds: 3,        // lo que dura el depósito lleno
  nitroMinimum: 0.2,      // con menos no prende, y al vaciarse hay que soltar el botón
  nitroFactor: 1.16,
  nitroAccel: 12,
  nitroPerSecond: 0.022,  // de vacío a lleno en 45 s
  nitroFromDrift: 0.11,   // por segundo yendo cruzado del todo
  nitroFromDraft: 0.03,
  startWindow: 0.45,      // salida perfecta: pisar el acelerador en este margen antes del verde
  startNitro: 0.3,

  // Rebufo: detrás de un rival se carga la barra y al llenarse empuja
  draftMin: 4,
  draftMax: 30,
  draftWidth: 2,
  draftCharge: 1.4,
  draftDecay: 0.8,
  draftBoost: 1.1,
  draftMinSpeed: 0.5,     // hace falta ir rápido

  // Rivales según la dificultad. pace: velocidad respecto a la del jugador, del más lento al más rápido;
  // waits y chases: parte de la punta que pierden si van por delante de él y que ganan si van por detrás
  levels: {
    facil: { pace: [0.68, 0.8], waits: 0.4, chases: 0.03 },
    normal: { pace: [0.8, 0.89], waits: 0.3, chases: 0.07 },
    insano: { pace: [0.955, 1.006], waits: 0.05, chases: 0.05 },
  },
  rubberGap: 160,         // metros de ventaja o retraso a los que ese ajuste es máximo

  // Choques
  carLength: 4.4,
  carWidth: 1.86,
  wallDrag: 24,           // m/s² que se pierden rozando el muro…
  wallSpeed: 0.36,        // …hasta quedar en esta parte de la velocidad punta
  wallHardness: 34,       // m/s contra el muro con los que se pierde la mitad de la velocidad
  glancing: 0.7,          // m: si las carrocerías se pisan menos que esto, es un roce y no un alcance

  // Tráfico: circula en el mismo sentido que la carrera
  trafficGap: 170,        // m de pista por vehículo
  trafficStart: 160,      // m libres tras la salida
};

// Modelos de coche: multiplicadores sobre el coche base. Marcas y nombres inventados.
export const CARS = [
  { id: 'kitsune', name: 'Kitsune RS', desc: 'Cupé ligero de propulsión trasera', speed: 1.0, accel: 1.0, steer: 1.06, drift: 1.1 },
  { id: 'raijin', name: 'Raijin GT', desc: 'Gran turismo, el rey de la autopista', speed: 1.045, accel: 0.96, steer: 0.95, drift: 0.94 },
  { id: 'hayabi', name: 'Hayabi Evo', desc: 'Berlina de rally con alerón', speed: 0.985, accel: 1.14, steer: 1.02, drift: 0.95 },
  { id: 'onibi', name: 'Onibi 86', desc: 'Clásico de montaña, puro derrape', speed: 0.96, accel: 1.04, steer: 1.12, drift: 1.2 },
];

// Vehículos de la calle: pieza de ciudad.pack, velocidad en m/s y cuánto pesan respecto a un coche de carreras.
export const TRAFFIC = [
  { piece: 'taxi', speed: 16, length: 4.7, width: 1.95, weight: 1.6 },
  { piece: 'furgoneta', speed: 14.5, length: 3.6, width: 1.9, weight: 1.6 },
  { piece: 'taxi', speed: 17, length: 4.7, width: 1.95, weight: 1.6 },
  { piece: 'autobus', speed: 12.5, length: 11.2, width: 2.6, weight: 6 },
];

export const PAINTS = ['#d8143c', '#f2f0ea', '#14161c', '#1546d6', '#f5b50a', '#5b2fd0', '#0f9d7a', '#ff6a13', '#ff5fa2', '#8a94a3'];
export const LEDS = ['#ff2d78', '#19e3ff', '#7b3cff', '#27f795', '#ff7a1a', '#ff2a2a', '#f4f7ff'];
export const VINYLS = ['ninguno', 'llamas', 'olas', 'rayo', 'circuito', 'sakura', 'rayas'];
export const RIMS = ['#e8e9ee', '#c9a45a', '#1a1b20', '#ff2d78', '#e8503a'];

// skill: sitio en la horquilla de velocidad de la dificultad (0 el más lento, 1 el más rápido)
export const RACERS = [
  { id: 'villy', name: 'VillyCoder', color: '#d8143c', car: 'kitsune', player: true, number: 7 },
  { id: 'claude', name: 'Claude', color: '#d97757', accent: '#f6e6d8', led: '#ff8a4a', vinyl: 'olas', rim: '#f0e4d4', car: 'raijin', skill: 1, precision: 1, number: 50 },
  { id: 'chatgpt', name: 'ChatGPT', color: '#0d8f70', accent: '#d9fff2', led: '#19f5b0', vinyl: 'circuito', rim: '#1a1b20', car: 'hayabi', skill: 0.98, precision: 0.96, number: 40 },
  { id: 'gemini', name: 'Gemini', color: '#3a63f0', accent: '#c58bff', led: '#6f8bff', vinyl: 'rayo', rim: '#e8e9ee', car: 'kitsune', skill: 0.62, precision: 0.72, number: 22 },
  { id: 'deepseek', name: 'DeepSeek', color: '#1b2a7a', accent: '#5fd0ff', led: '#2f7bff', vinyl: 'olas', rim: '#5fd0ff', car: 'onibi', skill: 0.5, precision: 0.66, number: 67 },
  { id: 'grok', name: 'Grok', color: '#111216', accent: '#f4f4f4', led: '#f4f7ff', vinyl: 'rayas', rim: '#e8e9ee', car: 'raijin', skill: 0.4, precision: 0.55, number: 42 },
];
