# Cola de trabajo · blood.3d

Alcance: **A** (ver `docs/superpowers/plans/2026-12-24-cleanup-and-completion.md`).

Regla: un dueño por hito, rama/worktree propio, `git pull --rebase` antes de
empezar, commit + push al cerrar. Nunca dos agentes en `main` a la vez. No se
ejecuta `tools/ai-gates.sh no-gpu` dentro del bucle de desarrollo: una sola
pasada al final del plan.

| Hito / tarea | Dueño | Rama | Estado |
|---|---|---|---|
| Fase 1 · limpieza de artefactos y referencias | sesión actual | `main` | hecho (`cf67602`) |
| `LD-02` (P0) | sesión actual | `main` | hecho (`73be069`) |
| `T-02`, `T-06`, `LD-04`, `LD-09`, `R-03` (P1) | sesión actual | `main` | hecho (`2ef0822`, `323ffdc`, `feb50f8`) |
| 54 P2 + 46 P3 | sesión actual | `main` | hecho (318/318) |
| Calibración de 42 presupuestos | sesión actual | `main` | 15 congelados, 7 calibrados, 20 pendientes (16 GPU-only + 4 sin artefacto/fixture) |
| Verificación única final | sesión actual | `main` | hecho (786/786, no-gpu verde) |
