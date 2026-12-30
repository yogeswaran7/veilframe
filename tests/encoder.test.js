import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { encoder } from '../web/encoder.js';
import { protect, presets } from '../web/protect.js';

const kernel = readFileSync('web/kernel.wasm');
const model = new Uint8Array(readFileSync('web/taesd_encoder.safetensors')).buffer;
test('encoder weights are the pinned upstream artifact', () => {
  assert.equal(createHash('sha256').update(new Uint8Array(model)).digest('hex'),
    '160d90c61c3a5ce50fe2cbe6404b3429f5763772d61b38523cc37e1525b4e19f');
});
test('TAESD input gradient matches a directional finite difference', async () => {
  const net = await encoder(kernel, model, 32, 32);
  const p = net.pixels;
  for (let i = 0; i < p.length; i++) p[i] = 0.5 + 0.45 * Math.cos(i * 2.78);
  const gradient = net.gradient(net.forward()).slice();
  const base = p.slice();
  const norm = gradient.reduce((s, x) => s + Math.abs(x), 0);
  function loss(step) {
    p.set(base.map((x, i) => x + step * Math.sign(gradient[i])));
    return net.forward().reduce((sum, x) => sum + x * x, 0) / 2;
  }
  const numerical = (loss(0.0001) - loss(-0.0001)) / 0.0002;
  assert.ok(norm > 0 && Math.abs(numerical / norm - 1) < 0.02);
});
for (const [mode, preset] of Object.entries(presets)) {
  test(mode + ' lowers latent error within bounds and preserves alpha', async () => {
    const width = 49, height = 27;
    const data = Uint8ClampedArray.from({ length: width * height * 4 }, (_, i) =>
      i % 4 === 3 && i % 7 ? 255 : (i * 67) % 256);
    const base = data.slice();
    const { bestLoss, initialLoss } = await protect({ data, width, height, mode }, kernel, model);
    assert.ok(bestLoss < initialLoss);
    assert.notDeepEqual(data, base);
    for (let i = 0; i < data.length; i++) {
      assert.ok(Math.abs(data[i] - base[i]) <= (i % 4 === 3 ? 0 : preset.limit));
    }
  });
}
test('no success for an unchanged transparent image', async () => {
  const data = new Uint8ClampedArray(32 * 32 * 4);
  await assert.rejects(protect({ data, width: 32, height: 32, mode: 'balanced' }, kernel, model), /No improvement/);
});

// Independent straightforward HWC implementation using the original OIHW
// tensor order. This also checks striding, padding and residual connections.
test('optimized encoder agrees with a direct TAESD forward pass', async () => {
  const net = await encoder(kernel, model, 32, 32);
  let pixels = Float32Array.from({ length: 32 * 32 * 3 }, (_, i) => (i % 23) / 22);
  pixels.forEach((v, i) => { net.pixels[Math.floor(i / 3) * 8 + i % 3] = v; });
  const size = new DataView(model).getUint32(0, true);
  const info = JSON.parse(new TextDecoder().decode(new Uint8Array(model, 8, size)));
  function values(name) {
    if (!info[name]) return null;
    const [a, b] = info[name].data_offsets;
    return new Float32Array(model, 8 + size + a, (b - a) / 4);
  }
  let side = 32;
  function conv(name, stride = 1) {
    const [outputs, inputs] = info[name + '.weight'].shape;
    const weights = values(name + '.weight'), bias = values(name + '.bias');
    const result = new Float32Array((side / stride) ** 2 * outputs);
    let index = 0;
    for (let y = 0; y < side; y += stride) {
      for (let x = 0; x < side; x += stride) {
        for (let o = 0; o < outputs; o++) {
          let sum = bias?.[o] ?? 0;
          for (let i = 0; i < inputs; i++) {
            const offset = (o * inputs + i) * 9;
            for (let row = Math.max(y - 1, 0); row <= Math.min(y + 1, side - 1); row++) {
              for (let col = Math.max(x - 1, 0); col <= Math.min(x + 1, side - 1); col++) {
                sum += weights[offset + 4 + (row - y) * 3 + col - x] * pixels[(row * side + col) * inputs + i];
              }
            }
          }
          result[index++] = sum;
        }
      }
    }
    side /= stride;
    pixels = result;
  }
  conv('0');
  for (let block = 1; block < 14; block++) {
    if (info[block + '.weight']) conv(block, 2);
    else {
      const skip = pixels;
      for (const part of [0, 2, 4]) {
        conv(block + '.conv.' + part);
        pixels = pixels.map((v, i) => Math.max(0, v + (part === 4 ? skip[i] : 0)));
      }
    }
  }
  conv('14');
  const actual = net.forward();
  pixels.forEach((v, i) => assert.ok(Math.abs(v - actual[Math.floor(i / 4) * 8 + i % 4]) < 0.0001));
});
