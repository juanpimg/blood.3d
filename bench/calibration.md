# Acta de calibración de presupuestos

Registro de cada cambio de techo o de estado de un presupuesto `B-*`. Una fila
se añade junto al PR que cambia `bench/budgets.blood` o `size-budget.json`, con
la medición adjunta. Se llena al calibrar cada fila o en M26.

| ID | Estado anterior | Estado nuevo | Medición | Fecha | PR |
|---|---|---|---|---|---|

## M3 · `B-ALLOC-HOT` a `calibrado` y medición del rasterizador

Medición del 2026-12-24, `linux-x64`, Blood 0.0.19, `i7-12700H`, gobernador
**`powersave`** (no hay `sudo` sin contraseña en esta máquina; el número es
peor que en `performance` y aun así cabe en el techo, así que el presupuesto no
depende de cambiarlo).

**Escena.** La de M3, no la de `B-SW-640`: 640×360, 10 000 triángulos pequeños
de ~8 px generados con semilla fija (`0xB1D3_0010`), clear + raster por
iteración, un hilo. No calibra `B-SW-640` (100 000 triángulos, M5).

| Medición | Valor | Cómo |
|---|---:|---|
| p50 | **11,67 ms/frame** | `blood bench -k raster --samples 60` |
| p95 | **12,20 ms/frame** | ídem (techo del hito: 33 ms) |
| p99 | **12,55 ms/frame** | ídem |
| min / max | 11,66 / 12,55 ms | ídem |
| allocs/iter | **0** | `allocs_per_iter` del bench |
| buffer copies/iter | **0** | `buffer_copies_per_iter` del bench |
| heap/iter | **0 B** | `heap_bytes_per_iter` del bench |
| checksum | 6 582 848 | fragmentos sombreados de la corrida |

Tres corridas independientes de 60 muestras dieron p95 de 12,20 / 11,96 / 11,81
ms; la dispersión entre corridas es < 4 %, por debajo del 3 % solo en la mejor
pareja, así que se publica la peor (12,20 ms) y no se declara `congelado`.

**`B-ALLOC-HOT`: `provisional` → `calibrado`.** Medido 0 allocs y 0 copies en
régimen estable por dos caminos independientes:

1. `frame: 100 steady-state frames allocate nothing and reuse one target`:
   tras 10 frames de warmup, 100 frames completos (begin/pass/end/finish/
   submit/wait/read/present con `dst` y `FrameStats` del llamador) no mueven
   `std.perf.heap_allocs()` ni `std.perf.buffer_copies()`, y `pooled_targets()`
   y `pixel_bytes()` quedan constantes.
2. Los wrappers `@budget(max_heap_allocs: 0, max_buffer_copies: 0)`
   `raster_no_alloc` y `shade_no_alloc`, que llaman al mismo `raster_triangle` y
   `shade_fragment` con los mismos tipos que el bucle real.

**Memoria del framebuffer.** 640×360: `pixel_bytes() = 1 843 200 B` exactos
(`640*360*4` de color + `640*360*4` de depth), más un overhead constante de
`std.mem.size_of<Framebuffer>() = 56 B`. Medido: dos framebuffers idénticos
suman exactamente los mismos bytes de heap, y ese delta está en
`[pixel_bytes, pixel_bytes + 1024]` (metadata del allocator).

`B-SW-640` (33 ms, 100 000 triángulos) y `B-SW-MEM` (32 MiB) siguen
`provisional` hasta M5: la escena de M3 no es la suya y no se extrapola.
`B-READBACK` sigue `provisional` (M7): en M3 solo hay readback en capturas y
tests. `B-BENCH` no se recalibra.

## Deuda: `bench --compare` todavía no compara

`bench/baselines/m0.json` no se puede comparar con una ejecución nueva:
`blood bench --compare` valida primero el checksum `ck` de cada benchmark y
`ck` depende del número de iteraciones que el arnés calibra en cada ejecución
(`ips` cambia entre corridas). La comparación falla siempre con
`CHECKSUM_MISMATCH ... baseline expected=<ck> got=<ck>`, no por una regresión.

- Evidencia (2026-12-23, `linux-x64`, Blood 0.0.19):
  `CHECKSUM_MISMATCH blood3d.bench.bench_handle_validate baseline
  expected=334845269 got=167073109`.
- Fijar el gobernador en `performance` no lo arregla: el checksum no mide
  frecuencia, mide el contador que el benchmark devuelve, y ese contador escala
  con las iteraciones. En este entorno no hay sudo sin contraseña para cambiar
  el gobernador (`powersave`), así que la regeneración del baseline no se pudo
  intentar en condiciones.
- Decisión: `B-BENCH` sigue `provisional`; `tools/ci.sh` mide y publica
  (`bench/baselines/ci.json`) pero **no** finge una puerta de comparación. El
  paso queda como comentario de deuda hasta que el arnés fije las iteraciones
  (o compare métricas normalizadas en vez de checksums) y se calibre el
  baseline en la máquina de referencia.
