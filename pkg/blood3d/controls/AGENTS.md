# AGENTS · blood3d.controls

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
4. `yaw` se envuelve a `[-PI, PI]` para no perder precisión.
5. `apply` **no muta la cámara**: devuelve un `CameraDelta`; el dueño de la
   escena decide si marca el nodo sucio.
6. 0 asignaciones en el camino caliente (`@budget` en `orbit_hot_path`).

## Cómo probar

```sh
export PATH="$HOME/.blood/bin:$PATH"
blood test pkg/blood3d/controls
```

## Deuda conocida

- Solo `Orbit` está implementado; Map/Fly/FirstPerson/Trackball/Arcball,
  gizmos de `Transform` y `DeviceOrientation` llegan en el resto de M12.
- Los muelles de `pkg/motion` (inercia) aún no están conectados.
