#!/usr/bin/env python3
"""Genera `suite-pbr-impl.js` a partir de los dos actas canónicas de la carta
PBR c3d-mat-v1 (cherry3d-material-chart.html y material-chart.html).

No duplica la lógica de render: extrae el cuerpo de los scripts y sustituye
únicamente el wiring de reporte/upload por un `frame()` que devuelve draws y
sincroniza la GPU una vez. Si los marcadores cambian, falla en lugar de
generar un módulo silenciosamente distinto.
"""
import os
import sys

ROOT = os.path.dirname(os.path.abspath(__file__))


def script_of(name):
    text = open(os.path.join(ROOT, name), encoding="utf-8").read()
    start = text.index('<script type="module">') + len('<script type="module">')
    end = text.index('</script>', start)
    return text[start:end]


def cherry_impl():
    s = script_of('cherry3d-material-chart.html')
    imports = s[:s.index('\n\n')]
    assert "import { createGlHost } from './gl-host.js';" in imports
    body = s[s.index('\n\n') + 2:]
    body = body.replace("const canvas = document.getElementById('c');", "")
    assert "try {\n  const canvas = document.getElementById('c');" not in body
    body = body.replace("try {\n", "", 1)
    assert "  // Pass 1: opaque scene in linear HDR (RGBA16F) for the glass refraction lookup." in body
    body = body.replace("  let drawCalls = 0;\n", "", 1)
    body = body.replace("  // Pass 1: opaque scene in linear HDR (RGBA16F) for the glass refraction lookup.",
                        "  const frame = () => {\n  let drawCalls = 0;\n  // Pass 1: opaque scene in linear HDR (RGBA16F) for the glass refraction lookup.", 1)
    cut = body.index("  gl.finish();\n")
    body = body[:cut] + ("  syncGl(gl);\n  lastDraws = drawCalls;\n  return drawCalls;\n  };\n"
                         "  let lastDraws = 0;\n"
                         "  return { gl, frame, drawCalls: () => lastDraws };\n}\n")
    return "export function createCherryPbr(canvas) {\n" + body


def three_impl():
    s = script_of('material-chart.html')
    imports = s[:s.index('\n\n')]
    assert "import * as THREE from 'three';" in imports
    body = s[s.index('\n\n') + 2:]
    body = body.replace("try {\n", "", 1)
    body = body.replace("const renderer = new THREE.WebGLRenderer({ antialias: false, alpha: false,\n    preserveDrawingBuffer: true });",
                        "const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, alpha: false,\n    preserveDrawingBuffer: true });", 1)
    assert "{ canvas, antialias: false" in body
    body = body.replace("  document.body.appendChild(renderer.domElement);\n", "", 1)
    anchor = "  renderer.render(scene, camera);\n"
    assert anchor in body
    cut = body.index(anchor)
    body = body[:cut] + ("  const gl = renderer.getContext();\n"
                         "  const frame = () => { renderer.render(scene, camera); syncGl(gl); return renderer.info.render.calls; };\n"
                         "  return { gl, renderer, frame };\n}\n")
    return "export function createThreePbr(canvas) {\n" + body


if __name__ == '__main__':
    out = ("// Generado por suite-pbr-gen.py desde las cartas canónicas c3d-mat-v1.\n"
           "import * as THREE from 'three';\n"
           "import { syncGl } from './suite-common.js';\n"
           "import { createGlHost, IV, IF } from './gl-host.js';\n"
           "import { GLSL_PBR_VS, GLSL_PBR_FS, PBR_LAYOUT } from './gl-host-bench.js';\n"
           + cherry_impl() + "\n" + three_impl())
    path = sys.argv[1] if len(sys.argv) > 1 else os.path.join(ROOT, 'suite-pbr-impl.js')
    with open(path, 'w', encoding='utf-8') as f:
        f.write(out)
    print(f'suite-pbr-gen: wrote {len(out.splitlines())} lines to {path}')
