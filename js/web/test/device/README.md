# Banco de dispositivos

Pruebas reales de cherry3d en cualquier navegador (PC, Android, iPhone), con un
fichero de resultados por equipo para comparar y depurar. Solo necesita Node 24;
no hace falta Blood en la máquina que se prueba.

```sh
B=js/web/test/device/bench.mjs
node $B run --suite quick --name pc      # este equipo, Chrome sin ventana
node $B serve                            # este equipo, en el navegador que quieras
node $B serve --lan                      # móviles y otros equipos de la misma red
node $B iphone --suite quick --name iphone-15-pro   # iPhone por USB (CDP 9333)
node $B pack /ruta/copia                 # carpeta autónoma para otra máquina
node $B compare                          # tabla con lo último de cada equipo
```

**Variantes A/B en la misma pasada:** `--ab <dir>` apunta a otra copia de
`js/web` (por ejemplo la build anterior) y repite cada prueba de comparación
dos veces, A (build actual) y B (la copia), alternando el orden en la misma
pasada; la página fija la cookie `c3d_ab=1` para que el servidor sirva
`/repo/js/web/*` desde `<dir>` solo en las pasadas B. Funciona con `run` y con
`iphone` (el puente reenvía la cookie) y no añade nada al código de producción.

- **Requisitos:** `js/web/build.sh` y three.js r188 (`npm install --prefix "$TMPDIR" three@0.188.0`).
  La copia de `pack` lleva todo dentro: allí basta `node bench.mjs serve`.
- **Móviles:** `--lan` usa HTTPS con un certificado propio, porque sin conexión
  segura el navegador oculta WebGPU y redondea el reloj. Hay que aceptar el aviso
  y, si el ordenador tiene cortafuegos, permitir el puerto (8443 por defecto).
- **iPhone por USB:** `iphone` habla con el puente
  `pymobiledevice3 webinspector cdp --port 9333` (Safari abierto, Inspector web
  activado). Abre una pestaña propia, intercepta `https://cherry3d-web.pages.dev/*`
  con `Fetch.fulfillRequest` para servir los ficheros locales con COOP/COEP
  (`crossOriginIsolated`), mantiene la pantalla encendida (aserción de energía y
  wake lock con clic tras cada carga), recoge `window.benchDone` y guarda el
  resultado como cualquier equipo. Siempre ejecuta `Fetch.disable` y cierra solo
  su pestaña, también al recibir SIGTERM. `--no-assert` omite la aserción de
  energía; `--port` y `--origin` cambian el puente o el origen interceptado.
  Si el iPhone se desconecta, la orden termina con código 3 sin perder el
  progreso: relanza el puente y ejecuta `iphone --resume` para retomar la misma
  batería desde la prueba interrumpida (se reintenta, no se marca como fallo).
  `--leave` deja la pestaña abierta con el wake lock activo entre pasadas (la
  siguiente la cierra); si la página queda oculta más de 15 s se aborta con un
  aviso en vez de colgarse. El montaje (`remount`) devuelve el desglose
  `phases` (`fetchWasmMs`, `fetchOtherMs`, `instantiateMs`, `deviceMs`,
  `contextMs`, `frameMs`, `otherMs`): en iPhone por USB la descarga del wasm a
  través del puente domina el total y no es coste del motor.
- **Baterías:** `quick` (25 pruebas, unos 2 min), `full` (todas, unos 8 min),
  `soak` (1 min seguido por sistema gráfico) o una lista: `--suite capacity,pick`.
- **Dos tipos de prueba:** las de `engine.js` usan solo el motor en un lienzo
  visible (toque, tamaño, pérdida de contexto, montaje, capacidad, resistencia);
  las demás reutilizan las escenas del marcador frente a three.js r188, comprueban
  que la imagen es la misma (MAE ≤ 2) y miden coste por lote y fluidez en pantalla.
- **Cada prueba va en una página nueva.** Si el sistema cierra la pestaña, esa
  prueba consta como fallo y el banco continúa con la siguiente al reabrirla.
- **Resultados:** `bench/out/devices/<equipo>/<fecha>.json` (no se versionan), con
  navegador, GPU, versión del motor, problemas y mensajes de consola.

El tiempo por lote solo se compara dentro del mismo equipo. Sin medidor de GPU
(Safari) el coste es el del lote completo, CPU más GPU, en ambos motores.
