# blood.3d

Biblioteca de gráficos 3D en tiempo real escrita en Blood, con paridad
funcional con three.js (o más), pensada para correr como wasm en el navegador
(`wasm32-unknown-unknown`) y de forma nativa en Linux/macOS. Sin GC, sin
asignaciones en el camino caliente y con presupuestos de memoria, tamaño y draw
calls que la CI hace cumplir.

El roadmap completo está en
[`docs/superpowers/plans/2026-12-23-blood-3d-roadmap.md`](docs/superpowers/plans/2026-12-23-blood-3d-roadmap.md).

## Estado

**M0–M4 completos · M7/M8/M9/M10/M11/M12/M13/M16/M17/M18 en marcha y verificados sin GPU.**
El motor ya incluye grafo de escena con `SkinStore`/`MorphStore`/`InstanceStore`,
geometría, materiales, shaders, rasterizador CPU determinista con deformación
(skinning LBS + morph), planificación GPU (`FrameRecording`, `GpuCommand`,
`PassGraph`, tonemap/bloom/sRGB y BRDF PBR metallic-roughness), puente wasm↔WebGL2,
cargador glTF 2.0 (GLB con jerarquía, texturas PNG delegadas al host, skins,
morphs y animaciones), y `blood3d.animation` (`Clip`, `Track`, `PoseMixer`,
`Action`, `Crossfade`, `EventMarker`).

Toolchain pinneada: **Blood 0.0.19** (`workspace.blood`).

## Comandos

Requiere Blood 0.0.19 (en la máquina de desarrollo, `~/.blood/bin/blood`, que
no está en `PATH`).

```sh
blood check                 # typecheck y ownership de todo el workspace
blood test                  # tests de todos los miembros
tools/check-repo.sh         # puerta del esqueleto: ficheros, pin de toolchain y blood check
tools/ai-gates.sh <gate>     # puerta única de IA: check lint test goldens size bench docs no-gpu
```

`tools/ai-gates.sh` es la puerta única de IA y está cableada para
`check`, `lint`, `test`, `goldens`, `size`, `bench`, `docs` y `no-gpu`.

## Mapa del repositorio

```text
docs/            roadmap, planes y documentación (arquitectura, determinismo, rendimiento, layouts, llms.txt)
tools/           puertas deterministas sin GPU que ejecuta la CI
pkg/blood3d/     paquetes de la biblioteca (core, scene, resource, geometry, material, shader,
                 render, render.cpu, render.gpu, host.web, host.web.gl, loaders.gltf,
                 animation, pick, controls, debug, spikes, testing)
bench/           presupuestos, baselines, calibración y comparativa vs three.js
examples/        apps nativas y wasm (wasm-smoke, core-probe, data-smoke, geometry-gallery,
                 scene-render, web-probe, web-scene, web-many, web-instanced, web-shadow, web-gltf)
bindings/        FFI fuera del núcleo (aún no existe)
```

La documentación de arquitectura empieza en
[`docs/architecture.md`](docs/architecture.md).

## Licencia

MIT. Ver [`LICENSE`](LICENSE) y [`NOTICE`](NOTICE).
