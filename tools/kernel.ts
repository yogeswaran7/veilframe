// HWC tensors. Stage one output row at a time to keep scratch space small.
// The transpose uses flipped kernels and zero insertion for stride-two layers.
export function conv(src: usize, out: usize, weights: usize, bias: usize,
  scratch: usize, width: i32, height: i32, cin: i32, cout: i32, stride: i32): void {
  const w = stride == 2 ? width >> 1 : stride == -2 ? width << 1 : width;
  const h = stride == 2 ? height >> 1 : stride == -2 ? height << 1 : height;
  const k = 9 * cin;
  const dx = stride == 2 ? 2 : 1;
  const bytes = cin * 4;
  for (let y = 0; y < h; y++) {
    let row = scratch;
    for (let x = 0; x < w; x++) {
      for (let i = -1; i <= 1; i++) {
        let sy = y * dx + i;
        let sx = x * dx - 1;
        if (stride != -2 && sx >= 0 && sx + 2 < width && sy >= 0 && sy < height) {
          memory.copy(row, src + (sy * width + sx) * bytes, 3 * bytes);
        } else {
          for (let j = 0; j < 3; j++) {
            let xx = sx + j, yy = sy;
            const gap = stride == -2 && ((xx | yy) & 1) != 0;
            if (stride == -2) { xx >>= 1; yy >>= 1; }
            if (gap || xx < 0 || yy < 0 || xx >= width || yy >= height)
              memory.fill(row + j * bytes, 0, bytes);
            else memory.copy(row + j * bytes, src + (yy * width + xx) * bytes, bytes);
          }
        }
        row += 3 * bytes;
      }
    }
    // Matrix product in 4 pixel x 8 channel tiles. Widths are padded to
    // multiples of 32 at input, and channels to multiples of eight.
    for (let c = 0; c < cout; c += 8) {
      for (let x = 0; x < w; x += 4) {
        let a0 = v128.load(bias + c * 4), a1 = v128.load(bias + c * 4,16);
        let b0 = a0, b1 = a1, d0 = a0, d1 = a1, e0 = a0, e1 = a1;
        let p = scratch + x * k * 4, q = weights + c * k * 4;
        let r = p + k * 4, s = r + k * 4, t = s + k * 4;
        for (let j = 0; j < k; j++) {
          const lo = v128.load(q), hi = v128.load(q,16);
          const a = v128.load32_splat(p), b = v128.load32_splat(r);
          const d = v128.load32_splat(s), e = v128.load32_splat(t);
          a0 = f32x4.add(a0, f32x4.mul(a,lo)); a1 = f32x4.add(a1, f32x4.mul(a,hi));
          b0 = f32x4.add(b0, f32x4.mul(b,lo)); b1 = f32x4.add(b1, f32x4.mul(b,hi));
          d0 = f32x4.add(d0, f32x4.mul(d,lo)); d1 = f32x4.add(d1, f32x4.mul(d,hi));
          e0 = f32x4.add(e0, f32x4.mul(e,lo)); e1 = f32x4.add(e1, f32x4.mul(e,hi));
          p += 4; r += 4; s += 4; t += 4; q += 32;
        }
        let dest = out + ((y*w+x)*cout+c)*4;
        v128.store(dest,a0); v128.store(dest,a1,16); dest += cout*4;
        v128.store(dest,b0); v128.store(dest,b1,16); dest += cout*4;
        v128.store(dest,d0); v128.store(dest,d1,16); dest += cout*4;
        v128.store(dest,e0); v128.store(dest,e1,16);
      }
    }
  }
}

export function relu(addr: usize, skip: usize, count: i32): void {
  for (let i = 0; i < count * 4; i += 16) {
    let v = v128.load(addr + i);
    if (skip) v = f32x4.add(v, v128.load(skip + i));
    v128.store(addr + i, f32x4.max(v, f32x4.splat(0)));
  }
}
export function backward(addr: usize, state: usize, count: i32): void {
  for (let i = 0; i < count * 4; i += 16) {
    const mask = f32x4.gt(v128.load(state + i), f32x4.splat(0));
    v128.store(addr + i, v128.and(v128.load(addr + i), mask));
  }
}
export function add(addr: usize, skip: usize, count: i32): void {
  for (let i = 0; i < count * 4; i += 16) {
    v128.store(addr + i, f32x4.add(v128.load(addr + i), v128.load(skip + i)));
  }
}
