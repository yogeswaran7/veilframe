# Sources and redistribution notices

## PhotoGuard

Copyright (c) 2022 Madry Lab. [MIT license](web/licenses/PhotoGuard.txt).

Veilframe adapts the projected gradient optimization described in [the PhotoGuard demo at commit 686bea7](https://github.com/MadryLab/photoguard/blob/686bea75c786cb46c88fc396a0cd0ee3d7d28c2e/demo/app.py). The web UI, browser execution path, target construction, contrast limits, pooling and optimization schedule differ. No original example photographs, target image or Stable Diffusion checkpoints are distributed.

## Tiny AutoEncoder for Stable Diffusion

Copyright (c) 2023 Ollin Boer Bohan. [MIT license](web/licenses/TAESD.txt).

The encoder implements the [TAESD architecture](https://github.com/madebyollin/taesd). The unmodified [encoder weights](https://huggingface.co/madebyollin/taesd/blob/614f76814bbe30edbe2e627ace1c2234c81a2c0e/taesd_encoder.safetensors) come from the [MIT-licensed model repository](https://huggingface.co/madebyollin/taesd).

- File `web/taesd_encoder.safetensors`
- Revision `614f76814bbe30edbe2e627ace1c2234c81a2c0e`
- SHA-256 `160d90c61c3a5ce50fe2cbe6404b3429f5763772d61b38523cc37e1525b4e19f`

## Build and test tools

The SIMD kernel was compiled with [AssemblyScript](https://github.com/AssemblyScript/assemblyscript) 0.28.21 ([Apache License 2.0](web/licenses/AssemblyScript.txt)). [Playwright](https://github.com/microsoft/playwright) is used for development tests. The compiler, test runner and npm dependency tree are not served to site visitors. See the lockfile for pinned development dependencies.

## Other assets

The illustrative portrait in `web/sample.png` was generated with OpenAI image generation for this project. The logo, seal and interface graphics are authored as SVG. The page uses system fonts.
