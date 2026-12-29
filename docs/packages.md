# Paquetes

Tabla generada por `tools/gen-packages.sh` desde los `package.blood`
y `docs/package-meta.tsv`. No editar a mano.

| Package | Path | Layer | Target | Runtime | Deps | Test deps |
|---|---|---|---|---|---|---|
| asset_peak | examples/asset-peak | app | nativo | loaders.gltf | xerry3d.loaders.gltf, xerry3d.loaders.io | — |
| bindings.basisu | pkg/bindings.basisu | bindings | nativo | core | xerry3d.loaders.textures, xerry3d.loaders.gltf | — |
| bindings.draco | pkg/bindings.draco | bindings | nativo | core | xerry3d.loaders.gltf | — |
| core_probe | examples/core-probe | app | wasm32 | core, scene, geometry, material, resource, render, render.cpu | xerry3d.core, xerry3d.scene, xerry3d.geometry, xerry3d.material, xerry3d.resource, xerry3d.render, xerry3d.render.cpu, math | — |
| data_smoke | examples/data-smoke | app | nativo | xerry3d.core, resource, geometry, material | xerry3d.core, xerry3d.geometry, xerry3d.material, xerry3d.resource, xerry3d.scene, math | — |
| film_sample | tools/mcp/sample-film | app | nativo + wasm | xerry3d.video, render.cpu | xerry3d.video, xerry3d.render, xerry3d.render.cpu, xerry3d.geometry, xerry3d.core, math | — |
| geometry_gallery | examples/geometry-gallery | app | nativo | xerry3d.core, geometry | xerry3d.core, xerry3d.geometry, math | — |
| gltf_bench | examples/gltf-bench | app | nativo | loaders.gltf | xerry3d.loaders.gltf | — |
| native_cli | examples/native-cli | app | nativo | host.native, testing, render.cpu | image, xerry3d.host.native, xerry3d.testing, xerry3d.render.cpu, xerry3d.video, xerry3d.loaders.gltf, xerry3d.loaders.textures, xerry3d.render, xerry3d.render.exact, xerry3d.geometry, xerry3d.material, xerry3d.resource, xerry3d.scene | — |
| native_viewer | examples/native-viewer | app | nativo | host.native, testing, render.cpu | xerry3d.host.native, xerry3d.testing, xerry3d.render.cpu | — |
| pt_showcase | examples/pt-showcase | app | nativo | render.pt, video, render.cpu, loaders.gltf | xerry3d.core, xerry3d.scene, xerry3d.geometry, xerry3d.material, xerry3d.resource, xerry3d.render, xerry3d.render.cpu, xerry3d.render.post, xerry3d.render.pt, xerry3d.loaders.gltf, xerry3d.loaders.textures, xerry3d.animation, xerry3d.video, math | — |
| scene_render | examples/scene-render | app | nativo | xerry3d.*, math, image | xerry3d.core, xerry3d.scene, xerry3d.geometry, xerry3d.material, xerry3d.resource, xerry3d.render, xerry3d.render.cpu, math, image | — |
| secret_tunnel | films/secret-tunnel | app | nativo + wasm | xerry3d.video, render.cpu, scene | xerry3d.video, xerry3d.render, xerry3d.render.cpu, xerry3d.scene, xerry3d.geometry, xerry3d.material, xerry3d.resource, math | — |
| showcase | films/showcase | app | nativo + wasm | video, render.cpu, render.post, loaders.gltf | xerry3d.video, xerry3d.render, xerry3d.render.cpu, xerry3d.render.post, xerry3d.scene, xerry3d.geometry, xerry3d.material, xerry3d.resource, xerry3d.loaders.gltf, xerry3d.loaders.textures, xerry3d.animation, math | — |
| showcase_pt | films/showcase-pt | app | nativo | render.pt, video, render.cpu, loaders.gltf | pt_showcase, xerry3d.video, xerry3d.render, xerry3d.render.cpu, xerry3d.render.pt, xerry3d.material, xerry3d.resource, xerry3d.loaders.gltf, xerry3d.loaders.textures, math | — |
| wasm_smoke | examples/wasm-smoke | app | wasm32 | xerry3d.core | xerry3d.core | — |
| web_gltf | examples/web-gltf | app | wasm32 | loaders.gltf, host.web.gl, render, math | xerry3d.host.web.gl, xerry3d.render, xerry3d.render.cpu, xerry3d.geometry, xerry3d.loaders.gltf, xerry3d.core, math | — |
| web_instanced | examples/web-instanced | app | wasm32 | host.web.gl, geometry, render, math | xerry3d.host.web.gl, xerry3d.render, xerry3d.render.cpu, xerry3d.geometry, xerry3d.core, math | — |
| web_many | examples/web-many | app | wasm32 | host.web.gl, geometry, render, math | xerry3d.host.web.gl, xerry3d.render, xerry3d.render.cpu, xerry3d.geometry, xerry3d.core, math | — |
| web_probe | examples/web-probe | app | wasm32 | xerry3d.host.web | xerry3d.host.web, xerry3d.core, xerry3d.render, xerry3d.render.cpu, math, image | — |
| web_scene | examples/web-scene | app | wasm32 | host.web.gl, geometry, render.cpu | xerry3d.host.web.gl, xerry3d.render, xerry3d.render.cpu, xerry3d.render.gpu, xerry3d.geometry, xerry3d.core, math | — |
| web_shadow | examples/web-shadow | app | wasm32 | host.web.gl, geometry, render, math | xerry3d.host.web.gl, xerry3d.render, xerry3d.render.cpu, xerry3d.geometry, xerry3d.core, math | — |
| web_wgpu | examples/web-wgpu | app | wasm32 | host.web.wgpu, render.gpu, math | xerry3d.host.web.wgpu, xerry3d.render.gpu | — |
| xerry3d.animation | pkg/xerry3d/animation | núcleo | nativo + wasm | math | math | — |
| xerry3d.assets | pkg/xerry3d/assets | núcleo | nativo + wasm | core | xerry3d.core | verify |
| xerry3d.bench | bench | app | nativo | std | xerry3d.core, xerry3d.testing, xerry3d.scene, xerry3d.geometry, xerry3d.material, xerry3d.resource, xerry3d.render, xerry3d.render.cpu, xerry3d.loaders.gltf, xerry3d.loaders.io, math, xerry3d.pick, xerry3d.render.post | — |
| xerry3d.controls | pkg/xerry3d/controls | núcleo | nativo + wasm | math | math | verify |
| xerry3d.core | pkg/xerry3d/core | núcleo | nativo + wasm | std | — | verify |
| xerry3d.debug | pkg/xerry3d/debug | núcleo | nativo + wasm | std, math | xerry3d.core, xerry3d.geometry, xerry3d.material, math | verify |
| xerry3d.geometry | pkg/xerry3d/geometry | núcleo | nativo + wasm | std, math, xerry3d.core, xerry3d.resource | xerry3d.core, xerry3d.resource, math | verify |
| xerry3d.host.native | pkg/xerry3d/host.native | host | nativo | core, render | xerry3d.core, xerry3d.render | verify |
| xerry3d.host.web | pkg/xerry3d/host.web | host | wasm32 | std (FFI) | — | — |
| xerry3d.host.web.audio | pkg/xerry3d/host.web.audio | host | wasm32 | core | xerry3d.core | — |
| xerry3d.host.web.dom | pkg/xerry3d/host.web.dom | host | wasm32 | core | xerry3d.core | — |
| xerry3d.host.web.gl | pkg/xerry3d/host.web/gl | host | wasm32 | core, render, math (FFI) | xerry3d.core, xerry3d.render, xerry3d.render.gpu, math | — |
| xerry3d.host.web.wgpu | pkg/xerry3d/host.web.wgpu | host | wasm32 | render.gpu (FFI) | xerry3d.render.gpu | — |
| xerry3d.host.web.xr | pkg/xerry3d/host.web.xr | host | wasm32 | core | xerry3d.core | — |
| xerry3d.loaders.formats | pkg/xerry3d/loaders/formats | núcleo | nativo + wasm | core | xerry3d.core | verify |
| xerry3d.loaders.gltf | pkg/xerry3d/loaders/gltf | núcleo | nativo + wasm | core, math, std.json | xerry3d.core, xerry3d.geometry, xerry3d.material, xerry3d.resource, xerry3d.scene, xerry3d.loaders.textures, image, math | — |
| xerry3d.loaders.io | pkg/xerry3d/loaders/io | núcleo | nativo + wasm | core, math, std.sys | xerry3d.loaders.gltf, math | — |
| xerry3d.loaders.textures | pkg/xerry3d/loaders/textures | núcleo | nativo + wasm | core | xerry3d.core, xerry3d.resource | verify |
| xerry3d.material | pkg/xerry3d/material | núcleo | nativo + wasm | std, color, xerry3d.core, xerry3d.resource | xerry3d.core, xerry3d.resource, color | verify |
| xerry3d.physics | pkg/xerry3d.physics | núcleo | nativo + wasm | core | — | — |
| xerry3d.pick | pkg/xerry3d/pick | núcleo | nativo + wasm | std, math, scene | xerry3d.core, xerry3d.scene, math | verify |
| xerry3d.render | pkg/xerry3d/render | núcleo | nativo + wasm | std | — | — |
| xerry3d.render.cpu | pkg/xerry3d/render/cpu | núcleo | nativo + wasm | std, math | xerry3d.render, xerry3d.core, xerry3d.geometry, xerry3d.material, xerry3d.resource, xerry3d.scene, xerry3d.render.post, math | verify |
| xerry3d.render.exact | pkg/xerry3d/render/exact | núcleo | nativo + wasm | std, math, core, render, render.cpu, geometry, material, scene, resource | math, xerry3d.core, xerry3d.render, xerry3d.render.cpu, xerry3d.geometry, xerry3d.material, xerry3d.scene, xerry3d.resource | verify |
| xerry3d.render.gpu | pkg/xerry3d/render/gpu | núcleo | nativo + wasm | core, render, gpu, math | xerry3d.core, xerry3d.render, gpu, math | — |
| xerry3d.render.post | pkg/xerry3d/render/post | núcleo | nativo + wasm | core, render, render.gpu | xerry3d.core, xerry3d.render, xerry3d.render.gpu | verify |
| xerry3d.render.pt | pkg/xerry3d/render/pt | núcleo | nativo + wasm | render.cpu, render.post, pick, core | xerry3d.core, xerry3d.geometry, xerry3d.material, xerry3d.scene, xerry3d.render, xerry3d.render.cpu, xerry3d.render.post, xerry3d.resource, xerry3d.pick, math | verify |
| xerry3d.render.pt.gpu | pkg/xerry3d/render/pt/gpu | núcleo | nativo + wasm | core, render, render.pt, math | xerry3d.core, xerry3d.render, xerry3d.render.pt, math | verify |
| xerry3d.resource | pkg/xerry3d/resource | núcleo | nativo + wasm | std, xerry3d.core | xerry3d.core | verify |
| xerry3d.scene | pkg/xerry3d/scene | núcleo | nativo + wasm | std, math | xerry3d.core, xerry3d.geometry, xerry3d.material, xerry3d.resource, math | verify |
| xerry3d.shader | pkg/xerry3d/shader | núcleo | nativo + wasm | std, shader | shader | verify |
| xerry3d.spikes | pkg/xerry3d/spikes | test-only | nativo + wasm | std | — | — |
| xerry3d.testing | pkg/xerry3d/testing | test-only | nativo + wasm | std, gpu, image | gpu, image, xerry3d.core, xerry3d.scene, xerry3d.geometry, xerry3d.material, xerry3d.resource, xerry3d.render, xerry3d.render.cpu, math | verify, xerry3d.animation, xerry3d.loaders.gltf |
| xerry3d.video | pkg/xerry3d/video | núcleo | nativo + wasm | render.cpu, render, scene, image (std.sys acotado) | image, xerry3d.core, xerry3d.render, xerry3d.render.cpu, xerry3d.render.post, xerry3d.render.pt, xerry3d.scene, xerry3d.geometry, xerry3d.material, xerry3d.resource, xerry3d.loaders.gltf, math | verify |
