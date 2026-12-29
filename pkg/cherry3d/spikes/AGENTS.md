# AGENTS · cherry3d.spikes

Paquete **test-only** de `cherry.3d`. No entra en ningún bundle de producción:
prueba las features del compilador Blood 0.0.19 que M0 asume antes de fijar la
API de `core` (`Arena`, `Names`, `Handle`). Sus veredictos viven en
`docs/spikes.md`, en la raíz del repositorio.

## Comandos

La toolchain está pinneada y no está en `PATH`:

```sh
BLOOD="$HOME/.blood/bin/blood"   # Blood 0.0.19

"$BLOOD" test pkg/cherry3d/spikes          # todos los spikes verdes
"$BLOOD" test pkg/cherry3d/spikes/spike_07_simd_tests.blood
"$BLOOD" build cherry3d.spikes.wasm_probe.main --release \
    --target wasm32-unknown-unknown -o dist/wasm-spikes.wasm
tools/spikes-check.sh                    # docs/spikes.md vs realidad
```

`blood test` no acepta `--target` en 0.0.19: el carril wasm es solo de
compilación (Q-12).

## Layout

- `spike_NN_<feature>_tests.blood`: un fichero por feature, `namespace
  cherry3d.spikes`, con un `test "spike NN: <feature>"` (04 lleva dos tests,
  uno por capa).
- `spike_NN_<feature>_tests.blood.disabled`: spike rojo. No lo recoge
  `blood test`; conserva el snippet y el error del compilador como comentario.
- `spike_11b_two_stores_tests.blood`: prueba ejecutable del fallback adoptado
  del spike 11 (función libre con los dos stores como parámetros).
- `wasm_probe.blood`: `namespace cherry3d.spikes.wasm_probe` con
  `pub fn main() -> u8`, que re-ejecuta SIMD, tabla de punteros y cursor JSON y
  devuelve el número del spike que falla (0 si todos pasan).

## Veredictos y fallbacks

- Un spike **verde** compila y ejecuta de verdad; `docs/spikes.md` lo marca
  `green` y `tools/spikes-check.sh` lo vuelve a correr.
- Un spike **rojo** adopta el fallback pre-decidido en `docs/spikes.md`
  (`fallback`), se renombra a `.disabled` y se documenta el error exacto. Nunca
  se deja un hito dependiendo de un spike rojo.
- Los snippets del plan son la intención, no firmas: si una API de `std` no
  existe tal cual, se comprueba con `blood guide std` o
  `blood map --sig '<patrón>'` y se corrige manteniendo la feature.

## Reglas

- No se inventan APIs de `std`.
- Los ficheros de test llevan `namespace cherry3d.spikes`.
- Los `.disabled` no deben ser recogidos por `blood test`.
- Nada de FFI ni `std.sys` aquí: este paquete solo usa `std`.
- Código y nombres en inglés; prosa y docs en español.

## Enlaces

- `docs/spikes.md` · veredictos, fallbacks y evidencia
- `docs/architecture.md` · frontera núcleo / hosts / bindings
- `docs/superpowers/plans/2026-12-23-cherry-3d-roadmap.md` §6 M0
