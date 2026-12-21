// Garaje: formulario para elegir coche, colores, mapa y caja de cambios.
import { CARS, BODY_COLORS, DETAIL_COLORS } from './config.js';
import { MAPS, MAP_IDS } from './tracks.js';
import { saveSetup, bestTime } from './storage.js';
import { clamp, formatTime } from './util.js';

const COLOR_NAMES = {
  '#ee1f66': 'rosa',
  '#f3e9d2': 'papel',
  '#ffb347': 'naranja',
  '#27c08a': 'verde',
  '#4f7cf7': 'azul',
  '#7b5cff': 'violeta',
  '#2b2b2b': 'negro',
  '#c4572a': 'óxido',
  '#141414': 'tinta',
  '#ffd27a': 'amarillo',
  '#27f795': 'verde neón',
};
const STATS = [
  ['speed', 'Velocidad'],
  ['accel', 'Aceleración'],
  ['steer', 'Giro'],
  ['grip', 'Agarre'],
];
// de 1 barra (0.8) a 10 barras (1.25)
const statBars = v => clamp(Math.round((v - 0.75) / 0.05), 1, 10);

function radio(name, value, content, className) {
  return `<label class="gar__opt ${className}"><input type="radio" name="${name}" value="${value}">${content}</label>`;
}
function fieldset(legend, options) {
  return `<fieldset><legend>${legend}</legend><div class="gar__row">${options.join('')}</div></fieldset>`;
}
function carOption({ id, name }) {
  const thumbnail = `<canvas data-thumb="${id}" width="110" height="78" aria-hidden="true"></canvas>`;
  return radio('car', id, `${thumbnail}<span>${name}</span>`, 'gar__opt--car');
}
const colorOption = field => color => {
  const swatch = `<span class="gar__sw" style="background:${color}"></span>`;
  return radio(field, color, `${swatch}<span class="sr">${COLOR_NAMES[color]}</span>`, 'gar__opt--sw');
};
function mapOption(id) {
  const { name, desc, sky, light } = MAPS[id];
  const strip = `<span class="gar__strip" style="background:linear-gradient(90deg,${sky.join(',')},${light.grass})"></span>`;
  return radio(
    'map',
    id,
    `${strip}<b>${name}</b><small>${desc}</small><small data-best-map="${id}"></small>`,
    'gar__opt--map',
  );
}

export function garageHTML() {
  return `
    <p class="game__kicker">[ garaje ]</p>
    <div class="gar">
      <div class="gar__preview">
        <canvas data-preview width="340" height="240" aria-hidden="true"></canvas>
        <p class="gar__name" data-car-name></p>
        <ul class="gar__stats" data-stats></ul>
      </div>
      <div class="gar__opts">
        ${fieldset('Coche', CARS.map(carOption))}
        ${fieldset('Color', BODY_COLORS.map(colorOption('color')))}
        ${fieldset('Detalles', DETAIL_COLORS.map(colorOption('detail')))}
        ${fieldset('Mapa', MAP_IDS.map(mapOption))}
        ${fieldset('Cambio', [
          radio('gearbox', 'auto', '<span>Automático</span>', 'gar__opt--txt'),
          radio('gearbox', 'manual', '<span>Manual · E sube, Q baja</span>', 'gar__opt--txt'),
        ])}
      </div>
    </div>
    <div class="gar__actions">
      <button type="button" class="btn btn--ghost" data-act="title">Volver</button>
      <button type="button" class="btn btn--primary" data-act="race">Correr</button>
    </div>`;
}

function statRow(label, value) {
  const bars = statBars(value);
  return `<li>
    <span>${label}</span>
    <span class="gar__bar" role="img" aria-label="${bars} de 10">${'■'.repeat(bars)}<i>${'■'.repeat(10 - bars)}</i></span>
  </li>`;
}

/**
 * Conecta el formulario: modifica `setup`, lo guarda y avisa con onChange.
 * drawCar(canvas, carId) pinta un modelo. Devuelve la función que repinta el garaje.
 */
export function bindGarage(el, setup, { onChange, drawCar }) {
  const $ = selector => el.querySelector(selector);

  function paint() {
    for (const [name, value] of Object.entries(setup)) $(`input[name="${name}"][value="${value}"]`).checked = true;
    const car = CARS.find(c => c.id === setup.car);
    $('[data-car-name]').textContent = car.name;
    $('[data-stats]').innerHTML = STATS.map(([key, label]) => statRow(label, car[key])).join('');
    drawCar($('[data-preview]'), setup.car);
    for (const canvas of el.querySelectorAll('[data-thumb]')) drawCar(canvas, canvas.dataset.thumb);
    for (const label of el.querySelectorAll('[data-best-map]')) {
      const best = bestTime(label.dataset.bestMap);
      label.textContent = best ? `mejor: ${formatTime(best)}` : '';
    }
  }

  el.addEventListener('change', e => {
    setup[e.target.name] = e.target.value;
    saveSetup(setup);
    paint();
    onChange();
  });
  paint();
  return paint;
}
