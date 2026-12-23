# Errores B3D

Registro estable de los códigos de error de blood.3d. Un código `B3D-XXXX`
identifica una causa, no un sitio: el mismo código puede emitirse desde varios
paquetes, pero siempre con el mismo significado.

**Regla:** todo código emitido está registrado y documentado; todo código
registrado se emite. Un código no se reutiliza ni se renumera: si una causa
desaparece, la fila se queda con `deprecated`. `tools/check-b3d.sh` verifica
las dos direcciones sobre los `.blood` del repo y este registro.

Formato de un diagnóstico: `B3D-000N: <causa> (<campo>=<valor> ...) ·
suggestion: <sugerencia>`, sin asignar más de lo que el `Bytes` del llamador
ya posee (`CoreError.describe`).

| Code | Symbol | Cause | Suggestion | First seen | Test |
|---|---|---|---|---|---|
| B3D-0001 | `CoreError.InvalidHandle` | Un `Handle` nombra un slot libre o una generación vieja. | Comprueba índice y generación, o usa `ID_NONE`. | M0 · Task 3 | `pkg/blood3d/core/error_tests.blood` · `error: every code has a stable B3D id` |
| B3D-0002 | `CoreError.NameNotFound` | Un `StrId` no pertenece a este interner (`index` fuera de rango u `owner` distinto). | Interna el nombre en este `Names` antes de resolverlo. | M0 · Task 3 | `pkg/blood3d/core/error_tests.blood` · `error: every code has a stable B3D id` |
| B3D-0003 | `CoreError.CapacityExceeded` | Un store no puede crecer a `requested` entradas. | Sube la capacidad del store o libera entradas. | M0 · Task 3 | `pkg/blood3d/core/error_tests.blood` · `error: every code has a stable B3D id` |
| B3D-0004 | `CoreError.OutOfMemory` | Falló la reserva de `requested` bytes. | Libera memoria o baja el tamaño pedido. | M0 · Task 3 | `pkg/blood3d/core/error_tests.blood` · `error: every code has a stable B3D id` |
| B3D-0005 | `SceneError.NodeNotFound` | El `NodeId` no resuelve (slot libre o generación vieja). | Comprueba el id o usa `Scene.node` antes de mutar. | M1 | `pkg/blood3d/scene/error_tests.blood` · `error: every scene code has a stable B3D id` |
| B3D-0006 | `SceneError.ParentNotFound` | El padre de un alta o reparent no resuelve. | Usa un `NodeId` vivo de la misma escena. | M1 | `pkg/blood3d/scene/error_tests.blood` · `error: every scene code has a stable B3D id` |
| B3D-0007 | `SceneError.WouldCycle` | El reparent/attach crearía un ciclo. | Elige un padre fuera del subárbol del nodo. | M1 | `pkg/blood3d/scene/error_tests.blood` · `error: every scene code has a stable B3D id` |
| B3D-0008 | `SceneError.DegenerateTransform` | `attach` no puede descomponer una matriz con escala 0 o no finita. | Usa escala distinta de 0 y finita. | M1 | `pkg/blood3d/scene/error_tests.blood` · `error: every scene code has a stable B3D id` |
| B3D-0009 | `SceneError.RootImmutable` | La raíz no se puede detach/reparent/attach/destroy. | Crea un hijo o cierra la escena con `Scene.close`. | M1 | `pkg/blood3d/scene/error_tests.blood` · `error: every scene code has a stable B3D id` |

Los cuatro viven en `blood3d.core` y se mapean con
`CoreError.b3d_id(e)`; `CoreError.describe(e, mut out)` escribe el
diagnóstico completo. Los códigos de paquetes posteriores se añaden aquí en
el hito que los emite.

## Cómo añadir un código

1. Elige el siguiente número libre (nunca reutilices uno).
2. Añade la variante al enum de error de su paquete con doc comment `///`.
3. Mapea la variante al código en su función `b3d_id`.
4. Añade la fila a esta tabla con causa, sugerencia, primer hito y test.
5. Añade el test que afirma el código (y el `describe` donde exista).
6. `tools/check-b3d.sh` debe quedar en verde.
