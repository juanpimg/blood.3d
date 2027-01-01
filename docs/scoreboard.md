# Marcador reproducible: cherry3d vs three.js r188

Generado por `node js/web/test/scoreboard.mjs`. 2027-01-01T16:34:08.236Z.

Entorno: Google Chrome 159.0.8154.112, 12th Gen Intel(R) Core(TM) i7-12700H, three.js r188, 1920×1080, 5 cargas, 240 frames/muestra, ANGLE (NVIDIA Corporation, NVIDIA GeForce RTX 4060 Laptop GPU/PCIe/SSE2, OpenGL ES 3.2), timer WebGL2 sí, WebGPU nvidia/lovelace, timestamp-query sí, memoria precisa sí, GC explícito sí.

Veredicto: `ratio = three / cherry` sobre la métrica primaria (menor es mejor), > 1,05 gana cherry3d, < 0,95 pierde, **empata si los intervalos p25–p75 se solapan**. WebGL2 usa `wall` (1 sync GPU/batch); WebGPU usa `max(CPU, GPU timestamp-query)` sin espera de cola. Toda fila con escena no equivalente (MAE > 2, píxeles/colores/animación/draws/triángulos/getError) lleva veredicto **`no válida`**, nunca gana/pierde. Capturas PNG por motor y escena en `$TMPDIR/scoreboard-shots/`.

## Derrotas reales (escenas válidas)

| id | cherry / three (ms) | ratio | causa probable | dónde arreglarlo |
|---|---|---:|---|---|
| textures_large@wgpu | 0.025 / 0.019 | 0.760 | muestreo de textura grande en el fragment shader PBR | `pkg/cherry3d/host.web/gl/pbr.blood` |
| instanced@wgpu | 0.090 / 0.072 | 0.800 | medición directa | `ver harness` |
| meshes_10000@wgpu | 0.216 / 0.173 | 0.801 | coste por draw call / plan de lote en el mesh store | `examples/web-runtime/store_frame.blood` |
| pbr_accuracy@gl2 | 0.062 / 0.056 | 0.903 | diferencias de BRDF / IBL / tono frente a r188 | `pkg/cherry3d/host.web/gl/pbr.blood` |

## No soportado por motor

| id | motor | motivo |
|---|---|---|
| lights_256@gl2 | three.js r188 | three: forward WebGL2 no compila 256 PointLights (límite de uniforms): FRAGMENT shader uniforms count exceeds MAX_FRAGMENT_UNIFORM_VECTORS(1024)  |
| post@wgpu | three.js r188 | three: EffectComposer (WebGL2) no compostea sobre WebGPURenderer en r188 |
| text@gl2 | three.js r188 | three: sin primitiva de texto SDF en r188 core (requiere TextGeometry + fuente JSON externa) |
| text@wgpu | three.js r188 | three: sin primitiva de texto SDF en r188 core (requiere TextGeometry + fuente JSON externa) |

## Filas no válidas y motivo píxel a píxel

| id | MAE | motivo |
|---|---:|---|
| skinning_1@wgpu | 2.51 | trabajo distinto: draws c=2 t=1, triángulos c=24 t=12; MAE=2.506 > 2 (113334 píxeles difieren >6; cherry más oscuro en 81135, más claro en 32199; luminancia media c=21.07 t=20.79) |
| skinning_50@gl2 | 3.33 | trabajo distinto: draws c=2 t=59, triángulos c=1200 t=708; MAE=3.3281 > 2 (166079 píxeles difieren >6; cherry más oscuro en 120127, más claro en 45952; luminancia media c=23.16 t=23.17) |
| skinning_50@wgpu | 4.10 | trabajo distinto: draws c=2 t=50, triángulos c=1200 t=600; MAE=4.1014 > 2 (173180 píxeles difieren >6; cherry más oscuro en 122303, más claro en 50877; luminancia media c=23.16 t=23.14) |
| skinning_200@gl2 | 3.71 | trabajo distinto: draws c=2 t=209, triángulos c=4800 t=2508; MAE=3.7077 > 2 (194120 píxeles difieren >6; cherry más oscuro en 47155, más claro en 146965; luminancia media c=22.99 t=20.63) |
| skinning_200@wgpu | 4.00 | trabajo distinto: draws c=2 t=200, triángulos c=4800 t=2400; MAE=4.0003 > 2 (195758 píxeles difieren >6; cherry más oscuro en 51171, más claro en 144587; luminancia media c=22.99 t=20.62) |
| shadows@gl2 | 28 | trabajo distinto: draws c=1 t=2, triángulos c=5602 t=11204; MAE=28.3101 > 2 (1095055 píxeles difieren >6; cherry más oscuro en 468679, más claro en 626376; luminancia media c=71.65 t=68.12) |
| shadows@wgpu | 28 | MAE=28.3101 > 2 (1094980 píxeles difieren >6; cherry más oscuro en 468634, más claro en 626346; luminancia media c=71.65 t=68.12) |
| post@gl2 | 59 | trabajo distinto: draws c=22 t=2, triángulos c=16825 t=11204; MAE=59.2679 > 2 (2071981 píxeles difieren >6; cherry más oscuro en 578972, más claro en 1493009; luminancia media c=94.67 t=77.26) |
| resize@wgpu | 0.000 | error: OperationError: A valid external Instance reference no longer exists. / console: cherry3d webgpu: [Invalid TextureView] is invalid due to a previous error. - While validating depthStencilAttachment. - While encoding [CommandEncoder (unlabe |
| pbr_accuracy@wgpu | 4.71 | trabajo distinto: draws c=2 t=2, triángulos c=30904 t=15453; MAE=4.708 > 2 (135465 píxeles difieren >6; cherry más oscuro en 1360, más claro en 134105; luminancia media c=22.71 t=18.02) |

## Todas las métricas

| id | cherry mediana [p25–p75] | three mediana [p25–p75] | ratio | veredicto | variante three | CPU c/t | GPU c/t | p95 c/t | caídas c/t | basura c/t (B) | MAE |
|---|---|---|---:|---|---|---|---|---|---|---|---|
| download_min | 36048 [36048–36048] bytes brotli | 112246 [112246–112246] bytes brotli | 3.11 | gana | — | —/— | —/— | —/— | —/— | —/— | — |
| download_gltf | 124182 [124182–124182] bytes brotli | 165233 [165233–165233] bytes brotli | 1.33 | gana | — | —/— | —/— | —/— | —/— | —/— | — |
| meshes_1@gl2 | 0.010 [0.010–0.011] ms | 0.022 [0.021–0.024] ms | 2.20 | gana | default | 0.003/0.004 | 0.005/0.005 | 0.400/0.500 | 0.000/0.000 | 0.000/0.000 | 0 |
| meshes_1@wgpu | 0.010 [0.009–0.010] ms | 0.017 [0.016–0.017] ms | 1.70 | gana | default | 0.010/0.017 | 0.009/0.009 | 0.100/0.100 | 0.000/0.000 | 0.000/0.000 | 0 |
| meshes_400@gl2 | 0.017 [0.016–0.018] ms | 0.030 [0.027–0.031] ms | 1.76 | gana | instanced | 0.003/0.006 | 0.029/0.030 | 0.700/0.600 | 0.000/0.000 | 0.000/0.000 | 0.0001 |
| meshes_400@wgpu | 0.016 [0.016–0.016] ms | 0.023 [0.022–0.024] ms | 1.44 | gana | instanced | 0.009/0.023 | 0.016/0.015 | 0.100/0.200 | 0.000/0.000 | 0.000/0.000 | 0.0001 |
| meshes_10000@gl2 | 0.316 [0.237–0.341] ms | 0.303 [0.256–0.319] ms | 0.959 | empata | instanced | 0.009/0.013 | 0.291/0.235 | 1.00/0.800 | 0.000/0.000 | 0.000/0.000 | 0.0006 |
| meshes_10000@wgpu | 0.216 [0.216–0.216] ms | 0.173 [0.173–0.173] ms | 0.801 | pierde | instanced | 0.013/0.050 | 0.216/0.173 | 0.217/0.200 | 0.000/0.000 | 0.000/0.000 | 0.0006 |
| instanced@gl2 | 0.087 [0.086–0.089] ms | 0.083 [0.081–0.085] ms | 0.954 | empata | instanced | 0.004/0.007 | 0.078/0.065 | 0.900/0.900 | 0.000/0.000 | 0.000/0.000 | 0.0001 |
| instanced@wgpu | 0.090 [0.090–0.090] ms | 0.072 [0.072–0.072] ms | 0.800 | pierde | instanced | 0.010/0.025 | 0.090/0.072 | 0.100/0.300 | 0.000/0.000 | -32102/-22283 | 0.0001 |
| moving_10000@gl2 | 1.14 [1.14–1.25] ms | 1.18 [1.15–1.20] ms | 1.03 | empata | instanced | 0.928/0.856 | 1.00/0.699 | 2.60/2.40 | 0.000/0.000 | 0.000/0.000 | 0.0007 |
| moving_10000@wgpu | 1.10 [1.08–1.14] ms | 1.05 [1.01–1.06] ms | 0.957 | empata | instanced | 1.10/1.05 | 0.215/0.171 | 1.80/1.40 | 0.000/0.000 | 0.000/0.000 | 0.0007 |
| materials_many@gl2 | 0.035 [0.034–0.035] ms | 0.079 [0.077–0.082] ms | 2.26 | gana | default | 0.029/0.066 | 0.047/0.080 | 0.600/0.500 | 0.000/0.000 | 0.000/0.000 | 0 |
| materials_many@wgpu | 0.024 [0.024–0.030] ms | 0.098 [0.098–0.099] ms | 4.08 | gana | default | 0.024/0.098 | 0.011/0.013 | 0.100/0.300 | 0.000/0.000 | 0.000/-47941 | 0 |
| transparent@gl2 | 0.191 [0.184–0.193] ms | 0.441 [0.435–0.443] ms | 2.31 | gana | default | 0.114/0.410 | 0.176/0.431 | 1.20/1.40 | 0.000/0.000 | 0.000/-10896 | 0.0001 |
| transparent@wgpu | 0.072 [0.061–0.073] ms | 0.403 [0.398–0.406] ms | 5.60 | gana | default | 0.072/0.403 | 0.016/0.021 | 0.200/0.800 | 0.000/0.000 | -70090/71798 | 0.0001 |
| skinning_1@gl2 | 0.033 [0.033–0.034] ms | 0.044 [0.040–0.050] ms | 1.33 | gana | default | 0.006/0.016 | 0.031/0.033 | 0.700/0.700 | 0.000/0.000 | 0.000/0.000 | 1.9865 |
| skinning_1@wgpu | 0.022 [0.022–0.022] ms | 0.025 [0.025–0.026] ms | 1.14 | no válida | default | 0.014/0.025 | 0.022/0.014 | 0.100/0.200 | 0.000/0.000 | -18795/-23164 | 2.506 |
| skinning_50@gl2 | 0.069 [0.066–0.075] ms | 0.391 [0.388–0.400] ms | 5.67 | no válida | default | 0.013/0.228 | 0.043/0.372 | 0.600/1.30 | 0.000/0.000 | 0.000/0.000 | 3.3281 |
| skinning_50@wgpu | 0.039 [0.039–0.039] ms | 0.250 [0.250–0.250] ms | 6.41 | no válida | default | 0.019/0.250 | 0.039/0.021 | 0.100/0.700 | 0.000/0.000 | 0.000/0.000 | 4.1014 |
| skinning_200@gl2 | 0.078 [0.075–0.081] ms | 1.18 [1.13–1.19] ms | 15 | no válida | default | 0.009/0.791 | 0.047/1.07 | 0.800/2.90 | 0.000/0.000 | 0.000/0.000 | 3.7077 |
| skinning_200@wgpu | 0.049 [0.044–0.049] ms | 0.813 [0.781–0.834] ms | 17 | no válida | default | 0.016/0.813 | 0.049/0.025 | 0.100/1.10 | 0.000/0.000 | 0.000/0.000 | 4.0003 |
| morph@gl2 | 0.037 [0.035–0.041] ms | 0.042 [0.041–0.049] ms | 1.14 | empata | default | 0.005/0.015 | 0.034/0.032 | 0.700/0.800 | 0.000/0.000 | 0.000/0.000 | 1.9872 |
| morph@wgpu | 0.027 [0.027–0.027] ms | 0.027 [0.025–0.030] ms | 1.00 | empata | default | 0.012/0.027 | 0.027/0.016 | 0.100/0.300 | 0.000/0.000 | -16466/-34123 | 1.9872 |
| shadows@gl2 | 0.117 [0.117–0.119] ms | 0.112 [0.112–0.114] ms | 0.957 | no válida | default | 0.004/0.010 | 0.106/0.103 | 0.800/0.900 | 0.000/0.000 | 0.000/0.000 | 28.3101 |
| shadows@wgpu | 0.137 [0.137–0.137] ms | 0.108 [0.108–0.108] ms | 0.788 | no válida | default | 0.024/0.022 | 0.137/0.108 | 0.138/0.300 | 0.000/0.000 | -20681/-24379 | 28.3101 |
| lights_1@gl2 | 0.064 [0.064–0.066] ms | 0.110 [0.109–0.110] ms | 1.72 | gana | default | 0.009/0.004 | 0.054/0.091 | 0.800/0.700 | 0.000/0.000 | 0.000/0.000 | 0.0005 |
| lights_1@wgpu | 0.118 [0.118–0.118] ms | 0.130 [0.130–0.130] ms | 1.10 | gana | default | 0.025/0.033 | 0.118/0.130 | 0.200/0.300 | 0.000/0.000 | -20906/-27287 | 0.0004 |
| lights_64@gl2 | 1.43 [1.42–1.43] ms | 1.97 [1.95–2.00] ms | 1.38 | gana | default | 0.016/0.016 | 1.42/— | 2.30/66 | 0.000/1.00 | -21470/-23677 | 0.0085 |
| lights_64@wgpu | 1.59 [1.56–1.60] ms | 1.81 [1.81–1.82] ms | 1.14 | gana | default | 0.033/0.053 | 1.59/1.81 | 1.56/1.85 | 0.000/0.000 | -63778/-47774 | 0.0091 |
| lights_256@gl2 | 5.72 [5.71–5.90] ms | — [—–—] ms | — | no soportado | default | 0.053/— | 5.89/— | 8.40/— | 0.000/— | -208377/— | — |
| lights_256@wgpu | 6.23 [6.00–6.34] ms | 8.22 [8.19–8.23] ms | 1.32 | gana | default | 0.063/0.131 | 6.23/8.22 | 6.36/8.30 | 0.000/0.000 | -542202/-115799 | 0.0105 |
| post@gl2 | 1.75 [1.74–1.75] ms | 1.22 [1.22–1.22] ms | 0.697 | no válida | default | 0.015/0.114 | —/1.21 | 3.70/2.40 | 0.000/0.000 | -36340/-61649 | 59.2679 |
| post@wgpu | 0.079 [0.078–0.079] ms | — [—–—] ms | — | no soportado | default | 0.079/— | 0.000/— | 0.200/— | 0.000/— | -39857/— | — |
| lines@gl2 | 0.015 [0.015–0.015] ms | 0.024 [0.024–0.025] ms | 1.60 | gana | default | 0.003/0.004 | 0.008/0.009 | 0.500/0.500 | 0.000/0.000 | 0.000/0.000 | 0.4691 |
| lines@wgpu | 0.011 [0.011–0.011] ms | 0.017 [0.016–0.018] ms | 1.54 | gana | default | 0.010/0.017 | 0.011/0.012 | 0.100/0.200 | 0.000/0.000 | 0.000/0.000 | 0.4692 |
| points@gl2 | 0.015 [0.015–0.015] ms | 0.020 [0.019–0.020] ms | 1.33 | gana | default | 0.003/0.004 | 0.008/0.006 | 0.600/0.600 | 0.000/0.000 | 0.000/0.000 | 1.1029 |
| points@wgpu | 0.011 [0.011–0.011] ms | 0.017 [0.016–0.018] ms | 1.54 | gana | default | 0.011/0.017 | 0.011/0.012 | 0.100/0.200 | 0.000/0.000 | 0.000/0.000 | 1.1029 |
| sprites@gl2 | 0.142 [0.138–0.148] ms | 0.530 [0.515–0.559] ms | 3.73 | gana | default | 0.136/0.522 | 0.052/0.522 | 0.700/1.50 | 0.000/0.000 | 0.000/-2806 | 1.9902 |
| sprites@wgpu | 0.143 [0.142–0.145] ms | 0.490 [0.483–0.499] ms | 3.43 | gana | default | 0.143/0.490 | 0.013/0.016 | 0.400/0.900 | 0.000/0.000 | -55522/-8728 | 1.9902 |
| text@gl2 | 0.015 [0.014–0.017] ms | — [—–—] ms | — | no soportado | default | 0.007/— | 0.467/— | 1.10/— | 0.000/— | 0.000/— | — |
| text@wgpu | 0.013 [0.013–0.013] ms | — [—–—] ms | — | no soportado | default | 0.013/— | 0.010/— | 0.200/— | 0.000/— | 0.000/— | — |
| picking@gl2 | 0.019 [0.018–0.019] ms | 0.130 [0.122–0.130] ms | 6.84 | gana | default | 0.003/0.092 | 0.012/0.012 | 0.600/0.700 | 0.000/0.000 | 0.000/0.000 | 0 |
| picking@wgpu | 0.017 [0.017–0.017] ms | 0.119 [0.117–0.122] ms | 7.00 | gana | default | 0.009/0.119 | 0.017/0.017 | 0.100/0.300 | 0.000/0.000 | 0.000/0.000 | 0 |
| dyn_geometry@gl2 | 0.015 [0.015–0.019] ms | 0.026 [0.025–0.027] ms | 1.73 | gana | default | 0.006/0.009 | 0.028/0.025 | 0.700/0.500 | 0.000/0.000 | 0.000/0.000 | 0 |
| dyn_geometry@wgpu | 0.018 [0.018–0.018] ms | 0.022 [0.020–0.025] ms | 1.22 | gana | default | 0.018/0.022 | 0.009/0.009 | 0.200/0.200 | 0.000/0.000 | -13386/0.000 | 0 |
| textures_large@gl2 | 0.035 [0.034–0.035] ms | 0.041 [0.039–0.043] ms | 1.17 | gana | default | 0.005/0.010 | 0.031/0.031 | 0.600/0.800 | 0.000/0.000 | 0.000/0.000 | 1.2216 |
| textures_large@wgpu | 0.025 [0.025–0.025] ms | 0.019 [0.018–0.019] ms | 0.760 | pierde | default | 0.013/0.019 | 0.025/0.015 | 0.200/0.200 | 0.000/0.000 | -12946/-18625 | 1.2217 |
| resize@gl2 | 0.203 [0.183–0.249] ms | 0.247 [0.183–0.276] ms | 1.22 | empata | default | 0.202/0.222 | 0.151/0.157 | 0.300/0.400 | 0.000/0.000 | -4026/-5644 | 0 |
| resize@wgpu | 0.016 [0.016–0.016] ms | 0.028 [0.025–0.030] ms | 1.75 | no válida | default | 0.016/0.028 | 0.005/0.006 | 0.100/0.300 | 0.000/0.000 | -13757/-18430 | 0 |
| leaks@gl2 | 0.011 [0.010–0.011] ms | 0.160 [0.160–0.162] ms | 15 | gana | default | 0.003/0.130 | 0.004/0.004 | 0.500/0.700 | 0.000/0.000 | 0.000/0.000 | 0.0054 |
| leaks@wgpu | 0.009 [0.009–0.009] ms | 0.156 [0.155–0.157] ms | 17 | gana | default | 0.009/0.156 | 0.007/0.007 | 0.200/0.400 | 0.000/0.000 | 0.000/-36710 | 0.0054 |
| pbr_accuracy@gl2 | 0.062 [0.060–0.063] ms | 0.056 [0.055–0.058] ms | 0.903 | pierde | default | 0.005/0.014 | 0.056/0.050 | 0.700/0.900 | 0.000/0.000 | 0.000/0.000 | 0.4333 |
| pbr_accuracy@wgpu | 0.056 [0.056–0.056] ms | 0.074 [0.074–0.074] ms | 1.32 | no válida | default | 0.013/0.051 | 0.056/0.074 | 0.200/0.300 | 0.000/0.000 | -16651/-29503 | 4.708 |
| first_frame@gl2 | 402 [400–544] ms | 513 [431–573] ms | 1.28 | empata | — | —/— | —/— | —/— | —/— | —/— | — |
| first_frame@wgpu | 508 [490–517] ms | 521 [510–538] ms | 1.03 | empata | — | —/— | —/— | —/— | —/— | —/— | — |

## Crear/destruir motor completo (sin fugas)

| id | cherry ms/ciclo | three ms/ciclo | ratio | crecimiento heap c/t (B) |
|---|---:|---:|---:|---|
| leaks@gl2 | 12 | 8.54 | 0.716 | -415969/155995 |
| leaks@wgpu | 73 | 70 | 0.958 | 547683/-110551 |

## Referencia PBR neutral y reproducción

Fuente: `bench/browser/exact-scene-fixture.js (Q16.16 CPU reference)`, 16×16: mismatches=0, first=null.

- Un solo comando: `node js/web/test/scoreboard.mjs [--only id] [--json] [--loads=N] [--frames=N]`.
- Arneses reutilizados: `js/web/test/wgpu-harness.mjs`, `bench/browser/suite-common.js`, `bench/browser/exact-scene-fixture.js`, y las descripciones de escena de `bench-crowd.mjs`, `lights-bench.mjs`, `bench-post.mjs` y `bench-three.mjs` adaptadas en `js/web/test/scoreboard-harness.js`.
- Fixtures GLB deterministas en `$TMPDIR/scoreboard-fixtures`; PNGs de validación en `$TMPDIR/scoreboard-shots`.
