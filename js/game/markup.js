// HTML del juego: el canvas, los botones táctiles y las pantallas (título, garaje, pausa y resultado).
import { garageHTML } from './garage.js';

export const gameHTML = () => `
  <canvas class="game__canvas" role="img" tabindex="-1" aria-label="Carrera de karts: VillyCoder contra ChatGPT, Claude, Gemini, DeepSeek y Grok"></canvas>
  <div class="game__bar" hidden>
    <button type="button" class="game__chip" data-act="sound" aria-pressed="false">Sonido: no</button>
    <button type="button" class="game__chip" data-act="music" aria-pressed="false">Música: no</button>
    <button type="button" class="game__chip" data-act="pause">Pausa</button>
  </div>
  <div class="game__pad" hidden>
    <button type="button" class="game__btn game__btn--item is-empty" data-act="item" aria-label="Usar objeto">OBJETO</button>
    <button type="button" class="game__btn game__btn--turbo" data-act="turbo" aria-label="Turbo">TURBO</button>
  </div>
  <div class="game__shift" hidden>
    <button type="button" class="game__btn game__btn--gear" data-act="up" aria-label="Subir marcha">+</button>
    <button type="button" class="game__btn game__btn--gear" data-act="down" aria-label="Bajar marcha">−</button>
  </div>
  <p class="game__hint" hidden>Arrastra el dedo para girar</p>

  <div class="game__screen" data-screen="title">
    <p class="game__kicker">[ dev circuit ]</p>
    <h3 class="game__title">VillyCoder <span>vs</span> las IAs</h3>
    <p class="game__text">3 vueltas, 6 karts, 3 mapas. Acelera solo: tú giras, cambias de marcha si quieres, aprovechas el rebufo, usas el turbo y lanzas objetos.</p>
    <div class="game__toggles">
      <button type="button" class="game__toggle" data-act="sound" aria-pressed="false">Sonido: no</button>
      <button type="button" class="game__toggle" data-act="music" aria-pressed="false">Música: no</button>
    </div>
    <ul class="game__keys">
      <li><kbd>←</kbd><kbd>→</kbd> girar · <kbd>↓</kbd> frenar · <kbd>Espacio</kbd> turbo · <kbd>X</kbd> objeto</li>
      <li><kbd>E</kbd><kbd>Q</kbd> marchas en manual · <kbd>P</kbd> pausa</li>
      <li class="game__keys-touch">Móvil: arrastra para girar, botones a los lados</li>
    </ul>
    <button type="button" class="btn btn--primary" data-act="garage">Garaje y carrera</button>
  </div>

  <div class="game__screen game__screen--garage" data-screen="garage" hidden>${garageHTML()}</div>

  <div class="game__screen" data-screen="pause" hidden>
    <h3 class="game__title">Pausa</h3>
    <button type="button" class="btn btn--primary" data-act="resume">Seguir</button>
    <button type="button" class="btn btn--ghost" data-act="quit">Salir al garaje</button>
  </div>

  <div class="game__screen" data-screen="result" hidden aria-live="polite">
    <p class="game__kicker" data-result-map></p>
    <h3 class="game__title" data-result-title></h3>
    <ol class="game__table" data-table></ol>
    <p class="game__best" data-best></p>
    <div class="gar__actions">
      <button type="button" class="btn btn--ghost" data-act="garage">Garaje</button>
      <button type="button" class="btn btn--primary" data-act="race">Otra carrera</button>
    </div>
  </div>`;
