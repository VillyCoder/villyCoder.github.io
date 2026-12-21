// Pequeñas utilidades compartidas por el juego.
export const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;

export const clamp = (v, min, max) => Math.max(min, Math.min(max, v));
export const lerp = (a, b, t) => a + (b - a) * t;

/** Segundos a «mm:ss.cc»; raya si no hay tiempo. */
export function formatTime(t) {
  if (t == null) return '—';
  const minutes = String(Math.floor(t / 60)).padStart(2, '0');
  return `${minutes}:${(t % 60).toFixed(2).padStart(5, '0')}`;
}
