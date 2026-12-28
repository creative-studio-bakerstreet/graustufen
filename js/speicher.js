// Was auf dem Gerät bleibt: letzter Stand der Karte und die gemerkten Orte. Nichts davon verlässt das Gerät.
import { nachGrad, nachUtm } from './utm.js';

const STAND = 'lidar.stand', ORTE = 'lidar.orte';

function lesen(schluessel, sonst) { try { const t = localStorage.getItem(schluessel); return t ? JSON.parse(t) : sonst; } catch { return sonst; } }
function schreiben(schluessel, wert) { try { localStorage.setItem(schluessel, JSON.stringify(wert)); return true; } catch { return false; } }

export const standLesen = () => lesen(STAND, null);
export const standSichern = (s) => schreiben(STAND, s);
export const orteLesen = () => lesen(ORTE, []).filter((o) => Number.isFinite(o.e) && Number.isFinite(o.n));
export const orteSichern = (o) => schreiben(ORTE, o);

/** Bittet den Browser, die Orte nicht von sich aus zu löschen. Apps vom Home-Bildschirm bekommen das eher zugesagt. */
export async function festhalten() { try { return (await navigator.storage?.persisted?.()) || (await navigator.storage?.persist?.()) || false; } catch { return false; } }

/** Orte als GeoJSON; Breite und Länge für andere Programme, UTM für die volle Genauigkeit */
export function alsDatei(orte) {
  return JSON.stringify({
    type: 'FeatureCollection', name: 'Mein LiDAR – gemerkte Orte',
    features: orte.map((o) => {
      const [b, l] = nachGrad(o.e, o.n);
      return { type: 'Feature', geometry: { type: 'Point', coordinates: [+l.toFixed(8), +b.toFixed(8)] },
        properties: { id: o.id, notiz: o.notiz, gemerkt: o.zeit, ost_utm32: o.e, nord_utm32: o.n, hoehe_m: o.h ?? null, meter_je_punkt: o.m, ansicht: o.ansicht } };
    }),
  }, null, 1);
}

/** Datei einlesen: eigene Sicherungen und jedes andere GeoJSON mit Punkten. Gibt [neue Orte, übersprungene] zurück. */
export function ausDatei(text, vorhanden) {
  const d = JSON.parse(text), liste = d.type === 'FeatureCollection' ? d.features : d.type === 'Feature' ? [d] : null;
  if (!Array.isArray(liste)) throw new Error('Das ist keine Datei mit gemerkten Orten.');
  const kennt = new Set(vorhanden.map((o) => o.id)), neu = []; let doppelt = 0, unlesbar = 0;
  for (const f of liste) {
    const p = f?.properties || {}, g = f?.geometry;
    let e = p.ost_utm32, n = p.nord_utm32;
    if (!Number.isFinite(e) || !Number.isFinite(n)) {
      if (g?.type !== 'Point' || !Number.isFinite(g.coordinates?.[0]) || !Number.isFinite(g.coordinates?.[1])) { unlesbar++; continue; }
      [e, n] = nachUtm(g.coordinates[1], g.coordinates[0]);
    }
    if (e < 200000 || e > 1000000 || n < 5100000 || n > 6200000) { unlesbar++; continue; }
    const id = String(p.id || `${Math.round(e)}_${Math.round(n)}`);
    if (kennt.has(id)) { doppelt++; continue; }
    kennt.add(id);
    neu.push({ id, e, n, notiz: String(p.notiz ?? p.name ?? p.title ?? '').slice(0, 2000), zeit: String(p.gemerkt || new Date().toISOString()), h: Number.isFinite(p.hoehe_m) ? p.hoehe_m : undefined, m: Number.isFinite(p.meter_je_punkt) ? p.meter_je_punkt : 1, ansicht: typeof p.ansicht === 'string' ? p.ansicht : undefined });
  }
  return { neu, doppelt, unlesbar };
}
