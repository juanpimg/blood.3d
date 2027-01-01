// Counts Skeleton.prototype.update per rendered step in three.js r188 for both
// WebGLRenderer and WebGPURenderer, synchronous loop and requestAnimationFrame.
// The scoreboard steps several simulation times synchronously, so WebGPU must
// advance the renderer NodeFrame once per step exactly like its RAF loop does.
//
// Usage: node js/web/test/skinning-update-browser-test.mjs [repo] [three-dir]
import path from 'node:path';
import { launch } from './wgpu-harness.mjs';

const REPO = path.resolve(process.argv[2] ?? '.');
const THREE = path.resolve(process.argv[3] ?? `${process.env.TMPDIR || '/tmp'}/node_modules/three`);

const PAGE = `<!doctype html><html><head><meta charset="utf-8">
<script type="importmap">{"imports":{"three":"/three/build/three.module.js","three/webgpu":"/three/build/three.webgpu.js","three/tsl":"/three/build/three.tsl.js","three/addons/":"/three/examples/jsm/"}}</script>
</head><body><script type="module">
import * as THREE from 'three';
import * as THREE_WGPU from 'three/webgpu';

const updateCounts = new WeakMap();
const origUpdate = THREE.Skeleton.prototype.update;
THREE.Skeleton.prototype.update = function (...args) {
  updateCounts.set(this, (updateCounts.get(this) || 0) + 1);
  return origUpdate.apply(this, args);
};
const resetCounts = skeletons => { for (const sk of skeletons) updateCounts.set(sk, 0); };
const countsOf = skeletons => skeletons.map(sk => updateCounts.get(sk) || 0);

function buildScene() {
  const scene = new THREE.Scene();
  const cam = new THREE.PerspectiveCamera(50, 320 / 180, 0.1, 100);
  cam.position.set(0, 0, 5); cam.lookAt(0, 0, 0); cam.updateMatrixWorld(true);
  scene.add(new THREE.DirectionalLight(0xffffff, Math.PI));
  const skeletons = [], tracks = [];
  for (let k = 0; k < 2; k++) {
    const geo = new THREE.BoxGeometry(0.8, 0.8, 0.8);
    const n = geo.attributes.position.count;
    const si = new Uint16Array(n * 4), sw = new Float32Array(n * 4);
    for (let i = 0; i < n; i++) { si[i * 4] = 0; sw[i * 4] = 1; }
    geo.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(si, 4));
    geo.setAttribute('skinWeight', new THREE.Float32BufferAttribute(sw, 4));
    const bone = new THREE.Bone(); bone.name = 'bone' + k;
    const sk = new THREE.Skeleton([bone]);
    const mesh = new THREE.SkinnedMesh(geo, new THREE.MeshStandardMaterial({ color: 0xffffff }));
    mesh.add(bone); mesh.bind(sk);
    mesh.position.x = k ? 1.1 : -1.1;
    scene.add(mesh); skeletons.push(sk);
    tracks.push(new THREE.QuaternionKeyframeTrack('bone' + k + '.quaternion',
      [0, 1], [0, 0, 0, 1, 0, 0, 0.7071068, 0.7071068]));
  }
  const mixer = new THREE.AnimationMixer(scene);
  mixer.clipAction(new THREE.AnimationClip('clip', 1, tracks)).play();
  return { scene, cam, skeletons, mixer };
}

async function makeRenderer(backend) {
  const canvas = document.createElement('canvas');
  canvas.width = 320; canvas.height = 180;
  let renderer;
  if (backend === 'webgpu') {
    renderer = new THREE_WGPU.WebGPURenderer({ canvas, antialias: false, alpha: false });
    await renderer.init();
  } else {
    renderer = new THREE.WebGLRenderer({ canvas, antialias: false, alpha: false, preserveDrawingBuffer: true });
  }
  renderer.setPixelRatio(1); renderer.setSize(320, 180, false);
  renderer.info.autoReset = false;
  return { canvas, renderer, backend, ...buildScene() };
}

function makeStep(ctx, advanceNodeFrame = true) {
  const { renderer, backend, scene, cam, mixer } = ctx;
  let f = 0;
  return t => {
    const tt = t === undefined ? f++ * (1 / 60) : t;
    if (backend === 'webgpu' && advanceNodeFrame) {
      const nodeFrame = renderer._nodes?.nodeFrame;
      if (!nodeFrame || typeof nodeFrame.update !== 'function') {
        throw new Error('three WebGPURenderer: renderer._nodes.nodeFrame.update is unavailable');
      }
      nodeFrame.update();
    }
    mixer.setTime(tt);
    renderer.info.reset();
    renderer.render(scene, cam);
  };
}

async function sync(ctx) {
  if (ctx.backend === 'webgpu') {
    await ctx.renderer.backend.device.queue.onSubmittedWorkDone();
  } else {
    const gl = ctx.renderer.getContext(), px = new Uint8Array(4);
    gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px);
  }
}

async function dispose(ctx) {
  try { await ctx.renderer.dispose(); } catch {}
  if (ctx.backend === 'webgl2') { try { ctx.renderer.forceContextLoss(); } catch {} }
  ctx.canvas.remove();
}

async function runSync(backend, steps, advanceNodeFrame = true) {
  const ctx = await makeRenderer(backend);
  const step = makeStep(ctx, advanceNodeFrame);
  const per = [];
  // Tight synchronous loop, like scoreboard's step batches: no RAF between steps.
  for (let i = 0; i < steps; i++) {
    resetCounts(ctx.skeletons);
    step(i / 60);
    per.push(countsOf(ctx.skeletons));
  }
  await sync(ctx);
  await dispose(ctx);
  return { backend, mode: advanceNodeFrame ? 'sync' : 'sync-no-nodeframe', per };
}

function runRaf(backend, steps) {
  return new Promise(async (resolve, reject) => {
    try {
      const ctx = await makeRenderer(backend);
      const step = makeStep(ctx);
      const per = [];
      let i = 0;
      const tick = async () => {
        try {
          resetCounts(ctx.skeletons);
          step(i / 60);
          await sync(ctx);
          per.push(countsOf(ctx.skeletons));
          i++;
          if (i < steps) requestAnimationFrame(tick);
          else { await dispose(ctx); resolve({ backend, mode: 'raf', per }); }
        } catch (e) { reject(e); }
      };
      requestAnimationFrame(tick);
    } catch (e) { reject(e); }
  });
}

window.runAll = async () => {
  const steps = 6;
  const runs = [
    await runSync('webgl2', steps),
    await runSync('webgpu', steps),
    await runRaf('webgl2', 4),
    await runRaf('webgpu', 4),
  ];
  const control = await runSync('webgpu', steps, false);
  return { runs, control };
};
window.ready = true;
</script></body></html>`;

const s = await launch({ '/three': THREE }, {
  pages: { '/skinning.html': PAGE }, flags: ['--js-flags=--expose-gc'],
});
try {
  await s.goto('/skinning.html', 'window.ready === true');
  const { runs, control } = await s.evalJS('window.runAll()');
  let failed = 0;
  for (const r of runs) {
    const ok = r.per.length > 0 && r.per.every(c => c.length > 0 && c.every(n => n === 1));
    console.log(`${r.backend} ${r.mode}: updates/step=${r.per.map(c => c.join('+')).join(',')} ${ok ? 'ok' : 'FAIL'}`);
    if (!ok) failed++;
  }
  // Control: without advancing NodeFrame, WebGPU only updates on the first
  // render of a browser frame (the old synchronous-step behaviour).
  const controlFlat = control.per.map(c => c.join('+')).join(',');
  console.log(`webgpu ${control.mode}: updates/step=${controlFlat}`);
  if (failed) throw new Error(`${failed} skinning update check(s) failed`);
  console.log('ALL SKINNING UPDATE CHECKS PASSED');
} finally {
  await s.close();
}
