# Hardware de referencia

Máquina de referencia donde se toman los baselines de `bench/` y las mediciones
que calibran los presupuestos `B-*`.

```text
CPU:    12th Gen Intel(R) Core(TM) i7-12700H (20 hilos lógicos, 4.70 GHz máx)
RAM:    15 980 140 kB (~15,2 GiB)
GPU:    NVIDIA GeForce RTX 4060 Laptop GPU, 8 GiB, driver 620.85.02
        + Intel Iris Xe Graphics (ADL GT2), Mesa 26.3.3
SO:     CachyOS Linux, kernel 6.18.68-1-cachyos-lts, x86_64
CC:     Clang 23.1.7, LLD 23.1.7, brotli 1.2.1
Blood:  0.0.23
Nota:   el gobernador de CPU debe estar en `performance` antes de medir
        (la máquina de desarrollo arranca en `powersave`).
```

Una medición tomada en otra máquina no calibra estos presupuestos: solo sirve
para comparar ratios y se anota con su hardware en el baseline JSON.
