// Seno, coseno y arcotangente con el mismo resultado en todos los navegadores y en node.
// Los de Math pueden variar en el último decimal, y con eso una repetición acabaría en otro sitio.
// Suma, resta, producto, división y raíz sí son exactos en todas partes.
const TWO_PI = 6.283185307179586;
const HALF_PI = 1.5707963267948966;

/** Vuelve un ángulo al rango -π a π. */
export const wrapAngle = a => a - TWO_PI * Math.round(a / TWO_PI);

export function sin(angle) {
  let a = wrapAngle(angle);
  if (a > HALF_PI) a = Math.PI - a;
  else if (a < -HALF_PI) a = -Math.PI - a;
  const s = a * a;
  return a * (1 + s * (-1 / 6 + s * (1 / 120 + s * (-1 / 5040 + s * (1 / 362880 + s * (-1 / 39916800 + s / 6227020800))))));
}
export const cos = angle => sin(angle + HALF_PI);
export const tan = angle => sin(angle) / cos(angle);

export function atan(v) {
  if (v < 0) return -atan(-v);
  if (v > 1) return HALF_PI - atan(1 / v);
  // dos reducciones de ángulo dejan el argumento por debajo de 0,2 y la serie converge enseguida
  const a = v / (1 + Math.sqrt(1 + v * v));
  const b = a / (1 + Math.sqrt(1 + a * a));
  const s = b * b;
  return 4 * b * (1 + s * (-1 / 3 + s * (1 / 5 + s * (-1 / 7 + s * (1 / 9 + s * (-1 / 11 + s * (1 / 13 - s / 15)))))));
}
export function atan2(y, x) {
  if (x > 0) return atan(y / x);
  if (x < 0) return y >= 0 ? atan(y / x) + Math.PI : atan(y / x) - Math.PI;
  return y > 0 ? HALF_PI : y < 0 ? -HALF_PI : 0;
}
export const length2 = (x, y) => Math.sqrt(x * x + y * y);
