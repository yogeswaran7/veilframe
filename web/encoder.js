// TAESD encoder. See licenses/TAESD.txt. Only input gradients are needed,
// so weights are constant and each activation doubles as its ReLU mask.
export async function encoder(kernel, model, width, height) {
  if (width % 32 || height % 32 || width < 32 || height < 32 ||
      width > 512 || height > 512) throw Error('Invalid working dimensions');
  const { instance } = await WebAssembly.instantiate(kernel);
  const { memory, conv, relu, backward, add } = instance.exports;
  let next = memory.buffer.byteLength;
  function alloc(n) {
    const address = next;
    next += n * 4;
    if (next > memory.buffer.byteLength) memory.grow(Math.ceil((next - memory.buffer.byteLength) / 65536));
    return address;
  }
  const floats = (ptr, n) => new Float32Array(memory.buffer, ptr, n);
  const headerSize = new DataView(model).getUint32(0, true);
  const header = JSON.parse(new TextDecoder().decode(new Uint8Array(model, 8, headerSize)));
  function tensor(key) {
    const { data_offsets: [start, end], dtype } = header[key];
    if (dtype !== 'F32') throw Error('Invalid encoder weights');
    return new Float32Array(model, 8 + headerSize + start, (end - start) / 4);
  }
  // Convert PyTorch OIHW weights to output blocks of 8. Pad RGB and
  // the four latent channels with zeros. Precompute adjoints for the gradient.
  function pack(name, transpose) {
    const key = name + '.weight';
    const [oc, ic] = header[key].shape;
    const n = Math.max(8, oc), m = Math.max(8, ic);
    const ptr = alloc(n * m * 9);
    const data = tensor(key), dst = floats(ptr, n * m * 9);
    for (let o = 0; o < oc; o++) {
      for (let i = 0; i < ic; i++) {
        for (let p = 0; p < 9; p++) {
          const offset = transpose
            ? (i >> 3) * n * 9 + (8 - p) * n + o
            : (o >> 3) * m * 9 + p * m + i;
          dst[offset * 8 + ((transpose ? i : o) & 7)] = data[(o * ic + i) * 9 + p];
        }
      }
    }
    return ptr;
  }

  const scratch = alloc(width * 9 * 64);
  const zero = alloc(64);
  const input = alloc(width * height * 8);
  const area = width * height * 64;
  const gradA = alloc(area), gradB = alloc(area), shortcut = alloc(area);
  const layers = [];
  let w = width, h = height, channels = 8, src = input;
  function layer(name, stride = 1, activation = false, skip = 0, start = false) {
    const cout = name === '14' ? 8 : 64;
    const count = w * h * cout / (stride * stride);
    const dst = alloc(count);
    const bias = alloc(cout);
    if (header[name + '.bias']) floats(bias, cout).set(tensor(name + '.bias'));
    layers.push({ src, dst, w, h, channels, cout, count, stride, activation, skip, start,
      weights: pack(name, false), adjoint: pack(name, true), bias });
    w /= stride;
    h /= stride;
    channels = cout;
    src = dst;
  }
  layer('0');
  for (let i = 1; i <= 13; i++) {
    if ([2, 6, 10].includes(i)) layer(String(i), 2);
    else {
      const skip = src;
      layer(i + '.conv.0', 1, true, 0, true);
      layer(i + '.conv.2', 1, true);
      layer(i + '.conv.4', 1, true, skip);
    }
  }
  layer('14');
  const latentSize = w * h * 8;
  return {
    pixels: floats(input, width * height * 8),
    forward() {
      for (const l of layers) {
        conv(l.src, l.dst, l.weights, l.bias, scratch, l.w, l.h, l.channels, l.cout, l.stride);
        if (l.activation) relu(l.dst, l.skip, l.count);
      }
      return floats(src, latentSize);
    },
    gradient(delta) {
      let current = gradA, next = gradB;
      floats(current, latentSize).set(delta);
      for (let i = layers.length - 1; i >= 0; i--) {
        const l = layers[i];
        if (l.activation) backward(current, l.dst, l.count);
        if (l.skip) floats(shortcut, l.count).set(floats(current, l.count));
        conv(current, next, l.adjoint, zero, scratch, l.w / l.stride,
          l.h / l.stride, l.cout, l.channels, -l.stride);
        if (l.start) add(next, shortcut, l.count);
        [current, next] = [next, current];
      }
      return floats(current, width * height * 8);
    }
  };
}
