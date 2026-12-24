# AGENTS · blood3d.pick

Picking por raycast y aceleración espacial. Manual para una sesión de IA.

## Qué es

- `TriangleSoup`: vocabulario mínimo de triángulos (posiciones `f32` + índices
  `u32`, o lista implícita). M2 lo sustituye por `blood3d.geometry` detrás de
  la misma función.
- `PickIndex`: índice espacial explícito. Nunca es una caché escondida: se
  pasa como `mut` y se reconstruye solo cuando cambia `structural_revision`.
- `pick(...)`: narrow phase Möller–Trumbore en espacio local de cada nodo
  (matriz inversa), devuelve `PickHit` ordenados por distancia con desempate
  por `NodeId`.
- `world_bounds`: AABB de la caja local tras la matriz de mundo.

## Invariantes

1. Un nodo con matriz singular (escala 0) se salta, nunca trapa.
2. El índice se invalida **solo** por `structural_revision`; mover un nodo no
   lo reconstruye (`pick` recalcula el AABB mundial de cada candidato desde
   `node.world()` y los límites locales de su `TriangleSoup`).
3. `out` se vacía al empezar; la capacidad se reutiliza.
4. El orden es determinista: distancia y, en empate, `NodeId.index`.
   La normal mundial usa la inversa-transpuesta de la submatriz 3×3
   (`transpose(inv)`), correcta bajo escalado no uniforme o reflexión.
5. El BVH SAH reordena por centroide cuando la partición degenera y usa
   slab test en `f64` sin epsilon fijo para rayos casi paralelos.
6. Geometría deformada (skin/morph) se pickea de forma aproximada; es una
   diferencia intencional documentada.

## Cómo probar

```sh
export PATH="$HOME/.blood/bin:$PATH"
blood test pkg/blood3d/pick
blood check pkg/blood3d/pick
```

## Deuda conocida

- La fase ancha es un barrido lineal sobre AABBs; el BVH SAH por geometría
  (`B-BVH-MEM ≤ 1.5×`) llega cuando `blood3d.geometry` exista en `main`.
- `PickIndex.rebuild` recorre el grafo entero; con la `MeshStore` real se
  limitará a los `MeshId` vivos.
