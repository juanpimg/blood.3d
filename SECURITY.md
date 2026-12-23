# Seguridad

## Versiones soportadas

Ninguna: blood.3d está en pre-alpha (M0) y no hay releases. Solo se mantiene la
rama de desarrollo actual.

## Reportar una vulnerabilidad

No abras un issue público. Escribe en privado al mantenedor (JP) a través del
contacto del perfil del repositorio, con una descripción del problema, pasos de
reproducción y el impacto que crees que tiene. Se acusa recibo y se coordina la
divulgación antes de publicar nada.

## Alcance

Aplica al wasm que corre en el navegador (`wasm32-unknown-unknown`), a los
binarios nativos (`linux-x64`, `macos-arm64`) y a los bindings FFI
(`bindings/*`). Los bugs de corrección gráfica sin impacto de seguridad van
como issues normales.
