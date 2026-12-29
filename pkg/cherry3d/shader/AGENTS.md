# AGENTS · cherry3d.shader

WGSL como dato: descriptores de uniforms con el layout de WGSL, un `Program`
que delega en `pkg/shader` y el prelude mínimo de cherry.3d. Núcleo puro: solo
nombra `std` y `shader`.

## Mapa de ficheros

| Fichero | Qué contiene |
|---|---|
| `uniform.blood` | `UniformKind`, `Uniform`, `UniformsGroup`, `MAX_UNIFORM_BYTES` |
| `error.blood` | `ShaderError` (B3D-0072..0076) |
| `program.blood` | `Program` sobre `shader.Shader`, con `load`, `gpu`, `set`, `render_cpu` |
| `prelude.blood` | `PRELUDE`, `PRELUDE_VERSION`, `full_prelude()` |

## Invariantes

- **`Uniform`/`UniformsGroup` son datos (D-04).** Nombre, tipo, offset y tamaño.
  No hay objeto uniform mutable, ni tabla global, ni `Uniform` de three.js.
- **Layout de WGSL.** Escalar 4 B, `vec2f` 8 B, `vec3f`/`vec4f`/matrices 16 B de
  alineación; `mat3` cuesta 48 B (tres columnas de 16) y `mat4` 64 B. El `size()`
  del grupo siempre está redondeado a 16, pero el *end* interno no, así que un
  escalar deja un hueco de 4 B y no de 16 B.
- **`add` coloca en el siguiente offset alineado** y copia el nombre una vez
  (owned `str`). Falla con `DuplicateName` o `TooLarge`; en ambos casos el grupo
  queda como estaba.
- **`add_at` es estricto:** rechaza tamaño distinto de `kind.byte_size()`
  (`InvalidSize`, código `B3D-0072`), offset no alineado (`Misaligned`), solape
  (`Overlap`), nombre repetido (`DuplicateName`) y paso de `MAX_UNIFORM_BYTES`
  (`TooLarge`), y no muta nada al fallar. Todo el cálculo de rangos es `u64`,
  así que un offset cercano a `u32::MAX` devuelve `TooLarge` sin hacer trap.
- **Un texture/sampler ocupa 0 B de buffer** pero sí un slot: avanza el end un
  byte, así que dos bindings nunca comparten offset.
- **`Program` no reimplementa el intérprete.** `load`/`gpu` delegan en
  `shader.load_source`/`gpu_source` y `render_cpu` en `render_frame`. El prelude
  de cherry.3d se antepone al `source`, porque `pkg/shader` ya ensambla el suyo.

## Layouts

| Tipo | Tamaño |
|---|---|
| `Uniform` | nombre (24 B) + `kind` (1 B) + `offset` (4 B) + `size` (4 B) |
| `UniformsGroup` | `binding` + `Vec<Uniform>` + `end` |
| `MAX_UNIFORM_BYTES` | 65536 (límite de binding de WebGPU) |

## Cómo probar

```sh
export PATH="$HOME/.blood/bin:$PATH"
blood test pkg/cherry3d/shader
blood test pkg/cherry3d/shader -k uniform
blood check ; blood lint pkg
```

El test duro es `shader: uniform offsets follow WGSL alignment`: `time f32 @0`,
`resolution vec2f @8`, `eye vec3f @16`, `bias f32 @28`, `model mat4 @32`, grupo de
96 B, `offset_of("model") == 32`. Los errores negativos son offset 2 con `mat4`
(`Misaligned`), nombre repetido (`DuplicateName { name_len }`) y solape
(`Overlap`).
