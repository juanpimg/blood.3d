// Configuración experta de three.js r188 para los mismos escenarios.
// RawShaderMaterial con el GLSL ES 3.00 literal de cherry3d cuando los shaders
// son igualados; equivalente declarado cuando se usan materiales estándar.
import * as THREE from 'three';
import { IV, IF } from './gl-host.js';
import {
  W, H, CLEAR, LIGHT_DIR, LIGHT_COLOR, AMBIENT, ALBEDOS,
  VERT_ONE_MAT, VERT_SRC, FRAG_SRC, VERT_INSTANCED, FRAG_INSTANCED, syncGl,
} from './suite-common.js';

// three.js con glslVersion=GLSL3 añade `#version 300 es` por su cuenta.
const noVersion = (s) => s.replace(/^#version 300 es\s*/, '');

function makeRenderer(canvas) {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, alpha: false,
    depth: true, preserveDrawingBuffer: true, powerPreference: 'high-performance' });
  renderer.setPixelRatio(1);
  renderer.setSize(W, H, false);
  renderer.outputColorSpace = THREE.LinearSRGBColorSpace;
  renderer.toneMapping = THREE.NoToneMapping;
  renderer.setClearColor(new THREE.Color().setRGB(...CLEAR, THREE.LinearSRGBColorSpace), 1);
  renderer.info.autoReset = true;
  return renderer;
}

function makeCamera(cam) {
  const c = new THREE.PerspectiveCamera(cam.fov * 180 / Math.PI, W / H, cam.near, cam.far);
  c.position.set(...cam.eye);
  c.lookAt(...cam.target);
  c.updateMatrixWorld(true);
  return c;
}

function gridPosition(i, cols, count, step = 1.6) {
  const rows = Math.ceil(count / cols);
  const cx = i % cols, cz = Math.floor(i / cols);
  const halfW = (cols - 1) * 0.5, halfH = (rows - 1) * 0.5;
  return { cx, cz, x: (cx - halfW) * step, y: (cz % 2 === 0) ? 0.4 : 1.0,
           z: (cz - halfH) * step };
}

function mat4Mul(a, b) {
  const o = new Array(16).fill(0);
  for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) {
    let s = 0;
    for (let k = 0; k < 4; k++) s += a[k * 4 + r] * b[c * 4 + k];
    o[c * 4 + r] = s;
  }
  return o;
}

function translation(x, y, z) {
  return [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, x, y, z, 1];
}

function rotY(a) {
  const c = Math.cos(a), s = Math.sin(a);
  return [c, 0, -s, 0, 0, 1, 0, 0, s, 0, c, 0, 0, 0, 0, 1];
}

function rotX(a) {
  const c = Math.cos(a), s = Math.sin(a);
  return [1, 0, 0, 0, 0, c, s, 0, 0, -s, c, 0, 0, 0, 0, 1];
}

// Aproximación de BoxGeometry con índices Uint32 para todos los escenarios.
function boxGeometry() {
  const g = new THREE.BoxGeometry(0.8, 0.8, 0.8);
  g.setIndex(new THREE.BufferAttribute(new Uint32Array(g.index.array), 1));
  return g;
}

export function createThreeMany(canvas, cfg) {
  const renderer = makeRenderer(canvas);
  const scene = new THREE.Scene();
  const camera = makeCamera(cfg.cam);
  const src = cfg.srcFlag !== 0;
  const vs = noVersion(src ? VERT_SRC : VERT_ONE_MAT);
  const fs = noVersion(FRAG_SRC);
  const uniformsOf = (col) => ({
    model_view_proj: { value: new THREE.Matrix4() },
    ...(src ? { model: { value: new THREE.Matrix4() } } : {}),
    base_color: { value: new THREE.Vector3(...col) },
    light_dir: { value: new THREE.Vector3(...LIGHT_DIR) },
    light_color: { value: new THREE.Vector3(...LIGHT_COLOR) },
    ambient: { value: new THREE.Vector3(...AMBIENT) },
  });
  const mats = ALBEDOS.map((c) => new THREE.RawShaderMaterial({
    glslVersion: THREE.GLSL3, vertexShader: vs, fragmentShader: fs,
    uniforms: uniformsOf(c), depthTest: true, depthWrite: true, side: THREE.FrontSide,
  }));
  const geo = boxGeometry();
  const mv = new THREE.Matrix4(), mvp = new THREE.Matrix4(), m = new THREE.Matrix4();
  const anim = cfg.anim, phase0 = cfg.refPhase;
  for (let i = 0; i < cfg.count; i++) {
    const p = gridPosition(i, cfg.cols, cfg.count);
    const shade = p.cx % 3;
    const mesh = new THREE.Mesh(geo, mats[shade]);
    mesh.frustumCulled = false;
    mesh.onBeforeRender = function (_r, _s, cam, _g, material) {
      const fi = i, ph = currentPhase;
      let x = p.x, y = p.y;
      if (anim >= 1) {
        x += 0.35 * Math.sin(ph + fi * 0.13);
        y += 0.25 * Math.cos(ph * 1.1 + fi * 0.07);
      }
      let model = translation(x, y, p.z);
      if (anim >= 2) {
        model = mat4Mul(model, mat4Mul(rotY(ph * 0.8 + fi * 0.11),
          rotX(0.30 * Math.sin(ph + fi * 0.05))));
      }
      m.fromArray(model);
      mv.multiplyMatrices(cam.matrixWorldInverse, m);
      mvp.multiplyMatrices(cam.projectionMatrix, mv);
      const u = material.uniforms;
      u.model_view_proj.value.copy(mvp);
      if (u.model) u.model.value.copy(m);
      material.uniformsNeedUpdate = true;
    };
    scene.add(mesh);
  }
  let currentPhase = phase0;
  const gl = renderer.getContext();
  const frame = (phase) => {
    currentPhase = phase;
    renderer.info.reset();
    renderer.render(scene, camera);
    return renderer.info.render.calls;
  };
  return { renderer, gl, frame, frameFixed: () => frame(phase0), sync: () => syncGl(gl) };
}

export function createThreeInstanced(canvas, cfg) {
  const renderer = makeRenderer(canvas);
  const scene = new THREE.Scene();
  const camera = makeCamera(cfg.cam);
  const base = boxGeometry();
  const geo = new THREE.InstancedBufferGeometry();
  geo.index = base.index;
  geo.setAttribute('position', base.getAttribute('position'));
  geo.setAttribute('normal', base.getAttribute('normal'));
  geo.setAttribute('uv', base.getAttribute('uv'));
  const mats = new Float32Array(cfg.count * 16);
  for (let i = 0; i < cfg.count; i++) {
    const p = gridPosition(i, cfg.cols, cfg.count);
    mats.set(translation(p.x, p.y, p.z), i * 16);
  }
  for (let c = 0; c < 4; c++) {
    const attr = new Float32Array(cfg.count * 4);
    for (let i = 0; i < cfg.count; i++)
      attr.set(mats.subarray(i * 16 + c * 4, i * 16 + c * 4 + 4), i * 4);
    geo.setAttribute('m_col' + c, new THREE.InstancedBufferAttribute(attr, 4));
  }
  geo.instanceCount = cfg.count;
  const mat = new THREE.RawShaderMaterial({
    glslVersion: THREE.GLSL3,
    vertexShader: noVersion(VERT_INSTANCED), fragmentShader: noVersion(FRAG_INSTANCED),
    uniforms: {
      view_proj: { value: new THREE.Matrix4().fromArray(cfg.vp) },
      base_color: { value: new THREE.Vector3(0.72, 0.45, 0.20) },
      light_dir: { value: new THREE.Vector3(...LIGHT_DIR) },
      light_color: { value: new THREE.Vector3(...LIGHT_COLOR) },
      ambient: { value: new THREE.Vector3(...AMBIENT) },
    },
    depthTest: true, depthWrite: true, side: THREE.FrontSide,
  });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.frustumCulled = false;
  scene.add(mesh);
  const gl = renderer.getContext();
  const frame = () => {
    renderer.info.reset();
    renderer.render(scene, camera);
    return renderer.info.render.calls;
  };
  return { renderer, gl, frame, frameFixed: frame, sync: () => syncGl(gl) };
}

// Equivalente declarado: DirectionalLight + shadowMap 1024² + textura checker,
// Lambert; three.js usa PCFShadowMap (9 taps) frente al PCF 4 taps de FRAG_LIT.
export function createThreeShadow(canvas, cfg) {
  const renderer = makeRenderer(canvas);
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;
  const scene = new THREE.Scene();
  const camera = makeCamera(cfg.cam);
  const n = 64, texels = new Uint8Array(n * n * 4);
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
    const odd = (Math.floor(x / 8) + Math.floor(y / 8)) % 2 === 1;
    const c = odd ? [178, 138, 92] : [232, 196, 140];
    const at = (y * n + x) * 4;
    texels.set([c[0], c[1], c[2], 255], at);
  }
  const tex = new THREE.DataTexture(texels, n, n, THREE.RGBAFormat);
  tex.minFilter = THREE.NearestFilter; tex.magFilter = THREE.NearestFilter;
  tex.generateMipmaps = false; tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.NoColorSpace; tex.needsUpdate = true;

  const geo = new THREE.BoxGeometry(0.8, 0.8, 0.8);
  const mat = new THREE.MeshLambertMaterial({ map: tex });
  const mesh = new THREE.InstancedMesh(geo, mat, cfg.count);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  mesh.frustumCulled = false;
  const m4 = new THREE.Matrix4();
  for (let i = 0; i < cfg.count; i++) {
    const p = gridPosition(i, cfg.cols, cfg.count);
    m4.makeTranslation(p.x, p.y, p.z);
    mesh.setMatrixAt(i, m4);
  }
  mesh.instanceMatrix.needsUpdate = true;
  scene.add(mesh);

  const amb = new THREE.AmbientLight(new THREE.Color().setRGB(...AMBIENT, THREE.LinearSRGBColorSpace), 1.0);
  scene.add(amb);
  const len = Math.hypot(...LIGHT_DIR);
  const light = new THREE.DirectionalLight(
    new THREE.Color().setRGB(...LIGHT_COLOR, THREE.LinearSRGBColorSpace), 1.0);
  light.position.set(LIGHT_DIR[0] / len * 60, LIGHT_DIR[1] / len * 60, LIGHT_DIR[2] / len * 60);
  light.target.position.set(0, 0, 0);
  light.castShadow = true;
  light.shadow.mapSize.set(1024, 1024);
  const span = (cfg.cols - 1) * 1.6 * 0.5 + 4.0;
  Object.assign(light.shadow.camera, { left: -span, right: span, top: span,
                                      bottom: -span, near: 1, far: 160 });
  light.shadow.camera.updateProjectionMatrix();
  light.shadow.bias = -0.002;
  scene.add(light, light.target);

  const gl = renderer.getContext();
  const frame = () => {
    renderer.info.reset();
    renderer.render(scene, camera);
    return renderer.info.render.calls;
  };
  return { renderer, gl, frame, frameFixed: frame, sync: () => syncGl(gl) };
}

// Carga de un GLB con textura + primer frame: GLTFLoader.parse + batch
// instanciado con el mismo shader IV/IF y la misma textura del archivo.
export async function createThreeGltf(canvas, glbBytes, vp) {
  const t0 = performance.now();
  const { GLTFLoader } = await import('three/addons/loaders/GLTFLoader.js');
  const renderer = makeRenderer(canvas);
  const t1 = performance.now();
  const ab = glbBytes.buffer.slice(glbBytes.byteOffset, glbBytes.byteOffset + glbBytes.byteLength);
  const gltf = await new Promise((resolve, reject) =>
    new GLTFLoader().parse(ab, '', resolve, reject));
  const t2 = performance.now();
  const scene = new THREE.Scene();
  const camera = makeCamera({ eye: [18, 14, 22], target: [0, 0, 0],
                              fov: 0.9, near: 0.1, far: 400 });
  gltf.scene.updateMatrixWorld(true);
  const meshes = [];
  gltf.scene.traverse((o) => { if (o.isMesh) meshes.push(o); });
  if (!meshes.length) throw new Error('grid.glb sin mallas');
  const base = meshes[0].geometry;
  const geo = new THREE.InstancedBufferGeometry();
  geo.setIndex(base.index);
  geo.setAttribute('position', base.getAttribute('position'));
  geo.setAttribute('normal', base.getAttribute('normal'));
  geo.setAttribute('uv', base.getAttribute('uv'));
  const mats = new Float32Array(meshes.length * 16);
  meshes.forEach((o, i) => mats.set(o.matrixWorld.elements, i * 16));
  for (let c = 0; c < 4; c++) {
    const attr = new Float32Array(meshes.length * 4);
    for (let i = 0; i < meshes.length; i++)
      attr.set(mats.subarray(i * 16 + c * 4, i * 16 + c * 4 + 4), i * 4);
    geo.setAttribute('m_col' + c, new THREE.InstancedBufferAttribute(attr, 4));
  }
  geo.instanceCount = meshes.length;
  const texHandle = await gltf.parser.getDependency('texture', 0);
  const img = texHandle.image;
  const tex = new THREE.Texture(img);
  tex.flipY = false; tex.colorSpace = THREE.NoColorSpace;
  tex.minFilter = THREE.NearestFilter; tex.magFilter = THREE.NearestFilter;
  tex.generateMipmaps = false; tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.needsUpdate = true;
  const mat = new THREE.RawShaderMaterial({
    glslVersion: THREE.GLSL3, vertexShader: noVersion(IV), fragmentShader: noVersion(IF),
    uniforms: {
      view_proj: { value: new THREE.Matrix4().fromArray(vp) },
      base_color: { value: new THREE.Vector3(0.85, 0.45, 0.2) },
      base_map: { value: tex }, use_map: { value: 1 },
    },
    depthTest: true, depthWrite: true, side: THREE.FrontSide,
  });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.frustumCulled = false;
  scene.add(mesh);
  const gl = renderer.getContext();
  const frame = () => {
    renderer.info.reset();
    renderer.render(scene, camera);
    return renderer.info.render.calls;
  };
  const t3 = performance.now();
  const draws = frame();
  syncGl(gl);
  const firstFrameMs = performance.now() - t0;
  const phases = {
    setup_ms: +(t1 - t0).toFixed(3),
    gltf_parse_ms: +(t2 - t1).toFixed(3),
    batch_and_texture_ms: +(t3 - t2).toFixed(3),
    first_draw_ms: +(firstFrameMs - (t3 - t0)).toFixed(3),
  };
  return { renderer, gl, frame, frameFixed: frame, sync: () => syncGl(gl),
           draws, firstFrameMs, phases };
}
