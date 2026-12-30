// Phase medians from a `bench-load.mjs --timeline` JSON. Each phase is measured
// on both engines from the same platform probes: fetch, wasm instantiation,
// Draco/KTX2 worker spans, glTF parse, shader compile/link, completion polls,
// GPU uploads, draws and the first readback.
//
// Usage: node phase-report.mjs <timeline.json> [--models ...] [--states ...]
import fs from 'node:fs';

const file = process.argv[2];
if (!file) { console.error('usage: node phase-report.mjs <timeline.json>'); process.exit(2); }
const data = JSON.parse(fs.readFileSync(file, 'utf8'));
const args = {};
for (let i = 3; i < process.argv.length; i++) {
  const k = process.argv[i].replace(/^--/, '');
  if (k === 'help') { console.log('usage: node phase-report.mjs <timeline.json>'); process.exit(0); }
  args[k] = process.argv[++i];
}
const median = a => {
  if (!a.length) return null;
  const s = [...a].sort((x, y) => x - y), m = s.length >> 1;
  return +(s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2).toFixed(2);
};
const UPLOAD = new Set(['texImage2D', 'texSubImage2D', 'texStorage2D',
  'compressedTexImage2D', 'compressedTexSubImage2D', 'generateMipmap', 'bufferData']);
const SHADER = new Set(['compileShader', 'linkProgram', 'getShaderParameter']);
const DRAW = new Set(['drawElements', 'drawElementsInstanced', 'drawArrays', 'drawArraysInstanced']);
const span = a => a.length ? +(Math.max(...a.map(e => e[1])) - Math.min(...a.map(e => e[0]))).toFixed(2) : 0;

function phases(row, engine, hasDraco) {
  const ev = row.events || [];
  const fetch = ev.filter(e => e[2] === 'fetch');
  const glb = fetch.filter(e => e[3].endsWith('.glb'));
  const inst = ev.filter(e => e[2] === 'instantiate');
  const tasks = ev.filter(e => e[2] === 'task');
  // r188 uses separate Draco (w0..3) and KTX2 (w4..7) pools when the GLB has
  // Draco; a KTX2-only GLB gets a single worker pool.
  const draco = tasks.filter(e => engine === 'three'
    ? (hasDraco && /^w[0-3] /.test(e[3])) : e[3].includes('draco'));
  const ktx2 = tasks.filter(e => engine === 'three'
    ? (!hasDraco || /^w[4-7] /.test(e[3])) : e[3].includes('ktx2'));
  const loadGlb = ev.filter(e => e[2] === 'wasm' && e[3].includes('cherry3d_sdk_load_glb'));
  const init = ev.filter(e => e[2] === 'wasm' && e[3].includes('cherry3d_sdk_init'));
  const mounted = ev.find(e => e[2] === 'mounted');
  const read = ev.find(e => e[2] === 'readPixels');
  const uploads = ev.filter(e => UPLOAD.has(e[2]));
  const shaders = ev.filter(e => SHADER.has(e[2]));
  const draws = ev.filter(e => DRAW.has(e[2]));
  const mAt = mounted ? mounted[0] : 0, rEnd = read ? read[1] : row.total;
  const codecFetch = fetch.filter(e => !e[3].endsWith('.glb'));
  return {
    total: row.total,
    fetch_glb: span(glb),
    fetch_asset: span(codecFetch),
    wasm_init: engine === 'cherry' && inst.length && init.length
      ? +(init[0][1] - inst[0][0]).toFixed(2) : 0,
    codec_inst: span(inst.filter(e => +e[3] < 200000)),
    draco: span(draco),
    ktx2: span(ktx2),
    parse: engine === 'cherry' ? span(loadGlb)
      : span([[glb.length ? Math.max(...glb.map(e => e[1])) : 0, mAt]]),
    mounted_at: mAt,
    first_frame: +(rEnd - mAt).toFixed(2),
    shader_compile: span(shaders),
    shader_poll_ms: row.pollMs || 0,
    shader_polls: row.polls || 0,
    upload_ms: +uploads.reduce((s, e) => s + e[1] - e[0], 0).toFixed(2),
    draw_ms: +draws.reduce((s, e) => s + e[1] - e[0], 0).toFixed(2),
    readback: read ? +(read[1] - read[0]).toFixed(2) : 0,
    uploads: row.uploads.length,
    workers: row.workers,
  };
}

const PHASES = ['total', 'fetch_glb', 'fetch_asset', 'wasm_init', 'codec_inst',
  'draco', 'ktx2', 'parse', 'mounted_at', 'first_frame', 'shader_compile',
  'shader_poll_ms', 'shader_polls', 'upload_ms', 'draw_ms', 'readback'];
for (const [model, states] of Object.entries(data.results || {})) {
  if (args.models && !args.models.split(',').includes(model)) continue;
  for (const [state, group] of Object.entries(states)) {
    if (args.states && !args.states.split(',').includes(state)) continue;
    const engines = Object.keys(group.summary);
    const stats = {};
    for (const e of engines) {
      const rows = group.rows[e].filter(r => r.events && r.events.length);
      if (!rows.length) continue;
      const agg = rows.map((r, i) => phases(r, e,
        (group.rows.cherry?.[i]?.events || []).some(ev => ev[2] === 'task' && ev[3].includes('draco'))));
      stats[e] = Object.fromEntries(PHASES.map(k => [k, median(agg.map(a => a[k]))]));
    }
    console.log(`\n${model} ${state} (${group.rows[engines[0]].length} runs)`);
    console.log(['phase'.padEnd(16), ...engines.map(e => e.padStart(12))].join(' '));
    for (const k of PHASES) {
      console.log([k.padEnd(16), ...engines.map(e =>
        String(stats[e]?.[k] ?? '-').padStart(12))].join(' '));
    }
  }
}
