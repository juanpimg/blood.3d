// Case list of the device bench. `compare` cases reuse the scenes of
// scoreboard-harness.js (cherry3d and three.js r188, same image); `engine`
// cases exercise only cherry3d on a canvas that is really on screen.
const both = ['webgl2', 'webgpu'];
const C = (id, label, o = {}) => ({ kind: 'compare', id, label, backends: both, ...o });
const E = (id, label, o = {}) => ({ kind: 'engine', id, label, backends: both, ...o });
export const CASES = [
  E('pick', 'tocar una malla', { quick: true }),
  E('canvas_resize', 'cambio de tamaño del lienzo', { quick: true }),
  E('context_loss', 'perder y recuperar el contexto', { quick: true, backends: ['webgl2'] }),
  E('remount', 'montar y desmontar 12 veces', { quick: true }),
  E('capacity', 'objetos en movimiento sin perder fluidez', { quick: true }),
  C('meshes_1', '1 malla'),
  C('meshes_400', '400 mallas', { quick: true, variants: true }),
  C('meshes_10000', '10 000 mallas', { quick: true, variants: true }),
  C('instanced', '4 000 instanciadas', { variants: true }),
  C('moving_10000', '10 000 mallas en movimiento', { quick: true, animated: true, variants: true }),
  C('materials_many', '64 materiales'),
  C('transparent', '400 transparentes'),
  C('skinning_1', '1 personaje', { animated: true }),
  C('skinning_50', '50 personajes', { quick: true, animated: true }),
  C('skinning_200', '200 personajes', { animated: true }),
  C('morph', 'morph targets', { animated: true }),
  C('shadows', 'sombras', { quick: true }),
  C('lights_1', '1 luz puntual'),
  C('lights_64', '64 luces puntuales', { quick: true }),
  C('lights_256', '256 luces puntuales'),
  C('post', 'postproceso completo', { quick: true }),
  C('lines', '400 líneas'),
  C('points', '1 000 puntos'),
  C('sprites', '600 sprites'),
  C('text', 'texto SDF'),
  C('dyn_geometry', 'geometría dinámica', { animated: true }),
  C('textures_large', 'textura 2048²'),
  C('pbr_accuracy', 'casco PBR con HDR', { quick: true }),
  E('soak', 'resistencia: 60 s con 10 000 objetos', { soak: true }),
];
/** Expands a suite (quick | full | soak) or a comma list of ids into steps.
 *  With `ab`, every compare case runs twice (A = current, B = alternate build)
 *  in alternating order within the same pass. */
export function plan(suite, ab = false) {
  const ids = suite.split(',');
  const pick = suite === 'full' ? () => true : suite === 'quick' ? c => c.quick
    : suite === 'soak' ? c => c.soak : c => ids.includes(c.id);
  const steps = CASES.filter(pick).flatMap(c => c.backends.map(backend => ({ id: c.id, backend, kind: c.kind })));
  if (!ab) return steps.map(({ id, backend }) => ({ id, backend }));
  return steps.flatMap((s, i) => s.kind === 'compare'
    ? (i % 2 ? [{ ...s, ab: 'B' }, { ...s, ab: 'A' }] : [{ ...s, ab: 'A' }, { ...s, ab: 'B' }])
    : [s]);
}
