// One view-projection for both engines.
//
// It reproduces, in JavaScript, exactly what `math.Mat4.perspective_rh_zo` and
// `math.Mat4.look_at_rh` compute in Blood: column-major storage, right-handed,
// depth in [0, 1]. The comparison pages both consume this array, so the two
// frames cover the same pixels and `lit_pixels` becomes comparable.
//
// If this file and `pkg/math` ever disagree, the comparison is meaningless —
// which is why it is written out rather than reusing a library's camera.

/** The fixed camera the asset comparison uses. */
export const EYE = [18, 14, 22];
/** The point it looks at. */
export const TARGET = [0, 0, 0];
/** Vertical field of view, radians. */
export const FOV = 0.9;
/** Near and far planes. */
export const NEAR = 0.1;
/** Far plane. */
export const FAR = 400;

const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const cross = (a, b) => [
  a[1] * b[2] - a[2] * b[1],
  a[2] * b[0] - a[0] * b[2],
  a[0] * b[1] - a[1] * b[0],
];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const norm = (a) => {
  const l = Math.hypot(a[0], a[1], a[2]);
  return l === 0 ? [0, 0, 0] : [a[0] / l, a[1] / l, a[2] / l];
};

/** Column-major `perspective_rh_zo`. */
export function perspective(fovY, aspect, near, far) {
  const f = 1 / Math.tan(fovY / 2);
  // prettier-ignore
  return [
    f / aspect, 0, 0, 0,
    0, f, 0, 0,
    0, 0, far / (near - far), -1,
    0, 0, (near * far) / (near - far), 0,
  ];
}

/** Column-major `look_at_rh`. */
export function lookAt(eye, target, up = [0, 1, 0]) {
  const z = norm(sub(eye, target));
  const x = norm(cross(up, z));
  const y = cross(z, x);
  // prettier-ignore
  return [
    x[0], y[0], z[0], 0,
    x[1], y[1], z[1], 0,
    x[2], y[2], z[2], 0,
    -dot(x, eye), -dot(y, eye), -dot(z, eye), 1,
  ];
}

/** Column-major `a * b`: applies `b` first, then `a`. */
export function mul(a, b) {
  const out = new Array(16).fill(0);
  for (let c = 0; c < 4; c++) {
    for (let r = 0; r < 4; r++) {
      let s = 0;
      for (let k = 0; k < 4; k++) s += a[k * 4 + r] * b[c * 4 + k];
      out[c * 4 + r] = s;
    }
  }
  return out;
}

/** The 16 floats both pages upload. */
export function viewProj(width, height) {
  return mul(perspective(FOV, width / height, NEAR, FAR), lookAt(EYE, TARGET));
}
