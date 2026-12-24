# AGENTS · bindings.basisu

Descriptores y lógica pura de integración externa. El código C++ se enlaza en
el host, nunca en el núcleo ni en el bundle wasm mínimo.

## Cómo probar

```sh
export PATH="$HOME/.blood/bin:$PATH"
blood test pkg/bindings.basisu
```
