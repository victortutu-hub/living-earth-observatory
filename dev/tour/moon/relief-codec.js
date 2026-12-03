// LOT 66 / 67: the relief coding of dev/tour/assets/moon (u16, plane predicted, zigzag deltas, low bytes then high bytes).
// Shared by the builders (Node) and the Moon scene (browser).
export function decodeRelief(bytes, width, height) { // `bytes`: inflated
  const n = width * height; const q = new Uint16Array(n);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const i = y * width + x; const z = bytes[i] | (bytes[n + i] << 8);
      const d = z & 1 ? -((z + 1) >> 1) : z >> 1;
      const left = x ? q[i - 1] : 0; const up = y ? q[i - width] : 0; const upLeft = x && y ? q[i - width - 1] : 0;
      q[i] = (x && y ? left + up - upLeft : left + up) + d;
    }
  }
  return q;
}

/** The deltas as bytes (before deflate). */
export function reliefBytes(q, width, height) {
  const n = width * height; const bytes = new Uint8Array(n * 2);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const i = y * width + x;
      const left = x ? q[i - 1] : 0; const up = y ? q[i - width] : 0; const upLeft = x && y ? q[i - width - 1] : 0;
      let d = (q[i] - (x && y ? left + up - upLeft : left + up)) & 0xffff;
      if (d > 32767) d -= 65536;
      const z = d >= 0 ? d * 2 : -d * 2 - 1;
      bytes[i] = z & 255; bytes[n + i] = z >> 8;
    }
  }
  return bytes;
}
