// Menú del garaje: una sección cada vez. El coche se ve en vivo detrás y la cámara va a la pieza que se toca.
import { CARS, LEDS, PAINTS, RIMS, VINYLS } from './config.js';
import { MAPS, MAP_IDS } from './tracks.js';
import { bestRun, saveSetup } from './storage.js';
import { recordsOf } from './records.js';
import { buildTrack } from './track.js';
import { clamp, formatTime } from './util.js';

const COLOR_NAMES = {
  '#d8143c': 'Rojo', '#f2f0ea': 'Blanco', '#14161c': 'Negro', '#1546d6': 'Azul', '#f5b50a': 'Amarillo',
  '#5b2fd0': 'Morado', '#0f9d7a': 'Verde', '#ff6a13': 'Naranja', '#ff5fa2': 'Rosa', '#8a94a3': 'Plata',
  '#ff2d78': 'Rosa neón', '#19e3ff': 'Cian', '#7b3cff': 'Violeta', '#27f795': 'Verde neón', '#ff7a1a': 'Naranja neón',
  '#ff2a2a': 'Rojo neón', '#f4f7ff': 'Blanco frío', '#e8e9ee': 'Plata', '#c9a45a': 'Oro', '#1a1b20': 'Negro', '#e8503a': 'Coral',
};
const STATS = [['speed', 'Velocidad'], ['accel', 'Aceleración'], ['steer', 'Giro'], ['drift', 'Derrape']];
const statFill = v => clamp((v - 0.85) / 0.36, 0.08, 1);

const radio = (name, value, content, className = '') =>
  `<label class="opt ${className}"><input type="radio" name="${name}" value="${value}">${content}</label>`;
const group = (legend, options, className = '') => `<fieldset class="opts ${className}"><legend>${legend}</legend>${options.join('')}</fieldset>`;
const swatches = (field, colors) =>
  colors.map(color => radio(field, color, `<i style="--c:${color}"></i><span>${COLOR_NAMES[color]}</span>`, 'opt--color'));
const plates = (field, options) => options.map(([value, label, note = '']) => radio(field, value, `<b>${label}</b>${note && `<small>${note}</small>`}`));

const tracks = Object.fromEntries(MAP_IDS.map(id => [id, buildTrack(MAPS[id])]));
/** Trazado del circuito en SVG, con la salida marcada. */
export function mapDrawing(id) {
  const points = tracks[id].samples.filter((_, i) => i % 4 === 0).map(s => [Math.round(s.x), Math.round(s.z)]);
  const [xs, zs] = [0, 1].map(axis => points.map(p => p[axis]));
  const [left, top] = [Math.min(...xs) - 30, Math.min(...zs) - 30];
  const box = [left, top, Math.max(...xs) - left + 30, Math.max(...zs) - top + 30];
  const line = points.join(' ');
  return `<svg viewBox="${box.join(' ')}" aria-hidden="true"><polygon class="map__road" points="${line}"/><polygon class="map__line" points="${line}" pathLength="100"/><path class="map__start" d="M0-22V22"/></svg>`;
}
const mapCard = id => radio('map', id, `${mapDrawing(id)}<b>${MAPS[id].name}</b><small data-best="${id}"></small>`, 'opt--map');

// [id, nombre, contenido]
const SECTIONS = [
  ['car', 'Coche', group('Elige coche', plates('car', CARS.map(c => [c.id, c.name, c.desc])))],
  ['map', 'Circuito', group('Elige circuito', MAP_IDS.map(mapCard), 'opts--maps')],
  ['race', 'Carrera', group('Modo', plates('mode', [['carrera', 'Contra las IA', 'Dos vueltas, cinco rivales'], ['crono', 'Contrarreloj', 'Tú, tu fantasma y el récord']]))
    + group('Rivales', plates('level', [['facil', 'Tranquilos'], ['normal', 'Rápidos'], ['dificil', 'Sin piedad']]), 'opts--level')
    + group('Tráfico', plates('traffic', [['si', 'Con tráfico', 'Taxis, furgonetas y autobuses'], ['no', 'Calles vacías']]), 'opts--traffic')],
  ['color', 'Pintura', group('Color de la carrocería', swatches('color', PAINTS))],
  ['vinyl', 'Vinilos', group('Vinilo', plates('vinyl', VINYLS.map(v => [v, v])))],
  ['rim', 'Llantas', group('Color de las llantas', swatches('rim', RIMS))],
  ['led', 'Neón', group('Neón de los bajos', swatches('led', LEDS))],
];

export const garageHTML = () => `
  <div class="gar">
    <div class="gar__head">
      <p class="gar__kicker" data-head-kicker></p>
      <h3 class="gar__name" data-head-name></h3>
      <p class="gar__desc" data-head-desc></p>
      <ul class="gar__stats" data-stats></ul>
    </div>
    <div class="gar__deck">
      <div class="gar__tabs" role="tablist" aria-label="Secciones del garaje">
        ${SECTIONS.map(([id, label], i) => `<button type="button" role="tab" class="gar__tab" id="tab-${id}" aria-controls="sec-${id}" aria-selected="${i === 0}" tabindex="${i ? -1 : 0}" data-tab="${id}">${label}</button>`).join('')}
      </div>
      ${SECTIONS.map(([id, , content], i) => `<div class="gar__panel" role="tabpanel" id="sec-${id}" aria-labelledby="tab-${id}" data-panel="${id}"${i ? ' hidden' : ''}>${content}</div>`).join('')}
    </div>
    <div class="gar__actions">
      <button type="button" class="menu__item" data-act="title"><b>Volver</b></button>
      <button type="button" class="menu__item menu__item--main" data-act="race" data-focus><b>Correr</b><small data-race-note></small></button>
    </div>
  </div>`;

/** Conecta el menú: cambia `setup` y lo guarda. `section` dice qué se está mirando. */
export function bindGarage(el, setup) {
  const $ = selector => el.querySelector(selector);
  const tabs = [...el.querySelectorAll('[data-tab]')];
  const menu = { section: SECTIONS[0][0], paint };

  function paintHead() {
    const car = CARS.find(c => c.id === setup.car);
    const map = MAPS[setup.map];
    const isMap = menu.section === 'map';
    const { length, corners } = tracks[setup.map];
    $('[data-head-kicker]').textContent = isMap ? map.kanji : 'Tu coche';
    $('[data-head-name]').textContent = isMap ? map.name : car.name;
    $('[data-head-desc]').textContent = isMap ? `${map.desc}. ${map.place}. ${(length / 1000).toFixed(2).replace('.', ',')} km, ${corners.length} curvas.` : car.desc;
    $('[data-stats]').hidden = isMap;
    $('[data-stats]').innerHTML = STATS.map(([key, label]) => `<li>${label}<span style="--v:${statFill(car[key]).toFixed(2)}"></span></li>`).join('');
  }
  function paint() {
    for (const [name, value] of Object.entries(setup)) $(`input[name="${name}"][value="${value}"]`).checked = true;
    paintHead();
    for (const only of ['.opts--level', '.opts--traffic']) $(only).hidden = setup.mode === 'crono';
    $('[data-race-note]').textContent = `${MAPS[setup.map].name} · ${setup.mode === 'crono' ? 'contrarreloj' : 'carrera'}`;
    for (const label of el.querySelectorAll('[data-best]')) {
      const record = recordsOf(label.dataset.best)[0];
      const mine = bestRun(label.dataset.best);
      label.textContent = [record && `Récord ${formatTime(record.time)}`, mine && `Tú ${formatTime(mine.time)}`].filter(Boolean).join(' · ') || MAPS[label.dataset.best].kanji;
    }
  }
  function open(id) {
    menu.section = id;
    for (const tab of tabs) {
      const isOpen = tab.dataset.tab === id;
      tab.setAttribute('aria-selected', isOpen);
      tab.tabIndex = isOpen ? 0 : -1;
      if (isOpen) tab.scrollIntoView({ block: 'nearest', inline: 'center' });
    }
    for (const panel of el.querySelectorAll('[data-panel]')) panel.hidden = panel.dataset.panel !== id;
    paintHead();
  }

  el.addEventListener('click', e => {
    const tab = e.target.closest('[data-tab]');
    if (tab) open(tab.dataset.tab);
  });
  el.addEventListener('keydown', e => {
    const step = { ArrowLeft: -1, ArrowRight: 1 }[e.key];
    if (!step || !e.target.dataset.tab) return;
    const next = tabs[(tabs.indexOf(e.target) + step + tabs.length) % tabs.length];
    open(next.dataset.tab);
    next.focus();
    e.preventDefault();
  });
  el.addEventListener('change', e => {
    setup[e.target.name] = e.target.value;
    saveSetup(setup);
    paint();
  });
  paint();
  return menu;
}
