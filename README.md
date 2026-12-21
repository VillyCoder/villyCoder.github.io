# Portfolio

Web personal estática, hecha con HTML, CSS y JavaScript, sin frameworks ni paso de compilación. Incluye
**Dev Circuit**, un juego de karts de papel en pseudo-3D dibujado en canvas, que solo se descarga si se abre.

## Verla en local

El juego usa módulos de JavaScript, así que hace falta un servidor (abrir `index.html` con doble clic no basta):

```sh
python3 -m http.server 8000
```

Y abrir <http://localhost:8000>.

## Estructura

```
index.html            la página entera
css/style.css         estilos
js/main.js            terminal, tarjetas, vídeos, frases y carga del juego
js/aprendiendo.js     frases de la sección «Aprendiendo» (se editan aquí)
js/game/
  game.js             estado, simulación, controles y pantallas
  rules.js            reglas puras de la carrera, sin DOM
  config.js           cifras de ajuste, coches y pilotos
  tracks.js           los tres mapas
  road.js             convierte un mapa en segmentos de carretera
  renderer.js         dibujo de la escena
  hud.js              marcadores
  effects.js          partículas, nieve y polvo
  sprites.js          coches, decorado y fondos dibujados por código
  audio.js            sonido y música con WebAudio
  garage.js           formulario del garaje
  markup.js           HTML de las pantallas
  storage.js          garaje y mejores tiempos en localStorage
  util.js             utilidades
assets/               foto, vídeos y carátulas de los proyectos
```

Las fuentes (Google Fonts) y los iconos (Devicon) se cargan desde su CDN.

## Tests

Las reglas del juego se prueban con el test integrado de Node (versión 22.7 o posterior), sin instalar nada:

```sh
node --test js/game/rules.test.mjs
```
