# AGENTS · web_runtime

Runtime wasm genérico del SDK web: toda la lógica de escena vive en Blood.

## ABI

Cuatro slices en memoria lineal wasm (sin globales mutables): `sf: [f32]`,
`si: [u32]`, `ev: [u32]` y `out: [u32]`. JS solo las asigna con `blood_alloc`
y las pasa en cada export; `abi.blood` fija los offset y `CMD_*` el protocolo.

- `cherry3d_sdk_init(...)`: inicializa estado y llama a `app_setup`.
- `cherry3d_sdk_frame(...)`: **una sola llamada JS→wasm por frame**; consume
  eventos, anima, hace culling, ordena y emite el búfer de comandos GL.
- `cherry3d_sdk_set_imports(...)`: activa el camino alternativo de imports para
  medir búfer frente a imports (benchmark; el default es el búfer).

## Módulos

- `abi.blood`: constantes de layout, estado y helpers de escena.
- `geometry.blood`: box/sphere/plane/custom (posición + normal, 24 B/vert).
- `controls.blood`: eventos crudos → `cherry3d.controls.Orbit` (puntero,
  rueda, pellizco, paneo, clic).
- `frame.blood`: cámara, culling por frustum, matriz normal inversa-transpuesta,
  opacos antes que transparentes (atrás→delante), caché de estado GL y
  emisión de comandos.
- `pick.blood`: `cherry3d.pick.PickIndex` + BVH SAH sobre un `Scene` construido
  desde el estado; `I_LAST_PICK` guarda el resultado del último clic.
- `imports.blood`: `ProbeGl` (`extern service`) para la medición comparativa.
- `app.blood`: aplicación Blood corta (cubo girando + esfera transparente + plano).

## Pruebas

```sh
export PATH="$HOME/.blood/bin:$PATH"
blood test examples/web-runtime
bash js/web/build.sh
node js/web/test/browser-test.mjs .
```
