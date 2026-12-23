// Lo escribe herramientas/sonidos.mjs: dónde está cada bucle dentro de assets/juego/sonidos.mp3, en segundos.
// `revs`: vueltas por segundo del motor en la grabación.
export const SAMPLES = {
  idle: { start: 0.15, length: 1.393583, revs: 21.5 },
  low: { start: 1.84358, length: 4.366553, revs: 43 },
  middle: { start: 6.51014, length: 1.083424, revs: 73 },
  high: { start: 7.89356, length: 1.449002, revs: 103.5 },
  coastLow: { start: 9.64256, length: 1.07805, revs: 68 },
  coastHigh: { start: 11.02061, length: 1.087438, revs: 103 },
  squeal: { start: 12.40805, length: 0.990113 },
  scrub: { start: 13.69816, length: 0.75 },
};
/** Petardazos del escape, de un solo golpe. */
export const POPS = [
  { start: 14.64816, length: 0.140 },
  { start: 14.88816, length: 0.160 },
  { start: 15.14816, length: 0.190 },
  { start: 15.43816, length: 0.150 },
  { start: 15.68816, length: 0.190 },
  { start: 15.97816, length: 0.170 },
];
