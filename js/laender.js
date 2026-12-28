// Welches Land liegt wo? Raster mit 500-m-Zellen aus den amtlichen Landesgrenzen (werkzeug/grenze.py).
// Im selben Format: Wo gibt es württembergische Flurkarten? (werkzeug/flurkarten.py)
export class Laender {
  constructor(d) {
    Object.assign(this, { west: d.west, nord: d.nord, zelle: d.zelle, b: d.breite, h: d.hoehe });
    this.f = new Uint8Array(this.b * this.h);
    let i = 0;
    for (const t of d.laeufe.split(',')) if (t) { const n = parseInt(t.slice(1), 36); this.f.fill(+t[0], i, i + n); i += n; }
  }

  /** 0 = Kachel liegt ganz außerhalb des Landes, 1 = teilweise darin, 2 = ganz darin */
  anteil(land, w, s, o, n) {
    const z = this.zelle, x0 = Math.floor((w - this.west) / z), x1 = Math.ceil((o - this.west) / z) - 1;
    const y0 = Math.floor((this.nord - n) / z), y1 = Math.ceil((this.nord - s) / z) - 1;
    let etwas = false, alles = true;
    const schritt = Math.max(1, Math.floor((x1 - x0) / 64));
    for (let y = y0; y <= y1; y += schritt) for (let x = x0; x <= x1; x += schritt) {
      const v = x < 0 || y < 0 || x >= this.b || y >= this.h ? 0 : this.f[y * this.b + x];
      const a = land === 'bw' ? Math.floor(v / 3) : v % 3;
      if (a) etwas = true;
      if (a !== 2) alles = false;
      if (etwas && !alles) return 1;
    }
    return alles && etwas ? 2 : 0;
  }

  /** Ist die Zelle an diesem Punkt überhaupt belegt? */
  hat(e, n) { return this.bei(e, n) !== null; }

  /** Land an einem Punkt: 'by', 'bw', 'grenze' (Zelle enthält beide) oder null */
  bei(e, n) {
    const x = Math.floor((e - this.west) / this.zelle), y = Math.floor((this.nord - n) / this.zelle);
    if (x < 0 || y < 0 || x >= this.b || y >= this.h) return null;
    const v = this.f[y * this.b + x], bw = Math.floor(v / 3), by = v % 3;
    return bw && by ? 'grenze' : bw ? 'bw' : by ? 'by' : null;
  }
}
