# Veilframe

Generate a full-resolution PNG with small pixel changes intended to disrupt AI image editing. The browser runs a compact neural encoder locally. No account, API key, GPU server or photo upload is required.

**Experimental.** A successful run means the adjustments moved a particular encoder's representation closer to a gray target. We have not verified resistance to real-world image editors. Recompression, resizing, filtering or a different model may defeat the effect. Treat shared photos as editable.

## Run locally

With Node.js 20 or newer installed, run the following from the repository root.

```sh
npm start
```

Open [localhost on port 4173](http://127.0.0.1:4173). The app and model are included. Running the site locally requires no package installation or external connection. Use a current browser with WebAssembly SIMD, module workers and Canvas support. Opening the HTML directly from disk will prevent the worker from loading.

1. Select or drop one JPEG, PNG or WebP. Alternatively, use the included sample portrait.
2. Choose Subtle, Balanced or Strong. Select **Generate protected copy**. Processing time depends on your device.
3. Compare Original and Protected. Select **Download PNG** to save a copy or **Clear photo** to discard the session.

Files are limited to 20 MB, 16 million pixels and 8,192 pixels per side. Animated files yield one frame. The output uses the oriented dimensions and browser-decoded 8-bit color. Canvas color conversion and transparency rounding can affect individual channels. The app does not copy original EXIF or GPS metadata.

## Privacy and hosting

- Image pixels pass from a local file or sample to a canvas, then to a dedicated Web Worker and back. The download button encodes the result in the browser.
- This project has no photo endpoint, telemetry, third-party scripts, analytics, accounts, service workers or persistent image store. The local server accepts only GET and HEAD and does not log requests.
- The browser requests static site resources including an example portrait and about 4.9 MB of model weights. Those requests contain no selected filename or photo data. A hosting provider can see normal request metadata, including IP address and timing. Use the local server offline to avoid third-party hosting.
- Clearing or leaving the page terminates the worker, clears canvases and revokes any download URL. Browser and OS memory management, caches, extensions, saved files and download history are outside the app's control. This is not secure memory erasure.
- To host independently, serve only the contents of `web/` over HTTPS, preserving relative paths and JavaScript MIME types. Do not inject analytics or other scripts on a page handling private photos.

## Method

Veilframe adapts the targeted encoder optimization from [Madry Lab's PhotoGuard demo](https://github.com/MadryLab/photoguard/blob/686bea75c786cb46c88fc396a0cd0ee3d7d28c2e/demo/app.py). It uses [TAESD](https://github.com/madebyollin/taesd) in place of the full Stable Diffusion VAE. It does not run the diffusion attack, inpainting or text-to-image generation. Results from the original paper cannot be assumed to transfer to this implementation.

1. Area-average the oriented frame at up to 256 pixels on the long edge. Center it on gray padding for the SIMD kernel. Composite translucency against the same gray for evaluation.
2. Encode a neutral target and the image using TAESD. Compute gradients of squared latent distance through the residual convolutional network.
3. Apply sign-gradient steps, bounding RGB changes by local contrast and preset. Evaluate the actual clipped integer changes at each step, keeping the lowest-error candidate. An unchanged objective produces an error.
4. Apply the winning edits to the source cells at full resolution while retaining alpha. Changes can be visible, particularly at higher settings or on large inputs.

| Preset | Maximum change per RGB channel before canvas encoding | Steps |
| --- | ---: | ---: |
| Subtle | 3 / 255 | 6 |
| Balanced | 7 / 255 | 9 |
| Strong | 14 / 255 | 12 |

## Development and tests

```sh
npm ci
npm run build
npm test
npx playwright install chromium
npm run test:browser
```

The build compiles [the AssemblyScript kernel](tools/kernel.ts) to the checked-in `web/kernel.wasm`. Node tests check the model hash, compare the optimized encoder with an independent direct implementation, check a numerical derivative and verify bounds and objective reduction. Chromium tests exercise file selection, drag-and-drop, a real PNG download, request destinations, browser storage, cancellation, mobile layout and clearing. These tests do not measure protection against third-party editing systems.

## Attribution

Independent project inspired by Hadi Salman, Alaa Khaddaj, Guillaume Leclerc, Andrew Ilyas and Aleksander Madry, [Raising the Cost of Malicious AI-Powered Image Editing](https://arxiv.org/abs/2302.06588) (2023).

The original project code is under the [MIT license](LICENSE). Retain the [third-party notices](THIRD_PARTY.md) and license files when redistributing. The sample portrait was generated for this project.
