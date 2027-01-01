// cherry3d device bench: real scenes on any browser, results kept per machine.
//
//   node bench.mjs serve [--lan] [--port N]     open the printed URL on the device
//   node bench.mjs run [--suite quick] [--name pc]   headless Chrome on this machine
//   node bench.mjs pack <dir>                   standalone copy; only Node is needed
//   node bench.mjs compare [a.json b.json ...]  table; default: latest per machine
//
// --lan serves HTTPS with a self-signed certificate, because browsers only
// expose WebGPU and precise timers to secure pages. Results go to --out
// (default bench/out/devices, or ./results in a packed copy).
import fs from 'node:fs';
import http from 'node:http';
import https from 'node:https';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const PACKED = fs.existsSync(path.join(HERE, 'build.json'));
const REPO = PACKED ? null : path.resolve(HERE, '../../../..');
const [cmd = 'serve', ...args] = process.argv.slice(2);
const opt = (n, d) => { const i = args.indexOf('--' + n); return i < 0 ? d : args[i + 1]; };
const OUT = path.resolve(opt('out', PACKED ? path.join(HERE, 'results') : path.join(REPO, 'bench/out/devices')));
const TMP = process.env.TMPDIR || os.tmpdir(), FX = path.join(TMP, 'scoreboard-fixtures');
const die = m => { console.error('bench: ' + m); process.exit(2); };
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.wasm': 'application/wasm',
  '.json': 'application/json', '.wgsl': 'text/plain; charset=utf-8', '.glb': 'model/gltf-binary' };

// ---- URL space: the same paths in the repository and in a packed copy ----
let roots;
async function openRoots() {
  if (PACKED) { roots = { '/': path.join(HERE, 'www') }; return; }
  const three = [opt('three'), path.join(TMP, 'node_modules/three'), path.join(REPO, 'node_modules/three')]
    .find(d => d && fs.existsSync(path.join(d, 'build/three.module.js')));
  if (!three) die(`falta three.js r188: npm install --prefix "${TMP}" three@0.188.0`);
  if (JSON.parse(fs.readFileSync(path.join(three, 'package.json'))).version !== '0.188.0') die(`${three} no es three@0.188.0`);
  if (!fs.existsSync(path.join(REPO, 'js/web/dist/cherry3d-web.wasm'))) die('falta js/web/dist: ejecuta js/web/build.sh');
  (await import('../scoreboard-fixtures.mjs')).writeFixtures(FX);
  roots = { '/device/': HERE, '/harness/': path.dirname(HERE), '/fx/': FX, '/three/': three,
    '/repo/js/web/': path.join(REPO, 'js/web'), '/repo/films/showcase/assets/': path.join(REPO, 'films/showcase/assets') };
}
function fileOf(url) {
  if (url === '/') url = '/device/index.html';
  const k = Object.keys(roots).find(p => url.startsWith(p));
  if (!k) return null;
  const file = path.resolve(roots[k], url.slice(k.length));
  if (!file.startsWith(roots[k] + path.sep)) return null;
  try { return fs.statSync(file).isFile() ? file : null; } catch { return null; }
}
function build() {
  if (PACKED) return JSON.parse(fs.readFileSync(path.join(HERE, 'build.json')));
  const git = (...a) => execFileSync('git', ['-C', REPO, ...a], { encoding: 'utf8' }).trim();
  return { commit: git('rev-parse', '--short', 'HEAD'),
    dirty: !!git('status', '--porcelain', '--', 'js/web', 'pkg', 'examples/web-runtime'), three: '0.188.0' };
}

function saveResult(r) {
  if (r?.schema !== 1 || !Array.isArray(r.results)) throw new Error('resultado no válido');
  const name = String(r.name).replace(/[^\w-]+/g, '-').slice(0, 40) || 'equipo';
  const dir = path.join(OUT, name); fs.mkdirSync(dir, { recursive: true });
  const file = path.join(dir, new Date().toISOString().replace(/[:.]/g, '-') + '.json');
  fs.writeFileSync(file, JSON.stringify(r, null, 1) + '\n');
  return file;
}
function handler(req, res) {
  const send = (code, body, type = 'text/plain; charset=utf-8') => {
    // Cross-origin isolation gives Safari and Firefox sub-millisecond timers.
    res.writeHead(code, { 'Content-Type': type, 'Cache-Control': 'no-cache', 'X-Content-Type-Options': 'nosniff',
      'Cross-Origin-Opener-Policy': 'same-origin', 'Cross-Origin-Embedder-Policy': 'require-corp' });
    res.end(body);
  };
  if (req.method === 'POST' && req.url === '/result') {
    const parts = []; let size = 0;
    req.on('data', d => { if ((size += d.length) > 4 << 20) req.destroy(); else parts.push(d); });
    req.on('end', () => {
      try { const f = saveResult(JSON.parse(Buffer.concat(parts))); console.log('guardado ' + f); send(200, 'ok'); }
      catch (e) { send(400, String(e.message)); }
    });
    return;
  }
  if (req.method !== 'GET') return send(405, '');
  let url; try { url = decodeURIComponent(req.url.split('?')[0]); } catch { return send(400, ''); }
  if (url === '/build.json') return send(200, JSON.stringify(build()), MIME['.json']);
  const f = fileOf(url);
  if (!f) return send(404, 'no existe');
  send(200, fs.readFileSync(f), MIME[path.extname(f)] || 'application/octet-stream');
}
const addresses = () => Object.values(os.networkInterfaces()).flat().filter(a => a.family === 'IPv4' && !a.internal).map(a => a.address);
function certificate() {
  const dir = path.join(os.homedir(), '.cache/cherry3d-device-bench'), ips = addresses().join(',');
  const key = path.join(dir, 'key.pem'), cert = path.join(dir, 'cert.pem'), tag = path.join(dir, 'ips');
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  const old = fs.existsSync(tag) && Date.now() - fs.statSync(tag).mtimeMs > 300 * 864e5;
  if (old || !fs.existsSync(tag) || fs.readFileSync(tag, 'utf8') !== ips) {
    const san = ['DNS:localhost', 'IP:127.0.0.1', ...addresses().map(a => 'IP:' + a)].join(',');
    execFileSync('openssl', ['req', '-x509', '-newkey', 'ec', '-pkeyopt', 'ec_paramgen_curve:prime256v1', '-nodes', '-days', '365',
      '-subj', '/CN=cherry3d device bench', '-addext', 'subjectAltName=' + san, '-keyout', key, '-out', cert], { stdio: 'pipe' });
    fs.chmodSync(key, 0o600); fs.writeFileSync(tag, ips);
  }
  return { key: fs.readFileSync(key), cert: fs.readFileSync(cert) };
}
async function listen(lan, port) {
  const s = lan ? https.createServer(certificate(), handler) : http.createServer(handler);
  await new Promise((r, j) => { s.once('error', j); s.listen(port, lan ? '0.0.0.0' : '127.0.0.1', r); });
  return s;
}

// ---- commands ----
async function serve() {
  const lan = args.includes('--lan'), s = await listen(lan, +opt('port', lan ? 8443 : 8080)), { port } = s.address();
  if (!lan) return console.log(`http://localhost:${port}/`);
  for (const a of addresses()) console.log(`https://${a}:${port}/`);
  console.log('El navegador avisará del certificado: es propio de este equipo, acéptalo.');
}
async function run() {
  if (PACKED) die('en una copia usa «serve» y abre la página en el navegador');
  const { launch } = await import('../wgpu-harness.mjs');
  const server = await listen(false, 0), origin = `http://localhost:${server.address().port}`;
  const s = await launch({});
  let report = null;
  try {
    await s.cdp('Page.navigate', { url: `${origin}/#suite=${opt('suite', 'quick')}&name=${opt('name', os.hostname())}` });
    for (let seen = -1, t = Date.now(); !report;) {
      await s.sleep(1000);
      // The page reloads between cases; an evaluation may land on a dying one.
      const v = await s.evalJS(`({done: window.benchDone || null, s: document.getElementById('status')?.textContent,
        n: JSON.parse(localStorage.getItem('cherry3d-device-bench') || '{}').at ?? 0})`).catch(() => null);
      if (!v) { if (Date.now() - t > 240000) throw new Error('la página dejó de responder'); continue; }
      if (v.n !== seen) { seen = v.n; t = Date.now(); console.log(v.s); }
      else if (Date.now() - t > 240000) throw new Error('sin avance durante 4 minutos: ' + v.s);
      report = v.done;
    }
  } finally { await s.close(); server.close(); server.closeAllConnections(); }
  console.log(table([report]));
  process.exitCode = report.results.some(r => r.status === 'falla') ? 1 : 0;
}
function pack() {
  const dir = args[0] && path.resolve(args[0]);
  if (!dir) die('uso: pack <carpeta>');
  if (fs.existsSync(dir) && fs.readdirSync(dir).length) die(`${dir} no está vacía`);
  const copy = url => {
    const from = fileOf(url), to = path.join(dir, 'www', url);
    if (!from) die('falta ' + url);
    if (fs.existsSync(to)) return null;
    fs.mkdirSync(path.dirname(to), { recursive: true }); fs.copyFileSync(from, to);
    return fs.readFileSync(from, 'utf8');
  };
  // Follows static and dynamic imports; bare specifiers go through the import map.
  const map = JSON.parse(fs.readFileSync(path.join(HERE, 'index.html'), 'utf8').match(/importmap">(.*?)<\/script>/)[1]).imports;
  const walk = url => {
    const text = copy(url); if (text === null) return;
    for (const m of text.matchAll(/(?:from|import)\s*\(?\s*["']([^"'\s]+)["']/g)) {
      const addon = m[1].startsWith('three/addons/') && map['three/addons/'] + m[1].slice(13);
      if (!map[m[1]] && !addon && !/^[./]/.test(m[1])) continue;
      const next = new URL(map[m[1]] || addon || m[1], 'http://x' + url).pathname;
      if (fileOf(next)) walk(next);
    }
  };
  copy('/device/index.html');
  ['/device/page.js', '/device/engine.js', '/harness/scoreboard-harness.js'].forEach(walk);
  const all = (url, filter = () => true) => { for (const e of fs.readdirSync(path.dirname(fileOf(url)), { withFileTypes: true }))
    if (e.isFile() && filter(e.name)) copy(path.posix.join(path.posix.dirname(url), e.name)); };
  all('/repo/js/web/index.js', n => /\.(js|json)$/.test(n)); all('/repo/js/web/dist/cherry3d-web.wasm');
  all('/repo/js/web/wgsl/pbr.wgsl'); all('/repo/js/web/assets/sprite.bin'); all('/fx/heavy.glb', n => n.endsWith('.glb'));
  copy('/repo/films/showcase/assets/DamagedHelmet.glb'); copy('/repo/films/showcase/assets/studio_small_09_1k.hdr');
  fs.copyFileSync(fileURLToPath(import.meta.url), path.join(dir, 'bench.mjs'));
  fs.writeFileSync(path.join(dir, 'build.json'), JSON.stringify(build()) + '\n');
  console.log(`${dir}\nEn la otra máquina: node bench.mjs serve`);
}
function latest() {
  if (!fs.existsSync(OUT)) die('no hay resultados en ' + OUT);
  return fs.readdirSync(OUT).map(n => path.join(OUT, n)).filter(d => fs.statSync(d).isDirectory())
    .map(d => fs.readdirSync(d).filter(f => f.endsWith('.json')).sort().map(f => path.join(d, f)).at(-1)).filter(Boolean);
}
function cell(r) {
  if (!r) return '';
  if (r.status === 'no soportado') return 'no soportado';
  if (r.status === 'falla') return 'FALLA: ' + String(r.problems[0]).split('\n')[0].replaceAll('|', '/').slice(0, 110);
  if (r.ratio) return `${r.verdict} ${r.ratio}× (${r.cherry.ms} / ${r.three.ms} ms; ${r.cherry.pace.fps} / ${r.three.pace.fps} fps)`;
  if (r.best != null) return `${r.best} objetos`;
  if (r.windows) return r.windows.map(w => w.fps).join(' → ') + ' fps';
  return r.medianMs ? `${r.medianMs} ms` : 'bien';
}
function table(reports) {
  const keys = new Map();
  for (const r of reports) for (const x of r.results) keys.set(x.id + '@' + x.backend, `${x.label} · ${x.backend}`);
  const head = reports.map(r => `${r.name} (${r.build?.commit || '?'}${r.build?.dirty ? '+' : ''})`);
  return [`| prueba | ${head.join(' | ')} |`, `|---|${head.map(() => '---|').join('')}`, ...[...keys].map(([k, label]) =>
    `| ${label} | ${reports.map(r => cell(r.results.find(x => x.id + '@' + x.backend === k))).join(' | ')} |`)].join('\n');
}

if (cmd === 'compare') console.log(table((args.filter(a => a.endsWith('.json')).length ? args.filter(a => a.endsWith('.json')) : latest())
  .map(f => JSON.parse(fs.readFileSync(f)))));
else if (['serve', 'run', 'pack'].includes(cmd)) { await openRoots(); await { serve, run, pack }[cmd](); }
else die('órdenes: serve, run, pack, compare');
