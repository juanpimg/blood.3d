# Contribuir

## Reglas

- **TDD obligatorio:** cada cambio empieza por un test que falla y termina con
  todos los tests en verde (`blood check`, `blood lint` y los tests del
  paquete). No se empieza una tarea con la anterior en rojo.
- **Un commit por tarea**, con el formato `m0(N): <qué>` que usa el plan por
  tareas.
- **Formato de plan por tareas:** cada hito genera su plan en
  `docs/superpowers/plans/` con una sección por tarea (Files, Interfaces,
  Steps con test que falla, implementación, verificación y commit).
- **No se commitea** `.blood/` ni `dist/` (ya están en `.gitignore`).
- **No se sube un umbral sin medición:** cambiar un techo o un estado de
  presupuesto exige un PR con la medición adjunta y un acta en
  `bench/calibration.md`.
- **Naming en inglés** para ficheros, funciones, tipos y comandos; la prosa y
  los documentos en español. Paquetes `blood3d.*`, ficheros y funciones
  `snake_case`, tipos `UpperCamel`, tests en `*_tests.blood`.
- **No se inventan APIs de std:** toda firma dudosa se comprueba con
  `blood guide std` o `blood map --sig '<patrón>'`.
- Todo item `pub` lleva doc comment `///`.

Antes de abrir un PR, ejecuta `tools/check-repo.sh` y, cuando exista,
`tools/ai-gates.sh check`.
