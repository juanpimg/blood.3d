# AGENTS · native-cli

Binario nativo de escritorio/headless que alimenta `native-cli`.

## Cómo ejecutar

```sh
export PATH="$HOME/.blood/bin:$PATH"
blood build examples/native-cli --release -o /tmp/native-cli
blood run native-cli.main -- --out /tmp/opencode/frame.png
```
