import type { Bridge } from './index.js';

export type Vec2 = [number, number];
export type Vec3 = [number, number, number];
/** Linear RGBA array `[r, g, b]` / `[r, g, b, a]`, or a number/`'#rrggbb'`
 *  sRGB colour converted to linear (three.js `Color.setHex` semantics). */
export type Color = Vec3 | [number, number, number, number] | number | string;
export type CameraSpec = { position?: Vec3; target?: Vec3; fov?: number; near?: number; far?: number };
export type LightSpec = {
  ambient?: Vec3;
  /** Direction from the surface towards the light (e.g. `[0.4, 0.8, 0.5]`). */
  direction?: Vec3;
  color?: Vec3;
  clear?: Vec3;
  /** Directional shadow cascades (0..2); requires the full runtime. */
  cascades?: number;
  /** HDR environment intensity; requires the full or glTF runtime. */
  envIntensity?: number;
};
export type PointLightSpec = {
  position?: Vec3;
  /** Direction the spot shines (default `[0, -1, 0]`, like three.js SpotLight).
   *  Incompatible with the initial 0.1.0 API, which stored target->light. */
  direction?: Vec3;
  color?: Vec3;
  range?: number;
  spot?: boolean;
  coneCos?: number;
  penumbraCos?: number;
  /** Up to 4 spot shadows and 1 point shadow fit the atlas (C3D-0085). */
  shadow?: boolean;
};
export type GeometrySpec =
  | number
  | { box: Vec3 }
  | { sphere: [radius?: number, widthSegments?: number, heightSegments?: number] }
  | { plane: Vec2 }
  | { custom: { positions: Float32Array | number[]; normals: Float32Array | number[];
      indices: Uint32Array | number[] } }; // shared 8192 f32 / 6144 u32 scratch
export type MeshSpec = {
  geometry?: GeometrySpec;
  material?: number;
  color?: Color;
  size?: Vec3;
  box?: Vec3;
  sphere?: [radius?: number, widthSegments?: number, heightSegments?: number];
  plane?: Vec2;
  custom?: { positions: Float32Array | number[]; normals: Float32Array | number[];
    indices: Uint32Array | number[] };
  position?: Vec3;
  rotation?: Vec3;
  scale?: Vec3;
  matrix?: ArrayLike<number>;
  visible?: boolean;
};
export type InstancesSpec = {
  /** Geometry id or spec; `{ box: [1, 1, 1] }` by default. */
  geometry?: GeometrySpec;
  /** Default material id, or a new material with `color` is created. */
  material?: number;
  color?: Color;
  /** Integer 0..1048576 (MeshStore capacity). */
  count?: number;
};
export type PostSpec = {
  hdr?: boolean;
  bloom?: boolean;
  ssao?: boolean;
  fxaa?: boolean;
  taa?: boolean;
  dof?: boolean;
  msaa?: boolean;
  tonemap?: 'neutral' | 'aces' | 'agx' | number;
  exposure?: number;
  bloomThreshold?: number;
  bloomStrength?: number;
  ssaoIntensity?: number;
};
export type SceneOptions = {
  /** Defaults to `./dist/cherry3d-<variant>.wasm` next to this module. */
  wasmUrl?: string | URL;
  /** glTF 2.0 GLB loaded before the first frame. */
  gltf?: string | URL;
  /** Equirectangular HDR environment loaded before the first frame. */
  env?: string | URL;
  backend?: 'webgl2' | 'webgpu';
  camera?: CameraSpec;
  light?: LightSpec;
  post?: PostSpec;
  crowd?: number | { count: number; flags?: number };
  /** Loads the full runtime for `app.instances()`. */
  instances?: boolean;
  animate?: (time: number, app: Cherry3D) => void;
  onPick?: (meshId: number | null) => void;
  autoStart?: boolean;
};
export type AxisVec3 = [number, number, number] & { x: number; y: number; z: number };

export interface MeshHandle {
  readonly id: number;
  /** Mutable; `position.x = 1` and `position[1] = 1` update the matrix. */
  position: AxisVec3;
  rotation: AxisVec3;
  scale: AxisVec3;
  visible: boolean;
  /** 16 column-major f32 words (model matrix). Read returns a copy. */
  matrix: ArrayLike<number>;
  setColor(color: Color): void;
  /** Frees the slot and its unused geometry/material. Old handles throw on use. */
  dispose(): void;
}
export interface InstancesHandle {
  readonly count: number;
  readonly geometry: number;
  readonly material: number;
  /** 16 column-major matrix words (same layout as `THREE.Matrix4.elements`). */
  setMatrix(index: number, matrix: ArrayLike<number>): void;
  /** Per-instance linear RGBA; hex strings/numbers convert from sRGB. */
  setColor(index: number, color: Color): void;
  /** Removes this range from the MeshStore; later handles shift down. */
  dispose(): void;
}
export interface Camera {
  position: Vec3;
  target: Vec3;
  /** Vertical field of view in radians, `(0, π)`; degrees are rejected clearly. */
  fov: number;
  near: number;
  far: number;
  set(spec: CameraSpec): void;
}
/** Thin typed view of the wasm state. All scene logic stays in Blood. */
export interface Cherry3D {
  readonly bridge: Bridge;
  readonly backend?: 'webgpu' | 'webgl2';
  readonly frames: number;
  sf(): Float32Array;
  si(): Uint32Array;
  df(): Float32Array;
  /** Explicit geometry stays pinned until `disposeGeometry(id)`. */
  geometry(spec: GeometrySpec): number;
  /** Explicit material stays pinned until `disposeMaterial(id)`. */
  material(color?: Color): number;
  /** Built-in geometries are shared; mesh dispose frees only implicit resources. */
  mesh(spec?: MeshSpec): MeshHandle;
  /** InstancedMesh equivalent backed by the Blood MeshStore (full runtime). */
  instances(spec?: InstancesSpec): InstancesHandle;
  /** Frees an explicit geometry; throws if a mesh/instances handle still uses it. */
  disposeGeometry(id: number): void;
  /** Frees an explicit material; throws if a mesh/instances handle still uses it. */
  disposeMaterial(id: number): void;
  light(spec?: LightSpec): void;
  pointLight(spec?: PointLightSpec): number;
  camera: Camera;
  /** Stress scene in the MeshStore; changing n reuses resources, 0 clears it. */
  crowd(count: number, flags?: number): void;
  /** Integer clip index in `0..clipCount-1`. */
  clip: number;
  readonly clipCount: number;
  post: PostSpec;
  animate?: (time: number, app: Cherry3D) => void;
  onPick?: (meshId: number | null) => void;
  /** Runs the animation callback and exactly one JS->wasm frame call. */
  frame(time?: number): object;
  pause(): void;
  resume(): void;
  /** Finite positive CSS width/height; backing store follows on next frame. */
  resize(width: number, height: number): void;
  /** Idempotent; frame()/resume() afterwards throw a clear error. */
  dispose(): void;
  whenReady(): Promise<void>;
}

/** Mounts a scene on `canvas` with relative wasm/worker URLs and no bundler config.
 *  Plain `createScene(canvas)` loads the minimal core variant: point lights,
 *  post-processing, crowd and instances throw a clear error telling which
 *  option to pass (`{ pointLight: true }`, `{ post: true }`, `{ crowd: true }`,
 *  `{ instances: true }`). */
export function createScene(canvas: HTMLCanvasElement, options?: SceneOptions): Promise<Cherry3D>;
