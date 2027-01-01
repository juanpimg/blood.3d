# Marcador reproducible: cherry3d vs three.js r188

Generado por `node js/web/test/scoreboard.mjs`. 2027-01-01T20:02:28.783Z.

Entorno: Google Chrome 159.0.8154.112, 12th Gen Intel(R) Core(TM) i7-12700H, three.js r188, 1920×1080, 5 cargas, 240 frames/muestra, ANGLE (NVIDIA Corporation, NVIDIA GeForce RTX 4060 Laptop GPU/PCIe/SSE2, OpenGL ES 3.2), timer WebGL2 sí, WebGPU nvidia/lovelace, timestamp-query sí, memoria precisa sí, GC explícito sí.

Veredicto: `ratio = three / cherry` sobre la métrica primaria (menor es mejor), > 1,05 gana cherry3d, < 0,95 pierde, **empata si los intervalos p25–p75 se solapan**. WebGL2 usa `wall` (1 sync GPU/batch); WebGPU usa `max(CPU, GPU timestamp-query)` sin espera de cola. Toda fila con escena no equivalente (MAE > 2, píxeles/colores/animación/draws/triángulos/getError) lleva veredicto **`no válida`**, nunca gana/pierde. Capturas PNG por motor y escena en `$TMPDIR/scoreboard-shots/`.

## Derrotas reales (escenas válidas)

Ninguna.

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
| post@gl2 | 57 | trabajo distinto: draws c=21 t=2, triángulos c=11223 t=11204; MAE=57.2495 > 2 (2031642 píxeles difieren >6; cherry más oscuro en 964563, más claro en 1067079; luminancia media c=109.32 t=111.62) |

## Todas las métricas

| id | cherry mediana [p25–p75] | three mediana [p25–p75] | ratio | veredicto | variante three | CPU c/t | GPU c/t | p95 c/t | caídas c/t | basura c/t (B) | MAE |
|---|---|---|---:|---|---|---|---|---|---|---|---|
| download_min | 35934 [35934–35934] bytes brotli | 112246 [112246–112246] bytes brotli | 3.12 | gana | — | —/— | —/— | —/— | —/— | —/— | — |
| download_gltf | 121802 [121802–121802] bytes brotli | 165233 [165233–165233] bytes brotli | 1.36 | gana | — | —/— | —/— | —/— | —/— | —/— | — |
| meshes_1@gl2 | 0.011 [0.011–0.012] ms | 0.022 [0.021–0.024] ms | 2.00 | gana | default | 0.003/0.005 | 0.005/0.005 | 0.300/0.400 | 0.000/0.000 | 0.000/0.000 | 0 |
| meshes_1@wgpu | 0.010 [0.010–0.014] ms | 0.018 [0.018–0.020] ms | 1.80 | gana | default | 0.010/0.018 | 0.009/0.009 | 0.200/0.200 | 0.000/0.000 | -9430/0.000 | 0 |
| meshes_400@gl2 | 0.020 [0.018–0.027] ms | 0.029 [0.027–0.030] ms | 1.45 | empata | instanced | 0.004/0.008 | 0.023/0.025 | 0.500/0.600 | 0.000/0.000 | 0.000/0.000 | 0 |
| meshes_400@wgpu | 0.016 [0.016–0.016] ms | 0.025 [0.025–0.029] ms | 1.56 | gana | instanced | 0.012/0.025 | 0.016/0.015 | 0.100/0.200 | 0.000/0.000 | -10532/0.000 | 0 |
| meshes_10000@gl2 | 0.272 [0.269–0.287] ms | 0.341 [0.334–0.356] ms | 1.25 | gana | instanced | 0.009/0.013 | 0.253/0.285 | 0.900/0.800 | 0.000/0.000 | 0.000/0.000 | 0.0003 |
| meshes_10000@wgpu | 0.150 [0.150–0.152] ms | 0.172 [0.172–0.173] ms | 1.15 | gana | instanced | 0.022/0.037 | 0.150/0.172 | 0.153/0.200 | 0.000/0.000 | 0.000/0.000 | 0.0003 |
| instanced@gl2 | 0.061 [0.060–0.065] ms | 0.081 [0.081–0.082] ms | 1.33 | gana | instanced | 0.005/0.008 | 0.055/0.065 | 0.500/0.600 | 0.000/0.000 | 0.000/0.000 | 0.0001 |
| instanced@wgpu | 0.065 [0.064–0.065] ms | 0.072 [0.072–0.072] ms | 1.11 | gana | instanced | 0.012/0.023 | 0.065/0.072 | 0.200/0.200 | 0.000/0.000 | 0.000/-17139 | 0.0001 |
| moving_10000@gl2 | 0.866 [0.844–0.900] ms | 1.37 [1.35–1.40] ms | 1.58 | gana | instanced | 0.703/0.912 | 0.747/0.750 | 2.20/2.60 | 0.000/0.000 | 0.000/0.000 | 0.0005 |
| moving_10000@wgpu | 0.778 [0.762–0.781] ms | 1.14 [1.13–1.14] ms | 1.47 | gana | instanced | 0.778/1.14 | 0.149/0.171 | 1.40/1.70 | 0.000/0.000 | 0.000/0.000 | 0.0005 |
| materials_many@gl2 | 0.043 [0.040–0.043] ms | 0.088 [0.087–0.088] ms | 2.05 | gana | default | 0.036/0.077 | 0.054/0.089 | 0.300/0.400 | 0.000/0.000 | 0.000/0.000 | 0 |
| materials_many@wgpu | 0.028 [0.027–0.030] ms | 0.109 [0.106–0.113] ms | 3.89 | gana | default | 0.028/0.109 | 0.011/0.013 | 0.200/0.300 | 0.000/0.000 | 0.000/-8349 | 0 |
| transparent@gl2 | 0.177 [0.174–0.184] ms | 0.445 [0.440–0.448] ms | 2.51 | gana | default | 0.107/0.446 | 0.163/0.448 | 1.00/1.30 | 0.000/0.000 | 0.000/-4741 | 0.0001 |
| transparent@wgpu | 0.084 [0.070–0.101] ms | 0.502 [0.489–0.502] ms | 5.98 | gana | default | 0.084/0.502 | 0.015/0.021 | 0.200/1.00 | 0.000/0.000 | -32628/-19207 | 0.0001 |
| skinning_1@gl2 | 0.033 [0.032–0.034] ms | 0.051 [0.043–0.056] ms | 1.54 | gana | default | 0.009/0.021 | 0.032/0.042 | 0.500/0.700 | 0.000/0.000 | 0.000/0.000 | 0.2183 |
| skinning_1@wgpu | 0.022 [0.022–0.022] ms | 0.049 [0.049–0.049] ms | 2.23 | gana | default | 0.018/0.042 | 0.022/0.049 | 0.200/0.300 | 0.000/0.000 | -17419/-18975 | 0.2185 |
| skinning_50@gl2 | 0.094 [0.087–0.103] ms | 0.541 [0.512–0.797] ms | 5.75 | gana | default | 0.025/0.284 | 0.176/0.408 | 0.500/2.10 | 0.000/0.000 | 0.000/0.000 | 0.5026 |
| skinning_50@wgpu | 0.050 [0.041–0.059] ms | 0.422 [0.412–0.478] ms | 8.44 | gana | default | 0.050/0.422 | 0.039/0.056 | 0.200/0.800 | 0.000/0.000 | 0.000/0.000 | 0.5029 |
| skinning_200@gl2 | 0.078 [0.078–0.081] ms | 1.23 [1.23–1.28] ms | 16 | gana | default | 0.016/1.05 | 0.051/1.25 | 0.600/3.80 | 0.000/0.000 | 0.000/0.000 | 0.3236 |
| skinning_200@wgpu | 0.049 [0.049–0.053] ms | 1.57 [1.51–1.58] ms | 32 | gana | default | 0.037/1.57 | 0.049/0.060 | 0.300/2.10 | 0.000/0.000 | 0.000/-438109 | 0.3241 |
| morph@gl2 | 0.035 [0.035–0.035] ms | 0.045 [0.045–0.060] ms | 1.29 | gana | default | 0.006/0.024 | 0.036/0.034 | 0.500/0.600 | 0.000/0.000 | 0.000/0.000 | 0.2232 |
| morph@wgpu | 0.027 [0.027–0.027] ms | 0.051 [0.051–0.065] ms | 1.89 | gana | default | 0.018/0.051 | 0.027/0.051 | 0.200/0.300 | 0.000/0.000 | -27275/-18239 | 0.2233 |
| shadows@gl2 | 0.118 [0.118–0.119] ms | 0.141 [0.139–0.142] ms | 1.20 | gana | default | 0.006/0.008 | 0.106/0.116 | 0.600/0.600 | 0.000/0.000 | 0.000/0.000 | 1.0908 |
| shadows@wgpu | 0.135 [0.135–0.135] ms | 0.171 [0.171–0.171] ms | 1.27 | gana | default | 0.025/0.044 | 0.135/0.171 | 0.200/0.300 | 0.000/0.000 | -19610/-22158 | 1.103 |
| lights_1@gl2 | 0.063 [0.063–0.064] ms | 0.110 [0.110–0.111] ms | 1.75 | gana | default | 0.009/0.005 | 0.053/0.092 | 0.700/0.600 | 0.000/0.000 | 0.000/0.000 | 0.0005 |
| lights_1@wgpu | 0.117 [0.117–0.117] ms | 0.130 [0.129–0.130] ms | 1.11 | gana | default | 0.024/0.033 | 0.117/0.130 | 0.200/0.200 | 0.000/0.000 | -24475/1301 | 0.0003 |
| lights_64@gl2 | 1.55 [1.55–1.67] ms | 2.04 [1.99–2.11] ms | 1.32 | gana | default | 0.019/0.019 | 1.66/— | 2.40/93 | 0.000/1.00 | -20781/-1771 | 0.011 |
| lights_64@wgpu | 1.71 [1.70–1.71] ms | 1.84 [1.82–1.95] ms | 1.08 | gana | default | 0.036/0.064 | 1.71/1.84 | 1.64/1.82 | 0.000/0.000 | -21391/-45627 | 0.0105 |
| lights_256@gl2 | 6.31 [6.31–6.34] ms | — [—–—] ms | — | no soportado | default | 0.059/— | 6.46/— | 8.80/— | 0.000/— | -216230/— | — |
| lights_256@wgpu | 6.71 [6.35–6.71] ms | 8.20 [8.19–8.20] ms | 1.22 | gana | default | 0.091/0.222 | 6.71/8.20 | 8.36/8.28 | 0.000/0.000 | -594826/-203916 | 0.0065 |
| post@gl2 | 1.75 [1.75–1.75] ms | 1.22 [1.22–1.22] ms | 0.698 | no válida | default | 0.015/0.123 | —/1.22 | 13/2.60 | 0.000/0.000 | -31245/-6002 | 57.2495 |
| post@wgpu | 0.116 [0.108–0.121] ms | — [—–—] ms | — | no soportado | default | 0.116/— | 0.000/— | 0.200/— | 0.000/— | -29603/— | — |
| lines@gl2 | 0.015 [0.014–0.015] ms | 0.024 [0.024–0.030] ms | 1.60 | gana | default | 0.004/0.003 | 0.009/0.009 | 0.300/0.400 | 0.000/0.000 | 0.000/0.000 | 0.4691 |
| lines@wgpu | 0.011 [0.011–0.012] ms | 0.025 [0.020–0.028] ms | 2.27 | gana | default | 0.010/0.025 | 0.011/0.012 | 0.100/0.200 | 0.000/0.000 | -9818/-14453 | 0.4692 |
| points@gl2 | 0.017 [0.015–0.019] ms | 0.020 [0.020–0.025] ms | 1.18 | gana | default | 0.004/0.004 | 0.008/0.006 | 0.300/0.400 | 0.000/0.000 | 0.000/0.000 | 1.1029 |
| points@wgpu | 0.013 [0.011–0.014] ms | 0.020 [0.019–0.025] ms | 1.54 | gana | default | 0.013/0.020 | 0.011/0.012 | 0.200/0.200 | 0.000/0.000 | -9706/0.000 | 1.1029 |
| sprites@gl2 | 0.163 [0.163–0.164] ms | 0.625 [0.590–0.636] ms | 3.83 | gana | default | 0.157/0.604 | 0.059/0.586 | 0.500/1.00 | 0.000/0.000 | 0.000/-4151 | 1.9902 |
| sprites@wgpu | 0.165 [0.164–0.167] ms | 0.564 [0.556–0.586] ms | 3.42 | gana | default | 0.165/0.564 | 0.013/0.016 | 0.400/1.20 | 0.000/0.000 | -22213/-8585 | 1.9902 |
| text@gl2 | 0.018 [0.017–0.022] ms | — [—–—] ms | — | no soportado | default | 0.010/— | 0.456/— | 0.700/— | 0.000/— | 0.000/— | — |
| text@wgpu | 0.014 [0.014–0.021] ms | — [—–—] ms | — | no soportado | default | 0.014/— | 0.010/— | 0.200/— | 0.000/— | -28896/— | — |
| picking@gl2 | 0.019 [0.018–0.019] ms | 0.135 [0.135–0.138] ms | 7.11 | gana | default | 0.003/0.104 | 0.012/0.012 | 0.500/0.700 | 0.000/0.000 | 0.000/0.000 | 0 |
| picking@wgpu | 0.017 [0.017–0.017] ms | 0.132 [0.129–0.135] ms | 7.76 | gana | default | 0.011/0.132 | 0.017/0.017 | 0.100/0.300 | 0.000/0.000 | -9193/0.000 | 0 |
| dyn_geometry@gl2 | 0.018 [0.014–0.019] ms | 0.029 [0.028–0.029] ms | 1.61 | gana | default | 0.008/0.010 | 0.029/0.026 | 0.300/0.400 | 0.000/0.000 | 0.000/0.000 | 0 |
| dyn_geometry@wgpu | 0.018 [0.018–0.019] ms | 0.025 [0.022–0.028] ms | 1.39 | gana | default | 0.018/0.025 | 0.009/0.009 | 0.300/0.200 | 0.000/0.000 | -13261/0.000 | 0 |
| textures_large@gl2 | 0.021 [0.020–0.021] ms | 0.042 [0.038–0.042] ms | 2.00 | gana | default | 0.004/0.010 | 0.012/0.033 | 0.400/0.500 | 0.000/0.000 | 0.000/-16417 | 0.2136 |
| textures_large@wgpu | 0.025 [0.025–0.025] ms | 0.049 [0.049–0.050] ms | 1.96 | gana | default | 0.014/0.034 | 0.025/0.049 | 0.200/0.200 | 0.000/0.000 | -16570/-6075 | 0.2139 |
| resize@gl2 | 0.205 [0.205–0.242] ms | 0.250 [0.171–0.261] ms | 1.22 | empata | default | 0.195/0.193 | 0.131/0.149 | 0.500/0.400 | 0.000/0.000 | -4041/-5625 | 0 |
| resize@wgpu | 0.016 [0.016–0.017] ms | 0.022 [0.021–0.030] ms | 1.38 | gana | default | 0.016/0.022 | 0.005/0.005 | 0.100/0.200 | 0.000/0.000 | -14257/-16872 | 0 |
| leaks@gl2 | 0.010 [0.009–0.011] ms | 0.169 [0.164–0.177] ms | 17 | gana | default | 0.004/0.139 | 0.004/0.004 | 0.300/0.700 | 0.000/0.000 | 0.000/0.000 | 0.0054 |
| leaks@wgpu | 0.012 [0.010–0.018] ms | 0.168 [0.166–0.173] ms | 14 | gana | default | 0.012/0.168 | 0.007/0.007 | 0.200/0.300 | 0.000/0.000 | 0.000/0.000 | 0.0054 |
| pbr_accuracy@gl2 | 0.046 [0.045–0.046] ms | 0.063 [0.058–0.064] ms | 1.37 | gana | default | 0.005/0.014 | 0.036/0.055 | 0.700/0.600 | 0.000/0.000 | 0.000/0.000 | 0.4333 |
| pbr_accuracy@wgpu | 0.056 [0.056–0.056] ms | 0.073 [0.073–0.073] ms | 1.30 | gana | default | 0.014/0.048 | 0.056/0.073 | 0.100/0.200 | 0.000/0.000 | -17219/3926 | 0.4321 |
| first_frame@gl2 | 328 [321–465] ms | 434 [331–534] ms | 1.32 | empata | — | —/— | —/— | —/— | —/— | —/— | — |
| first_frame@wgpu | 467 [452–480] ms | 455 [451–483] ms | 0.973 | empata | — | —/— | —/— | —/— | —/— | —/— | — |

## Crear/destruir motor completo (sin fugas)

| id | cherry ms/ciclo | three ms/ciclo | ratio | crecimiento heap c/t (B) |
|---|---:|---:|---:|---|
| leaks@gl2 | 12 | 9.20 | 0.781 | -222062/417035 |
| leaks@wgpu | 73 | 68 | 0.939 | -85820/190818 |

## Referencia PBR neutral y reproducción

Fuente: `bench/browser/exact-scene-fixture.js (Q16.16 CPU reference)`, 16×16: mismatches=0, first=null.

- Un solo comando: `node js/web/test/scoreboard.mjs [--only id] [--json] [--loads=N] [--frames=N]`.
- Arneses reutilizados: `js/web/test/wgpu-harness.mjs`, `bench/browser/suite-common.js`, `bench/browser/exact-scene-fixture.js`, y las descripciones de escena de `bench-crowd.mjs`, `lights-bench.mjs`, `bench-post.mjs` y `bench-three.mjs` adaptadas en `js/web/test/scoreboard-harness.js`.
- Fixtures GLB deterministas en `$TMPDIR/scoreboard-fixtures`; PNGs de validación en `$TMPDIR/scoreboard-shots`.
