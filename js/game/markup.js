// HTML del juego: los lienzos, los botones táctiles y las pantallas (título, garaje, carga, pausa y resultado).
import { garageHTML } from './garage.js';

const audioButtons = (className = 'game__chip') => `
  <button type="button" class="${className}" data-act="sound" aria-pressed="false">Sonido: apagado</button>
  <button type="button" class="${className}" data-act="music" aria-pressed="false">Música: apagada</button>`;
/** Entrada de menú: placa inclinada. */
const menuItem = (act, label, note = '', isMain = false) => `
  <button type="button" class="menu__item${isMain ? ' menu__item--main' : ''}" data-act="${act}"${isMain ? ' data-focus' : ''}>
    <b>${label}</b>${note && `<small>${note}</small>`}
  </button>`;

export const gameHTML = () => `
  <canvas class="game__canvas" data-scene role="img" tabindex="-1" aria-label="Carrera nocturna: VillyCoder contra ChatGPT, Claude, Gemini, DeepSeek y Grok"></canvas>
  <canvas class="game__canvas game__canvas--hud" data-hud aria-hidden="true"></canvas>
  <div class="game__bar" hidden>
    ${audioButtons()}
    <button type="button" class="game__chip" data-act="view">Cámara</button>
    <button type="button" class="game__chip" data-act="pause">Pausa</button>
  </div>
  <!-- cada derrape gira hacia su lado: se hace con un solo dedo -->
  <div class="game__pad" hidden>
    <button type="button" class="game__btn game__btn--drift" data-hold="handbrake" data-side="-1" aria-label="Derrapar a la izquierda: mantén pulsado">DERRAPE</button>
    <button type="button" class="game__btn game__btn--drift" data-hold="handbrake" data-side="1" aria-label="Derrapar a la derecha: mantén pulsado">DERRAPE</button>
    <button type="button" class="game__btn" data-hold="brake" aria-label="Freno: mantén pulsado">FRENO</button>
    <button type="button" class="game__btn game__btn--nitro" data-hold="nitro" aria-label="Nitro: mantén pulsado">NITRO</button>
  </div>
  <p class="game__hint" hidden>Toca a la izquierda o a la derecha para girar</p>

  <div class="game__screen game__screen--title" data-screen="title">
    <svg width="0" height="0" aria-hidden="true"><filter id="spray"><feTurbulence type="fractalNoise" baseFrequency=".9" numOctaves="2" result="grain"/><feDisplacementMap in="SourceGraphic" in2="grain" scale="7" result="edge"/><feColorMatrix in="grain" values="0 0 0 0 0  0 0 0 0 0  0 0 0 0 0  0 0 0 -7 5"/><feComposite in="edge" operator="in"/></filter></svg>
    <div class="logo">
      <span class="logo__kanji" aria-hidden="true">夜走</span>
      <h3 class="logo__name">Dev<em>Circuit</em></h3>
      <p class="logo__tag">VillyCoder contra las IA</p>
    </div>
    <div class="menu">
      ${menuItem('garage', 'Entrar al garaje', 'Coche, circuito y rivales', true)}
      ${menuItem('race', 'Carrera rápida', 'Con lo último que elegiste')}
      ${menuItem('full', 'Pantalla completa')}
    </div>
    <div class="game__foot">
      <ul class="game__keys">
        <li><kbd>↑</kbd> acelerar</li><li><kbd>↓</kbd> frenar</li><li><kbd>←</kbd><kbd>→</kbd> girar</li><li><kbd>Mayús</kbd> nitro</li><li><kbd>Espacio</kbd> derrapar</li>
        <li><kbd>C</kbd> cámara</li><li><kbd>V</kbd> mirar atrás</li><li><kbd>P</kbd> pausa</li>
        <li class="game__keys-touch">El coche acelera solo. Mantén pulsado el lado izquierdo o el derecho de la pantalla para girar; cada DERRAPE derrapa hacia su lado.</li>
      </ul>
      <div class="game__toggles">${audioButtons()}</div>
    </div>
  </div>

  <div class="game__screen game__screen--garage" data-screen="garage" hidden>${garageHTML()}</div>

  <div class="game__screen load" data-loading hidden>
    <span class="load__kanji" data-load-kanji aria-hidden="true"></span>
    <div class="load__map" data-load-map></div>
    <div class="load__text">
      <small data-load-place></small>
      <b data-load-name></b>
      <p data-load-tip></p>
      <p class="load__state">Cargando…</p>
    </div>
  </div>

  <div class="game__screen game__screen--pause" data-screen="pause" hidden>
    <h3 class="game__title">Pausa</h3>
    <div class="menu">
      ${menuItem('resume', 'Seguir', '', true)}
      ${menuItem('race', 'Reiniciar carrera')}
      ${menuItem('garage', 'Salir al garaje')}
    </div>
    <div class="game__toggles">${audioButtons()}</div>
  </div>

  <div class="game__screen game__screen--result" data-screen="result" hidden aria-live="polite">
    <p class="game__kicker" data-result-map></p>
    <h3 class="game__title" data-result-title></h3>
    <ol class="game__table" data-table></ol>
    <p class="game__best" data-best-line></p>
    <form class="game__save" data-save hidden>
      <label for="pilot">Tu nombre en el ranking</label>
      <div class="game__save-row">
        <input id="pilot" name="pilot" required minlength="2" maxlength="16" pattern="[\\p{L}\\p{N}][\\p{L}\\p{N} _\\-]*[\\p{L}\\p{N}_\\-]" title="De 2 a 16 letras, cifras, espacios o guiones" autocomplete="nickname" enterkeyhint="done" spellcheck="false">
        <button class="menu__item menu__item--main" data-save-button><b>Guardar</b></button>
      </div>
      <small data-save-note role="status"></small>
      <a target="_blank" rel="noopener" data-save-link hidden>Publicarla para todos con tu cuenta de GitHub</a>
    </form>
    <div class="menu menu--row">
      ${menuItem('race', 'Otra vez', '', true)}
      ${menuItem('garage', 'Garaje')}
    </div>
  </div>`;
