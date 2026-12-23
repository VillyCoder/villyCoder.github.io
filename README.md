# Portfolio

Web personal estática, hecha con HTML, CSS y JavaScript, sin frameworks ni paso de compilación. Incluye
**Dev Circuit**, un juego de carreras nocturnas en 3D con motor propio en WebGL2, que solo se descarga si se abre.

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
js/game/              el juego
  game.js             estado, bucle, controles y pantallas
  config.js           cifras de ajuste, coches y pilotos
  sim.js, rules.js    física y reglas de la carrera, sin DOM; ai.js, los rivales
  tracks.js, track.js los cinco circuitos y su geometría
  engine.js           motor: sombras, reflejos, oclusión, resplandor y revelado
  glsl/               sombreadores
  city.js             monta cada circuito; workshop.js, el garaje; stage.js, lo que comparten
  mesh.js, lights.js  mallas propias y reparto de luces
  pack.js             lee los modelos; livery.js pinta los coches; signs.js, los rótulos
  camera.js, effects.js, hud.js, audio.js
  markup.js, garage.js  menús
  replay.js, records.js, storage.js  repeticiones, récords y ajustes guardados
herramientas/         generan los modelos y texturas del juego, y comprueban los récords
records.json          tabla de récords
assets/               foto, vídeos y carátulas de los proyectos
```

Las fuentes (Google Fonts) y los iconos (Devicon) se cargan desde su CDN.

## Tests

Las reglas del juego se prueban con el test integrado de Node (versión 22.7 o posterior), sin instalar nada:

```sh
node --test js/game/rules.test.mjs
```

## Récords

Al acabar una contrarreloj, el piloto escribe su nombre y la marca queda en el ranking de su navegador. Para que la
vean todos, viaja como un aviso (issue) con la repetición de la carrera. La acción `record.yml` vuelve a correrla con las
mismas reglas y la apunta en `records.json` con el tiempo que sale. Comprueba que la carrera es posible, no quién la
conduce.

El aviso puede llegar de dos maneras:

- A mano, con la cuenta de GitHub del piloto: es lo que hay mientras `MAILBOX` esté vacío en `js/game/records.js`.
- Por el buzón (`herramientas/buzon`), un Worker de Cloudflare que lo escribe por él, sin cuenta. Para ponerlo en marcha
  hace falta un token de GitHub que solo pueda escribir issues en este repositorio:

  ```sh
  cd herramientas/buzon
  npx wrangler@4 deploy
  npx wrangler@4 secret put GITHUB_TOKEN
  ```

  y copiar en `MAILBOX` la dirección que devuelve el primer comando.

Cambiar la física o un circuito deja sin valor las repeticiones antiguas.

## Modelos y texturas

Coches, edificios y texturas se generan por código con Blender 5 y quedan en `assets/juego/`:

```sh
blender -b --factory-startup --python herramientas/coches.py
blender -b --factory-startup --python herramientas/ciudad.py
blender -b --factory-startup --python herramientas/texturas.py
```

## Sonidos

El motor, los petardazos y las gomas salen de grabaciones de [Freesound](https://freesound.org) con licencia CC0, de
Chippy569, modusmogulus y audible-edge. `herramientas/sonidos.mjs` las recorta y las junta; los números de cada una están
en su cabecera.

```sh
node herramientas/sonidos.mjs <carpeta con los wav>
```

## Licencia

Dev Circuit © 2026 Antonio Vilarta Gil. Se publica con la licencia [PolyForm Strict 1.0.0](LICENSE.md): se puede ver el
código y usar el juego sin fines comerciales, pero no modificarlo, redistribuirlo ni venderlo. Cubre `js/game/`,
`herramientas/`, `assets/juego/` y los estilos del juego en `css/style.css`. Las grabaciones de Freesound en que se basan
los sonidos siguen siendo CC0.

El resto de la web (textos, diseño, foto y vídeos de los proyectos) no entra en la licencia: todos los derechos reservados.
