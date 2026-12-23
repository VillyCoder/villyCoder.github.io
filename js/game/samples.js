// Lo escribe herramientas/sonidos.mjs: dónde está cada bucle dentro de assets/juego/sonidos.mp3, en segundos.
// `revs`: vueltas por segundo del motor en la grabación. CLICK: dónde está el chasquido que marca el principio.
export const CLICK = 0.05;
export const SAMPLES = {
  idle: { start: 0.35, length: 1.393583, revs: 21.5272 },
  low: { start: 2.04358, length: 4.366553, revs: 43.0546 },
  middle: { start: 6.71014, length: 1.179955, revs: 72.8842 },
  high: { start: 8.19009, length: 1.449002, revs: 103.5195 },
  coastLow: { start: 9.93909, length: 1.07805, revs: 68.6425 },
  coastHigh: { start: 11.31714, length: 1.087438, revs: 102.9944 },
  squeal: { start: 12.70458, length: 0.990113 },
  scrub: { start: 13.99469, length: 0.75 },
};
/** Petardazos del escape, de un solo golpe. */
export const POPS = [
  { start: 14.94469, length: 0.140 },
  { start: 15.18469, length: 0.160 },
  { start: 15.44469, length: 0.190 },
  { start: 15.73469, length: 0.150 },
  { start: 15.98469, length: 0.190 },
  { start: 16.27469, length: 0.170 },
];
