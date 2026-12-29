# AGENTS · cherry3d.host.native

Host nativo (M13): selección de backend (`wgpu-native` con degradación segura a
software headless cuando no hay Vulkan/Metal), configuración de superficie/vsync
y serialización de metadatos JSON de captura (`CaptureMeta`).

## Probar

```sh
blood test pkg/cherry3d/host.native
```
