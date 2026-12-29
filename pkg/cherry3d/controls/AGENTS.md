# AGENTS · cherry3d.controls

Estado puro de cámara e interacción. Manual para una sesión de IA.

## Qué es

- `ControlInput`: input abstracto (`PointerMove`, `PointerButton`, `Wheel`,
  `Drag`, `Key`, `Tick`, `Reset`). Los hosts traducen sus eventos a esto.
- `Orbit`: cámara orbital (yaw, pitch, distancia, target, límites).
- `CameraPose`: posición + target que el llamador aplica a una `Camera`.
- `CameraDelta`: qué cambió en un frame (orbit, pan, dolly, `changed`).

## Invariantes

1. **Nunca NaN**: todo campo se guarda con `finite`; un input inválido se
   ignora. Hay un barrido determinista de 200 000 eventos que lo prueba.
2. `distance` siempre en `[min_distance, max_distance]` y `> 0`.
3. `pitch` en `[-max_polar, max_polar]`: la cámara nunca cruza los polos.
4. `yaw` se envuelve a `[-PI, PI]` mediante reducción `f64.floor` repetida
   (sin desbordamiento para ángulos extremos) para no perder precisión.
   `.Reset` restaura la pose completa de `new()` (incluido `target`, `position`,
   botones y teclas mantenidas).
5. `apply` **no muta la cámara**: devuelve un `CameraDelta`; el dueño de la
   escena decide si marca el nodo sucio.
6. 0 asignaciones en el camino caliente (`@budget` en `orbit_hot_path`).

## Cómo probar

```sh
export PATH="$HOME/.blood/bin:$PATH"
blood test pkg/cherry3d/controls
```

## Deuda conocida

- Solo `Orbit` está implementado; Map/Fly/FirstPerson/Trackball/Arcball,
  gizmos de `Transform` y `DeviceOrientation` llegan en el resto de M12.
- Los muelles de `pkg/motion` (inercia) aún no están conectados.
