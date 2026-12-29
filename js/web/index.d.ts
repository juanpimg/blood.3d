/// Mínimo puente WebGL2 para el runtime wasm de cherry3d.

export interface Bridge {
  /** Exportaciones crudas del módulo wasm (para diagnóstico y benchmarks). */
  readonly exports: WebAssembly.Exports;
  /** Direcciones de los cuatro bloques de estado en memoria wasm. */
  readonly state: { sf: number; si: number; ev: number; out: number };
  /** Activa el camino de imports GL para comparar con el búfer lineal. */
  setImports(enabled: boolean): void;
  /** Ejecuta un frame completo (wasm + comandos GL); devuelve palabras de comando. */
  frame(): number;
  /** Detiene o reanuda el bucle de render. */
  pause(): void;
  resume(): void;
  /** Libera rAF, listeners, recursos GL y memoria wasm. */
  dispose(): void;
}

/** Carga el wasm y arranca el bucle de render sobre `canvas`. */
export function mount(canvas: HTMLCanvasElement, wasmUrl: string | URL): Promise<Bridge>;
