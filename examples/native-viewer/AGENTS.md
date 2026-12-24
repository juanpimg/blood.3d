# AGENTS · native-viewer

Binario nativo de escritorio/headless que alimenta `native-viewer`.

## Cómo ejecutar

```sh
export PATH="$HOME/.blood/bin:$PATH"
blood build examples/native-viewer --release -o /tmp/native-viewer
blood run native-viewer.main -- --out /tmp/opencode/frame.png
```
