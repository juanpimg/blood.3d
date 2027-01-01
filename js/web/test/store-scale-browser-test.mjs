// Pixel checks of the store's instanced normal math (cofactor of the affine
// basis) against the classic per-mesh path, on WebGL2 and WebGPU (direct and
// GPU-driven indirect draws). Covers a flattened mesh (scale 0 on one axis),
// a negative scale and a non-uniform scale.
//
//   node js/web/test/store-scale-browser-test.mjs [repo]
import path from 'node:path';
import { launch } from './wgpu-harness.mjs';

const ROOT = path.resolve(process.argv[2] || '.');
const W = 320, H = 180;
const PAGE = `<!doctype html><html><head><meta charset="utf-8">
<style>html,body{margin:0;background:#000}canvas{width:${W}px;height:${H}px;display:block}</style>
</head><body><canvas id="c" width="${W}" height="${H}"></canvas>
<script type="module">
import { createScene } from '/repo/js/web/api.js';

const W = ${W}, H = ${H};
const light = { ambient: [0.14, 0.15, 0.18], direction: [0.25, 0.45, 0.85],
  color: [1, 1, 1], clear: [0.05, 0.06, 0.09] };
const camera = { position: [0, 0, 4], target: [0, 0, 0], fov: 0.9, near: 0.1, far: 100 };

window.runCase = async ({ backend, store, indirect, matrix }) => {
  const old = document.getElementById('c'), c = old.cloneNode();
  old.replaceWith(c);
  const app = await createScene(c, {
    ...(backend === 'webgpu' ? { backend: 'webgpu' } : {}),
    autoStart: false, light, camera,
  });
  try {
    const g = app.geometry({ box: [1, 1, 1] });
    const m = app.material([0.90, 0.38, 0.12, 1]);
    if (store) {
      const st = app.bridge.state;
      const id = app.bridge.exports.cherry3d_sdk_store_mesh(
        st.sf, 12288, st.si, 16384, g, m, ...matrix);
      if (id === 0xFFFFFFFF) throw new Error('store rejected mesh');
      if (indirect) app.si()[27] = 1; // I_WGPU_GPU_DRAW = force GPU draws
    } else {
      app.mesh({ geometry: g, material: m, matrix });
    }
    app.frame(0);
    let px;
    if (backend === 'webgpu') {
      const pending = app.bridge.readPixels();
      px = await pending;
    } else {
      const gl = c.getContext('webgl2');
      px = new Uint8Array(W * H * 4);
      gl.readPixels(0, 0, W, H, gl.RGBA, gl.UNSIGNED_BYTE, px);
      if (gl.getError() !== 0) throw new Error('gl error');
    }
    return Array.from(px);
  } finally {
    app.dispose();
  }
};
window.ready = true;
</script></body></html>`;

// Column-major matrix matching api.js compose(): R = Ry * Rx * Rz, then scale.
function mat4(scale, rot, pos = [0, 0, 0]) {
  const [sx, sy, sz] = scale, [rx, ry, rz] = rot;
  const cx = Math.cos(rx), snx = Math.sin(rx);
  const cy = Math.cos(ry), sny = Math.sin(ry);
  const cz = Math.cos(rz), snz = Math.sin(rz);
  return [
    (cy * cz + sny * snx * snz) * sx, cx * snz * sx, (-sny * cz + cy * snx * snz) * sx, 0,
    (-cy * snz + sny * snx * cz) * sy, cx * cz * sy, (sny * snz + cy * snx * cz) * sy, 0,
    sny * cx * sz, -snx * sz, cy * cx * sz, 0,
    pos[0], pos[1], pos[2], 1,
  ];
}

const page = await launch({ '/repo/': ROOT }, { pages: { '/scale.html': PAGE } });
const { evalJS, goto, errors } = page;
let failed = false;
const check = (ok, name, data) => {
  console.log(`${ok ? 'ok' : 'FAIL'}: ${name} ${JSON.stringify(data)}`);
  if (!ok) failed = true;
};

function compare(a, b) {
  let sum = 0, max = 0, far = 0, fg = 0;
  for (let i = 0; i < a.length; i += 4) {
    let d = 0;
    for (let k = 0; k < 3; k++) {
      const x = Math.abs(a[i + k] - b[i + k]); sum += x; d = Math.max(d, x);
    }
    max = Math.max(max, d);
    if (d > 6) far++;
    if (Math.abs(a[i] - a[0]) + Math.abs(a[i + 1] - a[1]) + Math.abs(a[i + 2] - a[2]) > 24) fg++;
  }
  const n = a.length / 4;
  return { mae: +(sum / (n * 3)).toFixed(4), max, farPct: +(100 * far / n).toFixed(3), fg };
}
const center = px => {
  const i = ((H >> 1) * W + (W >> 1)) * 4;
  return [px[i], px[i + 1], px[i + 2]];
};

const CASES = [
  { name: 'flat scale (1,1,0)', matrix: mat4([1, 1, 0], [0, 0, 0]), flat: true },
  { name: 'negative scale (-1.5,1,1)', matrix: mat4([-1.5, 1, 1], [0.15, 0.5, 0.1]) },
  { name: 'non-uniform scale (2,0.7,1.2)', matrix: mat4([2, 0.7, 1.2], [0.2, 0.5, 0.1]) },
];

try {
  await goto('/scale.html', 'window.ready === true');
  for (const backend of ['webgl2', 'webgpu']) {
    for (const c of CASES) {
      const classic = await evalJS(`window.runCase(${JSON.stringify({ backend, store: false, matrix: c.matrix })})`);
      const direct = await evalJS(`window.runCase(${JSON.stringify({ backend, store: true, matrix: c.matrix })})`);
      const cmp = compare(classic, direct);
      check(cmp.mae <= 0.5 && cmp.max <= 8 && cmp.fg > 1000,
        `${backend} store direct vs classic: ${c.name}`, { ...cmp, center: center(direct) });
      if (c.flat) {
        const exp = [228, 97, 32];
        const cc = center(classic), cd = center(direct);
        const near = p => Math.abs(p[0] - exp[0]) <= 3 && Math.abs(p[1] - exp[1]) <= 3 && Math.abs(p[2] - exp[2]) <= 3;
        check(near(cc) && near(cd), `${backend} flat face lit toward camera: ${c.name}`,
          { expected: exp, classic: cc, store: cd });
      }
      if (backend === 'webgpu') {
        const indirect = await evalJS(`window.runCase(${JSON.stringify({ backend, store: true, indirect: true, matrix: c.matrix })})`);
        const cmp2 = compare(classic, indirect);
        check(cmp2.mae <= 0.5 && cmp2.max <= 8 && cmp2.fg > 1000,
          `webgpu store indirect vs classic: ${c.name}`, { ...cmp2, center: center(indirect) });
        if (c.flat) {
          const exp = [228, 97, 32];
          const ci = center(indirect);
          check(Math.abs(ci[0] - exp[0]) <= 3 && Math.abs(ci[1] - exp[1]) <= 3 && Math.abs(ci[2] - exp[2]) <= 3,
            `webgpu indirect flat face lit toward camera: ${c.name}`, { expected: exp, store: ci });
        }
      }
    }
  }
  check(errors.length === 0, 'no page errors', errors.slice(0, 6));
  if (!failed) console.log('ALL STORE SCALE CHECKS PASSED');
} catch (e) {
  failed = true;
  console.error(String(e.message || e));
  if (errors.length) console.error('PAGE ERRORS:', errors.slice(0, 8).join(' | '));
} finally { await page.close(); }
process.exit(failed ? 1 : 0);
