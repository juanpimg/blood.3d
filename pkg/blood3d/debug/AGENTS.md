# AGENTS · blood3d.debug

Helpers de depuración como **datos**, no como objetos de escena.

## Qué es

Funciones que escriben segmentos de línea en un `Vec<Segment>` que el llamador
posee: `axes`, `grid`, `box_edges`, `arrow`. Ninguna toca el renderer ni el
grafo, así que un test las verifica sin GPU.

## Invariantes

1. Nunca asignan en el camino caliente: el `Vec` se reserva fuera y las
   funciones solo hacen `push` (`@budget` en `helpers_hot_path`).
2. Clampean entradas absurdas en vez de explotar (grid a 1024 divisiones).
3. Devuelven el número de segmentos escritos, no un `bool`.
4. Sin estado global: el color y el tamaño se pasan siempre.

## Cómo probar

```sh
export PATH="$HOME/.blood/bin:$PATH"
blood test pkg/blood3d/debug
```

## Deuda conocida

- Faltan los helpers de cámara/luces/skleton, el overlay `Stats`, el
  inspector y los gizmos (resto de M14).
