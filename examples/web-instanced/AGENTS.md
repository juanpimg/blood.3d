# AGENTS · web-instanced

900 cubos en **un solo draw instanciado**, en la GPU y desde Blood.

## Qué hace

Construye una malla y 900 matrices de modelo, culla con el frustum y emite un
`drawElementsInstanced`. La matriz por instancia viaja en cuatro atributos
`vec4` con `vertexAttribDivisor(..., 1)`, igual que `InstancedMesh` en three.js.

## Reproducir

```sh
export PATH="$HOME/.blood/bin:$PATH"
cd examples/web-instanced
blood build --emit cdylib --release --target wasm32-unknown-unknown -o ../../dist/web-instanced.wasm
cd ../../bench/browser && cp ../../dist/web-instanced.wasm .
python3 serve.py &
google-chrome-stable --headless=new --no-sandbox --enable-unsafe-swiftshader \
  --window-size=640,360 --user-data-dir=/tmp/wi "http://127.0.0.1:8792/cherry3d-instanced.html"
cat result.json
```

Esperado: `draw_calls: 1`, p50 ≈ 5,9–6,0 ms. three.js `InstancedMesh` en la
misma escena: 1 draw, p50 ≈ 7,1 ms.

## Por qué importa

Sin instancing, los 900 objetos cuestan 745 draws y ~9 ms; con instancing, 1
draw y ~6 ms. El coste por draw era un tercio del frame.

## Deuda

- Un solo albedo por lote; el color por instancia (otro atributo con divisor 1)
  es el siguiente paso.
- Sin texturas ni sombras: M16 y M5/M10.
