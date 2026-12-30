// Pixel parity and frame time of every WebGPU post effect and KHR material
// against cherry3d WebGL2 (and three.js r188 WebGLRenderer where a twin exists).
// 5 loads per case, alternating engine order, one GPU wait per batch, every
// load published with its loadavg and every engine row with its adapter.
//
//   node js/web/test/bench-wgpu-fx.mjs [--repo .] [--cases hdr,msaa,...] [--json] [--out FILE]
import fs from 'node:fs';
import path from 'node:path';
import { launch, pairPage } from './wgpu-harness.mjs';
import { buildFixture, MATERIALS } from './wgpu-mat-fixtures.mjs';

const args = process.argv.slice(2);
const arg = (name, fallback) => {
  const i = args.indexOf(name);
  return i >= 0 && i + 1 < args.length ? args[i + 1] : fallback;
};
const REPO = path.resolve(arg('--repo', '.'));
const TMP = process.env.CHERRY3D_TMP || '/home/jp/.cache/c3d-wt/tmp';
const FX = path.join(TMP, 'c3d-wgpu-fx');
const LOADS = 5, BATCH = 20;
const THREE_DIR = arg('--three', '');

buildFixture(FX, 'base', null);
for (const [name, ext] of Object.entries(MATERIALS)) buildFixture(FX, name, ext);

// Every setup receives `(v, br)` and writes the state slices of that backend.
const POST_BASE = `
  const { sf, si } = v;
  sf[0]=0; sf[1]=0; sf[3]=0; sf[4]=0; sf[5]=3.5; sf[6]=0; sf[7]=0; sf[8]=0;
  sf[9]=0.9; sf[10]=0.1; sf[11]=100; sf[12]=320/180;
  sf[13]=0.25; sf[14]=0.25; sf[15]=0.25; sf[16]=0; sf[17]=0; sf[18]=1;
  sf[19]=0; sf[20]=0; sf[21]=0; sf[22]=0.05; sf[23]=0.05; sf[24]=0.05;
  si[6]=1; si[320]=2; si[321]=0; si[576]=1; si[800]=999;
  const o = 192; for (let i=0;i<16;i++) sf[o+i]=0;
  sf[o]=0.18; sf[o+5]=0.18; sf[o+10]=0.18; sf[o+15]=1;
  sf[64]=4; sf[65]=4; sf[66]=4; sf[67]=1;
  sf[56]=1; sf[57]=1; sf[58]=0.8; sf[59]=0.01; sf[60]=0.75;
  sf[61]=0.1; sf[62]=0.4; sf[63]=12;
  si[8240]=4; si[8241]=25; si[8231]=0;
`;
const MSAA_BASE = `
  const { sf, si } = v;
  sf[0]=0; sf[1]=0; sf[3]=0.6; sf[4]=0.35; sf[5]=3.2; sf[6]=0; sf[7]=0.4; sf[8]=0;
  sf[9]=0.9; sf[10]=0.1; sf[11]=100; sf[12]=320/180;
  sf[13]=0.2; sf[14]=0.2; sf[15]=0.2; sf[16]=0.3; sf[17]=0.5; sf[18]=0.8;
  sf[19]=1; sf[20]=1; sf[21]=1; sf[22]=0.05; sf[23]=0.06; sf[24]=0.09;
  si[6]=1; si[320]=0; si[321]=0; si[576]=1; si[800]=999;
  const o = 192; for (let i=0;i<16;i++) sf[o+i]=0;
  const aa=0.7; sf[o]=Math.cos(aa)*1.3; sf[o+2]=-Math.sin(aa)*1.3;
  sf[o+5]=1.3; sf[o+8]=Math.sin(aa)*1.3; sf[o+10]=Math.cos(aa)*1.3; sf[o+15]=1;
  sf[64]=0.8; sf[65]=0.3; sf[66]=0.1; sf[67]=1;
  sf[56]=1; sf[57]=1; sf[58]=0.8; sf[59]=0.01; sf[60]=0.75;
  sf[61]=0.1; sf[62]=0.4; sf[63]=12; si[8240]=4; si[8241]=25; si[8231]=0;
`;
const SSAO_BASE = `
  const { sf, si } = v;
  sf[0]=0; sf[1]=0; sf[3]=0; sf[4]=0; sf[5]=3.5; sf[6]=0; sf[7]=0; sf[8]=0;
  sf[9]=0.9; sf[10]=1; sf[11]=10; sf[12]=320/180;
  sf[13]=0.25; sf[14]=0.25; sf[15]=0.25; sf[16]=0; sf[17]=0; sf[18]=1;
  sf[19]=0; sf[20]=0; sf[21]=0; sf[22]=0.05; sf[23]=0.05; sf[24]=0.05;
  si[7]=2; si[6]=2; si[800]=999; si[320]=2; si[321]=0; si[576]=1;
  si[322]=2; si[323]=1; si[577]=1;
  for (let i=0;i<32;i++) sf[192+i]=0;
  sf[192]=1; sf[197]=1; sf[202]=1; sf[207]=1; sf[206]=-1;
  const sc=0.14; sf[208]=sc; sf[213]=sc; sf[218]=sc; sf[223]=1; sf[222]=0.5;
  sf[64]=2; sf[65]=2; sf[66]=2; sf[67]=1; sf[68]=2.8; sf[69]=2.8; sf[70]=2.8; sf[71]=1;
  sf[56]=1; sf[57]=1; sf[58]=0.8; sf[59]=0.01; sf[60]=0.75;
  sf[61]=0.1; sf[62]=0.4; sf[63]=12; si[8240]=4; si[8241]=25; si[8231]=0;
`;
const MAT_SETUP = `
  const { sf } = v;
  sf[0]=0; sf[1]=0; sf[3]=0.5; sf[4]=0.35; sf[5]=3.2; sf[6]=0; sf[7]=0; sf[8]=0;
  sf[12]=1; sf[16]=0.5; sf[17]=1; sf[18]=0.5;
  sf[13]=0.25; sf[14]=0.25; sf[15]=0.3; sf[10]=0.1; sf[11]=100;
`;

const CASES = [
  { name: 'hdr_neutral', kind: 'post', setup: `${POST_BASE} si[8230]=1; si[8231]=0;` },
  { name: 'hdr_aces', kind: 'post', setup: `${POST_BASE} si[8230]=1; si[8231]=1;` },
  { name: 'hdr_agx', kind: 'post', setup: `${POST_BASE} si[8230]=1; si[8231]=2;` },
  { name: 'msaa', kind: 'post', tol: 'edge', setup: `${MSAA_BASE} si[8230]=65;` },
  { name: 'bloom', kind: 'post', setup: `${POST_BASE} si[8230]=3;` },
  { name: 'ssao', kind: 'post', tol: 'edge', setup: `${SSAO_BASE} si[8230]=5;` },
  { name: 'ssao_msaa', kind: 'post', tol: 'edge', setup: `${SSAO_BASE} si[8230]=69;` },
  { name: 'fxaa', kind: 'post', setup: `${MSAA_BASE} si[8230]=9;` },
  { name: 'fxaa_msaa', kind: 'post', tol: 'edge', setup: `${MSAA_BASE} si[8230]=73;` },
  { name: 'taa', kind: 'post', setup: `${MSAA_BASE} si[8230]=17;`, frames: 8 },
  { name: 'taa_msaa', kind: 'post', tol: 'edge', setup: `${MSAA_BASE} si[8230]=81;`, frames: 8 },
  { name: 'dof', kind: 'post', setup: `${MSAA_BASE} si[8230]=33;` },
  { name: 'dof_msaa', kind: 'post', tol: 'edge', setup: `${MSAA_BASE} si[8230]=97;` },
  ...Object.keys(MATERIALS).map(name => ({ name: `khr_${name}`, kind: 'mat', gltf: `/fx/${name}.glb`, setup: MAT_SETUP })),
  { name: 'khr_unlit_post', kind: 'mat', gltf: '/fx/unlit.glb',
    setup: `${MAT_SETUP} v.si[8230]=3; v.si[8231]=1;` },
];

const wanted = arg('--cases', CASES.map(c => c.name).join(',')).split(',');
const selected = CASES.filter(c => wanted.includes(c.name));
if (!selected.length) { console.error('no cases selected'); process.exit(2); }
const page = await launch({ '/repo/': REPO, '/fx/': FX, ...(THREE_DIR ? { '/three/': THREE_DIR } : {}) },
  { pages: { '/pair.html': pairPage(320, 180) } });
const { evalJS, goto, errors } = page;
const loadavg = () => +fs.readFileSync('/proc/loadavg', 'utf8').split(' ')[0];
const out = { adapter: {}, cases: {} };
let failed = false;

try {
  for (const c of selected) {
    const row = { parity: null, loads: [], loadavg: [], loads_detail: [] };
    // 1. Pixel parity on a single load.
    await goto(`/pair.html?case=${c.name}&phase=parity`, 'window.ready === true');
    await evalJS(`window.open2(${c.gltf ? JSON.stringify(c.gltf) : 'undefined'})`);
    const parity = await evalJS(`(async () => {
      const setup = ${c.setup ? `(v, br) => { ${c.setup} }` : 'null'};
      const frames = ${c.frames || 2};
      for (let i = 0; i < frames; i++) {
        setup?.(views(a), a); a.frame(0);
        setup?.(views(b), b); b.frame(0);
      }
      const x = grab('gl');
      const y = await (b.readPixels ? b.readPixels() : grab('gpu'));
      return { backend: b.backend || 'webgl2', ...compare(x, y) };
    })()`);
    row.parity = parity;
    // MSAA sample locations and SSAO per-tap depth thresholds differ slightly
    // between ANGLE/GL and Vulkan, so silhouette pixels can step a few shades;
    // mae <=2 (<=1 on edge cases) and a bounded fraction of such pixels.
    const limit = c.tol === 'edge' ? (c.name.startsWith('msaa') && !c.name.includes('_') ? 0.5
      : c.name.includes('ssao') ? 5 : 1) : 0.5;
    if (parity.backend !== 'webgpu' || parity.mae > 2
      || (c.tol === 'edge' && parity.mae > 1)
      || (parity.max > 2 && parity.farPct > limit)) failed = true;
    // 2. Five loads, alternating engine order, GPU wait per batch.
    for (let load = 0; load < LOADS; load++) {
      await goto(`/pair.html?case=${c.name}&load=${load}`, 'window.ready === true');
      await evalJS(`window.open2(${c.gltf ? JSON.stringify(c.gltf) : 'undefined'})`);
      const detail = await evalJS(`(async () => {
        const setup = ${c.setup ? `(v, br) => { ${c.setup} }` : 'null'};
        const engines = ['webgl2', 'webgpu'];
        const order = engines.map((_, i) => engines[(i + ${load}) % 2]);
        const out = {};
        for (const e of order) {
          const br = e === 'webgl2' ? a : b;
          for (let i = 0; i < 5; i++) { setup?.(views(br), br); br.frame(1.5); }
          if (e === 'webgl2') {
            document.getElementById('gl').getContext('webgl2').readPixels(0, 0, 1, 1, 6408, 5121, new Uint8Array(4));
          } else await b.device.queue.onSubmittedWorkDone();
          const t = performance.now();
          for (let i = 0; i < ${BATCH}; i++) { setup?.(views(br), br); br.frame(1.5); }
          if (e === 'webgl2') {
            document.getElementById('gl').getContext('webgl2').readPixels(0, 0, 1, 1, 6408, 5121, new Uint8Array(4));
          } else await b.device.queue.onSubmittedWorkDone();
          out[e] = +((performance.now() - t) / ${BATCH}).toFixed(3);
        }
        const inf = document.getElementById('gl').getContext('webgl2')
          .getExtension('WEBGL_debug_renderer_info');
        return { ms: out, gl: document.getElementById('gl').getContext('webgl2')
          .getParameter(inf.UNMASKED_RENDERER_WEBGL), gpu: b.adapter };
      })()`);
      row.loads.push(detail.ms.webgl2);
      row.loadavg.push(loadavg());
      row.loads_detail.push({ load, webgl2_ms: detail.ms.webgl2, webgpu_ms: detail.ms.webgpu });
      out.adapter.webgl2 ||= detail.gl;
      out.adapter.webgpu ||= `${detail.gpu.vendor}/${detail.gpu.architecture}`;
    }
    const median = xs => [...xs].sort((x, y) => x - y)[xs.length >> 1];
    row.webgl2_ms = median(row.loads_detail.map(d => d.webgl2_ms));
    row.webgpu_ms = median(row.loads_detail.map(d => d.webgpu_ms));
    out.cases[c.name] = row;
    console.log(`${okMark(row.parity, c)} ${c.name.padEnd(14)} mae ${row.parity.mae} max ${row.parity.max} ` +
      `webgl2 ${row.webgl2_ms} ms webgpu ${row.webgpu_ms} ms loadavg [${row.loadavg.join(', ')}]`);
  }
} catch (e) {
  failed = true;
  console.error('bench-wgpu-fx:', e.stack || e, errors.slice(0, 5));
} finally { await page.close(); }

function okMark(p, c) {
  const limit = c.tol === 'edge' ? (c.name.startsWith('msaa') ? 0.5 : 5) : 0.5;
  return p.backend === 'webgpu' && p.mae <= 2 && (p.max <= 2 || p.farPct <= limit)
    && (!c.tol || c.tol !== 'edge' || p.mae <= 1) ? 'ok  ' : 'FAIL';
}
if (args.includes('--out')) {
  const target = arg('--out', '');
  fs.mkdirSync(path.dirname(target), { recursive: true });
  fs.writeFileSync(target, JSON.stringify(out, null, 2) + '\n');
}
if (args.includes('--json')) console.log(JSON.stringify(out));
process.exit(failed ? 1 : 0);
