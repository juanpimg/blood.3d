# Acta de calibración de presupuestos

Registro de cada cambio de techo o de estado de un presupuesto `B-*`. Una fila
se añade junto al PR que cambia `bench/budgets.blood` o `size-budget.json`, con
la medición adjunta. Se llena al calibrar cada fila o en M26.

| ID | Estado anterior | Estado nuevo | Medición | Fecha | PR |
|---|---|---|---|---|---|

## Deuda: `bench --compare` todavía no compara

`bench/baselines/m0.json` no se puede comparar con una ejecución nueva:
`blood bench --compare` valida primero el checksum `ck` de cada benchmark y
`ck` depende del número de iteraciones que el arnés calibra en cada ejecución
(`ips` cambia entre corridas). La comparación falla siempre con
`CHECKSUM_MISMATCH ... baseline expected=<ck> got=<ck>`, no por una regresión.

- Evidencia (2026-12-23, `linux-x64`, Blood 0.0.19):
  `CHECKSUM_MISMATCH blood3d.bench.bench_handle_validate baseline
  expected=334845269 got=167073109`.
- Fijar el gobernador en `performance` no lo arregla: el checksum no mide
  frecuencia, mide el contador que el benchmark devuelve, y ese contador escala
  con las iteraciones. En este entorno no hay sudo sin contraseña para cambiar
  el gobernador (`powersave`), así que la regeneración del baseline no se pudo
  intentar en condiciones.
- Decisión: `B-BENCH` sigue `provisional`; `tools/ci.sh` mide y publica
  (`bench/baselines/ci.json`) pero **no** finge una puerta de comparación. El
  paso queda como comentario de deuda hasta que el arnés fije las iteraciones
  (o compare métricas normalizadas en vez de checksums) y se calibre el
  baseline en la máquina de referencia.
