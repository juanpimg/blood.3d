# Decisión Q-08 · Concurrencia en wasm y fallback single-thread (M22)

- **Decisión:** El núcleo de `cherry3d.assets` y el scheduler (`TaskScheduler`,
  `FrameUploadBudget`, `CancelToken`, `ChunkedReader`) operan de forma
  determinista en **modo cooperativo single-thread** tanto en `wasm32` sin
  `SharedArrayBuffer` (COOP/COEP deshabilitado en hosts estáticos como
  Cloudflare Pages / GitHub Pages) como en nativo.
- **Motivo:** En navegadores sin cabeceras COOP/COEP estrictas no existe memoria
  compartida entre Web Workers; exigir `atomics`/`pthread` bloquearía la demo
  web y los ejemplos wasm. El reparto por presupuesto de frame
  (`max_upload_bytes_per_frame`, `max_work_units_per_frame`) evita bloqueos del
  hilo principal mientras mantiene 0 trabajo huérfano al cerrar (`shutdown()`).
- **Extensión nativa:** Los hosts nativos pueden ejecutar decodificación paralela
  sobre `std.tasks` y entregar los buffers terminados al `TaskScheduler`.
