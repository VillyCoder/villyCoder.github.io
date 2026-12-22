// HTML del juego: los lienzos, los botones táctiles y las pantallas (título, garaje, pausa y resultado).
import { garageHTML } from './garage.js';

export const gameHTML = () => `
  <canvas class="game__canvas" data-scene role="img" tabindex="-1" aria-label="Carrera nocturna: VillyCoder contra ChatGPT, Claude, Gemini, DeepSeek y Grok"></canvas>
  <canvas class="game__canvas game__canvas--hud" data-hud aria-hidden="true"></canvas>
  <div class="game__bar" hidden>
    <button type="button" class="game__chip" data-act="sound" aria-pressed="false">Sonido: no</button>
    <button type="button" class="game__chip" data-act="music" aria-pressed="false">Música: no</button>
    <button type="button" class="game__chip" data-act="view">Cámara</button>
    <button type="button" class="game__chip" data-act="pause">Pausa</button>
  </div>
  <div class="game__pad" hidden>
    <button type="button" class="game__btn game__btn--nitro" data-hold="nitro" aria-label="Nitro: mantén pulsado">NITRO</button>
    <button type="button" class="game__btn" data-hold="handbrake" aria-label="Freno de mano para derrapar: mantén pulsado">MANO</button>
    <button type="button" class="game__btn game__btn--brake" data-hold="brake" aria-label="Freno: mantén pulsado">FRENO</button>
  </div>
  <div class="game__shift" hidden>
    <button type="button" class="game__btn game__btn--gear" data-act="up" aria-label="Subir marcha">+</button>
    <button type="button" class="game__btn game__btn--gear" data-act="down" aria-label="Bajar marcha">−</button>
  </div>
  <p class="game__hint" hidden>Arrastra el dedo para girar</p>
  <p class="game__loading" data-loading hidden>Construyendo la ciudad…</p>

  <div class="game__screen game__screen--title" data-screen="title">
    <p class="game__kanji" aria-hidden="true">夜走</p>
    <h3 class="game__title">Dev Circuit</h3>
    <p class="game__text">VillyCoder contra las IAs, de noche y sin permiso. Cuatro circuitos, seis coches y un motor gráfico escrito desde cero.</p>
    <div class="game__toggles">
      <button type="button" class="btn btn--primary" data-act="garage">Entrar al garaje</button>
      <button type="button" class="btn btn--ghost" data-act="full">Pantalla completa</button>
    </div>
    <div class="game__toggles">
      <button type="button" class="game__toggle" data-act="sound" aria-pressed="false">Sonido: no</button>
      <button type="button" class="game__toggle" data-act="music" aria-pressed="false">Música: no</button>
    </div>
    <ul class="game__keys">
      <li><kbd>←</kbd><kbd>→</kbd> girar · <kbd>Espacio</kbd> freno de mano · <kbd>↑</kbd> nitro · <kbd>↓</kbd> freno</li>
      <li><kbd>C</kbd> cámara · <kbd>V</kbd> mirar atrás · <kbd>E</kbd><kbd>Q</kbd> marchas · <kbd>F</kbd> pantalla · <kbd>P</kbd> pausa</li>
      <li class="game__keys-touch">Acelera solo. Arrastra a la izquierda para girar y usa los botones de la derecha.</li>
    </ul>
  </div>

  <div class="game__screen game__screen--garage" data-screen="garage" hidden>${garageHTML()}</div>

  <div class="game__screen" data-screen="pause" hidden>
    <h3 class="game__title">Pausa</h3>
    <button type="button" class="btn btn--primary" data-act="resume">Seguir</button>
    <div class="game__toggles">
      <button type="button" class="btn btn--ghost" data-act="race">Reiniciar</button>
      <button type="button" class="btn btn--ghost" data-act="garage">Salir al garaje</button>
    </div>
  </div>

  <div class="game__screen game__screen--result" data-screen="result" hidden aria-live="polite">
    <p class="game__kicker" data-result-map></p>
    <h3 class="game__title" data-result-title></h3>
    <ol class="game__table" data-table></ol>
    <p class="game__best" data-best-line></p>
    <p class="game__save" data-save hidden>
      <a class="btn btn--primary" target="_blank" rel="noopener" data-save-link>Guardar mi tiempo en GitHub</a>
      <small>Se abre un aviso ya escrito en tu cuenta. Al enviarlo, GitHub repite tu carrera para comprobarla y la apunta en la tabla.</small>
    </p>
    <div class="game__toggles">
      <button type="button" class="btn btn--ghost" data-act="garage">Garaje</button>
      <button type="button" class="btn btn--primary" data-act="race">Otra vez</button>
    </div>
  </div>`;
