# Glosario canónico

**Un concepto, una palabra.** Los identificadores de `cherry.3d` usan este
vocabulario; antes de nombrar un tipo, función, campo o subcomando, comprueba
si el concepto ya tiene nombre aquí. El vocabulario se vigila con
`tools/check-lexicon.sh`.

## Núcleo de imagen y escena

| Término | Significado | No usar |
|---|---|---|
| `Frame` | Un resultado de render completo (color RGBA8 o HDR, más metadatos de cámara y tiempo). No confundir con el token de grafo `cherry3d.render.Frame`. | `Picture`, `Image` para el resultado |
| `Scene` | Grafo de nodos, geometrías, materiales, luces y cámaras listo para renderizar. | `World`, `Stage` |
| `Post` | Cadena determinista de pasos de post-proceso sobre un `Frame` HDR. | `Effects`, `Filter` |
| `Grade` | Transformación de color (AgX/ACES/LUT/film-stock) aplicada al final de `Post`. | `ColorCorrection`, `Tone` |
| `Shot` | Una toma declarada en una receta de película: cámara, escena, rango temporal y `QualityPreset`. | `Clip` (reservado a `cherry3d.animation`) |
| `Film` | Receta reproducible que ordena `Shot`s y `Take`s con semilla y timestep fijos. | `Project`, `Sequence` |
| `Take` | Una ejecución concreta y hash-verificable de un `Shot` o `Film`. | `Run`, `Attempt` |
| `Proof` | Evidencia inspeccionable de un `Take`: hash, parity, métricas y decisiones. | `Report` genérico |
| `Publish` | Entrega de `Take`s y `Proof`s aprobados, sin re-renderizar. | `Export`, `Deploy` |

## Herramientas de agente (CLI y gates)

| Término | Significado | No usar |
|---|---|---|
| `Catalog` | Índice buscable de símbolos `pub` y recetas, generado desde `///`. | `Registry`, `Index` |
| `Descriptor` | Entrada de `Catalog`: firma, paquete, fuente y resumen de un símbolo. | `Info`, `Entry`, `Record` |
| `Spec` | Contrato declarativo inmutable que describe entradas y límites antes de ejecutar. | `Cfg`, `Config` para entradas inmutables |
| `Options` | Ajustes explícitos del llamador que modifican una ejecución (`ImportOptions`, `QualityPreset`). | `Opts`, `Args`, `Params` |
| `Config` | Ajustes persistidos de una receta (`film.json`), no overrides de CLI. | `Cfg`, `Settings` |
| `Measure` | Medición determinista de un `Frame` o `Proof` (píxel, región, PSNR/SSIM). | `Stats`, `Analyze` |
| `Qa` | Comprobación de calidad reproducible sobre un `Take` o `Proof`. | `Validate`, `Check` genérico |
| `Pick` | Selección de un píxel o valor concreto de un `Frame` para inspección. | `Sample`, `Probe` |
| `Id` | Identificador opaco con generación (`Handle`, `NodeId`, `ShotId`). | `Key`, `Token` (token es de `cherry3d.render`) |
| `Result` / `Report` | Valor de retorno con éxito o `B3D-XXXX` / resumen legible de una comprobación. | `Err`, `Problem`, `Status` |

## Reglas de nombre

- Prefijos prohibidos en símbolos `pub` nuevos: `get_`, `of_`, `make_`.
  Usa el nombre directo (`scene_of` → `Scene`, `make_frame` → `Frame.new`).
- Sufijos prohibidos en símbolos `pub` nuevos: `Opts`, `Cfg`, `Err`,
  `Problem`, `Info`, `Bank`. Usa `Options`, `Config`, `<Dominio>Error`,
  `Descriptor`, `Spec`, `Report`.
- Las variantes de enum no se llaman `None`: usa `std.Option` o un nombre de
  dominio (`Empty`, `Unset`, `Absent`). El uso de `.None` de `std.Option` es
  normal y no está prohibido.
- Los tests se llaman `<tema>_tests.blood` y no exportan `pub`; nunca
  `<tema>_tests_<variant>.blood`.

Las excepciones preexistentes están congeladas en
`tools/lexicon-allowlist.txt` y `tools/structure-allowlist.txt` como ratchet
que solo puede decrecer; el léxico cuenta instancias individuales (cada `pub`
en test y cada variante `None`), no ficheros.
