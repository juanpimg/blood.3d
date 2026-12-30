# Política de seguridad · cherry3d

## Loaders de datos no confiables

Todos los parsers binarios y de texto (`cherry3d.loaders.gltf`, `cherry3d.loaders.formats`, `cherry3d.loaders.textures`) siguen estas reglas:

1. **Sin `panic` / trap ante entrada corrupta:** toda cabecera truncada, longitud negativa, índice fuera de rango o variante no soportada devuelve un error tipado (`docs/errors.md`, `C3D-0040..0084`, incluidos los códecs Draco/KTX2 `C3D-0081`/`0082`).
2. **Validación estricta antes de asignar:** dimensiones, conteos de triángulos/accessors y tamaños de buffer se comprueban contra `bytes.len()` antes de reservar memoria.
3. **Presupuesto de recursos:** `AssetStore` y `MemoryBudget` acotan los bytes residentes y permiten cancelación cooperativa (`CancelToken`).

## Reporte de vulnerabilidades

Abre un aviso privado en GitHub Security Advisories del repositorio `juanpimg/cherry3d` indicando el formato afectado, un payload mínimo reproducible y el código `C3D` o traza observada.
