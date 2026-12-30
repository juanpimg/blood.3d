/// Mínimo puente WebGL2 (y WebGPU opcional) para el runtime wasm de cherry3d.

export interface Bridge {
  /** Exportaciones crudas del módulo wasm (para diagnóstico y benchmarks). */
  readonly exports: WebAssembly.Exports;
  /** Direcciones de los bloques de estado en memoria wasm. */
  readonly state: { sf: number; si: number; ev: number; out: number;
    df: number; du: number; db: number };
  /** Activa el camino de imports GL para comparar con el búfer lineal. */
  setImports(enabled: boolean): void;
  /** Ejecuta un frame completo (wasm + comandos GL); `time` en segundos. */
  frame(time?: number): number;
  /** Detiene o reanuda el bucle de render. */
  pause(): void;
  resume(): void;
  /** Libera rAF, listeners, recursos GL y memoria wasm. */
  dispose(): void;
  /** `'webgpu'`, o `'webgl2'` tras ceder desde WebGPU; ausente si se montó en WebGL2. */
  readonly backend?: 'webgpu' | 'webgl2';
  /** Canvas que se está dibujando (solo cuando se pidió WebGPU). */
  readonly canvas?: HTMLCanvasElement;
  /** Solo en WebGPU: adaptador que está dibujando. */
  readonly adapter?: { vendor: string; architecture: string; description: string; isFallback: boolean };
  /** Solo en WebGPU: píxeles RGBA del frame recién enviado. Llamar en la misma tarea que `frame`. */
  readPixels?(): Promise<Uint8ClampedArray>;
}

/** Carga el wasm, opcionalmente un GLB y un HDR equirectangular, y arranca el bucle de render.
 *  `canvas.dataset.aniso` solicita anisotropía (por defecto 1, como three.js).
 *  `canvas.dataset.backend = 'webgpu'` pide WebGPU; sin adaptador, o si la escena
 *  usa efectos que WebGPU aún no dibuja (LOD, partículas, SSR, sondas GI;
 *  `WG_NO_EFFECTS`), se avisa por consola y se usa WebGL2. Post-proceso,
 *  primitivas instanciadas, materiales `KHR_materials_*` y luces con atlas de
 *  sombras sí se dibujan en WebGPU. Si WebGPU ya había dibujado, el canvas se
 *  sustituye por un clon (`bridge.canvas`) y se emite `cherry3d:fallback`.
 *  Los GLB con Draco o KTX2 descargan `cherry3d-draco.wasm` / `cherry3d-ktx2.wasm`
 *  hermanos de `wasmUrl` solo cuando el modelo los necesita. */
export function mount(canvas: HTMLCanvasElement, wasmUrl: string | URL, gltfUrl?: string | URL,
  envUrl?: string | URL): Promise<Bridge>;
