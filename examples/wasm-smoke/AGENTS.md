# AGENTS · examples/wasm-smoke

App wasm mínima de `cherry.3d`. `package.blood` declara
`entry: "wasm_smoke.main"` y depende de `cherry3d.core` por ruta
(`../../pkg/cherry3d/core`). No tiene `needs` de host: solo usa el núcleo.

## Comportamiento

`wasm_smoke.main() -> u8` usa `Handle`, `ID_NONE`, `Names` y `Arena<u64>`:

- `0`: todo bien.
- `1`: `Names.resolve` no devuelve el nombre internado.
- `2`: `ID_NONE.is_none()` es falso.
- `3`: el `Arena` no devuelve el 42 recién insertado.
- `4`: un handle viejo sigue resolviendo tras `remove`.

## Comandos

```sh
BLOOD="$HOME/.blood/bin/blood"

# desde la raíz del workspace
"$BLOOD" build wasm_smoke.main --release \
    --target wasm32-unknown-unknown -o dist/wasm-smoke.wasm

# nativo, para comprobar que devuelve 0 (el wasm solo se compila, Q-12)
"$BLOOD" run wasm_smoke.main
```

No hay runtime wasm instalado: el carril wasm de M0 es compilación + size gate,
no ejecución.
