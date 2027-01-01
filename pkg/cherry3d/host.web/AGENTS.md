# AGENTS · cherry3d.host.web

El puente entre Blood y el navegador: los imports que el wasm espera del host.

## Qué es

```blood
extern service Js {
    fn log(s: [u8]) = "js_log";
    fn now_ms() -> f64 = "js_now_ms";
}
```

El linker deja esos símbolos **sin definir** (`--allow-undefined` en
`common: Link { ld_flags: [...] }`), así que el módulo los importa del host. El
loader (`bench/browser/cherry3d-loader.js`) es el único lugar que conoce el DOM.

## Cómo se usa

El paquete que hace `provide { Js }` **debe declarar su propio bloque `ffi`** con
los símbolos y `--allow-undefined`, y declarar la dependencia con
`allow_ffi: true`. Ver `examples/web-probe/package.blood`.

Los `@export("nombre")` son la otra dirección: JS llama a Blood.

## Reglas del ABI (verificadas)

1. `u32` llega a JS como Number **con signo**: aplica `>>> 0`.
2. `u64` llega como `BigInt`.
3. Cualquier `memory.grow` invalida las vistas: **reconstruye** la vista en cada
   llamada, no la caches.
4. `__wasm_call_ctors()` se llama una vez tras instanciar.
5. Para devolver un buffer: `@export` que devuelva `u32` (puntero) y JS lee
   `memory.buffer`.

## Evidencia

`bench/browser/bridge.html` ejecuta ida y vuelta y publica el resultado:

```json
{"engine":"cherry3d wasm bridge","boot_status":0,
 "log":["cherry3d: bridge up","cherry3d: clock ok"],
 "js_called_blood":42,"bridge_ok":true}
```

## Estado y deuda conocida

- Este paquete es el puente mínimo de `bench/browser` (sin JS de aplicación); el SDK web
  de producción vive en `js/web/index.js` (5084 B brotli, 1 llamada JS→wasm por
  frame) con backend WebGL2 por defecto y WebGPU opcional
  (`js/web/webgpu.js`), que ya dibuja luces con sombras, post-proceso,
  primitivas y materiales `KHR_materials_*`.
- `navigator.gpu` con SwiftShader no ofrece adaptador (`requestAdapter()` →
  `null`), pero con `--enable-unsafe-webgpu --enable-features=Vulkan` sobre la
  GPU real sí lo hay: el servicio `Wgpu` de `cherry3d.host.web.wgpu` ejecuta el
  tape de comandos desde wasm contra un adaptador real (`bench/browser/wgpu-host.js`,
  `bench/browser/webgpu-wasm.html`) y lee píxeles por buffer offscreen
  (`copyTextureToBuffer`). En el runtime web, LOD, partículas por compute y SSR son nativas y GI declina en
  WebGPU (`WG_NO_EFFECTS`) y vuelven a WebGL2.
