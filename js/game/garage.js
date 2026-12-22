// Garaje: el panel para elegir circuito, coche y estética. El coche se ve en vivo detrás, en la calle.
import { CARS, LEDS, PAINTS, RIMS, VINYLS } from './config.js';
import { MAPS, MAP_IDS } from './tracks.js';
import { bestRun, saveSetup } from './storage.js';
import { recordsOf } from './records.js';
import { buildTrack } from './track.js';
import { clamp, formatTime } from './util.js';

const COLOR_NAMES = {
  '#d8143c': 'rojo', '#f2f0ea': 'blanco', '#14161c': 'negro', '#1546d6': 'azul', '#f5b50a': 'amarillo',
  '#5b2fd0': 'morado', '#0f9d7a': 'verde', '#ff6a13': 'naranja', '#ff5fa2': 'rosa', '#8a94a3': 'plata',
  '#ff2d78': 'rosa neón', '#19e3ff': 'cian', '#7b3cff': 'violeta', '#27f795': 'verde neón', '#ff7a1a': 'naranja neón',
  '#ff2a2a': 'rojo neón', '#f4f7ff': 'blanco frío', '#e8e9ee': 'plata', '#c9a45a': 'oro', '#1a1b20': 'negro', '#e8503a': 'coral',
};
const STATS = [['speed', 'Punta'], ['accel', 'Salida'], ['steer', 'Giro'], ['drift', 'Derrape']];
const statFill = v => clamp((v - 0.85) / 0.36, 0.08, 1);

const radio = (name, value, content, className = '') =>
  `<label class="gar__opt ${className}"><input type="radio" name="${name}" value="${value}">${content}</label>`;
const fieldset = (legend, options, className = '') =>
  `<fieldset class="${className}"><legend>${legend}</legend><div class="gar__row">${options.join('')}</div></fieldset>`;
const swatches = (field, colors) =>
  colors.map(color => radio(field, color, `<span class="gar__sw" style="--c:${color}"></span><span class="sr">${COLOR_NAMES[color]}</span>`, 'gar__opt--sw'));
const words = (field, options) => options.map(([value, label]) => radio(field, value, `<span>${label}</span>`));

/** Silueta del circuito en SVG. */
function mapIcon(map) {
  const points = buildTrack(map).samples.filter((_, i) => i % 6 === 0).map(s => [Math.round(s.x), Math.round(s.z)]);
  const [xs, zs] = [0, 1].map(axis => points.map(p => p[axis]));
  const [left, top] = [Math.min(...xs) - 25, Math.min(...zs) - 25];
  const box = [left, top, Math.max(...xs) - left + 25, Math.max(...zs) - top + 25];
  return `<svg viewBox="${box.join(' ')}" aria-hidden="true"><polygon points="${points.join(' ')}"/></svg>`;
}
const mapOption = id =>
  radio('map', id, `${mapIcon(MAPS[id])}<b>${MAPS[id].name}</b><small>${MAPS[id].desc}</small><small data-best="${id}"></small>`, 'gar__opt--map');

export const garageHTML = () => `
  <div class="gar">
    <p class="gar__kanji" data-kanji aria-hidden="true"></p>
    <div class="gar__card">
      <h3 class="gar__name" data-car-name></h3>
      <p class="gar__desc" data-car-desc></p>
      <ul class="gar__stats" data-stats></ul>
    </div>
    <div class="gar__panel">
      ${fieldset('Modo', words('mode', [['carrera', 'Carrera contra las IAs'], ['crono', 'Contrarreloj y récords']]))}
      ${fieldset('Circuito', MAP_IDS.map(mapOption), 'gar__maps')}
      ${fieldset('Coche', words('car', CARS.map(c => [c.id, c.name])))}
      ${fieldset('Pintura', swatches('color', PAINTS))}
      ${fieldset('Vinilo', words('vinyl', VINYLS.map(v => [v, v])))}
      ${fieldset('Neón', swatches('led', LEDS))}
      ${fieldset('Llantas', swatches('rim', RIMS))}
      ${fieldset('Rivales', words('level', [['facil', 'Tranquilos'], ['normal', 'Rápidos'], ['dificil', 'Sin piedad']]), 'gar__level')}
      ${fieldset('Cambio', words('gearbox', [['auto', 'Automático'], ['manual', 'Manual (E sube, Q baja)']]))}
    </div>
    <div class="gar__actions">
      <button type="button" class="btn btn--ghost" data-act="title">Volver</button>
      <button type="button" class="btn btn--primary" data-act="race">Correr</button>
    </div>
  </div>`;

/** Conecta el formulario: cambia `setup`, lo guarda y avisa con onChange(campo). Devuelve cómo repintarlo. */
export function bindGarage(el, setup, onChange) {
  const $ = selector => el.querySelector(selector);
  function paint() {
    for (const [name, value] of Object.entries(setup)) $(`input[name="${name}"][value="${value}"]`).checked = true;
    const car = CARS.find(c => c.id === setup.car);
    $('[data-car-name]').textContent = car.name;
    $('[data-car-desc]').textContent = car.desc;
    $('[data-kanji]').textContent = MAPS[setup.map].kanji;
    $('[data-stats]').innerHTML = STATS.map(([key, label]) => `<li>${label}<span style="--v:${statFill(car[key]).toFixed(2)}"></span></li>`).join('');
    $('.gar__level').hidden = setup.mode === 'crono';
    for (const label of el.querySelectorAll('[data-best]')) {
      const record = recordsOf(label.dataset.best)[0];
      const mine = bestRun(label.dataset.best);
      label.textContent = [record && `récord ${formatTime(record.time)}`, mine && `tú ${formatTime(mine.time)}`].filter(Boolean).join(' · ');
    }
  }
  el.addEventListener('change', e => {
    setup[e.target.name] = e.target.value;
    saveSetup(setup);
    paint();
    onChange(e.target.name);
  });
  paint();
  return paint;
}
