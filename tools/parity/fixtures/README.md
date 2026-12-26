# Fixtures negativos de paridad

Los cuatro JSON de este directorio (~400 KiB en total) ya no se versionan: se
derivan de `docs/parity-status.json` en un directorio temporal durante
`tools/ci.sh native` con `python3 tools/parity/gen-fixtures.py <dir>`.

Cada fixture inyecta exactamente un defecto y falla
`tools/parity/check.sh --status <fixture>` con el mensaje esperado:

| Fixture | Defecto | Mensaje |
|---|---|---|
| `duplicate` | duplica la fila `M-01` | `parity: duplicate id: M-01` |
| `missing` | elimina `M-02` | `parity: expected 328 rows, found 327` |
| `p0-difference` | `M-01` → `intentional-difference` | `parity: P0 row M-01 may not be intentional-difference` |
| `bad-tier-count` | `P2-animation-ccdik` → `P3` | `parity: tier count mismatch: P2 expected 107, found 106` |
