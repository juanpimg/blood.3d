"""cherry3d-mcp: Single-source GLSL/WGSL shader extraction and generated JS module.
"""

from __future__ import annotations

from pathlib import Path
import re
from .constants import GPU_SHADER_LITERALS, McpError, SHADERS_JS_HEADER, SHADER_JS_EXPORTS, SOURCE_ROOT


def extract_blood_str_const(path: Path, name: str, workspace: Path) -> str:
    """Read a `pub const NAME: str = \"\"\"...\"\"\"` literal verbatim from Blood source."""
    full = path if path.is_absolute() else workspace / path
    try:
        src = full.read_text(encoding="utf-8")
    except OSError as exc:
        raise McpError("RENDER_ERROR", f"cannot read shader source {full}: {exc}") from exc
    match = re.search(r'pub\s+const\s+' + re.escape(name) + r'\s*:\s*str\s*=\s*"""(.*?)"""', src, re.S)
    if match is None:
        raise McpError("RENDER_ERROR", f"shader constant `{name}` not found in {full}")
    return match.group(1).strip("\n") + "\n"


def extract_all_shaders(root: Path) -> dict[str, str]:
    """Extract every production GLSL/WGSL literal from the `.blood` sources."""
    return {
        key: extract_blood_str_const(Path(rel), const, root)
        for key, (rel, const) in GPU_SHADER_LITERALS.items()
    }


def generate_shaders_js(root: Path) -> str:
    """Build the deterministic `bench/browser/shaders.js` module from Blood."""
    shaders = extract_all_shaders(root)
    chunks = [SHADERS_JS_HEADER]
    for key, export in SHADER_JS_EXPORTS.items():
        body = shaders[key]
        if "`" in body or "${" in body:
            raise McpError("RENDER_ERROR", f"shader `{key}` contains a JS template delimiter")
        chunks.append(f"export const {export} = `{body}`;\n")
    return "\n".join(chunks)


def check_shaders_single_source(root: Path = SOURCE_ROOT) -> list[str]:
    """Fail if any browser harness reintroduces an inline shader copy."""
    errors: list[str] = []
    browser = root / "bench" / "browser"
    target = browser / "shaders.js"
    expected = generate_shaders_js(root)
    if not target.is_file():
        errors.append(f"shaders: missing generated module {target}")
    elif target.read_text(encoding="utf-8") != expected:
        errors.append(f"shaders: {target} is stale; run --emit-shaders")
    bench = browser / "gl-host-bench.js"
    text = bench.read_text(encoding="utf-8")
    if "#version 300 es" in text:
        errors.append("shaders: gl-host-bench.js contains an inline GLSL copy")
    if "export {" not in text or "from './shaders.js'" not in text:
        errors.append("shaders: gl-host-bench.js must import/re-export GLSL from ./shaders.js")
    page = browser / "wgpu-pbr.html"
    html = page.read_text(encoding="utf-8")
    if '<script type="x-shader/wgsl"' in html:
        errors.append("shaders: wgpu-pbr.html contains an inline WGSL copy")
    if "from './shaders.js'" not in html:
        errors.append("shaders: wgpu-pbr.html does not import ./shaders.js")
    return errors
