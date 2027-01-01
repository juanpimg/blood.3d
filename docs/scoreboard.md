# Marcador reproducible: cherry3d vs three.js r188

Generado por `node js/web/test/scoreboard.mjs`. 2027-01-01T15:27:14.295Z.

Entorno: Google Chrome 159.0.8154.112, 12th Gen Intel(R) Core(TM) i7-12700H, three.js r188, 1920×1080, 5 cargas, 240 frames/muestra, ANGLE (NVIDIA Corporation, NVIDIA GeForce RTX 4060 Laptop GPU/PCIe/SSE2, OpenGL ES 3.2), timer WebGL2 sí, WebGPU nvidia/lovelace, timestamp-query sí, memoria precisa sí, GC explícito sí.

Veredicto: `ratio = three / cherry` sobre la métrica primaria (menor es mejor), > 1,05 gana cherry3d, < 0,95 pierde, **empata si los intervalos p25–p75 se solapan**. WebGL2 usa `wall` (1 sync GPU/batch); WebGPU usa `max(CPU, GPU timestamp-query)` sin espera de cola. Toda fila con escena no equivalente (MAE > 2, píxeles/colores/animación/draws/triángulos/getError) lleva veredicto **`no válida`**, nunca gana/pierde. Capturas PNG por motor y escena en `$TMPDIR/scoreboard-shots/`.

## Derrotas reales (escenas válidas)

| id | cherry / three (ms) | ratio | causa probable | dónde arreglarlo |
|---|---|---:|---|---|
| textures_large@wgpu | 0.025 / 0.018 | 0.720 | muestreo de textura grande en el fragment shader PBR | `pkg/cherry3d/host.web/gl/pbr.blood` |
| lights_1@wgpu | 0.128 / 0.100 | 0.781 | modelo de atenuación/fórmula de luz frente a PointLight de r188 | `pkg/cherry3d/host.web/gl/instanced.blood` |
| meshes_10000@wgpu | 0.216 / 0.172 | 0.796 | coste por draw call / plan de lote en el mesh store | `examples/web-runtime/store_frame.blood` |
| instanced@wgpu | 0.090 / 0.072 | 0.800 | medición directa | `ver harness` |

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
| skinning_50@gl2 | 3.33 | trabajo distinto: draws c=2 t=59, triángulos c=1200 t=708; MAE=3.3281 > 2 (166079 píxeles difieren >6; cherry más oscuro en 120127, más claro en 45952; luminancia media c=23.16 t=23.17) |
| skinning_50@wgpu | 3.33 | trabajo distinto: draws c=2 t=50, triángulos c=1200 t=600; sin cambio entre frames c=1.328 t=0; MAE=3.3282 > 2 (166079 píxeles difieren >6; cherry más oscuro en 120127, más claro en 45952; luminancia media c=23.16 t=23.17) |
| skinning_200@gl2 | 3.71 | trabajo distinto: draws c=2 t=209, triángulos c=4800 t=2508; MAE=3.7077 > 2 (194120 píxeles difieren >6; cherry más oscuro en 47155, más claro en 146965; luminancia media c=22.99 t=20.63) |
| skinning_200@wgpu | 3.71 | trabajo distinto: draws c=2 t=200, triángulos c=4800 t=2400; MAE=3.7077 > 2 (194120 píxeles difieren >6; cherry más oscuro en 47155, más claro en 146965; luminancia media c=22.99 t=20.63) |
| shadows@gl2 | 28 | trabajo distinto: draws c=1 t=2, triángulos c=5602 t=11204; MAE=28.3101 > 2 (1095055 píxeles difieren >6; cherry más oscuro en 468679, más claro en 626376; luminancia media c=71.65 t=68.12) |
| shadows@wgpu | 28 | trabajo distinto: draws c=1 t=2, triángulos c=5602 t=11204; MAE=28.3101 > 2 (1094980 píxeles difieren >6; cherry más oscuro en 468634, más claro en 626346; luminancia media c=71.65 t=68.12) |
| lights_64@gl2 | 28 | MAE=27.918 > 2 (939107 píxeles difieren >6; cherry más oscuro en 0, más claro en 939107; luminancia media c=57.36 t=29.44) |
| lights_64@wgpu | 28 | MAE=27.9133 > 2 (939086 píxeles difieren >6; cherry más oscuro en 0, más claro en 939086; luminancia media c=57.35 t=29.44) |
| lights_256@wgpu | 17 | MAE=16.7552 > 2 (699377 píxeles difieren >6; cherry más oscuro en 0, más claro en 699377; luminancia media c=93.39 t=76.64) |
| post@gl2 | 59 | trabajo distinto: draws c=22 t=2, triángulos c=16825 t=11204; MAE=59.2678 > 2 (2071981 píxeles difieren >6; cherry más oscuro en 578972, más claro en 1493009; luminancia media c=94.67 t=77.26) |
| lines@gl2 | 0.469 | pocos colores c=74 t=2 |
| lines@wgpu | 10 | trabajo distinto: draws c=1 t=1, triángulos c=800 t=0; pocos colores c=74 t=2; MAE=10.27 > 2 (94243 píxeles difieren >6; cherry más oscuro en 0, más claro en 94243; luminancia media c=29.19 t=18.92) |
| points@gl2 | 1.10 | pocos colores c=52 t=2 |
| points@wgpu | 7.21 | trabajo distinto: draws c=1 t=1, triángulos c=2000 t=0; pocos colores c=52 t=2; MAE=7.215 > 2 (106995 píxeles difieren >6; cherry más oscuro en 0, más claro en 106995; luminancia media c=24.27 t=17.06) |
| sprites@gl2 | 140 | trabajo distinto: draws c=1 t=600, triángulos c=1200 t=1200; píxeles no fondo c=256779 t=0 (mín 300); pocos colores c=52 t=1; MAE=140.1421 > 2 (2073600 píxeles difieren >6; cherry más oscuro en 2073600, más claro en 0; luminancia media c=29.86 t=170) |
| sprites@wgpu | 140 | trabajo distinto: draws c=1 t=600, triángulos c=1200 t=1200; píxeles no fondo c=256779 t=0 (mín 300) (three.js WebGPURenderer no presenta píxeles en canvas headless Vulkan; paridad no verificable); pocos colores c=52 t=1; MAE=140.1421 > 2 (2073600 píxeles difieren >6; cherry más oscuro en 2073600, más claro en 0; luminancia media c=29.86 t=170) |
| resize@wgpu | 0.000 | error: OperationError: A valid external Instance reference no longer exists. / console: cherry3d webgpu: [Invalid TextureView] is invalid due to a previous error. - While validating depthStencilAttachment. - While encoding [CommandEncoder (unlabe |
| pbr_accuracy@wgpu | 4.71 | trabajo distinto: draws c=2 t=2, triángulos c=30904 t=15453; MAE=4.708 > 2 (135465 píxeles difieren >6; cherry más oscuro en 1360, más claro en 134105; luminancia media c=22.71 t=18.02) |

## Todas las métricas

| id | cherry mediana [p25–p75] | three mediana [p25–p75] | ratio | veredicto | variante three | CPU c/t | GPU c/t | p95 c/t | caídas c/t | basura c/t (B) | MAE |
|---|---|---|---:|---|---|---|---|---|---|---|---|
| download_min | 36048 [36048–36048] bytes brotli | 112246 [112246–112246] bytes brotli | 3.11 | gana | — | —/— | —/— | —/— | —/— | —/— | — |
| download_gltf | 124182 [124182–124182] bytes brotli | 165233 [165233–165233] bytes brotli | 1.33 | gana | — | —/— | —/— | —/— | —/— | —/— | — |
| meshes_1@gl2 | 0.011 [0.011–0.011] ms | 0.022 [0.021–0.022] ms | 2.00 | gana | default | 0.003/0.008 | 0.005/0.005 | 0.600/0.500 | 0.000/0.000 | 0.000/0.000 | 0 |
| meshes_1@wgpu | 0.009 [0.009–0.010] ms | 0.019 [0.018–0.022] ms | 2.11 | gana | default | 0.009/0.019 | 0.009/0.009 | 0.100/0.200 | 0.000/0.000 | 0.000/0.000 | 0 |
| meshes_400@gl2 | 0.017 [0.017–0.018] ms | 0.028 [0.025–0.028] ms | 1.65 | gana | instanced | 0.003/0.007 | 0.027/0.029 | 0.700/0.600 | 0.000/0.000 | 0.000/0.000 | 0.0001 |
| meshes_400@wgpu | 0.016 [0.016–0.016] ms | 0.027 [0.024–0.029] ms | 1.69 | gana | instanced | 0.009/0.027 | 0.016/0.015 | 0.100/0.200 | 0.000/0.000 | 0.000/0.000 | 0.0001 |
| meshes_10000@gl2 | 0.297 [0.241–0.322] ms | 0.309 [0.253–0.322] ms | 1.04 | empata | instanced | 0.006/0.013 | 0.271/0.234 | 0.900/1.10 | 0.000/0.000 | 0.000/0.000 | 0.0006 |
| meshes_10000@wgpu | 0.216 [0.216–0.216] ms | 0.172 [0.172–0.172] ms | 0.796 | pierde | instanced | 0.019/0.037 | 0.216/0.172 | 0.217/0.200 | 0.000/0.000 | 0.000/0.000 | 0.0006 |
| instanced@gl2 | 0.085 [0.085–0.087] ms | 0.084 [0.081–0.084] ms | 0.988 | empata | instanced | 0.004/0.007 | 0.079/0.065 | 1.00/0.700 | 0.000/0.000 | 0.000/0.000 | 0.0001 |
| instanced@wgpu | 0.090 [0.089–0.090] ms | 0.072 [0.072–0.072] ms | 0.800 | pierde | instanced | 0.010/0.028 | 0.090/0.072 | 0.200/0.200 | 0.000/0.000 | -32858/-17220 | 0.0001 |
| moving_10000@gl2 | 1.14 [1.13–1.17] ms | 1.31 [1.26–1.34] ms | 1.15 | gana | instanced | 1.02/0.869 | 0.991/0.790 | 2.60/2.40 | 0.000/0.000 | 0.000/0.000 | 0.0007 |
| moving_10000@wgpu | 1.11 [1.10–1.11] ms | 1.08 [1.07–1.09] ms | 0.975 | empata | instanced | 1.11/1.08 | 0.216/0.171 | 1.80/1.50 | 0.000/0.000 | 0.000/0.000 | 0.0007 |
| materials_many@gl2 | 0.034 [0.034–0.036] ms | 0.080 [0.080–0.086] ms | 2.35 | gana | default | 0.030/0.072 | 0.050/0.078 | 0.600/0.400 | 0.000/0.000 | 0.000/0.000 | 0 |
| materials_many@wgpu | 0.026 [0.025–0.029] ms | 0.115 [0.105–0.116] ms | 4.42 | gana | default | 0.026/0.115 | 0.011/0.013 | 0.200/0.500 | 0.000/0.000 | -14744/-48721 | 0 |
| transparent@gl2 | 0.210 [0.208–0.210] ms | 0.502 [0.472–0.513] ms | 2.39 | gana | default | 0.119/0.463 | 0.197/0.506 | 1.10/1.70 | 0.000/0.000 | -47432/-10798 | 0.0001 |
| transparent@wgpu | 0.072 [0.061–0.073] ms | 0.415 [0.407–0.422] ms | 5.76 | gana | default | 0.072/0.415 | 0.016/0.021 | 0.200/0.800 | 0.000/0.000 | -69090/71947 | 0.0001 |
| skinning_1@gl2 | 0.033 [0.033–0.035] ms | 0.043 [0.040–0.044] ms | 1.30 | gana | default | 0.007/0.018 | 0.031/0.036 | 0.600/0.500 | 0.000/0.000 | 0.000/0.000 | 1.9865 |
| skinning_1@wgpu | 0.022 [0.022–0.022] ms | 0.027 [0.025–0.028] ms | 1.23 | gana | default | 0.015/0.027 | 0.022/0.014 | 0.200/0.300 | 0.000/0.000 | -18553/-22516 | 1.9865 |
| skinning_50@gl2 | 0.072 [0.069–0.072] ms | 0.434 [0.400–0.441] ms | 6.03 | no válida | default | 0.009/0.228 | 0.043/0.384 | 0.600/1.40 | 0.000/0.000 | 0.000/0.000 | 3.3281 |
| skinning_50@wgpu | 0.039 [0.039–0.039] ms | 0.253 [0.228–0.256] ms | 6.49 | no válida | default | 0.019/0.253 | 0.039/0.021 | 0.100/0.500 | 0.000/0.000 | 0.000/0.000 | 3.3282 |
| skinning_200@gl2 | 0.069 [0.069–0.087] ms | 1.13 [1.12–1.18] ms | 16 | no válida | default | 0.009/0.791 | 0.046/1.04 | 0.600/3.50 | 0.000/0.000 | 0.000/0.000 | 3.7077 |
| skinning_200@wgpu | 0.049 [0.044–0.049] ms | 0.759 [0.753–0.759] ms | 15 | no válida | default | 0.019/0.759 | 0.049/0.025 | 0.100/1.20 | 0.000/0.000 | 0.000/0.000 | 3.7077 |
| morph@gl2 | 0.037 [0.035–0.037] ms | 0.045 [0.042–0.046] ms | 1.22 | gana | default | 0.005/0.011 | 0.032/0.031 | 0.700/0.700 | 0.000/0.000 | 0.000/0.000 | 1.9872 |
| morph@wgpu | 0.027 [0.027–0.027] ms | 0.029 [0.026–0.033] ms | 1.07 | empata | default | 0.013/0.029 | 0.027/0.016 | 0.200/0.200 | 0.000/0.000 | -16254/-32894 | 1.9872 |
| shadows@gl2 | 0.117 [0.115–0.119] ms | 0.113 [0.111–0.115] ms | 0.966 | no válida | default | 0.004/0.010 | 0.106/0.103 | 0.800/1.00 | 0.000/0.000 | 0.000/0.000 | 28.3101 |
| shadows@wgpu | 0.140 [0.139–0.140] ms | 0.110 [0.108–0.110] ms | 0.786 | no válida | default | 0.024/0.022 | 0.140/0.110 | 0.200/0.300 | 0.000/0.000 | -20523/-25516 | 28.3101 |
| lights_1@gl2 | 0.065 [0.065–0.066] ms | 0.101 [0.100–0.102] ms | 1.55 | gana | default | 0.008/0.005 | 0.054/0.082 | 0.700/0.600 | 0.000/0.000 | 0.000/0.000 | 0.9889 |
| lights_1@wgpu | 0.128 [0.128–0.128] ms | 0.100 [0.100–0.100] ms | 0.781 | pierde | default | 0.022/0.018 | 0.128/0.100 | 0.200/0.200 | 0.000/0.000 | -24217/-17769 | 0.9886 |
| lights_64@gl2 | 1.44 [1.39–1.44] ms | 1.98 [1.96–2.01] ms | 1.37 | no válida | default | 0.016/0.015 | 1.39/— | 2.10/62 | 0.000/1.00 | -21471/-24024 | 27.918 |
| lights_64@wgpu | 1.98 [1.97–2.00] ms | 1.80 [1.77–1.81] ms | 0.912 | no válida | default | 0.034/0.040 | 1.98/1.80 | 1.96/1.74 | 0.000/0.000 | -62624/-33087 | 27.9133 |
| lights_256@gl2 | 5.81 [5.77–5.81] ms | — [—–—] ms | — | no soportado | default | 0.053/— | 6.04/— | 6.70/— | 0.000/— | -210971/— | — |
| lights_256@wgpu | 7.79 [7.65–7.84] ms | 8.15 [8.14–8.20] ms | 1.05 | no válida | default | 0.072/0.144 | 7.79/8.15 | 7.80/8.23 | 0.000/0.000 | -527174/-103429 | 16.7552 |
| post@gl2 | 1.75 [1.74–1.75] ms | 1.22 [1.21–1.22] ms | 0.696 | no válida | default | 0.016/0.105 | 1.74/1.21 | 2.90/2.50 | 0.000/0.000 | -36253/-61630 | 59.2678 |
| post@wgpu | 0.080 [0.078–0.081] ms | — [—–—] ms | — | no soportado | default | 0.080/— | 0.000/— | 0.300/— | 0.000/— | -39801/— | — |
| lines@gl2 | 0.016 [0.015–0.016] ms | 0.025 [0.025–0.028] ms | 1.56 | no válida | default | 0.003/0.004 | 0.008/0.009 | 0.700/0.700 | 0.000/0.000 | 0.000/0.000 | 0.4691 |
| lines@wgpu | 0.012 [0.011–0.012] ms | 0.023 [0.017–0.023] ms | 1.92 | no válida | default | 0.010/0.023 | 0.011/0.009 | 0.200/0.200 | 0.000/0.000 | 0.000/0.000 | 10.27 |
| points@gl2 | 0.015 [0.014–0.015] ms | 0.019 [0.019–0.021] ms | 1.27 | no válida | default | 0.004/0.004 | 0.008/0.006 | 0.400/0.700 | 0.000/0.000 | 0.000/0.000 | 1.1029 |
| points@wgpu | 0.011 [0.011–0.012] ms | 0.015 [0.015–0.015] ms | 1.36 | no válida | default | 0.011/0.015 | 0.011/0.008 | 0.100/0.200 | 0.000/0.000 | 0.000/0.000 | 7.215 |
| sprites@gl2 | 0.138 [0.136–0.141] ms | 10 [10–10] ms | 76 | no válida | default | 0.138/0.515 | 0.052/— | 0.700/1989 | 0.000/1.00 | 0.000/-8007 | 140.1421 |
| sprites@wgpu | 0.143 [0.140–0.150] ms | 11 [11–11] ms | 74 | no válida | default | 0.143/0.490 | 0.012/11 | 0.300/11 | 0.000/0.000 | -5520/-9336 | 140.1421 |
| text@gl2 | 0.017 [0.015–0.025] ms | — [—–—] ms | — | no soportado | default | 0.009/— | 0.465/— | 0.900/— | 0.000/— | 0.000/— | — |
| text@wgpu | 0.013 [0.013–0.016] ms | — [—–—] ms | — | no soportado | default | 0.013/— | 0.010/— | 0.100/— | 0.000/— | -15041/— | — |
| picking@gl2 | 0.019 [0.018–0.019] ms | 0.131 [0.128–0.136] ms | 6.89 | gana | default | 0.003/0.095 | 0.012/0.012 | 0.700/0.700 | 0.000/0.000 | 0.000/0.000 | 0 |
| picking@wgpu | 0.017 [0.017–0.017] ms | 0.120 [0.120–0.122] ms | 7.06 | gana | default | 0.009/0.120 | 0.017/0.017 | 0.100/0.300 | 0.000/0.000 | 0.000/0.000 | 0 |
| dyn_geometry@gl2 | 0.014 [0.014–0.015] ms | 0.027 [0.025–0.028] ms | 1.93 | gana | default | 0.006/0.010 | 0.028/0.026 | 0.500/0.700 | 0.000/0.000 | 0.000/0.000 | 0 |
| dyn_geometry@wgpu | 0.019 [0.019–0.020] ms | 0.021 [0.020–0.021] ms | 1.10 | empata | default | 0.019/0.021 | 0.009/0.009 | 0.200/0.200 | 0.000/0.000 | -13005/0.000 | 0 |
| textures_large@gl2 | 0.035 [0.035–0.037] ms | 0.037 [0.034–0.048] ms | 1.06 | empata | default | 0.005/0.010 | 0.031/0.030 | 0.700/0.600 | 0.000/0.000 | 0.000/0.000 | 1.2216 |
| textures_large@wgpu | 0.025 [0.025–0.025] ms | 0.018 [0.017–0.018] ms | 0.720 | pierde | default | 0.012/0.018 | 0.025/0.015 | 0.200/0.200 | 0.000/0.000 | -12024/0.000 | 1.2217 |
| resize@gl2 | 0.214 [0.202–0.258] ms | 0.243 [0.196–0.253] ms | 1.14 | empata | default | 0.225/0.217 | 0.140/0.150 | 0.500/0.400 | 0.000/0.000 | -3970/-5387 | 0 |
| resize@wgpu | 0.017 [0.014–0.020] ms | 0.030 [0.027–0.032] ms | 1.76 | no válida | default | 0.017/0.030 | 0.005/0.005 | 0.100/0.200 | 0.000/0.000 | -10754/-23642 | 0 |
| leaks@gl2 | 0.011 [0.011–0.020] ms | 0.163 [0.161–0.166] ms | 15 | gana | default | 0.003/0.133 | 0.009/0.004 | 0.600/0.800 | 0.000/0.000 | 0.000/0.000 | 0.0054 |
| leaks@wgpu | 0.010 [0.010–0.011] ms | 0.155 [0.154–0.162] ms | 16 | gana | default | 0.010/0.155 | 0.007/0.007 | 0.100/0.300 | 0.000/0.000 | -5666/0.000 | 0.0054 |
| pbr_accuracy@gl2 | 0.061 [0.061–0.082] ms | 0.060 [0.057–0.061] ms | 0.984 | empata | default | 0.006/0.014 | 0.057/0.051 | 0.800/0.900 | 0.000/0.000 | 0.000/0.000 | 0.4333 |
| pbr_accuracy@wgpu | 0.056 [0.056–0.056] ms | 0.046 [0.046–0.047] ms | 0.821 | no válida | default | 0.012/0.046 | 0.056/0.037 | 0.200/0.300 | 0.000/0.000 | -16517/-29398 | 4.708 |
| first_frame@gl2 | 411 [404–551] ms | 522 [419–602] ms | 1.27 | empata | — | —/— | —/— | —/— | —/— | —/— | — |
| first_frame@wgpu | 518 [511–520] ms | 519 [516–532] ms | 1.00 | empata | — | —/— | —/— | —/— | —/— | —/— | — |

## Crear/destruir motor completo (sin fugas)

| id | cherry ms/ciclo | three ms/ciclo | ratio | crecimiento heap c/t (B) |
|---|---:|---:|---:|---|
| leaks@gl2 | 12 | 8.82 | 0.762 | -415977/174939 |
| leaks@wgpu | 73 | 67 | 0.921 | 545986/-113522 |

## Referencia PBR neutral y reproducción

Fuente: `bench/browser/exact-scene-fixture.js (Q16.16 CPU reference)`, 16×16: mismatches=0, first=null.

- Un solo comando: `node js/web/test/scoreboard.mjs [--only id] [--json] [--loads=N] [--frames=N]`.
- Arneses reutilizados: `js/web/test/wgpu-harness.mjs`, `bench/browser/suite-common.js`, `bench/browser/exact-scene-fixture.js`, y las descripciones de escena de `bench-crowd.mjs`, `lights-bench.mjs`, `bench-post.mjs` y `bench-three.mjs` adaptadas en `js/web/test/scoreboard-harness.js`.
- Fixtures GLB deterministas en `$TMPDIR/scoreboard-fixtures`; PNGs de validación en `$TMPDIR/scoreboard-shots`.
