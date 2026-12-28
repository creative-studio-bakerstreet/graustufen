// Höhen in Metern an einem Punkt und entlang einer Linie. Immer aus der feinsten Stufe (1 m),
// zwischen den vier umliegenden Zellmitten gemittelt. Nichts anderes wird je als Zahl gezeigt.
const PLATZ = 8;                        // entpackte Kacheln im Speicher (je 1 MB)

export class Hoehen {
  constructor(karte, gebiete) { this.karte = karte; this.gebiete = gebiete; this.da = new Map(); }

  gebietBei(e, n) { return this.gebiete.find((g) => e >= g.west && e <= g.ost && n >= g.sued && n <= g.nord) || null; }

  _ort(e, n) {
    const g = this.gebietBei(e, n);
    if (!g) return null;
    const nx = Math.ceil((g.ost - g.west) / g.kern) - 1, ny = Math.ceil((g.nord - g.sued) / g.kern) - 1;
    const x = Math.min(nx, Math.floor((e - g.west) / g.kern)), y = Math.min(ny, Math.floor((g.nord - n) / g.kern));
    return { g, x, y, s: `${g.id}/${x}_${y}`, sp: e - g.west - x * g.kern + g.saum - .5, ze: g.nord - n - y * g.kern + g.saum - .5 };
  }

  _holen(o) {
    let k = this.da.get(o.s);
    if (k) { this.da.delete(o.s); this.da.set(o.s, k); return k; }
    k = { z: null };
    k.warten = (async () => {
      this.karte.zaehler.anfragen++;
      const a = await fetch(`daten/gebiete/${o.g.id}/hoehe/0/${o.x}_${o.y}.hk?v=${o.g.version}`);
      if (!a.ok) throw new Error('HTTP ' + a.status);
      const d = await this.karte.rechnen(await a.arrayBuffer(), 'hoehe', 1);
      k.z = d.aus; k.W = d.W;
      return k;
    })();
    k.warten.catch(() => this.da.delete(o.s));
    this.da.set(o.s, k);
    while (this.da.size > PLATZ) this.da.delete(this.da.keys().next().value);
    return k;
  }

  _wert(k, o) {
    const i = Math.floor(o.sp), j = Math.floor(o.ze), a = o.sp - i, b = o.ze - j, z = k.z, p = j * k.W + i;
    return (z[p] * (1 - a) + z[p + 1] * a) * (1 - b) + (z[p + k.W] * (1 - a) + z[p + k.W + 1] * a) * b;
  }

  /** Höhe, falls die Kachel schon da ist; sonst null. Lädt nichts. */
  sofort(e, n) { const o = this._ort(e, n), k = o && this.da.get(o.s); return k && k.z ? this._wert(k, o) : null; }

  async bei(e, n) {
    const o = this._ort(e, n);
    if (!o) return null;
    const k = this._holen(o); await k.warten;
    return this._wert(k, o);
  }

  /** Profil von a nach b, ein Wert je Schritt (Vorgabe 1 m). Außerhalb der Gebiete: NaN */
  async profil(a, b, schritt = 1) {
    const L = Math.hypot(b[0] - a[0], b[1] - a[1]), anzahl = Math.max(1, Math.round(L / schritt)), aus = new Float64Array(anzahl + 1).fill(NaN);
    const orte = [];
    for (let i = 0; i <= anzahl; i++) { const t = i / anzahl; orte.push(this._ort(a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t)); }
    let i = 0;
    while (i <= anzahl) {               // Kachel für Kachel, damit nie mehr als eine Handvoll im Speicher liegt
      const o = orte[i];
      if (!o) { i++; continue; }
      const k = this._holen(o); await k.warten;
      while (i <= anzahl && orte[i] && orte[i].s === o.s) { aus[i] = this._wert(k, orte[i]); i++; }
    }
    return { laenge: L, schritt: L / anzahl, werte: aus };
  }
}
