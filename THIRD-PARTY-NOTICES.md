# Third-party notices

cherry3d incluye código adaptado de [Bloodshot](https://github.com/anomalyco/bloodshot)
(`6d06c60`), distribuido bajo la licencia MIT. Todo fichero adaptado lleva la
cabecera `// Adapted from bloodshot <ruta-original> (MIT, Anomaly, commit 6d06c60)`
y figura en la tabla de trazabilidad siguiente.

## Bloodshot — licencia MIT

MIT License

Copyright (c) 2026 Anomaly

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.

## Adapted files

| fichero cherry3d | fichero bloodshot | commit |
| --- | --- | --- |


## Códecs web on-demand (no versionados)

`js/web/build-codecs.sh` compila dos módulos wasm que se descargan solo cuando
un GLB usa compresión; no forman parte del wasm base ni del repositorio:

- Google Draco 1.5.9 (`google/draco`), Apache License 2.0, para
  `KHR_draco_mesh_compression`.
- Basis Universal / KTX-Software 4.4.2 (`KhronosGroup/KTX-Software`), Apache
  License 2.0, para transcodificar KTX2 ETC1S/UASTC.

Los modelos de `KhronosGroup/glTF-Sample-Assets` usados en la verificación
(Avocado: CC0-1.0; CarConcept y RiggedFigure: CC-BY-4.0) se descargan fuera
del repositorio y no se versionan.

## Three.js — FXAA 3.11 GLSL (MIT)

El shader FXAA 3.11 de `pkg/cherry3d/host.web/gl/post.blood` es un port del
algoritmo NVIDIA FXAA 3.11 adaptado de `examples/jsm/shaders/FXAAShader.js` de
three.js r188. La tabla de 32 desplazamientos de jitter de TAA en
`examples/web-runtime/post.blood` esta adaptada de `TAARenderPass.js` de
three.js 0.187.0.

MIT License — Copyright (c) 2010-2026 Three.js Authors

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.

## DejaVu Sans — atlas SDF (DejaVu Fonts License)

El atlas `js/web/assets/dejavu_sdf.bin` y las tablas de avances y kerning de
`examples/web-runtime/font_metrics.blood` se generan con
`tools/gen-font-atlas.py` a partir de `/usr/share/fonts/TTF/DejaVuSans.ttf`
(DejaVu Sans, © Bitstream, Inc., © Tavmjong Bah, © DejaVu Fonts contributors).
Licencia libre y permisiva (DejaVu Fonts License, basada en Bitstream Vera):

Permission is hereby granted, free of charge, to any person obtaining a copy
of the Font Software, to use, copy, merge, publish, distribute, and/or sell
copies of the Font Software, and to permit persons to whom the Font Software
is furnished to do so, subject to the following conditions:

The above copyright and trademark notices and this permission notice shall be
included in all copies of one or more of the Font Software typefaces.

The Font Software may be modified, altered, or added to, and in particular the
designs of glyphs and characters may be added, provided that such modification,
alteration or addition is done exclusively with the Font Software itself and
that the name or names of the copyright holders are not used to promote,
endorse or advertise any modified version, except to acknowledge the
contribution(s) of the copyright holders and with their prior written
permission.

THE FONT SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS
OR IMPLIED, INCLUDING BUT NOT LIMITED TO ANY WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT OF COPYRIGHT, PATENT,
TRADEMARK, OR OTHER RIGHT. IN NO EVENT SHALL THE COPYRIGHT HOLDER BE LIABLE
FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY, INCLUDING ANY GENERAL, SPECIAL,
INDIRECT, INCIDENTAL, OR CONSEQUENTIAL DAMAGES, WHETHER IN AN ACTION OF
CONTRACT, TORT OR OTHERWISE, ARISING FROM, OUT OF THE USE OR INABILITY TO USE
THE FONT SOFTWARE OR FROM OTHER DEALINGS IN THE FONT SOFTWARE.
