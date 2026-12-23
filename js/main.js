// Terminal del hero, interruptores «Desensámblame», vídeos bajo demanda, Óxido y carga del juego.
const $ = selector => document.querySelector(selector);
const $$ = selector => [...document.querySelectorAll(selector)];
const prefersReducedMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;

/* ---------- Terminal ---------- */
const termOutput = $('#termOut');
const termInput = $('#termInput');
const PROJECTS = [
  ['huellas', 'adopción y animales perdidos', 'php · mysql · leaflet · docker'],
  ['job-bot', 'búsqueda de empleo automatizada', 'python · playwright · ollama'],
  ['lbv-launcher', 'launcher de minecraft', 'electron · react · typescript'],
  ['mundial-2026', 'marcadores en tiempo real', 'javascript · node.js · pwa'],
  ['handbrake', 'freno de mano usb', 'c++ · arduino · usb hid'],
  ['compvi', 'compresor de vídeo', 'python · ffmpeg · nvenc'],
  ['productbadges', 'módulo de prestashop', 'php · smarty'],
  ['streamdeckvc26', 'botonera con esp32', 'c++ · rust'],
];
// Cada comando devuelve el texto que se imprime, o nada.
const COMMANDS = {
  help: () => 'comandos: whoami · projects · play · clear',
  whoami: () =>
    [
      'antonio vilarta gil · villycoder',
      'desarrollo web · automatización e ia · sistemas · hardware · ingeniería inversa',
      'ahora mismo: aprendiendo rust',
    ].join('\n'),
  projects() {
    const COLUMN = 15;
    const rows = PROJECTS.map(
      ([name, summary, stack]) => `${name.padEnd(COLUMN)} ${summary}\n${' '.repeat(COLUMN)} ${stack}`,
    );
    return [...rows, '→ detalle en #proyectos'].join('\n');
  },
  play() {
    setTimeout(() => {
      $('#juego').scrollIntoView();
      openGame();
    }, 350);
    return 'cargando dev circuit…';
  },
  clear() {
    termOutput.replaceChildren();
  },
};

function printLine(className, ...content) {
  const p = document.createElement('p');
  p.className = className;
  p.append(...content); // append trata las cadenas como texto: lo que escriba el usuario no se interpreta como HTML
  termOutput.append(p);
}
function runCommand(raw) {
  const name = raw.trim().toLowerCase();
  if (!name) return;
  const prompt = document.createElement('span');
  prompt.className = 'term__ps';
  prompt.textContent = '$';
  printLine('', prompt, name);
  if (Object.hasOwn(COMMANDS, name)) {
    const result = COMMANDS[name]();
    if (result) printLine('term__res', result);
  } else {
    printLine('term__err', `comando no encontrado: ${name} · prueba help`);
  }
  termOutput.scrollTop = termOutput.scrollHeight;
}
$('#termForm').addEventListener('submit', e => {
  e.preventDefault();
  runCommand(termInput.value);
  termInput.value = '';
});
for (const button of $$('.term__btns button')) {
  button.addEventListener('click', () => runCommand(button.dataset.cmd));
}

/* ---------- Desensámblame ---------- */
for (const toggle of $$('.dis')) {
  toggle.addEventListener('click', () => {
    const isOpen = toggle.getAttribute('aria-checked') !== 'true';
    toggle.setAttribute('aria-checked', isOpen);
    document.getElementById(toggle.getAttribute('aria-controls')).hidden = !isOpen;
  });
}

/* ---------- Vídeos: solo se cargan al pulsar ---------- */
function openVideo(button) {
  const video = document.createElement('video');
  video.src = button.dataset.video;
  video.poster = button.querySelector('img').src;
  video.controls = true;
  video.playsInline = true;
  video.muted = true;
  video.setAttribute('aria-label', button.getAttribute('aria-label').replace('Reproducir v', 'V'));
  const frame = document.createElement('div');
  frame.className = 'media';
  frame.style.cursor = 'auto';
  frame.append(video);
  button.replaceWith(frame);
  video.play().catch(() => {}); // si el navegador no deja reproducir solo, quedan los controles
  video.focus();
}
for (const button of $$('.media[data-video]')) button.addEventListener('click', () => openVideo(button));

/* ---------- Óxido empieza a estudiar cuando se ve ---------- */
const rustZone = $('#rust');
new IntersectionObserver(
  ([entry], observer) => {
    if (!entry.isIntersecting) return;
    rustZone.classList.add('is-on');
    observer.disconnect();
  },
  { threshold: 0.35 },
).observe(rustZone);

/* ---------- Frases de «Aprendiendo» (js/aprendiendo.js) ---------- */
function startLearningPhrases(phrases) {
  const SECONDS_PER_PHRASE = 3.8;
  const BUBBLE_MAX_CHARS = 10; // a partir de aquí el texto se comprime para caber en el bocadillo
  const stage = $('#learnStage');
  const bubble = $('#oxWord');
  const counter = $('#learnCount');
  const pauseButton = $('#learnPause');

  const items = phrases.map(({ cuando, que }) => {
    const when = document.createElement('span');
    when.className = 'learn__when';
    when.textContent = cuando;
    const item = document.createElement('p');
    item.className = 'learn__item';
    item.setAttribute('aria-hidden', 'true');
    item.append(when, que);
    return item;
  });
  stage.replaceChildren(...items);

  let current = 0;
  let timer = 0;
  let isPaused = prefersReducedMotion; // lo decide el usuario con el botón
  let isHeld = false; // ratón o foco encima: se espera para que dé tiempo a leer

  function show(index) {
    items[current].classList.remove('is-on');
    items[current].setAttribute('aria-hidden', 'true');
    current = index % items.length;
    items[current].classList.add('is-on');
    items[current].removeAttribute('aria-hidden');
    const word = phrases[current].burbuja;
    bubble.textContent = word;
    if (word.length > BUBBLE_MAX_CHARS) bubble.setAttribute('textLength', '84');
    else bubble.removeAttribute('textLength');
    counter.textContent = `${current + 1}/${items.length}`;
  }
  function schedule() {
    clearTimeout(timer);
    if (isPaused || isHeld || document.hidden) return;
    timer = setTimeout(next, SECONDS_PER_PHRASE * 1000);
  }
  function next() {
    show(current + 1);
    schedule();
  }
  function setPaused(value) {
    isPaused = value;
    pauseButton.setAttribute('aria-pressed', value);
    pauseButton.textContent = value ? 'Seguir' : 'Pausar';
    schedule();
  }
  function setHeld(value) {
    isHeld = value;
    schedule();
  }

  pauseButton.addEventListener('click', () => setPaused(!isPaused));
  $('#learnNext').addEventListener('click', next);
  rustZone.addEventListener('mouseenter', () => setHeld(true));
  rustZone.addEventListener('mouseleave', () => setHeld(false));
  rustZone.addEventListener('focusin', () => setHeld(true));
  rustZone.addEventListener('focusout', e => {
    if (!rustZone.contains(e.relatedTarget)) setHeld(false);
  });
  document.addEventListener('visibilitychange', schedule);
  show(0);
  setPaused(isPaused);
}
startLearningPhrases(window.APRENDIENDO);

/* ---------- Enlace activo del menú ---------- */
const navLinks = $$('.nav__links a');
const sectionObserver = new IntersectionObserver(
  entries => {
    const visible = entries.filter(entry => entry.isIntersecting).at(-1);
    if (!visible) return;
    for (const link of navLinks) link.classList.toggle('is-on', link.hash === `#${visible.target.id}`);
  },
  { rootMargin: '-45% 0px -50% 0px' },
);
for (const link of navLinks) sectionObserver.observe($(link.hash));

/* ---------- Juego: se descarga al pulsar ---------- */
const gameButton = $('#loadGame');
const REOPEN_KEY = 'dc-reabrir'; // en sessionStorage: la página se ha recargado para abrir el juego con los archivos al día
let isGameRequested = false;
let hasFailed = false;
let audioContext;
let isReopened = false;
let hasStorage = true;
try {
  isReopened = sessionStorage.getItem(REOPEN_KEY) !== null;
  sessionStorage.removeItem(REOPEN_KEY);
} catch {
  hasStorage = false; // sin almacenamiento no se recarga solo: podría no parar nunca
}

/**
 * Tras publicar una versión, el navegador puede mezclar archivos guardados de la anterior con los nuevos, y un módulo
 * que falla ya no se vuelve a pedir en la misma página: se piden todos otra vez y se recarga.
 */
async function refreshGame() {
  const files = performance.getEntriesByType('resource').map(entry => entry.name).filter(url => /\/(js|assets\/juego)\//.test(url));
  await Promise.all(files.map(url => fetch(url, { cache: 'reload' })));
  if (hasStorage) sessionStorage.setItem(REOPEN_KEY, '1');
  location.reload();
}
async function openGame() {
  if (isGameRequested) return;
  isGameRequested = true;
  gameButton.disabled = true;
  gameButton.textContent = 'Cargando…';
  audioContext ??= new (window.AudioContext || window.webkitAudioContext)(); // antes de esperar nada: fuera del toque, no sonaría
  audioContext.resume();
  try {
    if (hasFailed) return await refreshGame();
    const { createGame } = await import('./game/game.js').catch(async error => {
      if (isReopened || !hasStorage) throw error;
      console.warn(error);
      await refreshGame().catch(() => { throw error; });
      return new Promise(() => {}); // la página se está recargando
    });
    await createGame($('#game'), share => isGameRequested && (gameButton.textContent = `Cargando… ${Math.round(share * 100)} %`), audioContext);
  } catch (error) {
    isGameRequested = false;
    hasFailed = true;
    gameButton.disabled = false;
    gameButton.textContent = `No se pudo cargar (${error.message}). Reintentar`;
    console.error(error);
  }
}
gameButton.addEventListener('click', openGame);
if (isReopened) {
  $('#juego').scrollIntoView();
  openGame();
}

