# Marcador reproducible: cherry3d vs three.js r188

Generado por `node js/web/test/scoreboard.mjs`. 2027-01-01T15:54:36.432Z.

Entorno: Google Chrome 159.0.8154.112, 12th Gen Intel(R) Core(TM) i7-12700H, three.js r188, 1920×1080, 5 cargas, 240 frames/muestra, ANGLE (NVIDIA Corporation, NVIDIA GeForce RTX 4060 Laptop GPU/PCIe/SSE2, OpenGL ES 3.2), timer WebGL2 sí, WebGPU nvidia/lovelace, timestamp-query sí, memoria precisa sí, GC explícito sí.

Veredicto: `ratio = three / cherry` sobre la métrica primaria (menor es mejor), > 1,05 gana cherry3d, < 0,95 pierde, **empata si los intervalos p25–p75 se solapan**. WebGL2 usa `wall` (1 sync GPU/batch); WebGPU usa `max(CPU, GPU timestamp-query)` sin espera de cola. Toda fila con escena no equivalente (MAE > 2, píxeles/colores/animación/draws/triángulos/getError) lleva veredicto **`no válida`**, nunca gana/pierde. Capturas PNG por motor y escena en `$TMPDIR/scoreboard-shots/`.

## Derrotas reales (escenas válidas)

| id | cherry / three (ms) | ratio | causa probable | dónde arreglarlo |
|---|---|---:|---|---|
| textures_large@wgpu | 0.025 / 0.017 | 0.680 | muestreo de textura grande en el fragment shader PBR | `pkg/cherry3d/host.web/gl/pbr.blood` |
| meshes_10000@wgpu | 0.216 / 0.172 | 0.796 | coste por draw call / plan de lote en el mesh store | `examples/web-runtime/store_frame.blood` |
| instanced@wgpu | 0.090 / 0.072 | 0.800 | medición directa | `ver harness` |
| moving_10000@wgpu | 1.15 / 1.06 | 0.918 | actualización de 10 000 matrices por frame en Blood | `examples/web-runtime/crowd.blood, store.blood` |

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
| skinning_50@wgpu | 3.45 | trabajo distinto: draws c=2 t=50, triángulos c=1200 t=600; MAE=3.4473 > 2 (167166 píxeles difieren >6; cherry más oscuro en 120182, más claro en 46984; luminancia media c=23.16 t=23.15) |
| skinning_200@gl2 | 3.71 | trabajo distinto: draws c=2 t=209, triángulos c=4800 t=2508; MAE=3.7077 > 2 (194120 píxeles difieren >6; cherry más oscuro en 47155, más claro en 146965; luminancia media c=22.99 t=20.63) |
| skinning_200@wgpu | 3.71 | trabajo distinto: draws c=2 t=200, triángulos c=4800 t=2400; MAE=3.7077 > 2 (194120 píxeles difieren >6; cherry más oscuro en 47155, más claro en 146965; luminancia media c=22.99 t=20.63) |
| shadows@gl2 | 28 | trabajo distinto: draws c=1 t=2, triángulos c=5602 t=11204; MAE=28.3101 > 2 (1095055 píxeles difieren >6; cherry más oscuro en 468679, más claro en 626376; luminancia media c=71.65 t=68.12) |
| shadows@wgpu | 28 | trabajo distinto: draws c=1 t=2, triángulos c=5602 t=11204; MAE=28.3101 > 2 (1094980 píxeles difieren >6; cherry más oscuro en 468634, más claro en 626346; luminancia media c=71.65 t=68.12) |
| post@gl2 | 59 | trabajo distinto: draws c=22 t=2, triángulos c=16825 t=11204; MAE=59.2678 > 2 (2071981 píxeles difieren >6; cherry más oscuro en 578972, más claro en 1493009; luminancia media c=94.67 t=77.26) |
| lines@gl2 | 0.469 | pocos colores c=74 t=2 |
| lines@wgpu | 10 | trabajo distinto: draws c=1 t=1, triángulos c=800 t=0; pocos colores c=74 t=2; MAE=10.27 > 2 (94243 píxeles difieren >6; cherry más oscuro en 0, más claro en 94243; luminancia media c=29.19 t=18.92) |
| points@gl2 | 1.10 | pocos colores c=52 t=2 |
| points@wgpu | 7.21 | trabajo distinto: draws c=1 t=1, triángulos c=2000 t=0; pocos colores c=52 t=2; MAE=7.215 > 2 (106995 píxeles difieren >6; cherry más oscuro en 0, más claro en 106995; luminancia media c=24.27 t=17.06) |
| sprites@gl2 | 140 | trabajo distinto: draws c=1 t=600, triángulos c=1200 t=1200; píxeles no fondo c=256779 t=0 (mín 300); pocos colores c=52 t=1; MAE=140.1421 > 2 (2073600 píxeles difieren >6; cherry más oscuro en 2073600, más claro en 0; luminancia media c=29.86 t=170) |
| sprites@wgpu | 140 | trabajo distinto: draws c=1 t=600, triángulos c=1200 t=1200; píxeles no fondo c=256779 t=0 (mín 300) (three.js WebGPURenderer no presenta píxeles en canvas headless Vulkan; paridad no verificable); pocos colores c=52 t=1; MAE=140.1421 > 2 (2073600 píxeles difieren >6; cherry más oscuro en 2073600, más claro en 0; luminancia media c=29.86 t=170) |
| resize@wgpu | 0.000 | error: OperationError: A valid external Instance reference no longer exists. |
| pbr_accuracy@wgpu | 4.71 | trabajo distinto: draws c=2 t=2, triángulos c=30904 t=15453; MAE=4.708 > 2 (135465 píxeles difieren >6; cherry más oscuro en 1360, más claro en 134105; luminancia media c=22.71 t=18.02) |

## Todas las métricas

| id | cherry mediana [p25–p75] | three mediana [p25–p75] | ratio | veredicto | variante three | CPU c/t | GPU c/t | p95 c/t | caídas c/t | basura c/t (B) | MAE |
|---|---|---|---:|---|---|---|---|---|---|---|---|
| download_min | 36048 [36048–36048] bytes brotli | 112246 [112246–112246] bytes brotli | 3.11 | gana | — | —/— | —/— | —/— | —/— | —/— | — |
| download_gltf | 124182 [124182–124182] bytes brotli | 165233 [165233–165233] bytes brotli | 1.33 | gana | — | —/— | —/— | —/— | —/— | —/— | — |
| meshes_1@gl2 | 0.010 [0.010–0.010] ms | 0.020 [0.020–0.021] ms | 2.00 | gana | default | 0.003/0.005 | 0.005/0.005 | 0.600/0.500 | 0.000/0.000 | 0.000/0.000 | 0 |
| meshes_1@wgpu | 0.010 [0.009–0.010] ms | 0.020 [0.018–0.020] ms | 2.00 | gana | default | 0.010/0.020 | 0.009/0.009 | 0.100/0.200 | 0.000/0.000 | 0.000/0.000 | 0 |
| meshes_400@gl2 | 0.017 [0.016–0.017] ms | 0.029 [0.027–0.031] ms | 1.71 | gana | instanced | 0.004/0.007 | 0.029/0.030 | 0.500/0.500 | 0.000/0.000 | 0.000/0.000 | 0.0001 |
| meshes_400@wgpu | 0.016 [0.016–0.016] ms | 0.026 [0.025–0.029] ms | 1.63 | gana | instanced | 0.009/0.026 | 0.016/0.015 | 0.100/0.200 | 0.000/0.000 | 0.000/0.000 | 0.0001 |
| meshes_10000@gl2 | 0.244 [0.237–0.334] ms | 0.281 [0.269–0.291] ms | 1.15 | empata | instanced | 0.006/0.019 | 0.215/0.232 | 1.00/0.900 | 0.000/0.000 | 0.000/0.000 | 0.0006 |
| meshes_10000@wgpu | 0.216 [0.216–0.216] ms | 0.172 [0.172–0.173] ms | 0.796 | pierde | instanced | 0.016/0.031 | 0.216/0.172 | 0.217/0.200 | 0.000/0.000 | 0.000/0.000 | 0.0006 |
| instanced@gl2 | 0.085 [0.085–0.086] ms | 0.086 [0.085–0.086] ms | 1.01 | empata | instanced | 0.004/0.007 | 0.078/0.066 | 0.700/0.700 | 0.000/0.000 | 0.000/0.000 | 0.0001 |
| instanced@wgpu | 0.090 [0.090–0.090] ms | 0.072 [0.072–0.072] ms | 0.800 | pierde | instanced | 0.010/0.026 | 0.090/0.072 | 0.100/0.200 | 0.000/0.000 | -32858/-22217 | 0.0001 |
| moving_10000@gl2 | 1.33 [1.21–1.36] ms | 1.38 [1.38–1.42] ms | 1.03 | empata | instanced | 1.03/0.925 | 1.22/0.799 | 3.20/3.10 | 0.000/0.000 | 0.000/0.000 | 0.0007 |
| moving_10000@wgpu | 1.15 [1.14–1.18] ms | 1.06 [1.05–1.07] ms | 0.918 | pierde | instanced | 1.15/1.06 | 0.215/0.171 | 1.90/1.50 | 0.000/0.000 | 0.000/0.000 | 0.0007 |
| materials_many@gl2 | 0.034 [0.034–0.035] ms | 0.083 [0.082–0.086] ms | 2.44 | gana | default | 0.030/0.069 | 0.049/0.079 | 0.600/0.600 | 0.000/0.000 | 0.000/0.000 | 0 |
| materials_many@wgpu | 0.023 [0.023–0.023] ms | 0.100 [0.099–0.104] ms | 4.35 | gana | default | 0.023/0.100 | 0.011/0.013 | 0.200/0.400 | 0.000/0.000 | 0.000/-48097 | 0 |
| transparent@gl2 | 0.195 [0.192–0.203] ms | 0.441 [0.439–0.454] ms | 2.26 | gana | default | 0.109/0.430 | 0.182/0.445 | 1.20/1.20 | 0.000/0.000 | 0.000/-10737 | 0.0001 |
| transparent@wgpu | 0.070 [0.069–0.072] ms | 0.410 [0.405–0.418] ms | 5.86 | gana | default | 0.070/0.410 | 0.016/0.021 | 0.200/0.900 | 0.000/0.000 | -70254/71503 | 0.0001 |
| skinning_1@gl2 | 0.033 [0.033–0.034] ms | 0.052 [0.049–0.057] ms | 1.58 | gana | default | 0.007/0.019 | 0.031/0.034 | 0.700/0.900 | 0.000/0.000 | 0.000/0.000 | 1.9865 |
| skinning_1@wgpu | 0.022 [0.022–0.022] ms | 0.028 [0.028–0.028] ms | 1.27 | gana | default | 0.014/0.028 | 0.022/0.014 | 0.200/0.200 | 0.000/0.000 | -18714/-23254 | 1.9865 |
| skinning_50@gl2 | 0.072 [0.069–0.075] ms | 0.409 [0.384–0.416] ms | 5.68 | no válida | default | 0.009/0.231 | 0.043/0.367 | 0.800/1.30 | 0.000/0.000 | 0.000/0.000 | 3.3281 |
| skinning_50@wgpu | 0.039 [0.039–0.039] ms | 0.259 [0.241–0.281] ms | 6.64 | no válida | default | 0.016/0.259 | 0.039/0.021 | 0.100/0.500 | 0.000/0.000 | 0.000/0.000 | 3.4473 |
| skinning_200@gl2 | 0.075 [0.075–0.084] ms | 1.12 [1.11–1.15] ms | 15 | no válida | default | 0.009/0.775 | 0.046/1.05 | 0.600/3.30 | 0.000/0.000 | 0.000/0.000 | 3.7077 |
| skinning_200@wgpu | 0.049 [0.044–0.049] ms | 0.775 [0.759–0.816] ms | 16 | no válida | default | 0.019/0.775 | 0.049/0.025 | 0.100/1.10 | 0.000/0.000 | 0.000/0.000 | 3.7077 |
| morph@gl2 | 0.035 [0.035–0.039] ms | 0.058 [0.048–0.063] ms | 1.66 | gana | default | 0.005/0.011 | 0.035/0.032 | 0.800/0.700 | 0.000/0.000 | 0.000/0.000 | 1.9872 |
| morph@wgpu | 0.027 [0.027–0.027] ms | 0.035 [0.026–0.035] ms | 1.30 | empata | default | 0.013/0.035 | 0.027/0.016 | 0.200/0.200 | 0.000/0.000 | -16479/-32816 | 1.9872 |
| shadows@gl2 | 0.116 [0.115–0.120] ms | 0.113 [0.112–0.115] ms | 0.974 | no válida | default | 0.005/0.010 | 0.106/0.102 | 0.800/1.00 | 0.000/0.000 | 0.000/0.000 | 28.3101 |
| shadows@wgpu | 0.137 [0.137–0.138] ms | 0.110 [0.108–0.110] ms | 0.803 | no válida | default | 0.027/0.021 | 0.137/0.110 | 0.200/0.300 | 0.000/0.000 | -20613/-26901 | 28.3101 |
| lights_1@gl2 | 0.068 [0.063–0.072] ms | 0.110 [0.110–0.111] ms | 1.62 | gana | default | 0.008/0.004 | 0.054/0.091 | 0.900/0.800 | 0.000/0.000 | 0.000/0.000 | 0.0005 |
| lights_1@wgpu | 0.118 [0.118–0.118] ms | 0.130 [0.129–0.130] ms | 1.10 | gana | default | 0.023/0.032 | 0.118/0.130 | 0.129/0.200 | 0.000/0.000 | -16043/-28388 | 0.0004 |
| lights_64@gl2 | 1.45 [1.39–1.45] ms | 1.95 [1.95–1.95] ms | 1.35 | gana | default | 0.016/0.016 | 1.48/— | 2.10/59 | 0.000/1.00 | -21476/-23465 | 0.0085 |
| lights_64@wgpu | 1.57 [1.56–1.57] ms | 1.80 [1.78–1.82] ms | 1.15 | gana | default | 0.037/0.055 | 1.57/1.80 | 1.56/1.77 | 0.000/0.000 | -64213/-42920 | 0.0091 |
| lights_256@gl2 | 5.81 [5.67–5.82] ms | — [—–—] ms | — | no soportado | default | 0.050/— | 5.97/— | 8.60/— | 0.000/— | -208381/— | — |
| lights_256@wgpu | 6.11 [6.11–6.15] ms | 8.18 [8.18–8.22] ms | 1.34 | gana | default | 0.063/0.150 | 6.11/8.18 | 6.16/8.27 | 0.000/0.000 | -534324/-114374 | 0.0105 |
| post@gl2 | 1.75 [1.74–1.75] ms | 1.22 [1.22–1.22] ms | 0.699 | no válida | default | 0.016/0.106 | —/1.21 | 6.80/2.40 | 0.000/0.000 | -36245/-61652 | 59.2678 |
| post@wgpu | 0.083 [0.081–0.083] ms | — [—–—] ms | — | no soportado | default | 0.083/— | 0.000/— | 0.300/— | 0.000/— | -39839/— | — |
| lines@gl2 | 0.016 [0.015–0.016] ms | 0.025 [0.025–0.031] ms | 1.56 | no válida | default | 0.004/0.004 | 0.008/0.009 | 0.400/0.500 | 0.000/0.000 | 0.000/0.000 | 0.4691 |
| lines@wgpu | 0.011 [0.011–0.012] ms | 0.018 [0.014–0.018] ms | 1.64 | no válida | default | 0.011/0.018 | 0.011/0.009 | 0.100/0.200 | 0.000/0.000 | 0.000/0.000 | 10.27 |
| points@gl2 | 0.015 [0.014–0.017] ms | 0.019 [0.019–0.020] ms | 1.27 | no válida | default | 0.003/0.004 | 0.008/0.006 | 0.600/0.700 | 0.000/0.000 | 0.000/0.000 | 1.1029 |
| points@wgpu | 0.011 [0.011–0.012] ms | 0.016 [0.015–0.016] ms | 1.46 | no válida | default | 0.011/0.016 | 0.011/0.008 | 0.100/0.200 | 0.000/0.000 | 0.000/0.000 | 7.215 |
| sprites@gl2 | 0.154 [0.140–0.159] ms | 10 [10–10] ms | 68 | no válida | default | 0.144/0.510 | 0.054/— | 0.800/1979 | 0.000/1.00 | 0.000/-18870 | 140.1421 |
| sprites@wgpu | 0.150 [0.146–0.155] ms | 11 [11–11] ms | 70 | no válida | default | 0.150/0.524 | 0.012/11 | 0.300/11 | 0.000/0.000 | -5513/-8767 | 140.1421 |
| text@gl2 | 0.016 [0.016–0.018] ms | — [—–—] ms | — | no soportado | default | 0.007/— | 0.458/— | 0.900/— | 0.000/— | 0.000/— | — |
| text@wgpu | 0.014 [0.014–0.015] ms | — [—–—] ms | — | no soportado | default | 0.014/— | 0.010/— | 0.200/— | 0.000/— | -15184/— | — |
| picking@gl2 | 0.019 [0.019–0.020] ms | 0.134 [0.130–0.135] ms | 7.05 | gana | default | 0.003/0.096 | 0.012/0.012 | 0.500/0.700 | 0.000/0.000 | 0.000/0.000 | 0 |
| picking@wgpu | 0.017 [0.017–0.017] ms | 0.126 [0.125–0.127] ms | 7.41 | gana | default | 0.012/0.126 | 0.017/0.017 | 0.200/0.400 | 0.000/0.000 | -9796/0.000 | 0 |
| dyn_geometry@gl2 | 0.014 [0.014–0.015] ms | 0.026 [0.026–0.028] ms | 1.86 | gana | default | 0.006/0.009 | 0.029/0.025 | 0.500/0.600 | 0.000/0.000 | 0.000/0.000 | 0 |
| dyn_geometry@wgpu | 0.017 [0.017–0.018] ms | 0.020 [0.020–0.024] ms | 1.18 | gana | default | 0.017/0.020 | 0.009/0.009 | 0.300/0.300 | 0.000/0.000 | -10142/-21459 | 0 |
| textures_large@gl2 | 0.036 [0.034–0.045] ms | 0.035 [0.035–0.048] ms | 0.972 | empata | default | 0.005/0.009 | 0.031/0.030 | 0.600/0.700 | 0.000/0.000 | 0.000/0.000 | 1.2216 |
| textures_large@wgpu | 0.025 [0.025–0.025] ms | 0.017 [0.017–0.018] ms | 0.680 | pierde | default | 0.013/0.017 | 0.025/0.015 | 0.200/0.200 | 0.000/0.000 | -12912/-19308 | 1.2217 |
| resize@gl2 | 0.199 [0.189–0.245] ms | 0.239 [0.203–0.241] ms | 1.20 | empata | default | 0.193/0.228 | 0.137/0.154 | 0.500/0.400 | 0.000/0.000 | -3971/-5437 | 0 |
| resize@wgpu | 0.018 [0.015–0.020] ms | 0.025 [0.025–0.026] ms | 1.39 | no válida | default | 0.018/0.025 | 0.005/0.005 | 0.150/0.250 | 0.000/0.000 | -11864/-23491 | 0 |
| leaks@gl2 | 0.014 [0.011–0.021] ms | 0.170 [0.168–0.172] ms | 12 | gana | default | 0.003/0.133 | 0.004/0.004 | 0.600/0.900 | 0.000/0.000 | 0.000/0.000 | 0.0054 |
| leaks@wgpu | 0.011 [0.009–0.013] ms | 0.165 [0.164–0.169] ms | 15 | gana | default | 0.011/0.165 | 0.007/0.007 | 0.100/0.400 | 0.000/0.000 | -4559/0.000 | 0.0054 |
| pbr_accuracy@gl2 | 0.061 [0.061–0.062] ms | 0.058 [0.058–0.062] ms | 0.951 | empata | default | 0.006/0.014 | 0.057/0.050 | 0.800/0.800 | 0.000/0.000 | 0.000/0.000 | 0.4333 |
| pbr_accuracy@wgpu | 0.056 [0.056–0.056] ms | 0.074 [0.074–0.074] ms | 1.32 | no válida | default | 0.014/0.049 | 0.056/0.074 | 0.200/0.300 | 0.000/0.000 | -17246/-29450 | 4.708 |
| first_frame@gl2 | 417 [406–562] ms | 537 [448–628] ms | 1.29 | empata | — | —/— | —/— | —/— | —/— | —/— | — |
| first_frame@wgpu | 544 [519–545] ms | 551 [526–568] ms | 1.01 | empata | — | —/— | —/— | —/— | —/— | —/— | — |

## Crear/destruir motor completo (sin fugas)

| id | cherry ms/ciclo | three ms/ciclo | ratio | crecimiento heap c/t (B) |
|---|---:|---:|---:|---|
| leaks@gl2 | 12 | 9.02 | 0.780 | -252030/163671 |
| leaks@wgpu | 74 | 70 | 0.939 | 546013/-115418 |

## Referencia PBR neutral y reproducción

Fuente: `bench/browser/exact-scene-fixture.js (Q16.16 CPU reference)`, 16×16: mismatches=0, first=null.

- Un solo comando: `node js/web/test/scoreboard.mjs [--only id] [--json] [--loads=N] [--frames=N]`.
- Arneses reutilizados: `js/web/test/wgpu-harness.mjs`, `bench/browser/suite-common.js`, `bench/browser/exact-scene-fixture.js`, y las descripciones de escena de `bench-crowd.mjs`, `lights-bench.mjs`, `bench-post.mjs` y `bench-three.mjs` adaptadas en `js/web/test/scoreboard-harness.js`.
- Fixtures GLB deterministas en `$TMPDIR/scoreboard-fixtures`; PNGs de validación en `$TMPDIR/scoreboard-shots`.
