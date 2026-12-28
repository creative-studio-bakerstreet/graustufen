// Rechnet abseits der Bedienung: Höhenkacheln entpacken und das Gefälle bestimmen.
// Aufbau der Datei: siehe werkzeug/kachel.py. Kein Umweg über Bildpunkte, deshalb sind die Höhen exakt.
'use strict';

const KLASSEN = 20, ESC = 20, ESC_BITS = 24;

function hoehenLesen(puffer) {
  const u8 = new Uint8Array(puffer), kopf = new DataView(puffer);
  if (u8[0] !== 72 || u8[1] !== 75 || u8[2] !== 49) throw new Error('keine Höhenkachel');
  const art = u8[3], W = kopf.getUint16(4, true), H = kopf.getUint16(6, true);
  const grund = kopf.getInt32(8, true), schritt = kopf.getUint16(12, true) / 1000, nl = kopf.getUint16(14, true);
  let pos = 16 + 4 * nl, acc = 0, cnt = 0;
  const v = new Int32Array(W * H), z = new Float32Array(W * H);
  let oben = new Int32Array(W + 2), jetzt = new Int32Array(W + 2);   // Beträge der Abweichungen, um 1 versetzt
  const A = new Int32Array(KLASSEN).fill(8), N = new Int32Array(KLASSEN).fill(1);
  for (let y = 0, i = 0; y < H; y++) {
    jetzt[0] = 0;
    for (let x = 0; x < W; x++, i++) {
      let m = 0;
      if (x > 0) m += 2 * jetzt[x];
      if (y > 0) m += 2 * oben[x + 1] + (x < W - 1 ? oben[x + 2] : 0) + (x > 0 ? oben[x] : 0);
      let j = 32 - Math.clz32(m);
      if (j > KLASSEN - 1) j = KLASSEN - 1;
      const a0 = A[j], n0 = N[j];
      let k = 0;
      while ((n0 << k) < a0 && k < 15) k++;
      while (cnt <= 24) { acc |= (u8[pos++] | 0) << (24 - cnt); cnt += 8; }
      const q = Math.clz32(acc);
      acc <<= q + 1; cnt -= q + 1;
      while (cnt <= 24) { acc |= (u8[pos++] | 0) << (24 - cnt); cnt += 8; }
      let u;
      if (q < ESC) {
        u = q << k;
        if (k) { u |= acc >>> (32 - k); acc <<= k; cnt -= k; }
      } else { u = acc >>> (32 - ESC_BITS); acc <<= ESC_BITS; cnt -= ESC_BITS; }
      A[j] = a0 + u; N[j] = n0 + 1;
      if (N[j] >= 64) { A[j] >>= 1; N[j] >>= 1; }
      const r = u & 1 ? -((u + 1) >> 1) : u >> 1;
      jetzt[x + 1] = r < 0 ? -r : r;
      const a = x > 0 ? v[i - 1] : y > 0 ? v[i - W] : 0;
      const b = y > 0 ? v[i - W] : a;
      const c = x > 0 && y > 0 ? v[i - W - 1] : b;
      let p;
      if (art === 0) p = a + b - c;
      else if (art === 1) {
        const aa = x > 1 ? v[i - 2] : a, bb = y > 1 ? v[i - 2 * W] : b;
        p = (2 * (a + b - c) + (2 * a - aa) + (2 * b - bb) + 2) >> 2;
      } else {
        const d = y > 0 && x < W - 1 ? v[i - W + 1] : b;
        p = (4 * (a + b - c) + a + b + 2 * (a + d - b) + 4) >> 3;
      }
      v[i] = p + r;
      z[i] = (v[i] + grund) * schritt;
    }
    const t = oben; oben = jetzt; jetzt = t;
  }
  for (let l = 0, i = 0; l < nl; l++) {
    const n = kopf.getUint32(16 + 4 * l, true);
    if (l & 1) z.fill(NaN, i, i + n);
    i += n;
  }
  return { W, H, z };
}

// Gefälle nach Osten und nach Süden (Meter je Meter), mittlere Differenz wie in der Vorgabe
function gefaelle({ W, H, z }, zelle) {
  const g = new Float32Array(2 * W * H), f = 1 / (2 * zelle);
  for (let y = 0, i = 0; y < H; y++) {
    const o = y > 0 ? -W : 0, u = y < H - 1 ? W : 0;
    for (let x = 0; x < W; x++, i++) {
      const gx = (z[i + (x < W - 1 ? 1 : 0)] - z[i - (x > 0 ? 1 : 0)]) * f, gy = (z[i + u] - z[i + o]) * f;
      g[2 * i] = gx === gx ? gx : 999;       // 999 = Lücke
      g[2 * i + 1] = gy === gy ? gy : 999;
    }
  }
  return g;
}

if (typeof self !== 'undefined' && typeof document === 'undefined') {
  self.onmessage = ({ data }) => {
    try {
      const h = hoehenLesen(data.puffer);
      const aus = data.was === 'gefaelle' ? gefaelle(h, data.zelle) : h.z;
      self.postMessage({ nr: data.nr, W: h.W, H: h.H, aus }, [aus.buffer]);
    } catch (f) {
      self.postMessage({ nr: data.nr, fehler: String(f && f.message || f) });
    }
  };
}
if (typeof module !== 'undefined') module.exports = { hoehenLesen, gefaelle };
