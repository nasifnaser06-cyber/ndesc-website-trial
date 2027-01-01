/**
 * Makes the pass QR code inside the script, so no outside service is needed (and none can be down).
 * Only what a pass needs: QR version 1, error correction M, up to 20 capital letters and digits.
 */

/** 21 x 21 grid of 0/1 for a short code of A-Z and 0-9. */
function qrMatrix(text) {
  var AN = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ $%*+-./:';
  if (!/^[0-9A-Z]{1,20}$/.test(text)) throw new Error('QR text must be 1 to 20 capital letters and digits');
  var bits = '0010' + bin(text.length, 9), i, j;
  for (i = 0; i + 1 < text.length; i += 2) bits += bin(AN.indexOf(text[i]) * 45 + AN.indexOf(text[i + 1]), 11);
  if (i < text.length) bits += bin(AN.indexOf(text[i]), 6);
  bits += '0000'.slice(0, 128 - bits.length);
  while (bits.length % 8) bits += '0';
  var data = [];
  for (i = 0; i < bits.length; i += 8) data.push(parseInt(bits.slice(i, i + 8), 2));
  for (i = 0; data.length < 16; i++) data.push(i % 2 ? 0x11 : 0xEC);

  // Error correction: 10 Reed-Solomon bytes over GF(256).
  var mul = function (a, b) { var r = 0; while (b) { if (b & 1) r ^= a; a <<= 1; if (a & 256) a ^= 0x11D; b >>= 1; } return r; };
  var gen = [1], root = 1;
  for (i = 0; i < 10; i++) {
    var next = gen.concat([0]);
    for (j = 0; j < gen.length; j++) next[j + 1] ^= mul(gen[j], root);
    gen = next; root = mul(root, 2);
  }
  var rem = data.concat([0, 0, 0, 0, 0, 0, 0, 0, 0, 0]);
  for (i = 0; i < 16; i++) { var f = rem[i]; for (j = 0; j < 11; j++) rem[i + j] ^= mul(gen[j], f); }
  var stream = data.concat(rem.slice(16)).map(function (b) { return bin(b, 8); }).join('');

  var N = 21, m = [], r, c;
  for (r = 0; r < N; r++) { m.push([]); for (c = 0; c < N; c++) m[r].push(-1); }
  [[0, 0], [0, 14], [14, 0]].forEach(function (p) { // the three corner squares with their white border
    for (r = -1; r <= 7; r++) for (c = -1; c <= 7; c++) {
      var y = p[0] + r, x = p[1] + c;
      if (y < 0 || x < 0 || y >= N || x >= N) continue;
      var d = Math.max(Math.abs(r - 3), Math.abs(c - 3));
      m[y][x] = d === 2 || d === 4 ? 0 : 1;
    }
  });
  for (i = 8; i < 13; i++) m[6][i] = m[i][6] = i % 2 ? 0 : 1;
  m[13][8] = 1;
  var fmt = '101010000010010'; // level M, mask 0
  for (i = 0; i < 15; i++) {
    var b = Number(fmt[i]);
    if (i < 6) m[8][i] = b; else if (i === 6) m[8][7] = b; else if (i === 7) m[8][8] = b; else if (i === 8) m[7][8] = b; else m[14 - i][8] = b;
    if (i < 7) m[20 - i][8] = b; else m[8][6 + i] = b;
  }
  var k = 0, up = true;
  for (c = 20; c > 0; c -= 2) {
    if (c === 6) c = 5;
    for (i = 0; i < N; i++) {
      r = up ? 20 - i : i;
      for (j = 0; j < 2; j++) if (m[r][c - j] === -1) m[r][c - j] = Number(stream[k++] || 0) ^ ((r + c - j) % 2 === 0 ? 1 : 0);
    }
    up = !up;
  }
  return m;

  function bin(n, len) { var s = n.toString(2); while (s.length < len) s = '0' + s; return s; }
}

/** The bytes of a black and white PNG, 0 to 255 each. */
function qrPngBytes(text) {
  var m = qrMatrix(text), SCALE = 14, QUIET = 4, W = (21 + 2 * QUIET) * SCALE, raw = [], r, c;
  for (r = 0; r < W; r++) {
    raw.push(0);
    for (c = 0; c < W; c += 8) {
      var byte = 0;
      for (var b = 0; b < 8; b++) {
        var y = Math.floor(r / SCALE) - QUIET, x = Math.floor((c + b) / SCALE) - QUIET;
        var dark = y >= 0 && x >= 0 && y < 21 && x < 21 && m[y][x] === 1;
        byte = (byte << 1) | (dark ? 0 : 1);
      }
      raw.push(byte);
    }
  }
  var be = function (n) { return [(n >>> 24) & 255, (n >>> 16) & 255, (n >>> 8) & 255, n & 255]; };
  var a1 = 1, a2 = 0;
  raw.forEach(function (v) { a1 = (a1 + v) % 65521; a2 = (a2 + a1) % 65521; });
  var len = raw.length; // under 65,535, so one uncompressed block is enough
  var z = [0x78, 0x01, 1, len & 255, len >> 8, ~len & 255, (~len >> 8) & 255].concat(raw, be(((a2 << 16) | a1) >>> 0));
  var chunk = function (type, body) {
    var t = type.split('').map(function (ch) { return ch.charCodeAt(0); }).concat(body), crc = -1;
    t.forEach(function (v) { crc ^= v; for (var i = 0; i < 8; i++) crc = (crc >>> 1) ^ (crc & 1 ? 0xEDB88320 : 0); });
    return be(body.length).concat(t, be(~crc >>> 0));
  };
  return [137, 80, 78, 71, 13, 10, 26, 10].concat(chunk('IHDR', be(W).concat(be(W), [1, 0, 0, 0, 0])), chunk('IDAT', z), chunk('IEND', []));
}
