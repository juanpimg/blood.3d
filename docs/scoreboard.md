# Marcador reproducible: cherry3d vs three.js r188

Generado por `node js/web/test/scoreboard.mjs`. 2027-01-01T12:19:26.758Z.

Entorno: Google Chrome 159.0.8154.112, 12th Gen Intel(R) Core(TM) i7-12700H, three.js r188, ANGLE (NVIDIA Corporation, NVIDIA GeForce RTX 4060 Laptop GPU/PCIe/SSE2, OpenGL ES 3.2), timer WebGL2 sí, WebGPU nvidia/lovelace, timestamp-query sí, memoria precisa sí, GC explícito sí.

Veredicto sobre `wall ms/frame` (menor es mejor): `ratio = three / cherry`, > 1,05 gana cherry3d, < 0,95 pierde, entre ambos empata (<5 %). `sin equivalente` = sin equivalente en uno de los motores (lo que cherry3d no soporta cuenta como derrota y se detalla en `unsupported`). Intervalo = p25–p75 de las cargas. `CPU` = envío sin sincronizar; `GPU` = timer query de GPU; `p95/p99` y `caídas` miden estabilidad con sync por frame; `basura` = delta de heap JS/frame.

## Derrotas y «no soportado» (por gravedad)

| # | id | veredicto | cherry / three (ms) | ratio | causa probable | dónde arreglarlo |
|---:|---|---|---|---:|---|---|
| 1 | materials_many@gl2 | sin equivalente (cherry: MAX_MATERIALS=32 en examples/web-runtime/abi.blood (64 solicitados)) | — / 0.047 | — | MAX_MATERIALS=32 en el estado del runtime web | `examples/web-runtime/abi.blood, js/web/api.js` |
| 2 | materials_many@wgpu | sin equivalente (cherry: MAX_MATERIALS=32 en examples/web-runtime/abi.blood (64 solicitados)) | — / 0.225 | — | MAX_MATERIALS=32 en el estado del runtime web | `examples/web-runtime/abi.blood, js/web/api.js` |
| 3 | lights_256@gl2 | pierde | 1.51 / 0.144 | 0.096 | bucle de 256 luces por fragmento frente al batching aditivo experto de r188 | `pkg/cherry3d/host.web/gl/instanced.blood, examples/web-runtime/lights_frame.blood` |
| 4 | lights_256@wgpu | pierde | 1.97 / 0.544 | 0.276 | bucle de 256 luces por fragmento frente al batching aditivo experto de r188 | `pkg/cherry3d/host.web/gl/instanced.blood, examples/web-runtime/lights_frame.blood` |
| 5 | lights_1@gl2 | pierde | 0.064 / 0.031 | 0.484 | modelo de atenuación/fórmula de luz frente a PointLight de r188 | `pkg/cherry3d/host.web/gl/instanced.blood` |
| 6 | download_min | pierde | 224960 / 112246 | 0.499 | wasm de runtime completo frente al bundle ES mínimo de r188 | `examples/web-runtime/main.blood, js/web/build.sh` |
| 7 | morph@gl2 | pierde | 0.028 / 0.014 | 0.500 | evaluación de pesos morph en el vertex shader y coste de uniforms | `pkg/cherry3d/host.web/gl/pbr.blood, examples/web-runtime/gltf_frame.blood` |
| 8 | lines@gl2 | pierde | 0.022 / 0.011 | 0.500 | ancho de línea en píxeles no equivalente a LineBasicMaterial (1 px) en r188 | `pkg/cherry3d/host.web/gl/prim.blood` |
| 9 | textures_large@gl2 | pierde | 0.031 / 0.017 | 0.548 | muestreo de textura grande y estado de sampler en el fragment shader PBR | `pkg/cherry3d/host.web/gl/pbr.blood, js/web/index.js` |
| 10 | post@gl2 | pierde | 0.389 / 0.231 | 0.594 | cadena de pases de post y shaders SSAO/TAA distintos a r188 | `examples/web-runtime/post.blood` |
| 11 | pbr_accuracy@gl2 | pierde | 0.058 / 0.036 | 0.621 | diferencias de BRDF / IBL / tono frente a r188 | `pkg/cherry3d/host.web/gl/pbr.blood` |
| 12 | skinning_1@gl2 | pierde | 0.044 / 0.028 | 0.636 | coste del vertex shader de paletas de huesos en un personaje | `pkg/cherry3d/host.web/gl/pbr.blood` |
| 13 | download_gltf | pierde | 232998 / 165233 | 0.709 | wasm + loaders/workers frente al bundle glTF tree-shaken de r188 | `js/web/load.js, examples/web-runtime/codec.blood` |
| 14 | lights_64@wgpu | pierde | 0.517 / 0.392 | 0.758 | bucle de luces por fragmento y coste de uniforms | `pkg/cherry3d/host.web/gl/instanced.blood` |
| 15 | shadows@wgpu | pierde | 0.300 / 0.256 | 0.853 | equivalente declarado: 2 cascadas vs 1 shadow map; filtro PCF distinto | `pkg/cherry3d/host.web/gl/lights.blood` |
| 16 | skinning_1@wgpu | pierde | 0.258 / 0.244 | 0.946 | coste del vertex shader de paletas de huesos en un personaje | `pkg/cherry3d/host.web/gl/pbr.blood` |
| 17 | dyn_geometry@wgpu | pierde | 0.314 / 0.297 | 0.946 | medición directa; ver desglose CPU/GPU | `ver harness de la escena` |
| 18 | post@wgpu | sin equivalente (EffectComposer (WebGL2) no compostea sobre WebGPURenderer en r188) | 0.172 / — | — | cadena de pases de post y shaders SSAO/TAA distintos a r188 | `examples/web-runtime/post.blood` |
| 19 | text@gl2 | sin equivalente (sin primitiva de texto SDF en three.js r188 core (requiere TextGeometry + fuente JSON externa)) | 0.031 / — | — | medición directa; ver desglose CPU/GPU | `ver harness de la escena` |
| 20 | text@wgpu | sin equivalente (sin primitiva de texto SDF en three.js r188 core (requiere TextGeometry + fuente JSON externa)) | 0.283 / — | — | medición directa; ver desglose CPU/GPU | `ver harness de la escena` |

## Crear/destruir motor completo (sin fugas)

| id | cherry ms/ciclo | three ms/ciclo | ratio | crecimiento heap c/t (B) | GPU asignada c/t (B) |
|---|---:|---:|---:|---|---|
| leaks@gl2 | 18 | 12 | 0.679 | 146226/995967 | 0.000/24 |
| leaks@wgpu | 102 | 97 | 0.948 | -3837095/-143766 | 0.000/262388 |

Avisos de igualdad de imagen (MAE > 2): transparent@gl2 (11.337), transparent@wgpu (11.3371), skinning_50@gl2 (57.6134), skinning_50@wgpu (57.6148), skinning_200@gl2 (67.294), skinning_200@wgpu (67.2961), shadows@gl2 (71.3303), shadows@wgpu (73.6287), lights_1@gl2 (91.4832), lights_1@wgpu (92.3805), lights_64@gl2 (75.075), lights_64@wgpu (89.4273), lights_256@gl2 (137.6587), lights_256@wgpu (232.5383), post@gl2 (86.5717), lines@gl2 (4.4734), lines@wgpu (2.7764), points@gl2 (4.6282), points@wgpu (8.5017), sprites@gl2 (48.6472), sprites@wgpu (48.4583), pbr_accuracy@wgpu (12.2768).

## Todas las métricas

| id | cherry mediana [p25–p75] | three mediana [p25–p75] | ratio | veredicto | CPU c/t | GPU c/t | p95 c/t | caídas c/t | basura c/t (B) | píxeles MAE |
|---|---|---|---:|---|---|---|---|---|---|---|
| download_min | 224960 [224960–224960] bytes brotli | 112246 [112246–112246] bytes brotli | 0.499 | pierde | —/— | —/— | —/— | —/— | —/— | — |
| download_gltf | 232998 [232998–232998] bytes brotli | 165233 [165233–165233] bytes brotli | 0.709 | pierde | —/— | —/— | —/— | —/— | —/— | — |
| meshes_1@gl2 | 0.008 [0.008–0.019] ms | 0.033 [0.028–0.058] ms | 4.13 | gana | 0.006/0.019 | 0.001/0.001 | 0.500/0.500 | 0.000/0.000 | 0.000/0.000 | 0 |
| meshes_1@wgpu | 0.169 [0.161–0.289] ms | 0.161 [0.158–0.217] ms | 0.953 | empata <5 % | 0.011/0.033 | 0.003/0.003 | 8.10/7.80 | 0.000/0.000 | 0.000/0.000 | 0 |
| meshes_400@gl2 | 0.033 [0.019–0.036] ms | 0.244 [0.217–0.333] ms | 7.39 | gana | 0.011/0.217 | 0.004/0.329 | 0.600/1.00 | 0.000/0.000 | 0.000/0.000 | 0.0005 |
| meshes_400@wgpu | 0.172 [0.153–0.203] ms | 0.347 [0.347–0.350] ms | 2.02 | gana | 0.017/0.228 | 0.011/0.011 | 7.70/8.40 | 0.000/0.000 | 0.000/0.000 | 0.0002 |
| meshes_10000@gl2 | 0.181 [0.175–0.188] ms | 5.97 [5.79–6.15] ms | 33 | gana | 0.056/5.50 | 0.089/5.87 | 0.900/6.70 | 0.000/0.000 | 0.000/-1280456 | 0.0008 |
| meshes_10000@wgpu | 0.556 [0.550–0.563] ms | 8.47 [8.43–8.51] ms | 15 | gana | 0.081/7.34 | 0.092/0.052 | 5.90/15 | 0.000/0.000 | 0.000/-1922742 | 0.0003 |
| instanced@gl2 | 0.072 [0.067–0.075] ms | 0.083 [0.078–0.108] ms | 1.15 | gana | 0.028/0.014 | 0.037/0.068 | 0.700/0.700 | 0.000/0.000 | 0.000/0.000 | 0.0005 |
| instanced@wgpu | 0.183 [0.183–0.200] ms | 0.250 [0.192–0.256] ms | 1.37 | gana | 0.028/0.036 | 0.041/0.071 | 9.90/10 | 0.000/0.000 | 0.000/0.000 | 0.0005 |
| moving_10000@gl2 | 1.03 [1.00–1.06] ms | 5.72 [5.30–6.14] ms | 5.55 | gana | 0.856/6.05 | 1.15/5.79 | 2.30/7.90 | 0.000/0.000 | 0.000/-1962366 | 0.001 |
| moving_10000@wgpu | 1.24 [1.23–1.25] ms | 18 [17–18] ms | 14 | gana | 0.919/16 | 0.091/0.052 | 6.00/34 | 0.000/12 | 0.000/-3846787 | 0.001 |
| materials_many@gl2 | — [—–—] ms | 0.047 [0.042–0.158] ms | — | sin equivalente | —/0.036 | —/0.161 | —/0.800 | —/0.000 | —/0.000 | — |
| materials_many@wgpu | — [—–—] ms | 0.225 [0.203–0.242] ms | — | sin equivalente | —/0.069 | —/0.007 | —/8.30 | —/0.000 | —/0.000 | — |
| transparent@gl2 | 0.106 [0.097–0.122] ms | 0.225 [0.219–0.278] ms | 2.12 | gana | 0.056/0.208 | 0.187/0.324 | 0.800/0.800 | 0.000/0.000 | 0.000/0.000 | 11.337 |
| transparent@wgpu | 0.250 [0.244–0.256] ms | 0.372 [0.336–0.431] ms | 1.49 | gana | 0.042/0.244 | 0.010/0.013 | 8.20/8.60 | 0.000/0.000 | 0.000/0.000 | 11.3371 |
| skinning_1@gl2 | 0.044 [0.036–0.047] ms | 0.028 [0.022–0.047] ms | 0.636 | pierde | 0.017/0.014 | 0.017/0.004 | 0.600/0.800 | 0.000/0.000 | 0.000/0.000 | 0 |
| skinning_1@wgpu | 0.258 [0.217–0.278] ms | 0.244 [0.222–0.256] ms | 0.946 | pierde | 0.017/0.039 | 0.008/0.005 | 8.30/8.30 | 0.000/0.000 | 0.000/0.000 | 0 |
| skinning_50@gl2 | 0.113 [0.100–0.125] ms | 0.400 [0.338–0.463] ms | 3.54 | gana | 0.013/0.194 | 0.046/0.178 | 0.550/1.05 | 0.000/0.000 | 0.000/0.000 | 57.6134 |
| skinning_50@wgpu | 0.338 [0.300–0.375] ms | 0.425 [0.425–0.425] ms | 1.26 | gana | 0.031/0.206 | 0.046/0.016 | 4.95/3.75 | 0.000/0.000 | 0.000/0.000 | 57.6148 |
| skinning_200@gl2 | 0.087 [0.087–0.087] ms | 0.956 [0.825–1.09] ms | 11 | gana | 0.013/0.400 | 0.062/1.08 | 0.650/2.10 | 0.000/0.000 | 0.000/0.000 | 67.294 |
| skinning_200@wgpu | 0.338 [0.313–0.362] ms | 0.713 [0.600–0.825] ms | 2.11 | gana | 0.025/0.444 | 0.048/0.017 | 4.90/5.00 | 0.000/0.000 | 0.000/0.000 | 67.2961 |
| morph@gl2 | 0.028 [0.025–0.036] ms | 0.014 [0.011–0.022] ms | 0.500 | pierde | 0.011/0.011 | 0.016/0.001 | 0.500/0.400 | 0.000/0.000 | 0.000/0.000 | 0 |
| morph@wgpu | 0.239 [0.233–0.258] ms | 0.247 [0.231–0.411] ms | 1.03 | empata <5 % | 0.014/0.028 | 0.009/0.004 | 8.50/8.30 | 0.000/0.000 | 0.000/0.000 | 0 |
| shadows@gl2 | 0.042 [0.039–0.047] ms | 0.058 [0.050–0.072] ms | 1.38 | gana | 0.006/0.017 | 0.027/0.167 | 0.300/0.700 | 0.000/0.000 | 0.000/0.000 | 71.3303 |
| shadows@wgpu | 0.300 [0.242–0.331] ms | 0.256 [0.250–0.297] ms | 0.853 | pierde | 0.019/0.031 | 0.035/0.027 | 10/8.60 | 0.000/0.000 | 0.000/0.000 | 73.6287 |
| lights_1@gl2 | 0.064 [0.061–0.067] ms | 0.031 [0.031–0.053] ms | 0.484 | pierde | 0.014/0.011 | 0.030/0.016 | 0.800/0.400 | 0.000/0.000 | 0.000/0.000 | 91.4832 |
| lights_1@wgpu | 0.253 [0.244–0.311] ms | 0.269 [0.239–0.319] ms | 1.06 | gana | 0.017/0.028 | 0.036/0.025 | 11/8.20 | 0.000/0.000 | 0.000/0.000 | 92.3805 |
| lights_64@gl2 | 0.414 [0.414–0.444] ms | 0.408 [0.389–0.439] ms | 0.986 | empata <5 % | 0.025/0.025 | 0.367/0.354 | 1.20/1.10 | 0.000/0.000 | 0.000/0.000 | 75.075 |
| lights_64@wgpu | 0.517 [0.517–0.528] ms | 0.392 [0.375–0.400] ms | 0.758 | pierde | 0.028/0.067 | 0.452/0.325 | 10/10 | 0.000/0.000 | 0.000/0.000 | 89.4273 |
| lights_256@gl2 | 1.51 [1.49–1.52] ms | 0.144 [0.087–0.200] ms | 0.096 | pierde | 0.037/0.075 | 1.41/0.009 | 2.25/0.650 | 0.000/0.000 | 0.000/0.000 | 137.6587 |
| lights_256@wgpu | 1.97 [1.96–1.98] ms | 0.544 [0.475–0.613] ms | 0.276 | pierde | 0.044/0.250 | 1.75/0.002 | 6.00/12 | 0.000/0.000 | 0.000/0.000 | 232.5383 |
| post@gl2 | 0.389 [0.386–0.389] ms | 0.231 [0.222–0.233] ms | 0.594 | pierde | 0.017/0.081 | 0.352/0.233 | 1.40/0.800 | 0.000/0.000 | 0.000/0.000 | 86.5717 |
| post@wgpu | 0.172 [0.169–0.186] ms | — [—–—] ms | — | sin equivalente | 0.147/— | 0.000/— | 8.70/— | 0.000/— | 0.000/— | — |
| lines@gl2 | 0.022 [0.008–0.025] ms | 0.011 [0.011–0.028] ms | 0.500 | pierde | 0.003/0.008 | 0.001/0.001 | 0.500/0.300 | 0.000/0.000 | 0.000/0.000 | 4.4734 |
| lines@wgpu | 0.261 [0.258–0.436] ms | 0.261 [0.258–0.289] ms | 1.00 | empata <5 % | 0.017/0.028 | 0.004/0.004 | 8.20/8.20 | 0.000/0.000 | 0.000/0.000 | 2.7764 |
| points@gl2 | 0.014 [0.008–0.017] ms | 0.017 [0.011–0.019] ms | 1.21 | gana | 0.006/0.008 | 0.002/0.001 | 0.700/0.500 | 0.000/0.000 | 0.000/0.000 | 4.6282 |
| points@wgpu | 0.281 [0.278–0.281] ms | 0.281 [0.267–0.289] ms | 1.00 | empata <5 % | 0.025/0.025 | 0.005/0.004 | 8.30/8.70 | 0.000/0.000 | 0.000/0.000 | 8.5017 |
| sprites@gl2 | 0.139 [0.136–0.203] ms | 0.375 [0.364–0.425] ms | 2.70 | gana | 0.131/0.361 | 0.002/0.478 | 0.800/1.00 | 0.000/0.000 | 0.000/0.000 | 48.6472 |
| sprites@wgpu | 0.303 [0.272–0.350] ms | 0.592 [0.492–0.681] ms | 1.95 | gana | 0.142/0.411 | 0.004/0.014 | 8.60/9.20 | 0.000/0.000 | 0.000/0.000 | 48.4583 |
| text@gl2 | 0.031 [0.022–0.031] ms | — [—–—] ms | — | sin equivalente | 0.011/— | 0.001/— | 1.10/— | 0.000/— | 0.000/— | — |
| text@wgpu | 0.283 [0.283–0.314] ms | — [—–—] ms | — | sin equivalente | 0.011/— | 0.003/— | 8.90/— | 0.000/— | 0.000/— | — |
| picking@gl2 | 0.014 [0.008–0.014] ms | 0.069 [0.056–0.100] ms | 4.93 | gana | 0.003/0.056 | 0.001/0.001 | 0.400/0.700 | 0.000/0.000 | 0.000/0.000 | 0 |
| picking@wgpu | 0.283 [0.278–0.294] ms | 0.292 [0.292–0.347] ms | 1.03 | empata <5 % | 0.011/0.081 | 0.003/0.003 | 8.60/8.60 | 0.000/0.000 | 0.000/0.000 | 0 |
| dyn_geometry@gl2 | 0.008 [0.006–0.014] ms | 0.028 [0.022–0.033] ms | 3.50 | gana | 0.003/0.017 | 0.001/0.003 | 0.600/0.600 | 0.000/0.000 | 0.000/0.000 | 0 |
| dyn_geometry@wgpu | 0.314 [0.286–0.314] ms | 0.297 [0.286–0.353] ms | 0.946 | pierde | 0.017/0.031 | 0.003/0.003 | 8.50/9.00 | 0.000/0.000 | 0.000/0.000 | 0 |
| textures_large@gl2 | 0.031 [0.022–0.064] ms | 0.017 [0.014–0.022] ms | 0.548 | pierde | 0.011/0.008 | 0.017/0.001 | 0.600/0.400 | 0.000/0.000 | 0.000/0.000 | 0 |
| textures_large@wgpu | 0.303 [0.300–0.328] ms | 0.306 [0.294–0.525] ms | 1.01 | empata <5 % | 0.014/0.025 | 0.009/0.003 | 8.60/8.50 | 0.000/0.000 | 0.000/0.000 | 0 |
| resize@gl2 | 0.017 [0.006–0.017] ms | 4.46 [3.61–5.27] ms | 262 | gana | 0.008/4.46 | 0.001/3.10 | 0.500/6.90 | 0.000/0.000 | 0.000/-10245 | 0 |
| resize@wgpu | 0.511 [0.472–0.536] ms | 2.17 [2.09–2.30] ms | 4.25 | gana | 0.014/0.058 | 0.003/0.001 | 9.40/9.90 | 0.000/0.000 | 0.000/-20248 | 0 |
| leaks@gl2 | 0.006 [0.003–0.006] ms | 0.153 [0.142–0.211] ms | 26 | gana | 0.003/0.142 | 0.001/0.001 | 0.400/0.700 | 0.000/0.000 | 0.000/0.000 | 0 |
| leaks@wgpu | 0.508 [0.500–0.508] ms | 0.572 [0.539–0.614] ms | 1.13 | gana | 0.008/0.158 | 0.003/0.003 | 9.70/9.90 | 0.000/0.000 | 0.000/0.000 | 0 |
| pbr_accuracy@gl2 | 0.058 [0.058–0.061] ms | 0.036 [0.033–0.056] ms | 0.621 | pierde | 0.008/0.014 | 0.036/0.009 | 0.500/0.700 | 0.000/0.000 | 0.000/0.000 | 1.0458 |
| pbr_accuracy@wgpu | 0.572 [0.528–0.578] ms | 0.664 [0.658–0.678] ms | 1.16 | gana | 0.014/0.092 | 0.035/0.012 | 10/18 | 0.000/1.00 | 0.000/0.000 | 12.2768 |
| first_frame@gl2 | 403 [396–407] ms | 418 [406–624] ms | 1.04 | empata <5 % | —/— | —/— | —/— | —/— | —/— | — |
| first_frame@wgpu | 534 [502–552] ms | 571 [545–572] ms | 1.07 | gana | —/— | —/— | —/— | —/— | —/— | — |

## Referencia PBR neutral

Fuente: `bench/browser/exact-scene-fixture.js (Q16.16 CPU reference)`, 16×16: mismatches=0, first=null.

## Condiciones y reproducción

- Un solo comando: `node js/web/test/scoreboard.mjs [--only id] [--json] [--loads=N] [--frames=N]`.
- Arneses reutilizados: `js/web/test/wgpu-harness.mjs`, `bench/browser/suite-common.js`, `bench/browser/exact-scene-fixture.js`, y las descripciones de escena de `bench-crowd.mjs`, `lights-bench.mjs`, `bench-post.mjs` y `bench-three.mjs` adaptadas en `js/web/test/scoreboard-harness.js`.
- Fixtures GLB deterministas en `$TMPDIR/scoreboard-fixtures` (generados por el propio script).
- Datos completos (incluidas todas las cargas, heap, wasm y GPU estimada): `docs/scoreboard.json`.
