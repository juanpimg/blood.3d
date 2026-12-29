# Guía de estilo de cherry.3d

Complementa `AGENTS.md` y [`docs/GLOSSARY.md`](GLOSSARY.md). El canon de
nombres y estructura se comprueba con `tools/check-lexicon.sh`,
`tools/check-structure.sh` y `tools/check-dag.sh`.

## Vocabulario cerrado

- **Un concepto, una palabra**: consulta `docs/GLOSSARY.md` antes de crear un
  símbolo `pub`. Sin `*V2` nuevos ni sinónimos de conceptos ya nombrados.
- Sufijos cerrados para tipos nuevos: `Options` (ajustes del llamador),
  `Config` (receta persistida), `Descriptor` (entrada de catálogo), `Spec`
  (contrato inmutable), `Id` (identificador con generación), `Report`
  (resumen de comprobación), `Error` (fallo tipado `B3D-XXXX`).
- Prohibidos en `pub`: prefijos `get_`, `of_`, `make_`; sufijos `Opts`,
  `Cfg`, `Err`, `Problem`, `Info`, `Bank`; variantes de enum llamadas `None`
  (usa `std.Option` o un nombre de dominio).
- Sin `*_tests_*.blood`; los tests viven en `<tema>_tests.blood` y no
  declaran `pub`.

## Forma del código

- **Aridad < 6** en APIs públicas nuevas: agrupa parámetros en `Options` o
  `Spec` cuando la firma crezca. Las firmas históricas con más parámetros se
  conservan por estabilidad, no se replican.
- **Sin `let mut`**: Blood expone la mutabilidad en la firma (`mut s: PtScene`)
  y en la llamada (`f(mut s)`), no en enlaces locales. `tools/check-lexicon.sh`
  lo comprueba.
- Todo `pub` lleva `///` inmediatamente antes (los atributos `@derive` pueden
  ir entre el comentario y el item); `tools/check-docs.sh` lo verifica.
- Naming: ficheros y funciones `snake_case`, tipos `UpperCamel`, paquetes
  `cherry3d.*` con namespace igual al nombre del paquete, apps en `kebab-case`.
  Código e identificadores en inglés; prosa, doc comments de usuario y
  documentación en español.
- Errores: códigos `B3D-XXXX` estables, registrados en `docs/errors.md` y
  cubiertos por un test (`tools/check-b3d.sh`).
- Determinismo: sin reloj real, aleatoriedad del sistema, fast-math ni
  globales mutables (`tools/no-mutable-globals.sh`).

## Estructura y capas

- Módulo de producción ≤ 750 LOC; directorio ≤ 25 ficheros `.blood` de
 producción. Para crecer, divide por responsabilidad en el mismo namespace
  (los helpers `fn` privados se comparten entre ficheros hermanos sin
  re-exportaciones) y conserva la API `pub` y los doc comments.
- Capas en `tools/layers.tsv`: `0 core`, `1 data/loaders`, `2 render`,
  `3 host`, `4 video/apps`. Las dependencias fluyen hacia abajo (de número
  mayor a menor); `core`/`scene` no nombran FFI ni I/O.
- Ratchets: `tools/structure-allowlist.txt` y `tools/lexicon-allowlist.txt`
  solo pueden decrecer. Al corregir una excepción, borra o baja su entrada y
  el techo del encabezado en el mismo commit. En el léxico, los techos y los
  recuentos por fichero cuentan **instancias** (cada `pub` en test y cada
  variante `None`), no ficheros: añadir una segunda instancia en un fichero
  permitido falla hasta bajar el ratchet.

## Copias de código

- Código adaptado de Bloodshot (MIT, Anomaly, commit `6d06c60`) lleva
  `// Adapted from bloodshot <ruta> (MIT, Anomaly, commit 6d06c60)` y una
  fila en `THIRD-PARTY-NOTICES.md`; `tools/check-copy-notices.sh` lo verifica.
- No se copia `pkg/` upstream de Blood sin declararlo como dependencia
  `.Blood` en `package.lock`.

## Comprobación

```sh
sh tools/tests/check_structure_test.sh
sh tools/tests/check_lexicon_test.sh
sh tools/tests/check_dag_test.sh
tools/ai-gates.sh docs
```
