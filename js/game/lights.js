// Luces fijas de un circuito en una rejilla sobre el suelo: cada casilla guarda las que más la alumbran,
// así cada píxel solo mira unas pocas aunque haya miles.
const CELL = 12; // m
const ROW = 512; // luces por fila de la textura

/** `lights` son { p, color, range, down }. Devuelve los datos de las dos texturas y su posición. */
export function buildLightGrid(lights, perCell) {
  const [left, near] = [0, 2].map(axis => Math.min(...lights.map(l => l.p[axis] - l.range)));
  const [right, far] = [0, 2].map(axis => Math.max(...lights.map(l => l.p[axis] + l.range)));
  const [columns, rows] = [Math.ceil((right - left) / CELL), Math.ceil((far - near) / CELL)];
  const cells = Array.from({ length: columns * rows }, () => []);
  lights.forEach((l, i) => {
    const strength = Math.max(...l.color);
    const [c0, c1] = [l.p[0] - l.range, l.p[0] + l.range].map(v => Math.floor((v - left) / CELL));
    const [r0, r1] = [l.p[2] - l.range, l.p[2] + l.range].map(v => Math.floor((v - near) / CELL));
    for (let row = Math.max(0, r0); row <= Math.min(rows - 1, r1); row++) {
      for (let column = Math.max(0, c0); column <= Math.min(columns - 1, c1); column++) {
        // distancia del centro de la casilla a la lámpara
        const d2 = (left + (column + 0.5) * CELL - l.p[0]) ** 2 + (near + (row + 0.5) * CELL - l.p[2]) ** 2;
        if (Math.sqrt(d2) > l.range + CELL * 0.71) continue;
        cells[row * columns + column].push([strength / (d2 + 20), i + 1]); // el 0 significa «no hay más»
      }
    }
  });
  const grid = new Uint16Array(columns * perCell * rows);
  cells.forEach((list, cell) => {
    const [row, column] = [Math.floor(cell / columns), cell % columns];
    list.sort((a, b) => b[0] - a[0]).slice(0, perCell).forEach(([, id], k) => (grid[row * columns * perCell + column * perCell + k] = id));
  });
  const height = Math.ceil((lights.length + 1) / ROW);
  const data = new Float32Array(ROW * 2 * height * 4);
  lights.forEach((l, i) => data.set([...l.p, l.range, ...l.color, l.down ? 1 : 0], (i + 1) * 8));
  return { grid, columns, rows, data, width: ROW * 2, height, area: [left, near, 1 / CELL, columns] };
}

/** Luz que llega a un punto, para lo que se pinta sin sombreador de luces (humo, chispas). */
export function lampSampler(lights) {
  return p => {
    const sum = [0, 0, 0];
    for (const l of lights) {
      const d2 = (l.p[0] - p[0]) ** 2 + (l.p[1] - p[1]) ** 2 + (l.p[2] - p[2]) ** 2;
      if (d2 > l.range ** 2) continue;
      const amount = (1 - d2 / l.range ** 2) ** 2 / (d2 + 4);
      for (let i = 0; i < 3; i++) sum[i] += l.color[i] * amount;
    }
    return sum;
  };
}
