# Marcador reproducible: cherry3d vs three.js r188

Generado por `node js/web/test/scoreboard.mjs`. 2027-01-01T14:25:14.046Z.

Entorno: Google Chrome 159.0.8154.112, 12th Gen Intel(R) Core(TM) i7-12700H, three.js r188, 1920×1080, 5 cargas, 240 frames/muestra, ANGLE (NVIDIA Corporation, NVIDIA GeForce RTX 4060 Laptop GPU/PCIe/SSE2, OpenGL ES 3.2), timer WebGL2 sí, WebGPU nvidia/lovelace, timestamp-query sí, memoria precisa sí, GC explícito sí.

Veredicto: `ratio = three / cherry` sobre la métrica primaria (menor es mejor), > 1,05 gana cherry3d, < 0,95 pierde, **empata si los intervalos p25–p75 se solapan**. WebGL2 usa `wall` (1 sync GPU/batch); WebGPU usa `max(CPU, GPU timestamp-query)` sin espera de cola. Toda fila con escena no equivalente (MAE > 2, píxeles/colores/animación/draws/triángulos/getError) lleva veredicto **`no válida`**, nunca gana/pierde. Capturas PNG por motor y escena en `$TMPDIR/scoreboard-shots/`.

## Derrotas reales (escenas válidas)

| id | cherry / three (ms) | ratio | causa probable | dónde arreglarlo |
|---|---|---:|---|---|
| download_min | 224960 / 112246 | 0.499 | wasm de runtime completo frente al bundle ES mínimo de r188 | `examples/web-runtime/main.blood, js/web/build.sh` |
| download_gltf | 232998 / 165233 | 0.709 | wasm + loaders/workers frente al bundle glTF de r188 | `js/web/load.js, examples/web-runtime/codec.blood` |
| pbr_accuracy@gl2 | 0.061 / 0.057 | 0.934 | diferencias de BRDF / IBL / tono frente a r188 | `pkg/cherry3d/host.web/gl/pbr.blood` |

## No soportado por motor

| id | motor | motivo |
|---|---|---|
| materials_many@gl2 | cherry3d | cherry: MAX_MATERIALS=32 en examples/web-runtime/abi.blood (64 solicitados) |
| materials_many@wgpu | cherry3d | cherry: MAX_MATERIALS=32 en examples/web-runtime/abi.blood (64 solicitados) |
| lights_256@gl2 | three.js r188 | three: forward WebGL2 no compila 256 PointLights (límite de uniforms): FRAGMENT shader uniforms count exceeds MAX_FRAGMENT_UNIFORM_VECTORS(1024)  |
| post@wgpu | three.js r188 | three: EffectComposer (WebGL2) no compostea sobre WebGPURenderer en r188 |
| text@gl2 | three.js r188 | three: sin primitiva de texto SDF en r188 core (requiere TextGeometry + fuente JSON externa) |
| text@wgpu | three.js r188 | three: sin primitiva de texto SDF en r188 core (requiere TextGeometry + fuente JSON externa) |

## Filas no válidas y motivo píxel a píxel

| id | MAE | motivo |
|---|---:|---|
| meshes_1@wgpu | 21 | draws c=0 t=977; triángulos c=0 t=12; draws distintos c=0 t=977; triángulos distintos c=0 t=12; píxeles no fondo c=105436 t=0 (mín 300) (three.js WebGPURenderer no presenta píxeles en canvas headless Vulkan; paridad no verificable); pocos colores c=4 t=1; MAE=20.5606 > 2 (2073600 píxeles difieren >6; cherry más oscuro en 0, más claro en 2073600; luminancia media c=20.56 t=0) |
| meshes_400@wgpu | 26 | draws c=0 t=979; triángulos c=0 t=18400; draws distintos c=0 t=979; triángulos distintos c=0 t=18400; píxeles no fondo c=185616 t=0 (mín 300) (three.js WebGPURenderer no presenta píxeles en canvas headless Vulkan; paridad no verificable); pocos colores c=230 t=1; MAE=25.6538 > 2 (2073600 píxeles difieren >6; cherry más oscuro en 0, más claro en 2073600; luminancia media c=25.65 t=0) |
| meshes_10000@wgpu | 26 | draws c=0 t=147; triángulos c=0 t=460000; draws distintos c=0 t=147; triángulos distintos c=0 t=460000; píxeles no fondo c=185235 t=0 (mín 300) (three.js WebGPURenderer no presenta píxeles en canvas headless Vulkan; paridad no verificable); pocos colores c=230 t=1; MAE=25.5595 > 2 (2073600 píxeles difieren >6; cherry más oscuro en 0, más claro en 2073600; luminancia media c=25.56 t=0) |
| instanced@wgpu | 25 | draws c=0 t=979; triángulos c=0 t=184000; draws distintos c=0 t=979; triángulos distintos c=0 t=184000; píxeles no fondo c=177436 t=0 (mín 300) (three.js WebGPURenderer no presenta píxeles en canvas headless Vulkan; paridad no verificable); pocos colores c=230 t=1; MAE=25.2057 > 2 (2073600 píxeles difieren >6; cherry más oscuro en 0, más claro en 2073600; luminancia media c=25.21 t=0) |
| moving_10000@wgpu | 25 | draws distintos c=2 t=147; píxeles no fondo c=183746 t=0 (mín 300) (three.js WebGPURenderer no presenta píxeles en canvas headless Vulkan; paridad no verificable); pocos colores c=230 t=1; sin cambio entre frames c=4.266 t=0; MAE=25.4842 > 2 (2073600 píxeles difieren >6; cherry más oscuro en 0, más claro en 2073600; luminancia media c=25.48 t=0) |
| transparent@gl2 | 0.000 | draws distintos c=132 t=400 |
| transparent@wgpu | 23 | draws distintos c=132 t=979; píxeles no fondo c=185616 t=0 (mín 300) (three.js WebGPURenderer no presenta píxeles en canvas headless Vulkan; paridad no verificable); pocos colores c=528 t=1; MAE=23.156 > 2 (2073600 píxeles difieren >6; cherry más oscuro en 0, más claro en 2073600; luminancia media c=23.16 t=0) |
| skinning_1@wgpu | 21 | draws distintos c=2 t=977; triángulos distintos c=24 t=12; píxeles no fondo c=105436 t=0 (mín 300) (three.js WebGPURenderer no presenta píxeles en canvas headless Vulkan; paridad no verificable); pocos colores c=7 t=1; sin cambio entre frames c=0.971 t=0; MAE=21.07 > 2 (2073600 píxeles difieren >6; cherry más oscuro en 0, más claro en 2073600; luminancia media c=21.07 t=0) |
| skinning_50@gl2 | 3.33 | draws distintos c=2 t=59; triángulos distintos c=1200 t=708; MAE=3.3281 > 2 (166079 píxeles difieren >6; cherry más oscuro en 120127, más claro en 45952; luminancia media c=23.16 t=23.17) |
| skinning_50@wgpu | 23 | draws distintos c=2 t=145; triángulos distintos c=1200 t=600; píxeles no fondo c=166079 t=0 (mín 300) (three.js WebGPURenderer no presenta píxeles en canvas headless Vulkan; paridad no verificable); pocos colores c=18 t=1; sin cambio entre frames c=1.328 t=0; MAE=23.1613 > 2 (2073600 píxeles difieren >6; cherry más oscuro en 0, más claro en 2073600; luminancia media c=23.16 t=0) |
| skinning_200@gl2 | 3.71 | draws distintos c=2 t=209; triángulos distintos c=4800 t=2508; MAE=3.7077 > 2 (194120 píxeles difieren >6; cherry más oscuro en 47155, más claro en 146965; luminancia media c=22.99 t=20.63) |
| skinning_200@wgpu | 23 | draws distintos c=2 t=145; triángulos distintos c=4800 t=2400; píxeles no fondo c=194120 t=0 (mín 300) (three.js WebGPURenderer no presenta píxeles en canvas headless Vulkan; paridad no verificable); pocos colores c=27 t=1; sin cambio entre frames c=0.795 t=0; MAE=22.9874 > 2 (2073600 píxeles difieren >6; cherry más oscuro en 0, más claro en 2073600; luminancia media c=22.99 t=0) |
| morph@wgpu | 21 | draws distintos c=2 t=977; triángulos distintos c=24 t=12; píxeles no fondo c=105436 t=0 (mín 300) (three.js WebGPURenderer no presenta píxeles en canvas headless Vulkan; paridad no verificable); pocos colores c=7 t=1; sin cambio entre frames c=0.932 t=0; MAE=21.0651 > 2 (2073600 píxeles difieren >6; cherry más oscuro en 0, más claro en 2073600; luminancia media c=21.07 t=0) |
| shadows@gl2 | 28 | draws distintos c=1 t=2; triángulos distintos c=5602 t=11204; MAE=28.3101 > 2 (1095055 píxeles difieren >6; cherry más oscuro en 468679, más claro en 626376; luminancia media c=71.65 t=68.12) |
| shadows@wgpu | 72 | draws distintos c=1 t=985; triángulos distintos c=5602 t=11204; píxeles no fondo c=1107551 t=0 (mín 300) (three.js WebGPURenderer no presenta píxeles en canvas headless Vulkan; paridad no verificable); pocos colores c=49 t=1; MAE=71.6501 > 2 (2073600 píxeles difieren >6; cherry más oscuro en 0, más claro en 2073600; luminancia media c=71.65 t=0) |
| lights_1@wgpu | 9.04 | draws distintos c=1 t=977; píxeles no fondo c=1107551 t=0 (mín 300) (three.js WebGPURenderer no presenta píxeles en canvas headless Vulkan; paridad no verificable); pocos colores c=50 t=1; MAE=9.036 > 2 (1063281 píxeles difieren >6; cherry más oscuro en 0, más claro en 1063281; luminancia media c=9.04 t=0) |
| lights_64@gl2 | 28 | MAE=27.918 > 2 (939107 píxeles difieren >6; cherry más oscuro en 0, más claro en 939107; luminancia media c=57.36 t=29.44) |
| lights_64@wgpu | 57 | draws distintos c=1 t=977; píxeles no fondo c=1106277 t=0 (mín 300) (three.js WebGPURenderer no presenta píxeles en canvas headless Vulkan; paridad no verificable); pocos colores c=291 t=1; MAE=57.3545 > 2 (1905300 píxeles difieren >6; cherry más oscuro en 0, más claro en 1905300; luminancia media c=57.35 t=0) |
| lights_256@wgpu | 93 | draws distintos c=1 t=145; píxeles no fondo c=1106659 t=0 (mín 300) (three.js WebGPURenderer no presenta píxeles en canvas headless Vulkan; paridad no verificable); pocos colores c=326 t=1; MAE=93.3936 > 2 (1918220 píxeles difieren >6; cherry más oscuro en 0, más claro en 1918220; luminancia media c=93.39 t=0) |
| post@gl2 | 59 | draws distintos c=22 t=2; triángulos distintos c=16825 t=11204; MAE=59.0879 > 2 (2072004 píxeles difieren >6; cherry más oscuro en 578969, más claro en 1493035; luminancia media c=94.91 t=77.26) |
| lines@gl2 | 0.469 | triángulos distintos c=800 t=2400; pocos colores c=74 t=2 |
| lines@wgpu | 29 | draws c=0 t=977; triángulos c=0 t=0; draws distintos c=0 t=977; píxeles no fondo c=110956 t=0 (mín 300) (three.js WebGPURenderer no presenta píxeles en canvas headless Vulkan; paridad no verificable); pocos colores c=74 t=1; MAE=29.1882 > 2 (2073600 píxeles difieren >6; cherry más oscuro en 0, más claro en 2073600; luminancia media c=29.19 t=0) |
| points@gl2 | 1.10 | triángulos c=2000 t=0; triángulos distintos c=2000 t=0; pocos colores c=52 t=2 |
| points@wgpu | 24 | draws c=0 t=977; triángulos c=0 t=0; draws distintos c=0 t=977; píxeles no fondo c=107831 t=0 (mín 300) (three.js WebGPURenderer no presenta píxeles en canvas headless Vulkan; paridad no verificable); pocos colores c=52 t=1; MAE=24.2731 > 2 (2073600 píxeles difieren >6; cherry más oscuro en 0, más claro en 2073600; luminancia media c=24.27 t=0) |
| sprites@gl2 | 140 | draws distintos c=1 t=600; píxeles no fondo c=256779 t=0 (mín 300); pocos colores c=52 t=1; MAE=140.1421 > 2 (2073600 píxeles difieren >6; cherry más oscuro en 2073600, más claro en 0; luminancia media c=29.86 t=170) |
| sprites@wgpu | 30 | draws c=0 t=977; triángulos c=0 t=1200; draws distintos c=0 t=977; triángulos distintos c=0 t=1200; píxeles no fondo c=256779 t=0 (mín 300) (three.js WebGPURenderer no presenta píxeles en canvas headless Vulkan; paridad no verificable); pocos colores c=52 t=1; MAE=29.8579 > 2 (2073600 píxeles difieren >6; cherry más oscuro en 0, más claro en 2073600; luminancia media c=29.86 t=0) |
| picking@wgpu | 47 | draws c=0 t=977; triángulos c=0 t=1472; draws distintos c=0 t=977; triángulos distintos c=0 t=1472; píxeles no fondo c=744064 t=0 (mín 300) (three.js WebGPURenderer no presenta píxeles en canvas headless Vulkan; paridad no verificable); pocos colores c=45 t=1; MAE=47.4267 > 2 (2073600 píxeles difieren >6; cherry más oscuro en 0, más claro en 2073600; luminancia media c=47.43 t=0) |
| dyn_geometry@wgpu | 21 | draws distintos c=1 t=977; píxeles no fondo c=120562 t=0 (mín 300) (three.js WebGPURenderer no presenta píxeles en canvas headless Vulkan; paridad no verificable); pocos colores c=4 t=1; sin cambio entre frames c=1.11 t=0; MAE=21.1204 > 2 (2073600 píxeles difieren >6; cherry más oscuro en 0, más claro en 2073600; luminancia media c=21.12 t=0) |
| textures_large@wgpu | 21 | draws distintos c=2 t=977; triángulos distintos c=24 t=12; píxeles no fondo c=105436 t=0 (mín 300) (three.js WebGPURenderer no presenta píxeles en canvas headless Vulkan; paridad no verificable); pocos colores c=61 t=1; MAE=20.7121 > 2 (2073600 píxeles difieren >6; cherry más oscuro en 0, más claro en 2073600; luminancia media c=20.71 t=0) |
| resize@wgpu | 21 | error: OperationError: A valid external Instance reference no longer exists. |
| leaks@wgpu | 17 | draws c=0 t=977; triángulos c=0 t=12; draws distintos c=0 t=977; triángulos distintos c=0 t=12; píxeles no fondo c=4198 t=0 (mín 300) (three.js WebGPURenderer no presenta píxeles en canvas headless Vulkan; paridad no verificable); pocos colores c=4 t=1; MAE=17.1383 > 2 (2073600 píxeles difieren >6; cherry más oscuro en 0, más claro en 2073600; luminancia media c=17.14 t=0) |
| pbr_accuracy@wgpu | 23 | draws distintos c=2 t=1996; triángulos distintos c=30904 t=15453; píxeles no fondo c=152952 t=0 (mín 300) (three.js WebGPURenderer no presenta píxeles en canvas headless Vulkan; paridad no verificable); pocos colores c=2723 t=1; MAE=22.6651 > 2 (2073102 píxeles difieren >6; cherry más oscuro en 0, más claro en 2073102; luminancia media c=22.67 t=0) |

## Todas las métricas

| id | cherry mediana [p25–p75] | three mediana [p25–p75] | ratio | veredicto | variante three | CPU c/t | GPU c/t | p95 c/t | caídas c/t | basura c/t (B) | MAE |
|---|---|---|---:|---|---|---|---|---|---|---|---|
| download_min | 224960 [224960–224960] bytes brotli | 112246 [112246–112246] bytes brotli | 0.499 | pierde | — | —/— | —/— | —/— | —/— | —/— | — |
| download_gltf | 232998 [232998–232998] bytes brotli | 165233 [165233–165233] bytes brotli | 0.709 | pierde | — | —/— | —/— | —/— | —/— | —/— | — |
| meshes_1@gl2 | 0.011 [0.011–0.011] ms | 0.021 [0.020–0.022] ms | 1.91 | gana | default | 0.003/0.005 | 0.005/0.005 | 0.700/0.600 | 0.000/0.000 | 0.000/0.000 | 0 |
| meshes_1@wgpu | 0.011 [0.009–0.015] ms | 0.022 [0.018–0.024] ms | 2.00 | no válida | default | 0.011/0.022 | 0.009/0.009 | 0.100/0.200 | 0.000/0.000 | 0.000/0.000 | 20.5606 |
| meshes_400@gl2 | 0.017 [0.017–0.018] ms | 0.026 [0.025–0.028] ms | 1.53 | gana | instanced | 0.003/0.007 | 0.027/0.029 | 0.600/0.600 | 0.000/0.000 | 0.000/0.000 | 0.0001 |
| meshes_400@wgpu | 0.016 [0.016–0.016] ms | 0.024 [0.023–0.024] ms | 1.50 | no válida | instanced | 0.009/0.024 | 0.016/0.015 | 0.100/0.300 | 0.000/0.000 | 0.000/0.000 | 25.6538 |
| meshes_10000@gl2 | 0.241 [0.241–0.306] ms | 0.256 [0.244–0.306] ms | 1.06 | empata | instanced | 0.009/0.022 | 0.216/0.179 | 1.00/0.900 | 0.000/0.000 | 0.000/0.000 | 0.0006 |
| meshes_10000@wgpu | 0.216 [0.216–0.216] ms | 0.172 [0.172–0.173] ms | 0.796 | no válida | instanced | 0.013/0.037 | 0.216/0.172 | 0.217/0.200 | 0.000/0.000 | 0.000/0.000 | 25.5595 |
| instanced@gl2 | 0.087 [0.085–0.087] ms | 0.086 [0.085–0.086] ms | 0.989 | empata | instanced | 0.005/0.006 | 0.078/0.066 | 0.800/0.700 | 0.000/0.000 | 0.000/0.000 | 0.0001 |
| instanced@wgpu | 0.089 [0.089–0.090] ms | 0.072 [0.072–0.072] ms | 0.809 | no válida | instanced | 0.011/0.025 | 0.089/0.072 | 0.200/0.200 | 0.000/0.000 | -34697/-21594 | 25.2057 |
| moving_10000@gl2 | 1.12 [1.11–1.28] ms | 1.20 [1.18–1.31] ms | 1.08 | empata | instanced | 0.944/0.853 | 1.01/0.740 | 2.90/2.50 | 0.000/0.000 | 0.000/0.000 | 0.0007 |
| moving_10000@wgpu | 1.10 [1.08–1.11] ms | 1.02 [1.01–1.03] ms | 0.924 | no válida | instanced | 1.10/1.02 | 0.215/0.171 | 1.80/1.30 | 0.000/0.000 | 0.000/0.000 | 25.4842 |
| materials_many@gl2 | — [—–—] ms | 0.079 [0.077–0.080] ms | — | no soportado | default | —/0.064 | —/0.079 | —/0.600 | —/0.000 | —/0.000 | — |
| materials_many@wgpu | — [—–—] ms | 0.104 [0.104–0.105] ms | — | no soportado | default | —/0.104 | —/0.013 | —/0.400 | —/0.000 | —/-92733 | — |
| transparent@gl2 | 0.191 [0.188–0.197] ms | 0.458 [0.442–0.465] ms | 2.40 | no válida | default | 0.104/0.418 | 0.177/0.447 | 1.00/1.20 | 0.000/0.000 | 0.000/-10613 | 0.0001 |
| transparent@wgpu | 0.077 [0.060–0.077] ms | 0.417 [0.414–0.430] ms | 5.42 | no válida | default | 0.077/0.417 | 0.015/0.021 | 0.200/0.800 | 0.000/0.000 | -69248/71845 | 23.156 |
| skinning_1@gl2 | 0.034 [0.033–0.034] ms | 0.066 [0.056–0.066] ms | 1.94 | gana | default | 0.007/0.014 | 0.032/0.033 | 0.700/0.900 | 0.000/0.000 | 0.000/0.000 | 1.9865 |
| skinning_1@wgpu | 0.022 [0.022–0.022] ms | 0.025 [0.025–0.027] ms | 1.14 | no válida | default | 0.016/0.025 | 0.022/0.014 | 0.200/0.200 | 0.000/0.000 | -18323/-21553 | 21.07 |
| skinning_50@gl2 | 0.069 [0.063–0.069] ms | 0.409 [0.403–0.459] ms | 5.93 | no válida | default | 0.013/0.231 | 0.043/0.368 | 0.700/1.30 | 0.000/0.000 | 0.000/0.000 | 3.3281 |
| skinning_50@wgpu | 0.039 [0.039–0.039] ms | 0.247 [0.234–0.256] ms | 6.33 | no válida | default | 0.019/0.247 | 0.039/0.021 | 0.100/0.500 | 0.000/0.000 | 0.000/0.000 | 23.1613 |
| skinning_200@gl2 | 0.072 [0.072–0.072] ms | 1.13 [1.12–1.14] ms | 16 | no válida | default | 0.009/0.772 | 0.046/1.04 | 0.700/3.30 | 0.000/0.000 | 0.000/0.000 | 3.7077 |
| skinning_200@wgpu | 0.049 [0.044–0.049] ms | 0.769 [0.759–0.787] ms | 16 | no válida | default | 0.016/0.769 | 0.049/0.025 | 0.100/1.10 | 0.000/0.000 | 0.000/0.000 | 22.9874 |
| morph@gl2 | 0.037 [0.036–0.037] ms | 0.056 [0.040–0.061] ms | 1.51 | gana | default | 0.005/0.012 | 0.034/0.032 | 0.700/0.700 | 0.000/0.000 | 0.000/0.000 | 1.9872 |
| morph@wgpu | 0.027 [0.027–0.027] ms | 0.028 [0.023–0.028] ms | 1.04 | no válida | default | 0.014/0.028 | 0.027/0.016 | 0.200/0.200 | 0.000/0.000 | -16092/0.000 | 21.0651 |
| shadows@gl2 | 0.120 [0.115–0.120] ms | 0.112 [0.111–0.116] ms | 0.933 | no válida | default | 0.005/0.010 | 0.106/0.103 | 0.900/1.00 | 0.000/0.000 | 0.000/0.000 | 28.3101 |
| shadows@wgpu | 0.140 [0.140–0.140] ms | 0.110 [0.108–0.110] ms | 0.786 | no válida | default | 0.025/0.022 | 0.140/0.110 | 0.142/0.300 | 0.000/0.000 | -20371/-26174 | 71.6501 |
| lights_1@gl2 | 0.066 [0.064–0.069] ms | 0.100 [0.100–0.102] ms | 1.51 | gana | default | 0.009/0.005 | 0.054/0.082 | 0.800/0.600 | 0.000/0.000 | 0.000/0.000 | 0.9889 |
| lights_1@wgpu | 0.128 [0.128–0.128] ms | 0.100 [0.099–0.100] ms | 0.781 | no válida | default | 0.024/0.017 | 0.128/0.100 | 0.200/0.200 | 0.000/0.000 | -19347/0.000 | 9.036 |
| lights_64@gl2 | 1.42 [1.42–1.49] ms | 1.97 [1.96–2.00] ms | 1.39 | no válida | default | 0.018/0.015 | 1.50/— | 2.60/65 | 0.000/1.00 | -21456/-23247 | 27.918 |
| lights_64@wgpu | 2.00 [1.99–2.00] ms | 1.77 [1.73–1.78] ms | 0.886 | no válida | default | 0.033/0.032 | 2.00/1.77 | 1.97/1.73 | 0.000/0.000 | -62822/-31823 | 57.3545 |
| lights_256@gl2 | 5.74 [5.73–5.75] ms | — [—–—] ms | — | no soportado | default | 0.056/— | 5.77/— | 6.70/— | 0.000/— | -208385/— | — |
| lights_256@wgpu | 7.65 [7.61–7.70] ms | 8.14 [8.14–8.15] ms | 1.06 | no válida | default | 0.109/0.109 | 7.65/8.14 | 7.67/8.19 | 0.000/0.000 | -532868/-105900 | 93.3936 |
| post@gl2 | 1.75 [1.75–1.75] ms | 1.23 [1.22–1.23] ms | 0.701 | no válida | default | 0.015/0.107 | 1.74/1.22 | 4.40/2.50 | 0.000/0.000 | -36139/-61552 | 59.0879 |
| post@wgpu | 0.079 [0.076–0.081] ms | — [—–—] ms | — | no soportado | default | 0.079/— | 0.000/— | 0.200/— | 0.000/— | -39455/— | — |
| lines@gl2 | 0.015 [0.015–0.016] ms | 0.024 [0.024–0.025] ms | 1.60 | no válida | default | 0.003/0.003 | 0.008/0.009 | 0.600/0.500 | 0.000/0.000 | 0.000/0.000 | 0.4691 |
| lines@wgpu | 0.012 [0.012–0.012] ms | 0.015 [0.015–0.016] ms | 1.25 | no válida | default | 0.010/0.015 | 0.012/0.009 | 0.200/0.100 | 0.000/0.000 | 0.000/0.000 | 29.1882 |
| points@gl2 | 0.016 [0.016–0.017] ms | 0.020 [0.020–0.021] ms | 1.25 | no válida | default | 0.003/0.004 | 0.008/0.006 | 0.500/0.600 | 0.000/0.000 | 0.000/0.000 | 1.1029 |
| points@wgpu | 0.011 [0.011–0.011] ms | 0.015 [0.015–0.022] ms | 1.36 | no válida | default | 0.011/0.015 | 0.011/0.008 | 0.200/0.200 | 0.000/0.000 | 0.000/0.000 | 24.2731 |
| sprites@gl2 | 0.134 [0.133–0.139] ms | 10 [10–10] ms | 78 | no válida | default | 0.136/0.540 | 0.052/— | 0.700/1985 | 0.000/1.00 | 0.000/-7665 | 140.1421 |
| sprites@wgpu | 0.143 [0.140–0.147] ms | 11 [11–11] ms | 74 | no válida | default | 0.143/0.476 | 0.012/11 | 0.400/11 | 0.000/0.000 | -5316/-9580 | 29.8579 |
| text@gl2 | 0.018 [0.017–0.022] ms | — [—–—] ms | — | no soportado | default | 0.007/— | 0.463/— | 0.900/— | 0.000/— | 0.000/— | — |
| text@wgpu | 0.013 [0.012–0.019] ms | — [—–—] ms | — | no soportado | default | 0.013/— | 0.010/— | 0.100/— | 0.000/— | 0.000/— | — |
| picking@gl2 | 0.020 [0.017–0.020] ms | 0.131 [0.129–0.133] ms | 6.55 | gana | default | 0.003/0.096 | 0.012/0.012 | 0.600/0.800 | 0.000/0.000 | 0.000/0.000 | 0 |
| picking@wgpu | 0.017 [0.017–0.017] ms | 0.119 [0.119–0.124] ms | 7.00 | no válida | default | 0.009/0.119 | 0.017/0.017 | 0.200/0.300 | 0.000/0.000 | 0.000/0.000 | 47.4267 |
| dyn_geometry@gl2 | 0.014 [0.014–0.017] ms | 0.025 [0.024–0.025] ms | 1.79 | gana | default | 0.007/0.009 | 0.029/0.025 | 0.500/0.400 | 0.000/0.000 | 0.000/0.000 | 0 |
| dyn_geometry@wgpu | 0.015 [0.014–0.015] ms | 0.020 [0.019–0.022] ms | 1.33 | no válida | default | 0.015/0.020 | 0.009/0.009 | 0.100/0.200 | 0.000/0.000 | -8671/0.000 | 21.1204 |
| textures_large@gl2 | 0.035 [0.035–0.036] ms | 0.035 [0.034–0.039] ms | 1.00 | empata | default | 0.005/0.010 | 0.031/0.030 | 0.700/0.700 | 0.000/0.000 | 0.000/0.000 | 1.2216 |
| textures_large@wgpu | 0.025 [0.025–0.025] ms | 0.018 [0.018–0.018] ms | 0.720 | no válida | default | 0.013/0.018 | 0.025/0.015 | 0.200/0.200 | 0.000/0.000 | -11437/0.000 | 20.7121 |
| resize@gl2 | 0.199 [0.189–0.245] ms | 0.223 [0.199–0.252] ms | 1.12 | empata | default | 0.195/0.210 | 0.135/0.134 | 0.600/0.400 | 0.000/0.000 | -3971/-5478 | 0 |
| resize@wgpu | 0.015 [0.013–0.025] ms | 0.048 [0.028–0.068] ms | 3.20 | no válida | default | 0.015/0.048 | 0.005/0.005 | 0.100/0.200 | 0.000/0.000 | -12969/-17127 | 20.5606 |
| leaks@gl2 | 0.012 [0.010–0.013] ms | 0.154 [0.151–0.163] ms | 13 | gana | default | 0.004/0.130 | 0.004/0.004 | 0.500/0.900 | 0.000/0.000 | 0.000/0.000 | 0.0054 |
| leaks@wgpu | 0.009 [0.009–0.010] ms | 0.155 [0.152–0.155] ms | 17 | no válida | default | 0.009/0.155 | 0.007/0.007 | 0.200/0.300 | 0.000/0.000 | 0.000/0.000 | 17.1383 |
| pbr_accuracy@gl2 | 0.061 [0.061–0.062] ms | 0.057 [0.055–0.058] ms | 0.934 | pierde | default | 0.005/0.013 | 0.056/0.050 | 0.900/0.800 | 0.000/0.000 | 0.000/0.000 | 0.4727 |
| pbr_accuracy@wgpu | 0.056 [0.056–0.056] ms | 0.048 [0.047–0.057] ms | 0.857 | no válida | default | 0.012/0.048 | 0.056/0.037 | 0.200/0.300 | 0.000/0.000 | -16875/-29082 | 22.6651 |
| first_frame@gl2 | 555 [446–577] ms | 624 [472–680] ms | 1.12 | empata | — | —/— | —/— | —/— | —/— | —/— | — |
| first_frame@wgpu | 545 [501–552] ms | 574 [562–576] ms | 1.05 | gana | — | —/— | —/— | —/— | —/— | —/— | — |

## Crear/destruir motor completo (sin fugas)

| id | cherry ms/ciclo | three ms/ciclo | ratio | crecimiento heap c/t (B) |
|---|---:|---:|---:|---|
| leaks@gl2 | 12 | 9.48 | 0.799 | -442020/171208 |
| leaks@wgpu | 70 | 67 | 0.952 | 374710/-87608 |

## Referencia PBR neutral y reproducción

Fuente: `bench/browser/exact-scene-fixture.js (Q16.16 CPU reference)`, 16×16: mismatches=0, first=null.

- Un solo comando: `node js/web/test/scoreboard.mjs [--only id] [--json] [--loads=N] [--frames=N]`.
- Arneses reutilizados: `js/web/test/wgpu-harness.mjs`, `bench/browser/suite-common.js`, `bench/browser/exact-scene-fixture.js`, y las descripciones de escena de `bench-crowd.mjs`, `lights-bench.mjs`, `bench-post.mjs` y `bench-three.mjs` adaptadas en `js/web/test/scoreboard-harness.js`.
- Fixtures GLB deterministas en `$TMPDIR/scoreboard-fixtures`; PNGs de validación en `$TMPDIR/scoreboard-shots`.
