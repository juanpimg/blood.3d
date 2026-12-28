import { EXACT_SCENE_FIXTURE } from "./exact-scene-fixture.js";
import { sceneBytesJs, compareSceneBytes, renderExact } from "./exact-render.js";

async function main() {
  const fx = EXACT_SCENE_FIXTURE;
  const out = { width: fx.width, height: fx.height, backends: {} };
  const js = sceneBytesJs(fx);
  out.cpu_vs_blood = compareSceneBytes(fx.expected, js);
  for (const backend of ["webgl2", "webgpu"]) {
    try {
      const r = await renderExact(backend, fx);
      out.backends[backend] = r.ok
        ? { ok: true, ...compareSceneBytes(fx.expected, r.bytes) }
        : r;
    } catch (e) {
      out.backends[backend] = { ok: false, error: String(e) };
    }
  }
  out.ok = out.cpu_vs_blood.mismatches === 0
    && out.backends.webgl2.ok && out.backends.webgl2.mismatches === 0
    && out.backends.webgpu.ok && out.backends.webgpu.mismatches === 0;
  window.__exactSceneResult = out;
  document.getElementById("out").textContent = JSON.stringify(out, null, 2);
}

main();
