# AGENTS · web-probe

Prueba mínima del puente Blood ↔ JavaScript en `wasm32`.

## Qué demuestra

Ida: Blood llama a `js_log` y `js_now_ms` del host (imports del módulo wasm).
Vuelta: JavaScript llama a `cherry3d_add(20, 22)` y lee `42`.

## Cómo se ejecuta

```sh
export PATH="$HOME/.blood/bin:$PATH"
cd examples/web-probe
blood build --emit cdylib --release --target wasm32-unknown-unknown -o ../../dist/web-probe.wasm
cd ../../bench/browser
cp ../../dist/web-probe.wasm .
python3 serve.py &
google-chrome-stable --headless=new --no-sandbox --enable-unsafe-swiftshader \
  --user-data-dir=/tmp/pw "http://127.0.0.1:8792/bridge.html"
cat result.json
```

Salida esperada:

```json
{"engine":"cherry.3d wasm bridge","boot_status":0,
 "log":["cherry3d: bridge up","cherry3d: clock ok"],
 "js_called_blood":42,"bridge_ok":true}
```

## Requisitos del manifiesto

`ffi: Ffi { symbols: [...], common: Link { ld_flags: ["--allow-undefined"] } }`
en este paquete **y** `allow_ffi: true` en la dependencia, o el compilador no
deja hacer `provide { Js }`.
