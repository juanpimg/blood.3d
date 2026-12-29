# AGENTS · cherry3d.pick

Picking por raycast y aceleración espacial. Manual para una sesión de IA.

## Qué es

- `TriangleSoup`: vocabulario mínimo de triángulos (posiciones `f32` + índices
  `u32`, o lista implícita). M2 lo sustituye por `cherry3d.geometry` detrás de
  la misma función.
- `PickIndex`: índice espacial explícito. Nunca es una caché escondida: se
  pasa como `mut` y se reconstruye solo cuando cambia `structural_revision`.
  Guarda los límites locales inmutables y un BVH SAH por geometría.
- `pick(...)`: fase ancha sobre AABB de mundo recalculado y narrow phase
  mediante el BVH SAH en espacio local de cada nodo (matriz inversa), con la
  misma intersección Möller–Trumbore y el mismo desempate que el barrido
  lineal; devuelve `PickHit` ordenados por distancia con desempate por `NodeId`.
- `world_bounds`: AABB de la caja local tras la matriz de mundo.

## Invariantes

1. Un nodo con matriz singular (escala 0) se salta, nunca trapa.
2. El índice se invalida **solo** por `structural_revision`; mover un nodo no
   lo reconstruye (`pick` recalcula el AABB mundial de cada candidato desde
   `node.world()` y los límites locales cacheados en `PickIndex.local_boxes`).
3. `out` se vacía al empezar; la capacidad se reutiliza. Con `first_only`, el
   resultado es idéntico al de ordenar todos los impactos y truncar a 1.
4. El orden es determinista: distancia y, en empate, `NodeId.index`; dentro de
   un mismo nodo gana el triángulo de índice más bajo en empate exacto.
   La normal mundial usa la inversa-transpuesta de la submatriz 3×3
   (`transpose(inv)`), correcta bajo escalado no uniforme o reflexión.
5. El BVH SAH reordena por centroide cuando la partición degenera y usa
   slab test en `f64` con margen conservador para rayos casi paralelos y
   redondeo `f32` de la intersección de triángulos.
6. `Bvh.raycast_pick` y `pick` comparten `intersect_triangle` (`det == 0.0` y
   cull opcional), de modo que las podas de `max_distance` y `first_only` no
   cambian qué triángulos golpean ni los bits de `PickHit`.
7. Geometría deformada (skin/morph) se pickea de forma aproximada; es una
   diferencia intencional documentada.

## Cómo probar

```sh
export PATH="$HOME/.blood/bin:$PATH"
blood test pkg/cherry3d/pick
blood check pkg/cherry3d/pick
```

## Deuda conocida

- La fase ancha es un barrido lineal sobre AABBs; el BVH por geometría ya
  acelera la narrow phase a O(log N_tris).
- `PickIndex.rebuild` recorre el grafo entero; con la `MeshStore` real se
  limitará a los `MeshId` vivos.
