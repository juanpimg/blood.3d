# Paquetes

Tabla generada por `tools/gen-packages.sh` desde los `package.blood`
y `docs/package-meta.tsv`. No editar a mano.

| Package | Path | Layer | Target | Runtime | Deps | Test deps |
|---|---|---|---|---|---|---|
| asset_peak | examples/asset-peak | app | nativo | loaders.gltf | cherry3d.loaders.gltf, cherry3d.loaders.io | — |
| bindings.basisu | pkg/bindings.basisu | bindings | nativo | core | cherry3d.loaders.textures, cherry3d.loaders.gltf | — |
| bindings.draco | pkg/bindings.draco | bindings | nativo | core | cherry3d.loaders.gltf | — |
| cherry3d.animation | pkg/cherry3d/animation | núcleo | nativo + wasm | math | cherry3d.core, math | — |
| cherry3d.assets | pkg/cherry3d/assets | núcleo | nativo + wasm | core | cherry3d.core | verify |
| cherry3d.bench | bench | app | nativo | std | cherry3d.core, cherry3d.testing, cherry3d.scene, cherry3d.geometry, cherry3d.material, cherry3d.resource, cherry3d.render, cherry3d.render.cpu, cherry3d.render.pt, cherry3d.loaders.gltf, cherry3d.loaders.io, math, cherry3d.pick, cherry3d.render.post | — |
| cherry3d.controls | pkg/cherry3d/controls | núcleo | nativo + wasm | math | math | verify |
| cherry3d.core | pkg/cherry3d/core | núcleo | nativo + wasm | std | — | verify |
| cherry3d.debug | pkg/cherry3d/debug | núcleo | nativo + wasm | std, math | cherry3d.core, cherry3d.geometry, cherry3d.material, math | verify |
| cherry3d.geometry | pkg/cherry3d/geometry | núcleo | nativo + wasm | std, math, cherry3d.core, cherry3d.resource | cherry3d.core, cherry3d.resource, math | verify |
| cherry3d.host.native | pkg/cherry3d/host.native | host | nativo | core, render | cherry3d.core, cherry3d.render | verify |
| cherry3d.host.web | pkg/cherry3d/host.web | host | wasm32 | std (FFI) | — | — |
| cherry3d.host.web.audio | pkg/cherry3d/host.web.audio | host | wasm32 | core | cherry3d.core | — |
| cherry3d.host.web.dom | pkg/cherry3d/host.web.dom | host | wasm32 | core | cherry3d.core | — |
| cherry3d.host.web.gl | pkg/cherry3d/host.web/gl | host | wasm32 | core, render, math (FFI) | cherry3d.core, cherry3d.render, cherry3d.render.gpu, math | — |
| cherry3d.host.web.wgpu | pkg/cherry3d/host.web.wgpu | host | wasm32 | render.gpu (FFI) | cherry3d.render.gpu, cherry3d.render | — |
| cherry3d.host.web.xr | pkg/cherry3d/host.web.xr | host | wasm32 | core | cherry3d.core | — |
| cherry3d.loaders.formats | pkg/cherry3d/loaders/formats | núcleo | nativo + wasm | core | cherry3d.core, cherry3d.geometry, cherry3d.animation | verify |
| cherry3d.loaders.gltf | pkg/cherry3d/loaders/gltf | núcleo | nativo + wasm | core, math, std.json | cherry3d.core, cherry3d.geometry, cherry3d.material, cherry3d.resource, cherry3d.scene, cherry3d.loaders.textures, image, math | — |
| cherry3d.loaders.io | pkg/cherry3d/loaders/io | núcleo | nativo + wasm | core, math, std.sys | cherry3d.loaders.gltf, math | — |
| cherry3d.loaders.textures | pkg/cherry3d/loaders/textures | núcleo | nativo + wasm | core | cherry3d.core, cherry3d.resource | verify |
| cherry3d.material | pkg/cherry3d/material | núcleo | nativo + wasm | std, color, cherry3d.core, cherry3d.resource | cherry3d.core, cherry3d.resource, color | verify |
| cherry3d.physics | pkg/cherry3d.physics | núcleo | nativo + wasm | core | — | — |
| cherry3d.pick | pkg/cherry3d/pick | núcleo | nativo + wasm | std, math, scene | cherry3d.core, cherry3d.scene, math | verify |
| cherry3d.render | pkg/cherry3d/render | núcleo | nativo + wasm | std | cherry3d.core, math | verify |
| cherry3d.render.cpu | pkg/cherry3d/render/cpu | núcleo | nativo + wasm | std, math | cherry3d.render, cherry3d.core, cherry3d.geometry, cherry3d.material, cherry3d.resource, cherry3d.scene, cherry3d.render.post, math | verify |
| cherry3d.render.exact | pkg/cherry3d/render/exact | núcleo | nativo + wasm | std, math, core, render, render.cpu, geometry, material, scene, resource | math, cherry3d.core, cherry3d.render, cherry3d.render.cpu, cherry3d.geometry, cherry3d.material, cherry3d.scene, cherry3d.resource | verify |
| cherry3d.render.gpu | pkg/cherry3d/render/gpu | núcleo | nativo + wasm | core, render, gpu, math | cherry3d.core, cherry3d.render, gpu, math | — |
| cherry3d.render.post | pkg/cherry3d/render/post | núcleo | nativo + wasm | core, render, render.gpu | cherry3d.core, cherry3d.render, cherry3d.render.gpu | verify |
| cherry3d.render.pt | pkg/cherry3d/render/pt | núcleo | nativo + wasm | render.cpu, render.post, pick, core | cherry3d.core, cherry3d.geometry, cherry3d.material, cherry3d.scene, cherry3d.render, cherry3d.render.cpu, cherry3d.render.post, cherry3d.resource, cherry3d.pick, math | verify |
| cherry3d.render.pt.gpu | pkg/cherry3d/render/pt/gpu | núcleo | nativo + wasm | core, render, render.pt, math | cherry3d.core, cherry3d.render, cherry3d.render.pt, math | verify |
| cherry3d.resource | pkg/cherry3d/resource | núcleo | nativo + wasm | std, cherry3d.core | cherry3d.core | verify |
| cherry3d.scene | pkg/cherry3d/scene | núcleo | nativo + wasm | std, math | cherry3d.core, cherry3d.geometry, cherry3d.material, cherry3d.resource, math | verify |
| cherry3d.shader | pkg/cherry3d/shader | núcleo | nativo + wasm | std, shader | shader | verify |
| cherry3d.spikes | pkg/cherry3d/spikes | test-only | nativo + wasm | std | — | — |
| cherry3d.testing | pkg/cherry3d/testing | test-only | nativo + wasm | std, gpu, image | gpu, image, cherry3d.core, cherry3d.scene, cherry3d.geometry, cherry3d.material, cherry3d.resource, cherry3d.render, cherry3d.render.cpu, math | verify, cherry3d.animation, cherry3d.loaders.gltf |
| cherry3d.video | pkg/cherry3d/video | núcleo | nativo + wasm | render.cpu, render, scene, image (std.sys acotado) | image, cherry3d.core, cherry3d.render, cherry3d.render.cpu, cherry3d.render.post, cherry3d.render.pt, cherry3d.scene, cherry3d.geometry, cherry3d.material, cherry3d.resource, cherry3d.loaders.gltf, math | verify |
| core_probe | examples/core-probe | app | wasm32 | core, scene, geometry, material, resource, render, render.cpu | cherry3d.core, cherry3d.scene, cherry3d.geometry, cherry3d.material, cherry3d.resource, cherry3d.render, cherry3d.render.cpu, math | — |
| data_smoke | examples/data-smoke | app | nativo | cherry3d.core, resource, geometry, material | cherry3d.core, cherry3d.geometry, cherry3d.material, cherry3d.resource, cherry3d.scene, math | — |
| film_sample | tools/mcp/sample-film | app | nativo + wasm | cherry3d.video, render.cpu | cherry3d.video, cherry3d.render, cherry3d.render.cpu, cherry3d.geometry, cherry3d.core, math | — |
| geometry_gallery | examples/geometry-gallery | app | nativo | cherry3d.core, geometry | cherry3d.core, cherry3d.geometry, math | — |
| gltf_bench | examples/gltf-bench | app | nativo | loaders.gltf | cherry3d.loaders.gltf, cherry3d.pick | — |
| native_cli | examples/native-cli | app | nativo | host.native, testing, render.cpu | image, cherry3d.host.native, cherry3d.testing, cherry3d.render.cpu, cherry3d.video, cherry3d.loaders.gltf, cherry3d.loaders.textures, cherry3d.render, cherry3d.render.exact, cherry3d.geometry, cherry3d.material, cherry3d.resource, cherry3d.scene, math | — |
| native_viewer | examples/native-viewer | app | nativo | host.native, testing, render.cpu | cherry3d.host.native, cherry3d.testing, cherry3d.render.cpu, cherry3d.render | — |
| pt_showcase | examples/pt-showcase | núcleo | nativo | render.pt, video, render.cpu, loaders.gltf | cherry3d.core, cherry3d.scene, cherry3d.geometry, cherry3d.material, cherry3d.resource, cherry3d.render, cherry3d.render.cpu, cherry3d.render.post, cherry3d.render.pt, cherry3d.loaders.gltf, cherry3d.loaders.textures, cherry3d.animation, cherry3d.video, math | — |
| pt_showcase_cli | examples/pt-showcase-cli | app | nativo | render.pt, video, render.cpu, loaders.gltf | pt_showcase, cherry3d.render, cherry3d.render.pt, cherry3d.loaders.textures | — |
| scene_render | examples/scene-render | app | nativo | cherry3d.*, math, image | cherry3d.core, cherry3d.scene, cherry3d.geometry, cherry3d.material, cherry3d.resource, cherry3d.render, cherry3d.render.cpu, math, image | — |
| secret_tunnel | films/secret-tunnel | app | nativo + wasm | cherry3d.video, render.cpu, scene | cherry3d.video, cherry3d.render, cherry3d.render.cpu, cherry3d.scene, cherry3d.geometry, cherry3d.material, cherry3d.resource, math | — |
| showcase | films/showcase | app | nativo + wasm | video, render.cpu, render.post, loaders.gltf | cherry3d.video, cherry3d.render, cherry3d.render.cpu, cherry3d.render.post, cherry3d.scene, cherry3d.geometry, cherry3d.material, cherry3d.resource, cherry3d.loaders.gltf, cherry3d.loaders.textures, cherry3d.animation, math | — |
| showcase_pt | films/showcase-pt | app | nativo | render.pt, video, render.cpu, loaders.gltf | pt_showcase, cherry3d.video, cherry3d.render, cherry3d.render.cpu, cherry3d.render.pt, cherry3d.material, cherry3d.resource, cherry3d.loaders.gltf, cherry3d.loaders.textures, cherry3d.core, math | — |
| wasm_smoke | examples/wasm-smoke | app | wasm32 | cherry3d.core | cherry3d.core | — |
| web_core | examples/web-core | app | wasm32 | geometry, controls, pick, render, math | cherry3d.geometry, cherry3d.controls, cherry3d.pick, cherry3d.render, math | — |
| web_gltf | examples/web-gltf | app | wasm32 | loaders.gltf, host.web.gl, render, math | cherry3d.host.web.gl, cherry3d.render, cherry3d.render.cpu, cherry3d.geometry, cherry3d.loaders.gltf, cherry3d.core, math | — |
| web_gltf_lite | examples/web-gltf-lite | app | wasm32 | loaders.gltf, loaders.textures, host.web.gl, geometry, controls | cherry3d.loaders.textures, cherry3d.render.cpu, cherry3d.material, cherry3d.host.web.gl, cherry3d.loaders.gltf, cherry3d.geometry, cherry3d.controls, cherry3d.pick, cherry3d.render, math | — |
| web_instanced | examples/web-instanced | app | wasm32 | host.web.gl, geometry, render, math | cherry3d.host.web.gl, cherry3d.render, cherry3d.render.cpu, cherry3d.geometry, cherry3d.core, math | — |
| web_many | examples/web-many | app | wasm32 | host.web.gl, geometry, render, math | cherry3d.host.web.gl, cherry3d.render, cherry3d.render.cpu, cherry3d.geometry, cherry3d.core, math | — |
| web_probe | examples/web-probe | app | wasm32 | cherry3d.host.web | cherry3d.host.web, cherry3d.core, cherry3d.render, cherry3d.render.cpu, math, image | — |
| web_runtime | examples/web-runtime | app | wasm32 | geometry, controls, pick, scene, render, math | cherry3d.host.web.gl, cherry3d.loaders.gltf, cherry3d.loaders.textures, cherry3d.render.cpu, cherry3d.render.post, cherry3d.material, cherry3d.geometry, cherry3d.controls, cherry3d.pick, cherry3d.scene, cherry3d.render, math | — |
| web_scene | examples/web-scene | app | wasm32 | host.web.gl, geometry, render.cpu | cherry3d.host.web.gl, cherry3d.render, cherry3d.render.cpu, cherry3d.render.gpu, cherry3d.geometry, cherry3d.core, math | — |
| web_shadow | examples/web-shadow | app | wasm32 | host.web.gl, geometry, render, math | cherry3d.host.web.gl, cherry3d.render, cherry3d.render.cpu, cherry3d.geometry, cherry3d.core, math | — |
| web_wgpu | examples/web-wgpu | app | wasm32 | host.web.wgpu, render.gpu, math | cherry3d.host.web.wgpu, cherry3d.render.gpu | — |
