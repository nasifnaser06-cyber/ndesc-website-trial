/**
 * The same small QR maker as registration/apps-script/Qr.gs, for drawing a pass in the browser.
 * QR version 1, error correction M, mask 0: up to 20 capital letters and digits.
 */
export function qrMatrix(text: string): number[][] {
  const AN = "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ $%*+-./:";
  if (!/^[0-9A-Z]{1,20}$/.test(text)) throw new Error("QR text must be 1 to 20 capital letters and digits");
  const bin = (n: number, len: number) => n.toString(2).padStart(len, "0");
  let bits = "0010" + bin(text.length, 9);
  let i = 0;
  for (; i + 1 < text.length; i += 2) bits += bin(AN.indexOf(text[i]) * 45 + AN.indexOf(text[i + 1]), 11);
  if (i < text.length) bits += bin(AN.indexOf(text[i]), 6);
  bits += "0000".slice(0, Math.max(0, 128 - bits.length));
  while (bits.length % 8) bits += "0";
  const data: number[] = [];
  for (i = 0; i < bits.length; i += 8) data.push(parseInt(bits.slice(i, i + 8), 2));
  for (i = 0; data.length < 16; i++) data.push(i % 2 ? 0x11 : 0xec);

  const mul = (a: number, b: number) => { let r = 0; while (b) { if (b & 1) r ^= a; a <<= 1; if (a & 256) a ^= 0x11d; b >>= 1; } return r; };
  let gen = [1], root = 1;
  for (i = 0; i < 10; i++) {
    const next = [...gen, 0];
    gen.forEach((g, j) => { next[j + 1] ^= mul(g, root); });
    gen = next; root = mul(root, 2);
  }
  const rem = [...data, ...Array<number>(10).fill(0)];
  for (i = 0; i < 16; i++) { const f = rem[i]; for (let j = 0; j < 11; j++) rem[i + j] ^= mul(gen[j], f); }
  const stream = [...data, ...rem.slice(16)].map((b) => bin(b, 8)).join("");

  const N = 21;
  const m = Array.from({ length: N }, () => Array<number>(N).fill(-1));
  for (const [py, px] of [[0, 0], [0, 14], [14, 0]]) {
    for (let r = -1; r <= 7; r++) for (let c = -1; c <= 7; c++) {
      const y = py + r, x = px + c;
      if (y < 0 || x < 0 || y >= N || x >= N) continue;
      const d = Math.max(Math.abs(r - 3), Math.abs(c - 3));
      m[y][x] = d === 2 || d === 4 ? 0 : 1;
    }
  }
  for (i = 8; i < 13; i++) m[6][i] = m[i][6] = i % 2 ? 0 : 1;
  m[13][8] = 1;
  const fmt = "101010000010010";
  for (i = 0; i < 15; i++) {
    const b = Number(fmt[i]);
    if (i < 6) m[8][i] = b; else if (i === 6) m[8][7] = b; else if (i === 7) m[8][8] = b; else if (i === 8) m[7][8] = b; else m[14 - i][8] = b;
    if (i < 7) m[20 - i][8] = b; else m[8][6 + i] = b;
  }
  let k = 0, up = true;
  for (let c = 20; c > 0; c -= 2) {
    if (c === 6) c = 5;
    for (i = 0; i < N; i++) {
      const r = up ? 20 - i : i;
      for (let j = 0; j < 2; j++) if (m[r][c - j] === -1) m[r][c - j] = Number(stream[k++] || 0) ^ ((r + c - j) % 2 === 0 ? 1 : 0);
    }
    up = !up;
  }
  return m;
}
