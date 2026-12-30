// Based on PhotoGuard's targeted projected gradient descent (MIT).
// Use the same area pooling for each evaluation, including after applying
// clipped integer edits to the full-resolution image. No resized export.
import { encoder } from './encoder.js';

export const presets = {
  subtle: { limit: 3, steps: 6 },
  balanced: { limit: 7, steps: 9 },
  strong: { limit: 14, steps: 12 }
};

export async function protect({ data, width, height, mode }, kernel, model, report = () => {}) {
  const { limit, steps } = presets[mode];
  const scale = Math.min(1, 256 / Math.max(width, height));
  const w = Math.max(1, Math.round(width * scale));
  const h = Math.max(1, Math.round(height * scale));
  const paddedWidth = Math.ceil(w / 32) * 32;
  const paddedHeight = Math.ceil(h / 32) * 32;
  const net = await encoder(kernel, model, paddedWidth, paddedHeight);
  const { pixels } = net;
  const edits = new Int8Array(pixels.length);
  const best = new Int8Array(edits.length);
  const first = Math.floor((paddedHeight - h) / 2) * paddedWidth + Math.floor((paddedWidth - w) / 2);

  // Apply the same step across each pooling cell (the sign of the
  // derivative through an average). Composite transparency on neutral gray.
  function project(changes, write = false) {
    for (let y = 0; y < h; y++) {
      const top = Math.floor(y * height / h), bottom = Math.floor((y + 1) * height / h);
      for (let x = 0; x < w; x++) {
        const left = Math.floor(x * width / w), right = Math.floor((x + 1) * width / w);
        const k = (first + y * paddedWidth + x) * 8;
        let red = 0, green = 0, blue = 0;
        for (let row = top; row < bottom; row++) {
          for (let i = 4 * (row * width + left); i < 4 * (row * width + right); i += 4) {
            const alpha = data[i + 3] / 255;
            if (!alpha) continue;
            const r = Math.min(255, Math.max(0, data[i] + changes[k]));
            const g = Math.min(255, Math.max(0, data[i + 1] + changes[k + 1]));
            const b = Math.min(255, Math.max(0, data[i + 2] + changes[k + 2]));
            if (write) {
              data[i] = r; data[i + 1] = g; data[i + 2] = b;
            }
            red += (r - 128) * alpha;
            green += (g - 128) * alpha;
            blue += (b - 128) * alpha;
          }
        }
        const total = (bottom - top) * (right - left) * 255;
        pixels[k] = 128 / 255 + red / total;
        pixels[k + 1] = 128 / 255 + green / total;
        pixels[k + 2] = 128 / 255 + blue / total;
      }
    }
  }

  // Reduce visible banding by using a smaller budget on smooth regions.
  // Derive the budget once from the unmodified image.
  const bounds = new Uint8Array(edits.length);
  function measureContrast() {
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const k = (first + y * paddedWidth + x) * 8;
        let variation = 0;
        for (const [dx, dy] of [[0, 1], [0, -1], [1, 0], [-1, 0]]) {
          if (x + dx < 0 || x + dx >= w || y + dy < 0 || y + dy >= h) continue;
          const j = k + (dy * paddedWidth + dx) * 8;
          for (let c = 0; c < 3; c++) variation += Math.abs(pixels[k + c] - pixels[j + c]);
        }
        const budget = Math.round(limit * Math.min(1, 0.23 + variation * 0.75));
        bounds.fill(budget, k, k + 3);
      }
    }
  }

  pixels.fill(128 / 255);
  const target = net.forward().slice();
  report(1, 2 * steps + 2);
  let initialLoss, bestLoss = Infinity;
  for (let t = 0; t <= steps; t++) {
    project(edits);
    const delta = net.forward().slice();
    let loss = 0;
    for (let i = 0; i < delta.length; i++) {
      delta[i] -= target[i];
      loss += delta[i] ** 2;
    }
    if (!t) { initialLoss = loss; measureContrast(); }
    if (loss < bestLoss) {
      bestLoss = loss;
      best.set(edits);
    }
    report(2 * t + 2, 2 * steps + 2);
    if (t === steps || loss === 0) break;
    const gradient = net.gradient(delta);
    const step = Math.max(1, Math.round(limit * 0.45 * (1 - t / steps)));
    for (let i = 0; i < edits.length; i++) {
      edits[i] = Math.min(bounds[i], Math.max(-bounds[i], edits[i] - step * Math.sign(gradient[i])));
    }
    report(2 * t + 3, 2 * steps + 2);
  }
  if (!(bestLoss < initialLoss)) throw new RangeError('No improvement');
  project(best, true);
  return { data, initialLoss, bestLoss };
}
