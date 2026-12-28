// Umrechnung zwischen UTM Zone 32 (EPSG:25832, Meter) und geografischer Breite/Länge.
// Reihenentwicklung nach Krüger auf dem GRS80-Ellipsoid, genau auf Bruchteile eines Millimeters.
const A = 6378137, F = 1 / 298.257222101, K0 = 0.9996, E0 = 500000, L0 = 9 * Math.PI / 180;
const n = F / (2 - F), n2 = n * n, n3 = n2 * n, n4 = n3 * n;
const R = A / (1 + n) * (1 + n2 / 4 + n4 / 64);
const ALPHA = [n / 2 - 2 * n2 / 3 + 5 * n3 / 16 + 41 * n4 / 180, 13 * n2 / 48 - 3 * n3 / 5 + 557 * n4 / 1440,
  61 * n3 / 240 - 103 * n4 / 140, 49561 * n4 / 161280];
const BETA = [n / 2 - 2 * n2 / 3 + 37 * n3 / 96 - n4 / 360, n2 / 48 + n3 / 15 - 437 * n4 / 1440,
  17 * n3 / 480 - 37 * n4 / 840, 4397 * n4 / 161280];
const EX = Math.sqrt(F * (2 - F));

/** Breite und Länge in Grad → [Ost, Nord] in Metern */
export function nachUtm(breite, laenge) {
  const p = breite * Math.PI / 180, l = laenge * Math.PI / 180 - L0;
  const t = Math.sinh(Math.atanh(Math.sin(p)) - EX * Math.atanh(EX * Math.sin(p)));
  const xi = Math.atan2(t, Math.cos(l)), eta = Math.asinh(Math.sin(l) / Math.hypot(t, Math.cos(l)));
  let x = xi, y = eta;
  ALPHA.forEach((a, i) => {
    const j = 2 * (i + 1);
    x += a * Math.sin(j * xi) * Math.cosh(j * eta);
    y += a * Math.cos(j * xi) * Math.sinh(j * eta);
  });
  return [E0 + K0 * R * y, K0 * R * x];
}

/** Ost und Nord in Metern → [Breite, Länge] in Grad */
export function nachGrad(ost, nord) {
  const x = nord / (K0 * R), y = (ost - E0) / (K0 * R);
  let xi = x, eta = y;
  BETA.forEach((b, i) => {
    const j = 2 * (i + 1);
    xi -= b * Math.sin(j * x) * Math.cosh(j * y);
    eta -= b * Math.cos(j * x) * Math.sinh(j * y);
  });
  const chi = Math.asin(Math.sin(xi) / Math.cosh(eta));
  const l = L0 + Math.atan2(Math.sinh(eta), Math.cos(xi));
  // von der konformen zur geografischen Breite: Newton
  const ziel = Math.tan(chi);
  let t = ziel;
  for (let i = 0; i < 5; i++) {
    const s = Math.sinh(EX * Math.atanh(EX * t / Math.hypot(1, t)));
    const f = t * Math.hypot(1, s) - s * Math.hypot(1, t) - ziel;
    t -= f * (1 + (1 - EX * EX) * t * t) / ((1 - EX * EX) * Math.hypot(1, t) * Math.hypot(1, t * Math.hypot(1, s) - s * Math.hypot(1, t)));
  }
  return [Math.atan(t) * 180 / Math.PI, l * 180 / Math.PI];
}
