// Pixel comparison of one spot shadow through the typed API between this
// worktree and a main checkout (1 spot must keep the 512x512 slot).
//   node js/web/test/api-shadow-parity.mjs <main-repo> [this-repo]
import path from 'node:path';
import { launch } from './wgpu-harness.mjs';

const MAIN = path.resolve(process.argv[2] || '.');
const OURS = path.resolve(process.argv[3] || '.');
const PAGE = `<!doctype html><html><body><script type="module">
window.run = async () => {
  const load = async (root, backend) => {
    const { createScene } = await import(root + '/js/web/api.js');
    const c = document.createElement('canvas');
    c.width = 320; c.height = 180; c.style.cssText = 'width:320px;height:180px;display:block';
    document.body.append(c);
    const app = await createScene(c, { ...(backend === 'webgpu' ? { backend: 'webgpu' } : {}),
      autoStart: false,
      light: { ambient: [0.08, 0.08, 0.1], direction: [0.3, 0.8, 0.5],
        color: [1.2, 1.15, 1.05], cascades: 0 },
      camera: { position: [0, 3.2, 5], target: [0, 0.4, 0], fov: 0.9 } });
    app.pause();
    app.mesh({ geometry: { plane: [8, 8] }, color: [0.62, 0.62, 0.65, 1],
      rotation: [-Math.PI / 2, 0, 0] });
    app.mesh({ size: [1.2, 1.2, 1.2], color: [0.9, 0.38, 0.12, 1], position: [0, 0.9, 0] });
    // Main stored direction as target->light; our API takes shine direction.
    const dir = root === '/main' ? [0.5, 1, 0.5] : [-0.5, -1, -0.5];
    app.pointLight({ position: [1.8, 3.2, 1.8], color: [8, 7.6, 7.2], range: 20,
      spot: true, shadow: true, direction: dir });
    app.frame(0); app.frame(0);
    const px = app.bridge.readPixels ? await app.bridge.readPixels()
      : (() => { const gl = c.getContext('webgl2'), b = new Uint8Array(c.width * c.height * 4);
        gl.readPixels(0, 0, c.width, c.height, gl.RGBA, gl.UNSIGNED_BYTE, b);
        const out = new Uint8ClampedArray(b.length), row = c.width * 4;
        for (let y = 0; y < c.height; y++) out.set(b.subarray((c.height - 1 - y) * row, (c.height - y) * row), y * row);
        return out; })();
    const scale = root === '/main' ? 0.5 : app.df()[74709];
    app.dispose(); c.remove();
    return { px: Array.from(px), scale, backend: app.bridge.backend || 'webgl2' };
  };
  const main = await load('/main', 'webgl2');
  const ours = await load('/ours', 'webgl2');
  const oursGpu = await load('/ours', 'webgpu');
  const diff = (a, b) => {
    let sum = 0, max = 0, far = 0;
    for (let i = 0; i < a.length; i += 4) {
      let d = 0;
      for (let k = 0; k < 3; k++) {
        const x = Math.abs(a[i + k] - b[i + k]);
        sum += x; if (x > d) d = x;
      }
      if (d > max) max = d;
      if (d > 2) far++;
    }
    return { mae: +(sum / (a.length / 4 * 3)).toFixed(6), max, far };
  };
  return { mainScale: main.scale, oursScale: ours.scale, mainBackend: main.backend,
    oursBackend: ours.backend, oursGpuBackend: oursGpu.backend,
    glVsMain: diff(ours.px, main.px), gpuVsGl: diff(oursGpu.px, ours.px) };
};
window.ready = true;
</script></body></html>`;

const page = await launch({ '/main/': MAIN, '/ours/': OURS }, { pages: { '/p.html': PAGE } });
try {
  await page.goto('/p.html', 'window.ready === true');
  const r = await page.evalJS('window.run()');
  console.log(JSON.stringify(r));
  if (r.mainScale !== 0.5 || r.oursScale !== 0.5) process.exitCode = 1;
  if (r.glVsMain.mae > 0.05 || r.glVsMain.max > 2) process.exitCode = 1;
  if (r.gpuVsGl.mae > 0.05 || r.gpuVsGl.max > 2) process.exitCode = 1;
  if (page.errors.length) { console.error(page.errors.join(' | ')); process.exitCode = 1; }
} finally { await page.close(); }
