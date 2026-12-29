# AGENTS · web-shadow

900 cubos instanciados, con **textura** y **sombra proyectada**, en la GPU desde
Blood. Dos pasadas: profundidad desde la luz y color desde la cámara.

## Reproducir

```sh
export PATH="$HOME/.blood/bin:$PATH"
cd examples/web-shadow
blood build --emit cdylib --release --target wasm32-unknown-unknown -o ../../dist/web-shadow.wasm
cd ../../bench/browser && cp ../../dist/web-shadow.wasm .
python3 serve.py &
google-chrome-stable --headless=new --no-sandbox --enable-unsafe-swiftshader \
  --window-size=640,360 --user-data-dir=/tmp/wsh "http://127.0.0.1:8792/cherry3d-shadow.html"
cat result.json
```

Medido: p50 ≈ 26,7 ms. three.js en la misma escena: 17,1 ms. **Perdemos**, y las
dos causas están identificadas en `bench/comparison-threejs.md`: PCF de 9
muestras frente a 4, y proyección de luz en perspectiva en vez de ortográfica.

## Códigos de retorno del export

`cherry3d_gl_shadow` devuelve el número de draws en éxito y **≥ 90 en los fallos**
(90 argumentos, 91 sin instancias, 92 sin textura, 93 frame sin terminar, 94 sin
draws, 95 error sin clasificar, 96 sin contexto, 97/98 programa, 99 buffer). Un
fallo nunca puede leerse como un frame rápido.

## Deuda

- PCF: bajar de 3x3 a 4 taps.
- Luz: matriz ortográfica para el shadow pass.
- Sin animación ni carga de assets: M18 y M15-M21.
