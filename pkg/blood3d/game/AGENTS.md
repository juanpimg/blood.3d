# AGENTS · blood3d.game

Lógica pura y determinista del juego táctil `examples/web-touch`: estado plano
sin globales mutables, `dt` fijo, LCG sembrado y colisiones círculo-círculo.

## Cómo probar

```sh
export PATH="$HOME/.blood/bin:$PATH"
blood test pkg/blood3d/game
```
