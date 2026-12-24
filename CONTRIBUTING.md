# Contribuir a blood.3d

1. Lee el `AGENTS.md` raíz y el del paquete que vayas a modificar.
2. Escribe primero el test que falla (RED) y luego la implementación mínima (GREEN).
3. Documenta cada ítem `pub` con `///` y registra cualquier nuevo código `B3D-XXXX` en `docs/errors.md`.
4. Mantén 0 globales mutables en `pkg/blood3d` (`tools/no-mutable-globals.sh`).
5. Antes de abrir PR o pushear, pasa las puertas locales:
   - `tools/ai-gates.sh check`
   - `blood lint`
   - `blood test`
   - `tools/gen-packages.sh --write && tools/gen-docs.sh --write && tools/check-docs.sh`
   - `tools/parity/check.sh`
   - `tools/ai-gates.sh goldens`
