# Marcador reproducible: cherry3d vs three.js r188

Generado por `node js/web/test/scoreboard.mjs`. 2027-01-01T18:41:02.438Z.

Entorno: Google Chrome 159.0.8154.112, 12th Gen Intel(R) Core(TM) i7-12700H, three.js r188, 1920×1080, 5 cargas, 240 frames/muestra, ANGLE (NVIDIA Corporation, NVIDIA GeForce RTX 4060 Laptop GPU/PCIe/SSE2, OpenGL ES 3.2), timer WebGL2 sí, WebGPU nvidia/lovelace, timestamp-query sí, memoria precisa sí, GC explícito sí.

Veredicto: `ratio = three / cherry` sobre la métrica primaria (menor es mejor), > 1,05 gana cherry3d, < 0,95 pierde, **empata si los intervalos p25–p75 se solapan**. WebGL2 usa `wall` (1 sync GPU/batch); WebGPU usa `max(CPU, GPU timestamp-query)` sin espera de cola. Toda fila con escena no equivalente (MAE > 2, píxeles/colores/animación/draws/triángulos/getError) lleva veredicto **`no válida`**, nunca gana/pierde. Capturas PNG por motor y escena en `$TMPDIR/scoreboard-shots/`.

## Derrotas reales (escenas válidas)

| id | cherry / three (ms) | ratio | causa probable | dónde arreglarlo |
|---|---|---:|---|---|
| meshes_10000@wgpu | 0.216 / 0.173 | 0.801 | coste por draw call / plan de lote en el mesh store | `examples/web-runtime/store_frame.blood` |
| instanced@wgpu | 0.090 / 0.073 | 0.811 | medición directa | `ver harness` |
| pbr_accuracy@gl2 | 0.060 / 0.056 | 0.933 | diferencias de BRDF / IBL / tono frente a r188 | `pkg/cherry3d/host.web/gl/pbr.blood` |
| instanced@gl2 | 0.085 / 0.080 | 0.941 | medición directa | `ver harness` |
| moving_10000@wgpu | 1.13 / 1.07 | 0.943 | actualización de 10 000 matrices por frame en Blood | `examples/web-runtime/crowd.blood, store.blood` |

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
| post@gl2 | 57 | trabajo distinto: draws c=22 t=2, triángulos c=16825 t=11204; MAE=57.2495 > 2 (2031642 píxeles difieren >6; cherry más oscuro en 964563, más claro en 1067079; luminancia media c=109.32 t=111.62) |
| resize@wgpu | 0.000 | error: OperationError: A valid external Instance reference no longer exists. / console: cherry3d webgpu: [Invalid TextureView] is invalid due to a previous error. - While validating depthStencilAttachment. - While encoding [CommandEncoder (unlabe |

## Todas las métricas

| id | cherry mediana [p25–p75] | three mediana [p25–p75] | ratio | veredicto | variante three | CPU c/t | GPU c/t | p95 c/t | caídas c/t | basura c/t (B) | MAE |
|---|---|---|---:|---|---|---|---|---|---|---|---|
| download_min | 35927 [35927–35927] bytes brotli | 112246 [112246–112246] bytes brotli | 3.12 | gana | — | —/— | —/— | —/— | —/— | —/— | — |
| download_gltf | 121742 [121742–121742] bytes brotli | 165233 [165233–165233] bytes brotli | 1.36 | gana | — | —/— | —/— | —/— | —/— | —/— | — |
| meshes_1@gl2 | 0.012 [0.010–0.013] ms | 0.021 [0.020–0.022] ms | 1.75 | gana | default | 0.003/0.010 | 0.005/0.005 | 0.500/0.600 | 0.000/0.000 | 0.000/0.000 | 0 |
| meshes_1@wgpu | 0.009 [0.009–0.010] ms | 0.018 [0.016–0.024] ms | 2.00 | gana | default | 0.009/0.018 | 0.009/0.009 | 0.200/0.200 | 0.000/0.000 | 0.000/0.000 | 0 |
| meshes_400@gl2 | 0.017 [0.016–0.017] ms | 0.028 [0.027–0.030] ms | 1.65 | gana | instanced | 0.003/0.007 | 0.029/0.029 | 0.600/0.800 | 0.000/0.000 | 0.000/0.000 | 0 |
| meshes_400@wgpu | 0.016 [0.016–0.016] ms | 0.025 [0.025–0.027] ms | 1.56 | gana | instanced | 0.011/0.025 | 0.016/0.015 | 0.100/0.200 | 0.000/0.000 | -12933/-17203 | 0 |
| meshes_10000@gl2 | 0.325 [0.319–0.328] ms | 0.309 [0.300–0.322] ms | 0.951 | empata | instanced | 0.013/0.016 | 0.294/0.238 | 1.00/1.00 | 0.000/0.000 | 0.000/0.000 | 0.0003 |
| meshes_10000@wgpu | 0.216 [0.216–0.216] ms | 0.173 [0.172–0.173] ms | 0.801 | pierde | instanced | 0.022/0.037 | 0.216/0.173 | 0.217/0.200 | 0.000/0.000 | 0.000/0.000 | 0.0003 |
| instanced@gl2 | 0.085 [0.085–0.085] ms | 0.080 [0.079–0.083] ms | 0.941 | pierde | instanced | 0.005/0.007 | 0.078/0.066 | 0.700/0.900 | 0.000/0.000 | 0.000/0.000 | 0.0001 |
| instanced@wgpu | 0.090 [0.090–0.090] ms | 0.073 [0.072–0.073] ms | 0.811 | pierde | instanced | 0.011/0.029 | 0.090/0.073 | 0.100/0.200 | 0.000/0.000 | -31042/-19310 | 0.0001 |
| moving_10000@gl2 | 1.20 [1.13–1.28] ms | 1.35 [1.32–1.37] ms | 1.13 | gana | instanced | 0.928/0.891 | 0.991/0.787 | 2.80/2.80 | 0.000/0.000 | 0.000/0.000 | 0.0005 |
| moving_10000@wgpu | 1.13 [1.11–1.14] ms | 1.07 [1.05–1.07] ms | 0.943 | pierde | instanced | 1.13/1.07 | 0.215/0.171 | 1.80/1.50 | 0.000/0.000 | 0.000/0.000 | 0.0005 |
| materials_many@gl2 | 0.037 [0.037–0.049] ms | 0.083 [0.083–0.086] ms | 2.24 | gana | default | 0.033/0.068 | 0.052/0.084 | 0.600/0.600 | 0.000/0.000 | 0.000/0.000 | 0 |
| materials_many@wgpu | 0.027 [0.027–0.028] ms | 0.101 [0.101–0.105] ms | 3.74 | gana | default | 0.027/0.101 | 0.011/0.013 | 0.200/0.400 | 0.000/0.000 | -13391/-48018 | 0 |
| transparent@gl2 | 0.191 [0.190–0.193] ms | 0.463 [0.448–0.475] ms | 2.42 | gana | default | 0.115/0.436 | 0.183/0.459 | 1.60/1.40 | 0.000/0.000 | -5295/-10620 | 0.0001 |
| transparent@wgpu | 0.072 [0.065–0.073] ms | 0.410 [0.409–0.416] ms | 5.69 | gana | default | 0.072/0.410 | 0.016/0.021 | 0.200/0.800 | 0.000/0.000 | -69775/71710 | 0.0001 |
| skinning_1@gl2 | 0.034 [0.033–0.036] ms | 0.051 [0.049–0.063] ms | 1.50 | gana | default | 0.007/0.018 | 0.029/0.037 | 0.800/0.700 | 0.000/0.000 | 0.000/0.000 | 0.2183 |
| skinning_1@wgpu | 0.022 [0.022–0.022] ms | 0.049 [0.049–0.052] ms | 2.23 | gana | default | 0.013/0.048 | 0.022/0.049 | 0.100/0.300 | 0.000/0.000 | -20029/-32168 | 1.1364 |
| skinning_50@gl2 | 0.075 [0.069–0.078] ms | 0.428 [0.419–0.453] ms | 5.71 | gana | default | 0.013/0.234 | 0.043/0.386 | 0.800/1.40 | 0.000/0.000 | 0.000/0.000 | 0.5026 |
| skinning_50@wgpu | 0.039 [0.039–0.039] ms | 0.303 [0.275–0.309] ms | 7.77 | gana | default | 0.019/0.303 | 0.039/0.056 | 0.100/0.700 | 0.000/0.000 | 0.000/0.000 | 1.5321 |
| skinning_200@gl2 | 0.075 [0.069–0.081] ms | 1.16 [1.16–1.21] ms | 16 | gana | default | 0.009/0.813 | 0.046/1.09 | 0.800/3.20 | 0.000/0.000 | 0.000/0.000 | 0.3236 |
| skinning_200@wgpu | 0.049 [0.044–0.049] ms | 0.875 [0.834–0.884] ms | 18 | gana | default | 0.019/0.875 | 0.049/0.060 | 0.100/1.40 | 0.000/0.000 | 0.000/0.000 | 0.9295 |
| morph@gl2 | 0.036 [0.036–0.040] ms | 0.045 [0.045–0.047] ms | 1.25 | gana | default | 0.005/0.012 | 0.032/0.032 | 0.600/0.600 | 0.000/0.000 | 0.000/0.000 | 0.2232 |
| morph@wgpu | 0.027 [0.027–0.027] ms | 0.051 [0.051–0.053] ms | 1.89 | gana | default | 0.013/0.045 | 0.027/0.051 | 0.200/0.300 | 0.000/0.000 | -17864/-32370 | 0.2233 |
| shadows@gl2 | 0.116 [0.115–0.116] ms | 0.137 [0.136–0.138] ms | 1.18 | gana | default | 0.004/0.006 | 0.106/0.115 | 0.700/0.900 | 0.000/0.000 | 0.000/0.000 | 1.0908 |
| shadows@wgpu | 0.135 [0.135–0.135] ms | 0.166 [0.165–0.166] ms | 1.23 | gana | default | 0.025/0.041 | 0.135/0.166 | 0.200/0.300 | 0.000/0.000 | -21961/-32115 | 1.103 |
| lights_1@gl2 | 0.066 [0.066–0.070] ms | 0.110 [0.108–0.110] ms | 1.67 | gana | default | 0.009/0.004 | 0.053/0.091 | 0.700/0.700 | 0.000/0.000 | 0.000/0.000 | 0.0005 |
| lights_1@wgpu | 0.117 [0.117–0.117] ms | 0.129 [0.129–0.129] ms | 1.10 | gana | default | 0.024/0.033 | 0.117/0.129 | 0.119/0.300 | 0.000/0.000 | -29354/-27836 | 0.0003 |
| lights_64@gl2 | 1.51 [1.49–1.52] ms | 1.95 [1.94–2.00] ms | 1.29 | gana | default | 0.016/0.016 | 1.56/— | 2.20/62 | 0.000/1.00 | -21474/-23443 | 0.011 |
| lights_64@wgpu | 1.67 [1.65–1.67] ms | 1.80 [1.77–1.80] ms | 1.08 | gana | default | 0.035/0.047 | 1.67/1.80 | 1.64/1.80 | 0.000/0.000 | -64175/-42258 | 0.0105 |
| lights_256@gl2 | 6.17 [6.15–6.35] ms | — [—–—] ms | — | no soportado | default | 0.053/— | 6.44/— | 8.50/— | 0.000/— | -208424/— | — |
| lights_256@wgpu | 6.35 [6.34–6.46] ms | 8.19 [8.15–8.20] ms | 1.29 | gana | default | 0.072/0.147 | 6.35/8.19 | 6.76/8.23 | 0.000/0.000 | -544395/-114681 | 0.0065 |
| post@gl2 | 1.76 [1.75–1.76] ms | 1.22 [1.22–1.22] ms | 0.694 | no válida | default | 0.015/0.110 | —/1.21 | 6.90/2.50 | 0.000/0.000 | -36363/-61658 | 57.2495 |
| post@wgpu | 0.085 [0.082–0.085] ms | — [—–—] ms | — | no soportado | default | 0.085/— | 0.000/— | 0.300/— | 0.000/— | -39931/— | — |
| lines@gl2 | 0.015 [0.015–0.016] ms | 0.027 [0.025–0.029] ms | 1.80 | gana | default | 0.004/0.004 | 0.008/0.009 | 0.400/0.700 | 0.000/0.000 | 0.000/0.000 | 0.4691 |
| lines@wgpu | 0.011 [0.011–0.011] ms | 0.023 [0.023–0.029] ms | 2.09 | gana | default | 0.011/0.023 | 0.011/0.012 | 0.200/0.200 | 0.000/0.000 | 0.000/0.000 | 0.4692 |
| points@gl2 | 0.015 [0.015–0.016] ms | 0.020 [0.019–0.021] ms | 1.33 | gana | default | 0.003/0.004 | 0.008/0.006 | 0.500/0.600 | 0.000/0.000 | 0.000/0.000 | 1.1029 |
| points@wgpu | 0.011 [0.011–0.011] ms | 0.016 [0.015–0.016] ms | 1.46 | gana | default | 0.010/0.016 | 0.011/0.012 | 0.200/0.200 | 0.000/0.000 | -7244/-16540 | 1.1029 |
| sprites@gl2 | 0.152 [0.145–0.159] ms | 0.544 [0.542–0.588] ms | 3.58 | gana | default | 0.142/0.515 | 0.054/0.543 | 0.800/1.60 | 0.000/0.000 | 0.000/-8323 | 1.9902 |
| sprites@wgpu | 0.147 [0.146–0.149] ms | 0.497 [0.482–0.509] ms | 3.38 | gana | default | 0.147/0.497 | 0.013/0.016 | 0.300/1.10 | 0.000/0.000 | -16611/-8783 | 1.9902 |
| text@gl2 | 0.016 [0.015–0.019] ms | — [—–—] ms | — | no soportado | default | 0.007/— | 0.462/— | 0.900/— | 0.000/— | 0.000/— | — |
| text@wgpu | 0.013 [0.013–0.013] ms | — [—–—] ms | — | no soportado | default | 0.013/— | 0.010/— | 0.100/— | 0.000/— | -15182/— | — |
| picking@gl2 | 0.018 [0.018–0.018] ms | 0.128 [0.125–0.129] ms | 7.11 | gana | default | 0.003/0.095 | 0.012/0.012 | 0.600/0.700 | 0.000/0.000 | 0.000/0.000 | 0 |
| picking@wgpu | 0.017 [0.017–0.017] ms | 0.117 [0.117–0.118] ms | 6.88 | gana | default | 0.010/0.117 | 0.017/0.017 | 0.200/0.300 | 0.000/0.000 | 0.000/0.000 | 0 |
| dyn_geometry@gl2 | 0.015 [0.013–0.018] ms | 0.027 [0.026–0.028] ms | 1.80 | gana | default | 0.006/0.009 | 0.028/0.026 | 0.600/0.700 | 0.000/0.000 | 0.000/0.000 | 0 |
| dyn_geometry@wgpu | 0.017 [0.017–0.018] ms | 0.022 [0.021–0.023] ms | 1.29 | gana | default | 0.017/0.022 | 0.009/0.009 | 0.200/0.200 | 0.000/0.000 | -13201/0.000 | 0 |
| textures_large@gl2 | 0.035 [0.035–0.035] ms | 0.045 [0.040–0.048] ms | 1.29 | gana | default | 0.005/0.011 | 0.031/0.034 | 0.700/0.800 | 0.000/0.000 | 0.000/0.000 | 0.2136 |
| textures_large@wgpu | 0.025 [0.025–0.025] ms | 0.049 [0.049–0.049] ms | 1.96 | gana | default | 0.013/0.041 | 0.025/0.049 | 0.100/0.300 | 0.000/0.000 | -16436/-28170 | 0.2139 |
| resize@gl2 | 0.216 [0.196–0.382] ms | 0.282 [0.224–0.302] ms | 1.31 | empata | default | 0.220/0.235 | 0.143/0.153 | 0.500/0.600 | 0.000/0.000 | -3996/-5814 | 0 |
| resize@wgpu | 0.013 [0.013–0.013] ms | 0.024 [0.024–0.025] ms | 1.85 | no válida | default | 0.013/0.024 | 0.005/0.006 | 0.100/0.250 | 0.000/0.000 | -13717/-17351 | 0 |
| leaks@gl2 | 0.016 [0.014–0.020] ms | 0.207 [0.177–0.215] ms | 13 | gana | default | 0.005/0.151 | 0.004/0.004 | 0.600/0.900 | 0.000/0.000 | 0.000/0.000 | 0.0054 |
| leaks@wgpu | 0.012 [0.011–0.017] ms | 0.179 [0.179–0.197] ms | 15 | gana | default | 0.012/0.179 | 0.007/0.007 | 0.200/0.400 | 0.000/0.000 | -23424/2919 | 0.0054 |
| pbr_accuracy@gl2 | 0.060 [0.060–0.061] ms | 0.056 [0.055–0.057] ms | 0.933 | pierde | default | 0.005/0.014 | 0.056/0.050 | 0.700/0.900 | 0.000/0.000 | 0.000/0.000 | 0.4333 |
| pbr_accuracy@wgpu | 0.056 [0.056–0.056] ms | 0.074 [0.074–0.074] ms | 1.32 | gana | default | 0.013/0.048 | 0.056/0.074 | 0.200/0.300 | 0.000/0.000 | -17278/-29335 | 0.4321 |
| first_frame@gl2 | 320 [318–447] ms | 435 [316–525] ms | 1.36 | empata | — | —/— | —/— | —/— | —/— | —/— | — |
| first_frame@wgpu | 451 [420–452] ms | 465 [447–469] ms | 1.03 | empata | — | —/— | —/— | —/— | —/— | —/— | — |

## Crear/destruir motor completo (sin fugas)

| id | cherry ms/ciclo | three ms/ciclo | ratio | crecimiento heap c/t (B) |
|---|---:|---:|---:|---|
| leaks@gl2 | 12 | 10 | 0.837 | -433076/389202 |
| leaks@wgpu | 80 | 75 | 0.931 | -281082/281631 |

## Referencia PBR neutral y reproducción

Fuente: `bench/browser/exact-scene-fixture.js (Q16.16 CPU reference)`, 16×16: mismatches=0, first=null.

- Un solo comando: `node js/web/test/scoreboard.mjs [--only id] [--json] [--loads=N] [--frames=N]`.
- Arneses reutilizados: `js/web/test/wgpu-harness.mjs`, `bench/browser/suite-common.js`, `bench/browser/exact-scene-fixture.js`, y las descripciones de escena de `bench-crowd.mjs`, `lights-bench.mjs`, `bench-post.mjs` y `bench-three.mjs` adaptadas en `js/web/test/scoreboard-harness.js`.
- Fixtures GLB deterministas en `$TMPDIR/scoreboard-fixtures`; PNGs de validación en `$TMPDIR/scoreboard-shots`.
