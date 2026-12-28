// Finger, Maus, Tasten. Ein Finger schiebt, zwei Finger zoomen, Doppeltipp zoomt hinein,
// Doppeltipp-und-Halten zoomt mit einem Finger. Kein Drehen: Norden bleibt oben.
const REIBUNG = 0.0052, SCHWUNG_AB = 0.18, SCHWUNG_MAX = 3.2;   // Pixel je Millisekunde
const ZUGLEICH = 300, DOPPELT = 320;                            // Millisekunden

export class Gesten {
  /** griff(x, y) darf ein Ziel { zieh(x, y), los() } zurückgeben; dann schiebt der Finger dieses statt der Karte */
  constructor(flaeche, karte, { griff, tipp, einzeltipp }) {
    Object.assign(this, { flaeche, karte, griff, tipp, einzeltipp });
    this.finger = new Map(); this.aussen = new Map(); this.spur = []; this.letzterTipp = null;
    // Zwei-Finger-Zoom darf auch auf einer Tafel beginnen: Landen beide Finger fast zugleich, gehören sie zusammen
    document.addEventListener('pointerdown', (e) => {
      if (e.pointerType !== 'touch' || e.target === flaeche || e.target.closest?.('input, textarea, #schieber, #sonne, #s-feld')) return;
      const partner = [...this.finger.values()][0];
      if (this.finger.size === 1 && e.timeStamp - partner.t < ZUGLEICH) { e.stopPropagation(); this.runter(e); } else this.aussen.set(e.pointerId, { x: e.clientX, y: e.clientY, t: e.timeStamp });
    }, true);
    for (const n of ['pointerup', 'pointercancel']) document.addEventListener(n, (e) => this.aussen.delete(e.pointerId), true);
    flaeche.addEventListener('pointerdown', (e) => this.runter(e));
    flaeche.addEventListener('pointermove', (e) => this.zieh(e));
    for (const n of ['pointerup', 'pointercancel']) flaeche.addEventListener(n, (e) => this.hoch(e));
    flaeche.addEventListener('wheel', (e) => this.rad(e), { passive: false });
    // Safari auf dem Mac meldet Zoomen auf dem Trackpad als eigene Geste
    flaeche.addEventListener('gesturestart', (e) => { e.preventDefault(); this.gestenmass = 1; });
    flaeche.addEventListener('gesturechange', (e) => {
      e.preventDefault(); if (this.finger.size) return;
      this.karte.bewegungAn(); this.karte.zoome(e.scale / this.gestenmass, e.clientX, e.clientY); this.gestenmass = e.scale; this.gleichRuhe();
    });
    for (const n of ['touchmove', 'contextmenu', 'dblclick']) flaeche.addEventListener(n, (e) => e.preventDefault(), { passive: false });
  }

  halt() { cancelAnimationFrame(this.gleiten); this.gleiten = 0; clearTimeout(this.ruheUhr); this.ruheUhr = 0; }

  runter(e) {
    if (e.button > 0) return;
    this.halt(); clearTimeout(this.tippUhr);
    for (const [id, f] of this.aussen) if (e.pointerType === 'touch' && e.timeStamp - f.t < ZUGLEICH) { try { this.flaeche.setPointerCapture(id); this.finger.set(id, f); } catch { /* Finger schon wieder weg */ } }
    this.aussen.clear();
    try { this.flaeche.setPointerCapture(e.pointerId); } catch { /* Finger schon wieder weg */ }
    this.finger.set(e.pointerId, { x: e.clientX, y: e.clientY, t: e.timeStamp });
    if (this.finger.size === 1) {
      this.start = { x: e.clientX, y: e.clientY, t: e.timeStamp }; this.weit = false; this.spur = [];
      const l = this.letzterTipp;
      this.zoomzug = l && e.timeStamp - l.t < DOPPELT && Math.hypot(e.clientX - l.x, e.clientY - l.y) < 36 ? { y: e.clientY, x0: e.clientX, y0: e.clientY } : null;
      this.ziel = this.zoomzug ? null : this.griff?.(e.clientX, e.clientY, e.pointerType) || null;
    } else {
      if (this.ziel) { this.ziel.los(true); this.ziel = null; }
      this.zoomzug = null; this.weit = true; this.zwei = this.paar(); this.mehr = true;
      this.karte.bewegungAn();
    }
  }

  paar() {
    const [a, b] = [...this.finger.values()];
    return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, d: Math.max(12, Math.hypot(a.x - b.x, a.y - b.y)) };
  }

  zieh(e) {
    const f = this.finger.get(e.pointerId);
    if (!f) return;
    const dx = e.clientX - f.x, dy = e.clientY - f.y;
    f.x = e.clientX; f.y = e.clientY;
    if (this.finger.size >= 2) {
      const p = this.paar(), k = this.karte;
      k.schiebe(p.x - this.zwei.x, p.y - this.zwei.y); k.zoome(p.d / this.zwei.d, p.x, p.y);
      this.zwei = p; return;
    }
    if (!this.weit) {
      if (Math.hypot(e.clientX - this.start.x, e.clientY - this.start.y) < (e.pointerType === 'mouse' ? 3 : 8)) return;
      this.weit = true;
      if (!this.ziel) this.karte.bewegungAn();
      if (this.zoomzug) this.zoomzug.y = e.clientY;
      else if (!this.ziel) { this.karte.schiebe(e.clientX - this.start.x, e.clientY - this.start.y); return; }
    }
    if (this.ziel) this.ziel.zieh(e.clientX, e.clientY);
    else if (this.zoomzug) { this.karte.zoome(Math.exp((e.clientY - this.zoomzug.y) / 110), this.zoomzug.x0, this.zoomzug.y0); this.zoomzug.y = e.clientY; }
    else {
      this.karte.schiebe(dx, dy);
      this.spur.push([e.timeStamp, e.clientX, e.clientY]);
      while (this.spur.length > 2 && e.timeStamp - this.spur[0][0] > 90) this.spur.shift();
    }
  }

  hoch(e) {
    if (!this.finger.delete(e.pointerId)) return;
    if (this.finger.size === 1) { this.spur = []; this.weit = true; return; }     // ein Finger bleibt: weiter schieben
    if (this.finger.size) { this.zwei = this.paar(); return; }
    const ziel = this.ziel, zoomzug = this.zoomzug, mehr = this.mehr;
    this.ziel = this.zoomzug = null; this.mehr = false;
    if (ziel) { ziel.los(false, !this.weit); this.karte.bewegungAus(); if (this.weit) return; }
    if (!this.weit) {
      if (e.type === 'pointercancel') { this.karte.bewegungAus(); return; }
      if (zoomzug) { this.letzterTipp = null; this.karte.bewegungAn(); this.karte.zoome(2, e.clientX, e.clientY); this.karte.bewegungAus(); return; }
      this.letzterTipp = { x: e.clientX, y: e.clientY, t: e.timeStamp };
      this.karte.bewegungAus(); this.tipp?.(e.clientX, e.clientY);
      // Was ein einzelner Tipp öffnet, wartet kurz: Es könnte noch ein Doppeltipp werden
      const { clientX: x, clientY: y } = e; if (!ziel) this.tippUhr = setTimeout(() => this.einzeltipp?.(x, y), DOPPELT);
      return;
    }
    this.letzterTipp = null;
    // Schwung: kurz nachgleiten, dann Ruhe
    const s = this.spur;
    if (!mehr && !zoomzug && s.length > 1 && e.type === 'pointerup') {
      const a = s[0], b = s[s.length - 1], dt = b[0] - a[0];
      if (dt > 12 && e.timeStamp - b[0] < 60) {
        let vx = (b[1] - a[1]) / dt, vy = (b[2] - a[2]) / dt; const v = Math.hypot(vx, vy);
        if (v > SCHWUNG_AB) {
          const d = Math.min(1, SCHWUNG_MAX / v); vx *= d; vy *= d;
          let vor = performance.now();
          const schritt = (t) => {
            const z = Math.min(48, Math.max(0, t - vor)); vor = t;
            this.karte.schiebe(vx * z, vy * z);
            const brems = Math.exp(-REIBUNG * z); vx *= brems; vy *= brems;
            if (Math.hypot(vx, vy) > 0.03) this.gleiten = requestAnimationFrame(schritt);
            else { this.gleiten = 0; this.karte.bewegungAus(); }
          };
          this.gleiten = requestAnimationFrame(schritt); return;
        }
      }
    }
    this.karte.bewegungAus();
  }

  rad(e) {
    e.preventDefault(); this.halt(); this.karte.bewegungAn();
    const stark = e.deltaMode === 1 ? 24 : e.deltaMode === 2 ? 400 : 1;
    this.karte.zoome(Math.exp(-e.deltaY * stark * (e.ctrlKey ? 0.011 : 0.0021)), e.clientX, e.clientY);
    this.gleichRuhe();
  }

  gleichRuhe() { clearTimeout(this.ruheUhr); this.ruheUhr = setTimeout(() => { this.ruheUhr = 0; this.karte.bewegungAus(); }, 140); }
}
