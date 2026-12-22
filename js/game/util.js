// Pequeñas utilidades compartidas por el juego.
export const reducedMotion = globalThis.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;

export const clamp = (v, min, max) => Math.max(min, Math.min(max, v));
export const lerp = (a, b, t) => a + (b - a) * t;

/** Segundos a «mm:ss.cc»; raya si no hay tiempo. */
export function formatTime(t) {
  if (t == null) return '—';
  const minutes = String(Math.floor(t / 60)).padStart(2, '0');
  return `${minutes}:${(t % 60).toFixed(2).padStart(5, '0')}`;
}

/** Interpolación suave de 0 a 1 entre dos bordes. */
export function smoothstep(from, to, v) {
  const t = clamp((v - from) / (to - from), 0, 1);
  return t * t * (3 - 2 * t);
}
/** «#rrggbb» a [r, g, b] de 0 a 255. */
export function toRgb(hex) {
  const n = parseInt(hex.slice(1), 16);
  return [n >> 16, (n >> 8) & 255, n & 255];
}
/** Aclara (amount > 0) u oscurece (amount < 0) un color; amount va de -1 a 1. */
export const shade = (hex, amount) =>
  toRgb(hex).map(v => clamp(Math.round(v + (amount < 0 ? v : 255 - v) * amount), 0, 255));
/** Azar con semilla: el decorado y el fondo de cada mapa salen siempre igual. */
export function seededRandom(seed) {
  return () => (seed = (seed * 16807) % 2147483647) / 2147483647;
}
