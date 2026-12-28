// Zeichnet den Geländeschnitt. Die Überhöhung steht immer im Bild.
export const UEBER = [1, 1.5, 2, 3, 5, 8, 12, 20];
export const ueberText = (u) => (u === 1 ? 'nicht überhöht' : `${String(u).replace('.', ',')}-fach überhöht`);
const zahl = (x, s = 1) => x.toLocaleString('de-DE', { minimumFractionDigits: s, maximumFractionDigits: s });

function schrittweite(spanne, hoechstens) {
  const roh = spanne / hoechstens, p = 10 ** Math.floor(Math.log10(roh));
  return [1, 2, 5, 10].map((f) => f * p).find((s) => s >= roh);
}

export function spanne(p) {
  let min = Infinity, max = -Infinity;
  for (const z of p.werte) if (z === z) { if (z < min) min = z; if (z > max) max = z; }
  return min <= max ? [min, max] : null;
}

const RAND = { l: 46, r: 12, o: 24, u: 24 };

const FUELLUNG = 0.92;                  // so viel der Feldhöhe nimmt der Schnitt höchstens ein

/** Breite des gezeichneten Schnitts: volle Feldbreite oder so schmal, dass er der Höhe nach ganz hineinpasst */
const breiteBei = (p, s, ueber, w, H) => Math.min(w, H * FUELLUNG / Math.max(1e-9, (s[1] - s[0]) * ueber) * p.laenge);

/** größte Überhöhung, bei der der Schnitt in voller Breite in ein Feld der Höhe h passt */
export function groessteStufe(p, b, h) {
  const s = spanne(p); if (!s) return 0;
  const w = b - RAND.l - RAND.r, H = h - RAND.o - RAND.u;
  let i = 0; while (i < UEBER.length - 1 && breiteBei(p, s, UEBER[i + 1], w, H) >= w) i++; return i;
}

/** Feldhöhe, die eine Überhöhung in voller Breite braucht */
export function feldhoehe(p, b, ueber) { const s = spanne(p); return s ? (s[1] - s[0]) * ueber * (b - RAND.l - RAND.r) / p.laenge / FUELLUNG + RAND.o + RAND.u : 0; }

/** @param zeiger Entfernung in Metern oder null */
export function zeichneSchnitt(c, b, h, dpr, p, ueber, zeiger) {
  c.setTransform(dpr, 0, 0, dpr, 0, 0); c.clearRect(0, 0, b, h);
  const s = spanne(p), w = b - RAND.l - RAND.r, H = h - RAND.o - RAND.u, unten = h - RAND.u;
  c.font = '600 11px ui-monospace, "SF Mono", Menlo, "DejaVu Sans Mono", monospace'; c.textBaseline = 'middle';
  if (!s) return null;
  // Reicht die Höhe nicht, wird der ganze Schnitt schmaler gezeichnet. Abgeschnitten wird nie.
  const bx = breiteBei(p, s, ueber, w, H), x0 = RAND.l + (w - bx) / 2, mass = bx / p.laenge * ueber, mitte = (s[0] + s[1]) / 2, z0 = mitte - H / 2 / mass, z1 = mitte + H / 2 / mass;
  const X = (d) => x0 + d / p.laenge * bx, Y = (z) => unten - (z - z0) * mass;
  const dz = schrittweite(z1 - z0, Math.max(2, H / 34)), dx = schrittweite(p.laenge, Math.max(2, bx / 74));
  c.lineWidth = 1; c.strokeStyle = '#1b3a43'; c.fillStyle = '#a3bec6'; c.textAlign = 'right';
  for (let z = Math.ceil(z0 / dz) * dz; z <= z1 + 1e-9; z += dz) {
    const y = Math.round(Y(z)) + .5; c.beginPath(); c.moveTo(RAND.l, y); c.lineTo(b - RAND.r, y); c.stroke();
    c.fillText(zahl(z, dz < 1 ? (dz < .1 ? 2 : 1) : 0), RAND.l - 6, y);
  }
  c.textAlign = 'center';
  for (let d = 0; d <= p.laenge + 1e-9; d += dx) {
    const x = Math.round(X(d)) + .5; c.beginPath(); c.moveTo(x, unten); c.lineTo(x, unten + 4); c.stroke();
    if (x < b - 26) c.fillText(d === 0 ? '0 m' : zahl(d, dx < 1 ? 1 : 0), x, unten + 14);
  }
  // Gelände: Fläche und Linie; Lücken bleiben Lücken
  c.save(); c.beginPath(); c.rect(RAND.l, RAND.o - 6, w, H + 6); c.clip();
  const v = c.createLinearGradient(0, RAND.o, 0, unten); v.addColorStop(0, 'rgba(163,190,198,.42)'); v.addColorStop(1, 'rgba(163,190,198,.10)');
  let i = 0; const n = p.werte.length;
  while (i < n) {
    while (i < n && p.werte[i] !== p.werte[i]) i++;
    const a = i; while (i < n && p.werte[i] === p.werte[i]) i++;
    if (i - a < 2) continue;
    c.beginPath(); for (let j = a; j < i; j++) c.lineTo(X(j * p.schritt), Y(p.werte[j]));
    c.strokeStyle = '#eef6f8'; c.lineWidth = 2; c.lineJoin = 'round'; c.stroke();
    c.lineTo(X((i - 1) * p.schritt), unten); c.lineTo(X(a * p.schritt), unten); c.closePath(); c.fillStyle = v; c.fill();
  }
  c.restore();
  c.textAlign = 'left'; c.fillStyle = '#ffb02e'; c.font = '650 12px system-ui, -apple-system, "DejaVu Sans", sans-serif'; c.fillText(ueberText(ueber), RAND.l + 2, 10); const ueberBreite = c.measureText(ueberText(ueber)).width;
  c.font = '700 12px system-ui, -apple-system, "DejaVu Sans", sans-serif'; c.fillStyle = '#34d3e6'; c.fillText('A', x0 + 3, unten - 9); c.textAlign = 'right'; c.fillText('B', x0 + bx - 3, unten - 9);
  if (zeiger !== null && zeiger !== undefined) {
    const j = Math.min(n - 1, Math.max(0, Math.round(zeiger / p.schritt))), z = p.werte[j], x = X(j * p.schritt);
    c.strokeStyle = '#34d3e6'; c.lineWidth = 1.5; c.beginPath(); c.moveTo(x, RAND.o - 4); c.lineTo(x, unten); c.stroke();
    if (z === z) {
      c.fillStyle = '#34d3e6'; c.beginPath(); c.arc(x, Y(z), 4.5, 0, 7); c.fill();
      const t = `${zahl(z, 2)} m bei ${zahl(j * p.schritt, 0)} m`; c.font = '650 12px ui-monospace, "SF Mono", Menlo, "DejaVu Sans Mono", monospace';
      const tw = c.measureText(t).width + 12, frei = RAND.l + ueberBreite + 14, tx = Math.min(b - RAND.r - tw, Math.max(frei + tw < b - RAND.r ? frei : RAND.l, x - tw / 2));
      c.fillStyle = '#34d3e6'; c.fillRect(tx, 1, tw, 18); c.fillStyle = '#04222a'; c.textAlign = 'left'; c.fillText(t, tx + 6, 10);
    }
  }
  return { zuMeter: (x) => Math.min(p.laenge, Math.max(0, (x - x0) / bx * p.laenge)) };
}
