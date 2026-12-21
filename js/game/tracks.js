// Los tres mapas: trazado, paleta, decorado y su peligro propio.
// layout: tramos [entrada, mantenimiento, salida, curva, desnivel], en segmentos; 'home' vuelve a la altura de salida
// boxes: segmentos con cajas · pads: [segmento, x] · hazards: [segmento, x, longitud]; x va de -1 a 1
export const MAPS = {
  ciudad: {
    id: 'ciudad', name: 'Ciudad de noche', desc: 'Atardecer, neones y manchas de aceite',
    hazard: 'oil',
    sky: ['#1d1430', '#5b2a5e', '#f08a4b'], sun: '#ffd9a0', sunStripe: '#f08a4b', sunY: 0.42,
    light: { road: '#4a4a55', grass: '#5c8f4f', rumble: '#f3e9d2', lane: '#f3e9d2' },
    dark:  { road: '#42424c', grass: '#53834a', rumble: '#ee1f66', lane: null },
    fog: '#6b3a5f', bg: 'city', deco: 'trees', weather: null,
    layout: [[0, 60, 0, 0, 0], [25, 50, 25, 4, 0], [30, 50, 30, 0, 40], [20, 30, 20, -5, 0], [20, 30, 20, 5, -20], [0, 60, 0, 0, 0],
      [30, 90, 30, -3, 20], [20, 20, 20, 0, 25], [20, 20, 20, 0, -25], [20, 35, 20, 6, 0], [0, 50, 0, 0, -10], [25, 50, 25, -4, 0],
      [20, 30, 20, 3, 10], [30, 40, 30, -2, 'home'], [0, 40, 0, 0, 0]],
    boxes: [140, 430, 700, 980], pads: [[300, 0.45], [600, -0.45], [870, 0.4]],
    hazards: [[220, -0.4, 6], [520, 0.35, 6], [790, 0, 5], [1050, -0.3, 6]],
  },
  desierto: {
    id: 'desierto', name: 'Cañón al mediodía', desc: 'Rectas largas, saltos y bancos de arena',
    hazard: 'sand',
    sky: ['#3f8fcf', '#8fd0ec', '#f8e3b8'], sun: '#fffbea', sunStripe: null, sunY: 0.2,
    light: { road: '#6e5d4d', grass: '#e6b56e', rumble: '#f3e9d2', lane: '#f3e9d2' },
    dark:  { road: '#665646', grass: '#dcaa62', rumble: '#c4572a', lane: null },
    fog: '#f1cf98', bg: 'canyon', deco: 'cactus', weather: 'dust',
    layout: [[0, 80, 0, 0, 0], [40, 80, 40, 2.5, 60], [30, 30, 30, 0, -60], [30, 60, 30, -3, 0], [0, 80, 0, 0, 45],
      [20, 20, 20, 0, -45], [40, 70, 40, 3.5, 0], [20, 40, 20, -2, 30], [20, 40, 20, 2, -30], [0, 70, 0, 0, 0],
      [30, 60, 30, -4, 0], [30, 50, 30, 0, 'home'], [0, 30, 0, 0, 0]],
    boxes: [160, 470, 760, 1010], pads: [[260, -0.4], [560, 0.4], [900, 0]],
    hazards: [[350, 0.4, 10], [640, -0.45, 12], [830, 0.3, 10], [1080, -0.2, 10]],
  },
  nieve: {
    id: 'nieve', name: 'Puerto nevado', desc: 'Curvas cerradas, aurora y placas de hielo',
    hazard: 'ice',
    sky: ['#081129', '#173462', '#3d7f8f'], sun: '#eef4ff', sunStripe: null, sunY: 0.24, aurora: true,
    light: { road: '#3f4756', grass: '#eaf0f7', rumble: '#f3e9d2', lane: '#f3e9d2' },
    dark:  { road: '#394150', grass: '#dde6f0', rumble: '#4f7cf7', lane: null },
    fog: '#a7b9d6', bg: 'peaks', deco: 'snow', weather: 'snow',
    layout: [[0, 50, 0, 0, 0], [20, 30, 20, 6, 15], [20, 30, 20, -6, 15], [15, 30, 15, 7, 0], [0, 40, 0, 0, -20],
      [20, 40, 20, -5, 20], [15, 25, 15, 6, 0], [15, 25, 15, -6, -15], [0, 50, 0, 0, 0], [25, 50, 25, 4, 10],
      [20, 30, 20, -7, 0], [20, 30, 20, 5, -10], [20, 40, 20, -3, 'home'], [0, 40, 0, 0, 0]],
    boxes: [120, 380, 640, 900], pads: [[250, 0], [520, -0.4], [780, 0.4]],
    hazards: [[180, 0.35, 8], [450, -0.35, 8], [700, 0, 7], [960, 0.4, 8]],
  },
};
export const MAP_IDS = Object.keys(MAPS);
