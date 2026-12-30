import type { Bridge } from './index.js';

export type Vec2 = [number, number];
export type Vec3 = [number, number, number];
export type Color = Vec3 | [number, number, number, number];
export type CameraSpec = { position?: Vec3; target?: Vec3; fov?: number; near?: number; far?: number };
export type LightSpec = {
  ambient?: Vec3;
  direction?: Vec3;
  color?: Vec3;
  clear?: Vec3;
  cascades?: number;
  envIntensity?: number;
};
export type PointLightSpec = {
  position?: Vec3;
  direction?: Vec3;
  color?: Vec3;
  range?: number;
  spot?: boolean;
  coneCos?: number;
  penumbraCos?: number;
  shadow?: boolean;
};
export type GeometrySpec =
  | number
  | { box: Vec3 }
  | { sphere: [radius?: number, widthSegments?: number, heightSegments?: number] }
  | { plane: Vec2 }
  | { custom: { positions: Float32Array | number[]; normals: Float32Array | number[];
      indices: Uint32Array | number[] } };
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
  /** Defaults to `./dist/cherry3d-web.wasm` next to this module. */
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
  animate?: (time: number, app: Cherry3D) => void;
  onPick?: (meshId: number | null) => void;
  autoStart?: boolean;
};

export interface MeshHandle {
  readonly id: number;
  position: Vec3;
  rotation: Vec3;
  scale: Vec3;
  visible: boolean;
  /** 16 column-major f32 words (model matrix). */
  matrix: ArrayLike<number>;
  setColor(color: Color): void;
  dispose(): void;
}

export interface Camera {
  position: Vec3;
  target: Vec3;
  /** Vertical field of view in radians. */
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
  geometry(spec: GeometrySpec): number;
  material(color?: Color): number;
  mesh(spec?: MeshSpec): MeshHandle;
  light(spec?: LightSpec): void;
  pointLight(spec?: PointLightSpec): number;
  camera: Camera;
  /** Thousands of objects in the Blood mesh store (`CROWD_MOVE`=1, `CROWD_GLASS`=4). */
  crowd(count: number, flags?: number): void;
  clip: number;
  readonly clipCount: number;
  post: PostSpec;
  animate?: (time: number, app: Cherry3D) => void;
  onPick?: (meshId: number | null) => void;
  /** Runs the animation callback and exactly one JS->wasm frame call. */
  frame(time?: number): object;
  pause(): void;
  resume(): void;
  resize(width: number, height: number): void;
  dispose(): void;
  whenReady(): Promise<void>;
}

/** Mounts a scene on `canvas` with relative wasm/worker URLs and no bundler config. */
export function createScene(canvas: HTMLCanvasElement, options?: SceneOptions): Promise<Cherry3D>;
