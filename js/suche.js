// Ortssuche ohne Dienst: Die Namen (BKG, GN250) liegen als Datei bei der App und werden
// erst beim ersten Tippen geladen. Keine Suchanfrage verlässt das Gerät.
import { nachUtm } from './utm.js';

const flach = (s) => s.toLowerCase().replace(/ß/g, 'ss').normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, ' ').trim();
const MASSSTAB = { Ort: 3, Gemeinde: 5, Berg: 1.5, Burg: 0.8, Schloss: 0.8, Kirche: 0.8, Kloster: 0.8, 'Historisches Bauwerk': 0.8, Höhle: 0.8, Quelle: 0.8, Fels: 1, Wald: 3, Moor: 3, See: 3, Gewässer: 3, Landschaft: 60 };
let namen = null, laden = null;

export function vorbereiten() {
  return laden ||= fetch('daten/orte.txt').then((a) => { if (!a.ok) throw new Error('HTTP ' + a.status); return a.text(); }).then((t) => {
    namen = t.split('\n').filter(Boolean).map((z, rang) => { const [name, art, zusatz, e, n] = z.split('|'); return { name, art, zusatz, e: +e, n: +n, rang, f: ' ' + flach(name) }; });
  }).catch((f) => { laden = null; throw f; });
}

/** Koordinaten direkt eingeben: „48,24689 10,21959“ oder „590540 5344460“ */
export function koordinate(text) {
  const z = (text.trim().match(/-?\d+(?:[.,]\d+)?/g) || []).map((x) => parseFloat(x.replace(',', '.')));
  if (z.length !== 2 || /[a-zäöüß]{2,}/i.test(text)) return null;
  const [a, b] = z;
  if (a > 45 && a < 56 && b > 4 && b < 17) { const [e, n] = nachUtm(a, b); return { name: `${a.toLocaleString('de-DE', { maximumFractionDigits: 6 })} N, ${b.toLocaleString('de-DE', { maximumFractionDigits: 6 })} O`, art: 'Koordinate', zusatz: 'Breite und Länge', e, n, m: 1 }; }
  if (a > 300000 && a < 1000000 && b > 5100000 && b < 6200000) return { name: `${Math.round(a)} / ${Math.round(b)}`, art: 'Koordinate', zusatz: 'UTM Zone 32, Ost und Nord', e: a, n: b, m: 1 };
  return null;
}

/** „muenchen“ findet München: Erst wörtlich suchen, sonst mit ae, oe, ue als Umlaut */
export function suchen(text, von, hoechstens = 12) {
  const r = sucheWoertlich(text, von, hoechstens);
  return r.length ? r : sucheWoertlich(text.replace(/([aou])e/gi, '$1'), von, hoechstens);
}

function sucheWoertlich(text, von, hoechstens) {
  const k = koordinate(text); if (k) return [k];
  const worte = flach(text).split(' ').filter(Boolean);
  if (!namen || !worte.length || worte.join('').length < 2) return [];
  const ganz = worte.join(' '), aus = [];
  for (const o of namen) {
    let punkte;
    if (o.f === ' ' + ganz) punkte = 0;
    else if (o.f.startsWith(' ' + ganz)) punkte = 1;
    else if (o.f.includes(' ' + ganz)) punkte = 2;
    else {                              // „Buch Neu-Ulm“, „Münster Ulm“: alle Wörter kommen vor, in Name oder Gemeinde, egal in welcher Folge
      if (worte.length < 2) continue;
      const alles = o.f + ' ' + flach(o.zusatz);
      if (!worte.some((w) => o.f.includes(' ' + w)) || !worte.every((w) => alles.includes(' ' + w))) continue;
      punkte = o.f.startsWith(' ' + worte[0]) ? 1.5 : 2.5;
    }
    const km = Math.hypot(o.e - von.e, o.n - von.n) / 1000;
    const wert = punkte * 1e6 + (punkte === 0 ? km * 20 : o.rang + km * 8) + (o.art === 'Ort' ? 0 : 900);
    // Ein Fluss steht in der Liste an vielen Stellen: gezeigt wird die nächste
    const gleich = aus.findIndex((a) => a.name === o.name && a.art === o.art && a.zusatz === o.zusatz);
    if (gleich >= 0) { if (km < aus[gleich].km) aus[gleich] = { ...o, wert, km }; else continue; }
    else if (aus.length < hoechstens || wert < aus[aus.length - 1].wert) aus.push({ ...o, wert, km }); else continue;
    aus.sort((a, b) => a.wert - b.wert); if (aus.length > hoechstens) aus.pop();
  }
  return aus.map((o) => ({ ...o, m: MASSSTAB[o.art] || 2 }));
}
