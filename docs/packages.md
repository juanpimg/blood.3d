# Paquetes

Tabla generada por `tools/gen-packages.sh` desde los `package.blood`
y `docs/package-meta.tsv`. No editar a mano.

| Package | Path | Layer | Target | Runtime | Deps | Test deps |
|---|---|---|---|---|---|---|
| asset_peak | examples/asset-peak | app | nativo | loaders.gltf | blood3d.loaders.gltf, blood3d.loaders.io | — |
| bindings.basisu | pkg/bindings.basisu | bindings | nativo | core | blood3d.loaders.textures, blood3d.loaders.gltf | — |
| bindings.draco | pkg/bindings.draco | bindings | nativo | core | blood3d.loaders.gltf | — |
| blood3d.animation | pkg/blood3d/animation | núcleo | nativo + wasm | math | math | — |
| blood3d.assets | pkg/blood3d/assets | núcleo | nativo + wasm | core | blood3d.core | verify |
| blood3d.bench | bench | app | nativo | std | blood3d.core, blood3d.testing, blood3d.scene, blood3d.geometry, blood3d.material, blood3d.resource, blood3d.render, blood3d.render.cpu, blood3d.loaders.gltf, blood3d.loaders.io, math, blood3d.pick, blood3d.render.post | — |
| blood3d.controls | pkg/blood3d/controls | núcleo | nativo + wasm | math | math | verify |
| blood3d.core | pkg/blood3d/core | núcleo | nativo + wasm | std | — | verify |
| blood3d.debug | pkg/blood3d/debug | núcleo | nativo + wasm | std, math | blood3d.core, blood3d.geometry, blood3d.material, math | verify |
| blood3d.geometry | pkg/blood3d/geometry | núcleo | nativo + wasm | std, math, blood3d.core, blood3d.resource | blood3d.core, blood3d.resource, math | verify |
| blood3d.host.native | pkg/blood3d/host.native | host | nativo | core, render | blood3d.core, blood3d.render | verify |
| blood3d.host.web | pkg/blood3d/host.web | host | wasm32 | std (FFI) | — | — |
| blood3d.host.web.audio | pkg/blood3d/host.web.audio | host | wasm32 | core | blood3d.core | — |
| blood3d.host.web.dom | pkg/blood3d/host.web.dom | host | wasm32 | core | blood3d.core | — |
| blood3d.host.web.gl | pkg/blood3d/host.web/gl | host | wasm32 | core, render, math (FFI) | blood3d.core, blood3d.render, blood3d.render.gpu, math | — |
| blood3d.host.web.wgpu | pkg/blood3d/host.web.wgpu | host | wasm32 | render.gpu (FFI) | blood3d.render.gpu | — |
| blood3d.host.web.xr | pkg/blood3d/host.web.xr | host | wasm32 | core | blood3d.core | — |
| blood3d.loaders.formats | pkg/blood3d/loaders/formats | núcleo | nativo + wasm | core | blood3d.core | verify |
| blood3d.loaders.gltf | pkg/blood3d/loaders/gltf | núcleo | nativo + wasm | core, math, std.json | blood3d.core, blood3d.geometry, blood3d.material, blood3d.resource, blood3d.scene, blood3d.loaders.textures, image, math | — |
| blood3d.loaders.io | pkg/blood3d/loaders/io | núcleo | nativo + wasm | core, math, std.sys | blood3d.loaders.gltf, math | — |
| blood3d.loaders.textures | pkg/blood3d/loaders/textures | núcleo | nativo + wasm | core | blood3d.core, blood3d.resource | verify |
| blood3d.material | pkg/blood3d/material | núcleo | nativo + wasm | std, color, blood3d.core, blood3d.resource | blood3d.core, blood3d.resource, color | verify |
| blood3d.physics | pkg/blood3d.physics | núcleo | nativo + wasm | core | — | — |
| blood3d.pick | pkg/blood3d/pick | núcleo | nativo + wasm | std, math, scene | blood3d.core, blood3d.scene, math | verify |
| blood3d.render | pkg/blood3d/render | núcleo | nativo + wasm | std | — | — |
| blood3d.render.cpu | pkg/blood3d/render/cpu | núcleo | nativo + wasm | std, math | blood3d.render, blood3d.core, blood3d.geometry, blood3d.material, blood3d.resource, blood3d.scene, blood3d.render.post, math | verify |
| blood3d.render.exact | pkg/blood3d/render/exact | núcleo | nativo + wasm | std, math, core, render, render.cpu, geometry, material, scene, resource | math, blood3d.core, blood3d.render, blood3d.render.cpu, blood3d.geometry, blood3d.material, blood3d.scene, blood3d.resource | verify |
| blood3d.render.gpu | pkg/blood3d/render/gpu | núcleo | nativo + wasm | core, render, gpu, math | blood3d.core, blood3d.render, gpu, math | — |
| blood3d.render.post | pkg/blood3d/render/post | núcleo | nativo + wasm | core, render, render.gpu | blood3d.core, blood3d.render, blood3d.render.gpu | verify |
| blood3d.render.pt | pkg/blood3d/render/pt | núcleo | nativo + wasm | render.cpu, render.post, pick, core | blood3d.core, blood3d.geometry, blood3d.material, blood3d.scene, blood3d.render, blood3d.render.cpu, blood3d.render.post, blood3d.resource, blood3d.pick, math | verify |
| blood3d.render.pt.gpu | pkg/blood3d/render/pt/gpu | núcleo | nativo + wasm | core, render, render.pt, math | blood3d.core, blood3d.render, blood3d.render.pt, math | verify |
| blood3d.resource | pkg/blood3d/resource | núcleo | nativo + wasm | std, blood3d.core | blood3d.core | verify |
| blood3d.scene | pkg/blood3d/scene | núcleo | nativo + wasm | std, math | blood3d.core, blood3d.geometry, blood3d.material, blood3d.resource, math | verify |
| blood3d.shader | pkg/blood3d/shader | núcleo | nativo + wasm | std, shader | shader | verify |
| blood3d.spikes | pkg/blood3d/spikes | test-only | nativo + wasm | std | — | — |
| blood3d.testing | pkg/blood3d/testing | test-only | nativo + wasm | std, gpu, image | gpu, image, blood3d.core, blood3d.scene, blood3d.geometry, blood3d.material, blood3d.resource, blood3d.render, blood3d.render.cpu, math | verify, blood3d.animation, blood3d.loaders.gltf |
| blood3d.video | pkg/blood3d/video | núcleo | nativo + wasm | render.cpu, render, scene, image (std.sys acotado) | image, blood3d.core, blood3d.render, blood3d.render.cpu, blood3d.render.post, blood3d.render.pt, blood3d.scene, blood3d.geometry, blood3d.material, blood3d.resource, blood3d.loaders.gltf, math | verify |
| core_probe | examples/core-probe | app | wasm32 | core, scene, geometry, material, resource, render, render.cpu | blood3d.core, blood3d.scene, blood3d.geometry, blood3d.material, blood3d.resource, blood3d.render, blood3d.render.cpu, math | — |
| data_smoke | examples/data-smoke | app | nativo | blood3d.core, resource, geometry, material | blood3d.core, blood3d.geometry, blood3d.material, blood3d.resource, blood3d.scene, math | — |
| film_sample | tools/mcp/sample-film | app | nativo + wasm | blood3d.video, render.cpu | blood3d.video, blood3d.render, blood3d.render.cpu, blood3d.geometry, blood3d.core, math | — |
| geometry_gallery | examples/geometry-gallery | app | nativo | blood3d.core, geometry | blood3d.core, blood3d.geometry, math | — |
| gltf_bench | examples/gltf-bench | app | nativo | loaders.gltf | blood3d.loaders.gltf | — |
| native_cli | examples/native-cli | app | nativo | host.native, testing, render.cpu | image, blood3d.host.native, blood3d.testing, blood3d.render.cpu, blood3d.video, blood3d.loaders.gltf, blood3d.loaders.textures, blood3d.render, blood3d.render.exact, blood3d.geometry, blood3d.material, blood3d.resource, blood3d.scene | — |
| native_viewer | examples/native-viewer | app | nativo | host.native, testing, render.cpu | blood3d.host.native, blood3d.testing, blood3d.render.cpu | — |
| pt_showcase | examples/pt-showcase | app | nativo | render.pt, video, render.cpu, loaders.gltf | blood3d.core, blood3d.scene, blood3d.geometry, blood3d.material, blood3d.resource, blood3d.render, blood3d.render.cpu, blood3d.render.post, blood3d.render.pt, blood3d.loaders.gltf, blood3d.loaders.textures, blood3d.animation, blood3d.video, math | — |
| scene_render | examples/scene-render | app | nativo | blood3d.*, math, image | blood3d.core, blood3d.scene, blood3d.geometry, blood3d.material, blood3d.resource, blood3d.render, blood3d.render.cpu, math, image | — |
| secret_tunnel | films/secret-tunnel | app | nativo + wasm | blood3d.video, render.cpu, scene | blood3d.video, blood3d.render, blood3d.render.cpu, blood3d.scene, blood3d.geometry, blood3d.material, blood3d.resource, math | — |
| showcase | films/showcase | app | nativo + wasm | video, render.cpu, render.post, loaders.gltf | blood3d.video, blood3d.render, blood3d.render.cpu, blood3d.render.post, blood3d.scene, blood3d.geometry, blood3d.material, blood3d.resource, blood3d.loaders.gltf, blood3d.loaders.textures, blood3d.animation, math | — |
| showcase_pt | films/showcase-pt | app | nativo | render.pt, video, render.cpu, loaders.gltf | pt_showcase, blood3d.video, blood3d.render, blood3d.render.cpu, blood3d.render.pt, blood3d.material, blood3d.resource, blood3d.loaders.gltf, blood3d.loaders.textures, math | — |
| wasm_smoke | examples/wasm-smoke | app | wasm32 | blood3d.core | blood3d.core | — |
| web_gltf | examples/web-gltf | app | wasm32 | loaders.gltf, host.web.gl, render, math | blood3d.host.web.gl, blood3d.render, blood3d.render.cpu, blood3d.geometry, blood3d.loaders.gltf, blood3d.core, math | — |
| web_instanced | examples/web-instanced | app | wasm32 | host.web.gl, geometry, render, math | blood3d.host.web.gl, blood3d.render, blood3d.render.cpu, blood3d.geometry, blood3d.core, math | — |
| web_many | examples/web-many | app | wasm32 | host.web.gl, geometry, render, math | blood3d.host.web.gl, blood3d.render, blood3d.render.cpu, blood3d.geometry, blood3d.core, math | — |
| web_probe | examples/web-probe | app | wasm32 | blood3d.host.web | blood3d.host.web, blood3d.core, blood3d.render, blood3d.render.cpu, math, image | — |
| web_scene | examples/web-scene | app | wasm32 | host.web.gl, geometry, render.cpu | blood3d.host.web.gl, blood3d.render, blood3d.render.cpu, blood3d.render.gpu, blood3d.geometry, blood3d.core, math | — |
| web_shadow | examples/web-shadow | app | wasm32 | host.web.gl, geometry, render, math | blood3d.host.web.gl, blood3d.render, blood3d.render.cpu, blood3d.geometry, blood3d.core, math | — |
| web_wgpu | examples/web-wgpu | app | wasm32 | host.web.wgpu, render.gpu, math | blood3d.host.web.wgpu, blood3d.render.gpu | — |
