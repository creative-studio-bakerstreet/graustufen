// Verbindet Karte, Höhen, Quellen und Bedienung.
import { Karte } from './karte.js';
import { Hoehen } from './hoehen.js';
import { Laender } from './laender.js';
import { Gesten } from './gesten.js';
import { quellenBauen, NENNUNG, FLURKARTE_BIS } from './quellen.js';
import { nachGrad } from './utm.js';
import { quellentext } from './quellentext.js';
import { OEFFENTLICH } from './einstellung.js';
import * as speicher from './speicher.js';
import * as suche from './suche.js';
import { UEBER, ueberText, groessteStufe, feldhoehe, spanne, zeichneSchnitt } from './schnittbild.js';

const $ = (s, w = document) => w.querySelector(s), $$ = (s, w = document) => [...w.querySelectorAll(s)];
const TUERKIS = [0.204, 0.827, 0.902, 1], WEISS = [0.93, 0.965, 0.973, 1];
const zahl = (x, s = 1) => x.toLocaleString('de-DE', { minimumFractionDigits: s, maximumFractionDigits: s });
const laengeText = (m) => (m < 1000 ? `${zahl(m, m < 100 ? 1 : 0)} m` : `${zahl(m / 1000, 2)} km`);
const ANSICHT = { amt: 'Amt', himmel: 'Himmelsblick', huegel: 'Hügel weg', licht: 'Licht' };
const UEBERLAGERUNG = { karte: 'Straßen­karte', luftbild: 'Luft­bild', alt: 'Alte Karte' };
const HILFE = { amt: 'Schummerung der Ämter', himmel: 'Gräben dunkel, Kuppen hell', huegel: 'nur die Kleinformen', licht: 'Licht selbst drehen' };
const MODUS = { tempo: '„Tempo“: gröbere Bilder, am wenigsten Daten.', kuehl: '„Kühl + scharf“: beim Schieben grob, beim Loslassen einmal scharf, dann Ruhe.', tiefe: '„Tiefe“: auch beim Schieben voll scharf. Braucht am meisten Akku.' };
const breit = matchMedia('(min-width: 960px)');

// ------------------------------------------------------------------ Zustand
const vorgabe = {
  sicht: { e: 590540, n: 5344460, m: 1.1 }, ansicht: 'himmel', modus: 'kuehl', zuletzt: 'alt', denkmal: true,
  deck: { karte: 0, luftbild: 0, alt: 0 }, vorher: { karte: 50, luftbild: 50, alt: 50 }, licht: { richtung: 315, hoehe: 25 },
};
const alt = speicher.standLesen() || {};
const z = { ...vorgabe, ...alt, deck: { ...vorgabe.deck, ...alt.deck }, vorher: { ...vorgabe.vorher, ...alt.vorher }, licht: { ...vorgabe.licht, ...alt.licht }, sicht: { ...vorgabe.sicht, ...alt.sicht } };
if (!ANSICHT[z.ansicht]) z.ansicht = 'himmel';
z.zuletzt = 'alt';                      // der Schnellregler am linken Rand gehört immer der alten Karte
if (!Object.values(z.sicht).every(Number.isFinite)) z.sicht = vorgabe.sicht;
const sichern = () => speicher.standSichern({ ...z, sicht: karte.sicht });

const holeJson = async (u) => { const a = await fetch(u); if (!a.ok) throw new Error(`${u}: HTTP ${a.status}`); return a.json(); };
let laender, flurkarten, gebiete, quellen, karte, hoehen, gesten, orte = speicher.orteLesen();
let werkzeug = null, linie = null, profil = null, stufe = 0, zeiger = null, denkmalInfo = null, denkmalBlatt = [], blatt = null, geparkt = null, offenerOrt = null;

// -------------------------------------------------------------------- Ebenen
function ebenenSetzen() {
  const d = deckJetzt(), deck = (k) => d[k] / 100;
  const amt = z.ansicht === 'amt';
  karte.ebenen = [
    ...(amt ? [] : [{ an: true, deckkraft: .2, quellen: quellen.grund }]),
    { an: true, deckkraft: 1, quellen: quellen[z.ansicht], deckt: amt },
    { an: d.luftbild > 0, deckkraft: deck('luftbild'), quellen: quellen.luftbild, deckt: true },
    { an: d.karte > 0, deckkraft: deck('karte'), quellen: quellen.karte, mischung: 'malen', deckt: true },
    { an: d.alt > 0, deckkraft: deck('alt'), quellen: quellen.alt, mischung: 'malen' },
    { an: z.denkmal && karte.sicht.m < 40, deckkraft: 1, quellen: quellen.denkmal },
  ];
  karte.licht = z.licht; karte.modus = z.modus;
  karte.anstossen();
}

// „Nur Bild“: Der Knopf beim Auge legt das Luftbild vorübergehend darüber und nimmt es wieder weg.
// Die Regler bleiben, wie sie sind; wer mit dem Auge zurückgeht, hat wieder genau seine Einstellung.
let blick = null, blickWartet = false;             // null = wie eingestellt, 'an' = nur Luftbild, 'aus' = ohne Luftbild
const deckJetzt = () => (blick === 'an' ? { luftbild: 100, karte: 0, alt: 0 } : blick === 'aus' ? { ...z.deck, luftbild: 0 } : z.deck);
const luftbildDa = () => { const d = deckJetzt(); return d.luftbild === 100 && d.karte < 100 && d.alt < 100; };
function blickSetzen(neu) {
  blick = neu; blickWartet = luftbildDa(); ebenenSetzen(); if (blickWartet) karte.neuVersuchen();
  karte.zeichne(); blickZeigen(karte._offen());        // gleich zeichnen: Danach steht fest, ob noch etwas zu laden ist
}
function blickZeigen(offen) {
  const an = luftbildDa(), fehlt = an && [...karte.wunsch].some(([s, a]) => quellen.luftbild.includes(a.q) && karte.kacheln.get(s)?.zustand === 'fehler');
  if (!offen) blickWartet = false;
  $('#wechsel').setAttribute('aria-pressed', an); $('#wechsel').textContent = blickWartet ? 'lädt …' : fehlt ? 'Keine Antwort' : 'Luftbild';
}

// ------------------------------------------------------- Werte am Fadenkreuz
let hoehenNr = 0;
function werteZeigen() {
  const s = karte.sicht, [b, l] = nachGrad(s.e, s.n);
  $('#w-n').textContent = zahl(b, 5); $('#w-o').textContent = zahl(l, 5);
  const h = hoehen.sofort(s.e, s.n), nr = ++hoehenNr;
  $('#w-hoehe').textContent = h === h && h !== null ? `${zahl(h, 1)} m` : '–';
  if (h === null && !karte.bewegt && hoehen.gebietBei(s.e, s.n)) {
    hoehen.bei(s.e, s.n).then((w) => { if (nr === hoehenNr && w === w && w !== null) $('#w-hoehe').textContent = `${zahl(w, 1)} m`; }).catch(() => {});
  }
  const roh = s.m * 96, p = 10 ** Math.floor(Math.log10(roh)), m = [5, 2, 1].map((f) => f * p).find((x) => x <= roh);
  $('#massstab i').style.width = `${m / s.m}px`; $('#massstab span').textContent = m >= 1000 ? `${zahl(m / 1000, 0)} km` : m >= 1 ? `${zahl(m, 0)} m` : `${zahl(m * 100, 0)} cm`;
}

function sichtbar() {
  const [w, n] = karte.zuBoden(0, 0), [o, s] = karte.zuBoden(karte.feld.b, karte.feld.h);
  return { w, s, o, n, by: laender.anteil('by', w, s, o, n), bw: laender.anteil('bw', w, s, o, n) };
}

/** Welche Quellen sind gerade zu sehen? Reihenfolge = Reihenfolge der Nennung */
function nennungen() {
  const a = sichtbar(), n = new Set(), je = (by, bw) => { if (a.by && by) n.add(by); if (a.bw && bw) n.add(bw); };
  const eigen = z.ansicht !== 'amt', imGebiet = gebiete.some((g) => a.w < g.ost && a.o > g.west && a.s < g.nord && a.n > g.sued);
  if (!eigen || imGebiet) je('bvv', 'lgl');
  if (z.deck.luftbild) je('bvv', 'lgl');
  if (z.deck.karte || (!eigen ? false : !gebiete.some((g) => a.w >= g.west && a.o <= g.ost && a.s >= g.sued && a.n <= g.nord))) n.add('bkg');
  if (z.deck.alt) { if (a.bw) n.add('lgl'); if (a.by && imGebiet && gebiete.some((g) => g.alteKarte)) n.add('bvv'); }
  if (z.denkmal && karte.sicht.m < 40) je(OEFFENTLICH ? null : 'blfd', 'lad');
  return [...n];
}

/** Ist von diesen Quellen wirklich etwas zu sehen? Eingeschaltet allein zählt nicht */
const zuSehen = (liste, a = sichtbar()) => liste.some((q) => karte.imBild.has(q) && (!q.land || a[q.land]));
/** Öffentliche Fassung: Ohne die bayerischen Linien sähe es dort sonst aus, als sei nichts bekannt */
const denkmaleFehlen = () => OEFFENTLICH && z.denkmal && karte.sicht.m < 40 && sichtbar().by > 0;

const KURZ = { bvv: 'Bayer. Vermessungsverwaltung', lgl: 'LGL', bkg: 'BKG', blfd: 'BLfD', lad: 'LAD BW' };
function fussZeigen() {
  const n = nennungen();
  const nurHier = z.ansicht === 'amt' && !hoehen.gebietBei(karte.sicht.e, karte.sicht.n) ? 'Höhe und Schnitt gibt es nur in den berechneten Gebieten. ' : '';
  $('#fuss-hinweis').textContent = (denkmaleFehlen() ? 'Bekannte Denkmale sind in Bayern zurzeit nicht eingezeichnet. ' : '') + (z.deck.luftbild < 100 ? 'Unter Häusern, Dickicht und Wasser ist der Boden geschätzt. ' : '') + nurHier;
  $('#fuss-quellen').textContent = n.length ? `Quellen (bearbeitet): ${n.map((k) => KURZ[k]).join(' · ')} ›` : 'Quellen + Hinweise ›';
}

// ----------------------------------------------------------------- Meldungen
let stoerung = [], kurzinfo = '';
function meldungZeigen() {
  const m = $('#meldung'), s = karte.sicht, knoepfe = [], drin = hoehen.gebietBei(s.e, s.n);
  const zuGebieten = () => { for (const g of [...gebiete].reverse().slice(0, 4)) knoepfe.push([g.titel.replace(/^Testort /, ''), () => springe((g.west + g.ost) / 2, (g.sued + g.nord) / 2, g.id.includes('burgstall') ? 1.1 : 12, g)]); };
  let text = '';
  if (stoerung.length) {
    text = `Keine Antwort von: ${stoerung.join(', ')}.`;
    knoepfe.push(['Nochmal versuchen', () => { stoerung = []; karte.neuVersuchen(); meldungZeigen(); }]);
  } else if (kurzinfo) text = kurzinfo;
  else if (!laender.bei(s.e, s.n) && !drin && s.m < 400) { text = 'Hier endet die Karte. Es gibt nur Bayern und Baden-Württemberg.'; zuGebieten(); }
  else if (z.ansicht !== 'amt' && !drin && z.deck.luftbild < 100 && z.deck.karte < 100) {
    text = `„${ANSICHT[z.ansicht]}“ gibt es hier noch nicht. Berechnet ${gebiete.length === 1 ? 'ist bisher ein Gebiet' : `sind bisher ${gebiete.length} Gebiete`}:`;
    zuGebieten(); knoepfe.push(['Hier „Amt“ zeigen', () => ansichtSetzen('amt')]);
  } else if (z.deck.alt > 0 && !altHier()) text = 'Für diese Stelle gibt es keine offene alte Karte.';
  else if (z.deck.alt > 0 && s.m > FLURKARTE_BIS && !blattHier()) text = 'Die alten Flurkarten sind erst näher dran zu lesen. Zoom weiter hinein.';
  m.hidden = !text;
  if (!text) return;
  $('p', m).textContent = text;
  $('.knoepfe', m).replaceChildren(...knoepfe.map(([t, f]) => { const b = document.createElement('button'); b.className = 'knopf'; b.textContent = t; b.onclick = f; return b; }));
  $('.knoepfe', m).hidden = !knoepfe.length;
}

/** eingepasstes bayerisches Kartenblatt am Fadenkreuz */
function blattHier() {
  const s = karte.sicht, g = hoehen.gebietBei(s.e, s.n);
  return laender.bei(s.e, s.n) !== 'bw' && g?.alteKarte?.blaetter.find(({ bereich: [w, su, o, n] }) => s.e >= w && s.e <= o && s.n >= su && s.n <= n);
}
function altHier() {
  const b = blattHier();
  return b ? `Karte 1:25 000 von ${b.jahr}` : flurkarten.hat(karte.sicht.e, karte.sicht.n) ? 'Flurkarte Württemberg, 1818 bis 1840' : '';
}

// ------------------------------------------------------------- Denkmal-Namen
async function denkmalAuskunft(e, n) {
  const m = karte.sicht.m, liste = [];
  for (const q of z.denkmal && m < 40 ? quellen.denkmal.filter((x) => karte.deckungBei(x, e, n)) : []) {
    try {
      karte.zaehler.anfragen++;
      if (q.land === 'bw') {
        const a = await (await fetch(q.auskunft(e, n, m) + '&info_format=application/json')).json();
        for (const f of a.features || []) { const [titel, ...rest] = String(f.properties.info || 'Archäologisches Kulturdenkmal').split(/[\r\n]+/).map((x) => x.trim()).filter(Boolean); liste.push({ titel, text: rest.join('\n'), nummer: f.properties.objektid ? `Objekt ${f.properties.objektid}` : '', quelle: 'lad' }); }
      } else {
        const t = await (await fetch(q.auskunft(e, n, m) + '&info_format=text/plain')).text();
        for (const f of t.split(/Feature \d+:/).slice(1)) { const w = (k) => (f.match(new RegExp(`${k} = '([\\s\\S]*?)'\\s*(?:\\n|$)`)) || [])[1]?.trim() || ''; liste.push({ titel: w('beschreibung').replace(/\.$/, ''), text: 'Mehr als diese Kurzbeschreibung gibt der bayerische Dienst nicht her.', nummer: w('aktennummer') && `Aktennummer ${w('aktennummer')}`, quelle: 'blfd' }); }
      }
    } catch { /* Name ist Zugabe: bleibt er aus, zeigt die Linie trotzdem das Denkmal */ }
  }
  return liste;
}

let denkmalNr = 0;
async function denkmalSuchen() {
  const { e, n } = karte.sicht, nr = ++denkmalNr;
  const nah = karte.sicht.m < 40; if (denkmalInfo && denkmalInfo.e === e && denkmalInfo.n === n && denkmalInfo.nah === nah) return;
  const liste = await denkmalAuskunft(e, n);
  if (nr !== denkmalNr) return;
  denkmalInfo = { e, n, nah, liste }; denkmalZeigen();
}

function denkmalZeigen() {
  const b = $('#denkmalname'), l = denkmalInfo?.liste || [];
  b.hidden = !l.length; $('#ansicht-hilfe').hidden = !!l.length;
  if (!l.length) return;
  const t = document.createElement('span'); t.textContent = `Denkmal: ${l[0].titel}${l.length > 1 ? ` (+${l.length - 1})` : ''}`;
  b.replaceChildren(t); b.setAttribute('aria-label', `${t.textContent}, mehr lesen`);
}

function denkmalText() {
  $('#denkmaltext').scrollTop = 0;
  $('#denkmaltext').replaceChildren(...denkmalBlatt.map((d) => {
    const a = document.createElement('article'), teil = (n, t) => { if (t) { const e = document.createElement(n); e.textContent = t; a.append(e); } };
    teil('h3', d.titel); for (const p of d.text.split('\n')) teil('p', p);
    teil('small', d.nummer); teil('small', `Quelle: ${NENNUNG[d.quelle].kurz}`); return a;
  }));
}

/** Einzelner Tipp auf die Karte: eigener Ort oder Denkmal darunter? */
let tippFrei = true;                      // ein Tipp, der nur eine Tafel schließt, öffnet nicht gleich die nächste
async function antippen(x, y) {
  if (!tippFrei || werkzeug || document.body.classList.contains('nurbild')) return;
  const nah = orte.map((o) => { const [a, b] = karte.zuSchirm(o.e, o.n); return [Math.hypot(a - x, b - y), o]; }).sort((a, b) => a[0] - b[0])[0];
  if (nah && nah[0] < 26) { offenerOrt = nah[1].id; blattZeigen('orte'); return; }
  const liste = await denkmalAuskunft(...karte.zuBoden(x, y));
  if (liste.length && !karte.bewegt && !werkzeug) { denkmalBlatt = liste; blattZeigen('denkmal'); }
}

// ----------------------------------------------------------- Ansicht und Regler
function ansichtSetzen(a) { z.ansicht = a; kurzinfo = ''; bedienungZeigen(); ebenenSetzen(); ruheAnzeigen(); sichern(); }

/** Das Sonnenrad gibt es nur dort, wo es auch Gelände zu beleuchten gibt */
function lichtTafel() { $('#licht').hidden = z.ansicht !== 'licht' || !!werkzeug || !hoehen.gebietBei(karte.sicht.e, karte.sicht.n); }

function bedienungZeigen() {
  for (const b of $$('[data-ansicht]')) b.setAttribute('aria-pressed', b.dataset.ansicht === z.ansicht);
  for (const b of $$('[data-modus]')) b.setAttribute('aria-pressed', b.dataset.modus === z.modus);
  lichtTafel(); $('#ansicht-hilfe').textContent = HILFE[z.ansicht];
  $('#denkmal-schalter').setAttribute('aria-checked', z.denkmal);
  const r = z.licht.richtung * Math.PI / 180, w = 52 * (90 - z.licht.hoehe) / 90, x = Math.sin(r) * w, y = -Math.cos(r) * w;
  $('#sonne-punkt').setAttribute('transform', `translate(${x.toFixed(1)} ${y.toFixed(1)})`);
  $('#sonne-strahl').setAttribute('x1', x.toFixed(1)); $('#sonne-strahl').setAttribute('y1', y.toFixed(1));
  const himmel = ['N', 'NO', 'O', 'SO', 'S', 'SW', 'W', 'NW'][Math.round(z.licht.richtung / 45) % 8];
  $('#l-richtung').textContent = `${himmel} ${z.licht.richtung}°`; $('#l-hoehe').textContent = `${z.licht.hoehe}° hoch`;
  $('#sonne').setAttribute('aria-valuenow', z.licht.richtung); $('#sonne').setAttribute('aria-valuetext', `Licht aus ${himmel}, ${z.licht.hoehe} Grad hoch`);
  for (const k of Object.keys(UEBERLAGERUNG)) {
    const v = z.deck[k], e = $(`[data-ebene=${k}]`); $('input', e).value = v; $('output', e).textContent = v ? `${v} %` : 'aus';
  }
  const verdeckt = z.deck.alt === 100 ? 'verdeckt von „Alte Karte“' : '';
  $('[data-ebene=karte] small').textContent = verdeckt || 'Straßen und Orte von heute';
  $('[data-ebene=luftbild] small').textContent = verdeckt || (z.deck.karte === 100 ? 'verdeckt von „Straßenkarte“' : '20 cm je Bildpunkt');
  const v = z.deck[z.zuletzt], s = $('#schieber');
  $('#regler-name').textContent = UEBERLAGERUNG[z.zuletzt]; $('#regler-wert').textContent = v ? `${v} %` : 'aus';
  s.setAttribute('aria-valuenow', v); s.setAttribute('aria-valuetext', v ? `${v} Prozent` : 'aus'); s.setAttribute('aria-label', `${UEBERLAGERUNG[z.zuletzt].replace(/­/g, '')} überblenden`);
  $('.griff', s).style.bottom = `calc((100% - 17px) * ${v / 100})`;
}

function deckSetzen(k, v, fertig) {
  v = Math.round(Math.min(100, Math.max(0, v)));
  z.deck[k] = v; if (v) z.vorher[k] = v;
  bedienungZeigen(); ebenenSetzen();
  if (fertig) { sichern(); ruheAnzeigen(); }
}

function senkrechterRegler() {
  const s = $('#schieber');
  let von = null;
  const wert = (y) => { const r = s.getBoundingClientRect(); return (r.bottom - 8.5 - y) / (r.height - 17) * 100; };
  s.addEventListener('pointerdown', (e) => { s.setPointerCapture(e.pointerId); const v = wert(e.clientY), jetzt = z.deck[z.zuletzt]; von = Math.abs(v - jetzt) < 14 ? jetzt - v : 0; deckSetzen(z.zuletzt, v + von); });
  s.addEventListener('pointermove', (e) => { if (von !== null) deckSetzen(z.zuletzt, wert(e.clientY) + von); });
  for (const n of ['pointerup', 'pointercancel']) s.addEventListener(n, () => { if (von !== null) { von = null; deckSetzen(z.zuletzt, z.deck[z.zuletzt], true); } });
  s.addEventListener('keydown', (e) => { const d = { ArrowUp: 5, ArrowRight: 5, ArrowDown: -5, ArrowLeft: -5, PageUp: 20, PageDown: -20, Home: -100, End: 100 }[e.key]; if (d) { e.preventDefault(); deckSetzen(z.zuletzt, z.deck[z.zuletzt] + d, true); } });
}

/** Ebenen mit dem Finger regeln: Safari auf dem iPhone nimmt bei <input type=range> nur den kleinen Griff an, hier gilt die ganze Bahn.
    Senkrecht wischen soll weiter die Tafel rollen, deshalb zählt erst eine waagrechte Bewegung oder ein Tipp. */
function fingerRegler(k) {
  const feld = $(`[data-ebene=${k}]`), i = $('input', feld), wert = (x) => { const r = i.getBoundingClientRect(); return (x - r.left - 10) / (r.width - 20) * 100; };
  let an = null;
  feld.addEventListener('pointerdown', (e) => {
    if (!e.isPrimary || getComputedStyle(i).pointerEvents !== 'none' || e.clientY < i.getBoundingClientRect().top - 4) return;
    const v = wert(e.clientX), jetzt = z.deck[k]; an = { x: e.clientX, zieht: false, von: Math.abs(v - jetzt) < 10 ? jetzt - v : 0 };
  });
  feld.addEventListener('pointermove', (e) => {
    if (!an || !e.isPrimary || (!an.zieht && Math.abs(e.clientX - an.x) < 5)) return;
    if (!an.zieht) { an.zieht = true; feld.setPointerCapture(e.pointerId); }
    deckSetzen(k, wert(e.clientX) + an.von);
  });
  feld.addEventListener('pointerup', (e) => { if (an && e.isPrimary) { const v = wert(e.clientX) + an.von; an = null; deckSetzen(k, v, true); } });
  feld.addEventListener('pointercancel', () => { if (an?.zieht) deckSetzen(k, z.deck[k], true); an = null; });
}

function sonnenRegler() {
  const s = $('#sonne'); let zieht = false;
  const setze = (e) => {
    const r = s.getBoundingClientRect(), f = 120 / r.width, x = (e.clientX - r.left - r.width / 2) * f, y = (e.clientY - r.top - r.height / 2) * f;
    const w = Math.min(52, Math.hypot(x, y));
    if (w > 3) z.licht.richtung = (Math.round(Math.atan2(x, -y) * 180 / Math.PI) + 360) % 360;
    z.licht.hoehe = Math.min(85, Math.max(5, Math.round(90 - w / 52 * 90)));
    bedienungZeigen(); karte.licht = z.licht; karte.anstossen();
  };
  s.addEventListener('pointerdown', (e) => { s.setPointerCapture(e.pointerId); zieht = karte.regelt = true; setze(e); });
  s.addEventListener('pointermove', (e) => { if (zieht) setze(e); });
  for (const n of ['pointerup', 'pointercancel']) s.addEventListener(n, () => { if (zieht) { zieht = karte.regelt = false; karte.anstossen(); sichern(); } });
  s.addEventListener('keydown', (e) => {
    const l = z.licht, k = { ArrowLeft: [-5, 0], ArrowRight: [5, 0], ArrowUp: [0, 5], ArrowDown: [0, -5] }[e.key];
    if (k) { e.preventDefault(); l.richtung = (l.richtung + k[0] + 360) % 360; l.hoehe = Math.min(85, Math.max(5, l.hoehe + k[1])); bedienungZeigen(); karte.anstossen(); sichern(); }
  });
}

// -------------------------------------------------------------------- Blätter
const RECHTS = ['orte', 'denkmal', 'messen', 'quellen', 'bildfertig'];
function blattZeigen(name) {
  if (blatt && blatt !== name) $('#' + blatt).hidden = true;
  if (werkzeug && name !== werkzeug) werkzeugAus(false);
  if (blatt === 'orte' && name !== 'orte') offenerOrt = null;
  blatt = name;
  if (name) {
    $('#' + name).hidden = false;
    if (name === 'orte') orteZeigen();
    if (name === 'quellen') { $('#quellentext').innerHTML = quellentext(gebiete); $('#quellentext').scrollTop = 0; }
    if (name === 'denkmal') denkmalText();
    if (name === 'ebenen') ebenenText();
  }
  document.body.classList.toggle('werkzeugan', !!werkzeug);
  document.body.classList.toggle('blattoffen', !!name && !(name === 'ebenen' && breit.matches));
  document.body.classList.toggle('rechtsoffen', RECHTS.includes(name)); document.body.classList.remove('tippt');
  $('#ebenenknopf').classList.toggle('an', name === 'ebenen');
  for (const b of $$('[data-werkzeug]')) b.classList.toggle('an', b.dataset.werkzeug === werkzeug || (b.dataset.werkzeug === 'merken' && name === 'orte'));
  maszeAnpassen();
}
function ebenenText() {
  const t = altHier(); $('#alt-hier').textContent = t || 'hier gibt es keine offene alte Karte';
  $('[data-ebene=alt]').classList.toggle('fehlt', !t);
  $('#denkmal-schalter small').textContent = karte.sicht.m >= 40 ? 'erst näher dran zu sehen' : OEFFENTLICH ? 'zurzeit nur in Baden-Württemberg' : 'bekannte Bodendenkmale';
}

// --------------------------------------------------------------------- Linien
function stricheSetzen() {
  const s = [];
  if (!document.body.classList.contains('nurbild')) {
    for (const g of gebiete) s.push({ punkte: [[g.west, g.sued], [g.ost, g.sued], [g.ost, g.nord], [g.west, g.nord], [g.west, g.sued]], farbe: [0.204, 0.827, 0.902, 0.75], breite: 1.5, saum: true });
    const raute = [[0, -9], [7, 0], [0, 9], [-7, 0], [0, -9]];
    for (const o of orte) { const p = raute.map(() => [o.e, o.n]); s.push({ punkte: p, versatz: raute, farbe: WEISS, breite: 2.4, saum: true }); }
  }
  if (linie) {
    s.push({ punkte: [linie.a, linie.b], farbe: TUERKIS, breite: 2.6, saum: true });
    const kreis = Array.from({ length: 17 }, (_, i) => [8 * Math.cos(i * Math.PI / 8), 8 * Math.sin(i * Math.PI / 8)]);
    for (const p of [linie.a, linie.b]) s.push({ punkte: [p, p], farbe: [0.05, 0.09, 0.11, 1], breite: 16 }, { punkte: kreis.map(() => p), versatz: kreis, farbe: TUERKIS, breite: 2.6, saum: true });
    if (zeiger !== null && profil) {
      const t = zeiger / profil.laenge, p = [linie.a[0] + (linie.b[0] - linie.a[0]) * t, linie.a[1] + (linie.b[1] - linie.a[1]) * t], k = kreis.map(([x, y]) => [x * .55, y * .55]);
      s.push({ punkte: k.map(() => p), versatz: k, farbe: [1, .69, .18, 1], breite: 4.5, saum: true });
    }
  }
  karte.setzeStriche(s);
}

// ------------------------------------------------------------ Messen, Schnitt
/** Merken und Bild lassen das Werkzeug nur ruhen: Schließt man sie, ist die Linie wieder da */
function parken() { if (werkzeug) geparkt = { werkzeug, linie }; }
function schliessen() {
  const g = geparkt; geparkt = null;
  if (werkzeug) { werkzeugAus(); return; }
  if (g) { linie = g.linie; werkzeugAn(g.werkzeug, true); } else blattZeigen(null);
}

function werkzeugAn(name, behalten) {
  const l = behalten ? linie : null;
  blattZeigen(null); geparkt = null; kurzinfo = ''; werkzeug = name; linie = l; profil = null; zeiger = null;
  blattZeigen(name); bedienungZeigen(); meldungZeigen(); linieGeaendert(true);
}
function werkzeugAus(zu = true) {
  if (!werkzeug) return;
  $('#' + werkzeug).hidden = true; if (blatt === werkzeug) blatt = null;
  werkzeug = null; linie = null; profil = null; zeiger = null;
  $('#leinwand').classList.remove('zeichnet'); stricheSetzen(); bedienungZeigen();
  if (zu) { blattZeigen(null); meldungZeigen(); lichtTafel(); }
}

/** Was der Finger auf der Karte zuerst greift: ein Linienende, eine neue Linie oder nichts (= Karte schieben) */
function griff(x, y) {
  if (!werkzeug) return null;
  const setze = (welches) => ({
    zieh: (px, py) => { linie = { ...linie, [welches]: karte.zuBoden(px - dx, py - dy) }; linieGeaendert(); },
    los: () => { linieGeaendert(true); },
  });
  let dx = 0, dy = 0;
  if (linie) {
    const naehe = ['a', 'b'].map((k) => { const [px, py] = karte.zuSchirm(...linie[k]); return [Math.hypot(px - x, py - y), k, x - px, y - py]; }).sort((p, q) => p[0] - q[0])[0];
    if (naehe[0] > 32) return null;
    [, , dx, dy] = naehe; return setze(naehe[1]);
  }
  const p = karte.zuBoden(x, y); let gezogen = false;
  return {
    zieh: (px, py) => { gezogen = true; linie = { a: p, b: karte.zuBoden(px, py) }; linieGeaendert(); },
    los: (abbruch) => {
      const kurz = !gezogen || Math.hypot(linie.b[0] - linie.a[0], linie.b[1] - linie.a[1]) < 6 * karte.sicht.m;
      if (abbruch || kurz) linie = null;
      linieGeaendert(true); if (kurz && !abbruch) $(`#${werkzeug} .hinweis`).textContent = 'Nicht tippen, sondern ziehen: am Anfang aufsetzen, zum Ende ziehen, loslassen.';
    },
  };
}

let linienNr = 0;
async function linieGeaendert(fertig) {
  const nr = ++linienNr, feld = $('#' + werkzeug);
  if (!werkzeug) return;
  if (!linie || !fertig) { profil = null; zeiger = null; }
  stricheSetzen();
  $('#leinwand').classList.toggle('zeichnet', !linie);
  $('.hinweis', feld).hidden = !!linie; $('.reihe', feld).hidden = !linie;
  const L = linie ? Math.hypot(linie.b[0] - linie.a[0], linie.b[1] - linie.a[1]) : 0;
  if (werkzeug === 'messen') {
    $('#messwerte').hidden = !linie; if (!linie) { $('.hinweis', feld).textContent = HINWEIS; maszeAnpassen(); return; }
    const r = (Math.atan2(linie.b[0] - linie.a[0], linie.b[1] - linie.a[1]) * 180 / Math.PI + 360) % 360;
    $('#m-laenge').textContent = laengeText(L); $('#m-richtung').textContent = `${Math.round(r) % 360}° ${['N', 'NO', 'O', 'SO', 'S', 'SW', 'W', 'NW'][Math.round(r / 45) % 8]}`;
    const drin = hoehen.gebietBei(...linie.a) && hoehen.gebietBei(...linie.b);
    $('#m-hoehe').textContent = drin ? '…' : 'hier unbekannt'; $('#messen .alsschnitt').disabled = !drin;
    if (drin && fertig) {
      try { const [a, b] = [await hoehen.bei(...linie.a), await hoehen.bei(...linie.b)]; if (nr === linienNr) $('#m-hoehe').textContent = b - a === b - a ? `${b >= a ? '+' : '−'}${zahl(Math.abs(b - a), 1)} m` : 'hier unbekannt'; } catch { if (nr === linienNr) $('#m-hoehe').textContent = 'nicht geladen'; }
    }
    maszeAnpassen(); if (fertig) linieFreistellen(); return;
  }
  $('#s-titel').textContent = linie ? laengeText(L) : ''; $('#s-feld').hidden = !linie || !fertig;
  $('.reihe', feld).hidden = !linie || !fertig;
  if (linie && fertig) {
    const hin = $('.hinweis', feld);
    if (L > 20000) { hin.textContent = 'Die Linie ist zu lang. Bis 20 km geht es.'; hin.hidden = false; $('#s-feld').hidden = true; maszeAnpassen(); return; }
    try {
      const p = await hoehen.profil(linie.a, linie.b, Math.max(1, L / 4000)); if (nr !== linienNr) return;
      if (!spanne(p)) { hin.textContent = 'Hier gibt es noch keine berechneten Höhen, deshalb keinen Schnitt.'; hin.hidden = false; $('#s-feld').hidden = true; } else {
        hin.textContent = HINWEIS; profil = p; const f = $('#s-feld').getBoundingClientRect(); $('#s-feld').style.height = ''; stufe = groessteStufe(p, f.width || 340, $('#s-feld').getBoundingClientRect().height || 186); schnittZeichnen();
        if (p.werte.some((w) => w !== w)) { hin.textContent = 'Ein Teil der Linie liegt außerhalb der berechneten Gebiete. Dort bleibt der Schnitt leer.'; hin.hidden = false; }
      }
    } catch { if (nr === linienNr) { hin.textContent = 'Die Höhen ließen sich nicht laden. Prüfe die Verbindung und zieh die Linie noch einmal.'; hin.hidden = false; $('#s-feld').hidden = true; } }
  } else $('.hinweis', feld).textContent = HINWEIS;
  $('.stufen', feld).hidden = !profil;
  maszeAnpassen(); if (fertig) linieFreistellen();
}

/** Liegt die Linie unter einer Tafel, rückt die Karte so weit, dass man sie sieht */
function linieFreistellen() {
  if (!linie || !werkzeug) return;
  const p = [karte.zuSchirm(...linie.a), karte.zuSchirm(...linie.b)], o = $('#' + werkzeug).getBoundingClientRect(), { b, h } = karte.feld, rand = 24;
  const quer = !breit.matches && b > h, frei = breit.matches ? [360, 16, b - 106, werkzeug === 'schnitt' ? o.top : h] : quer ? [74, $('#suche').getBoundingClientRect().bottom, o.left, h] : [0, $('#suche').getBoundingClientRect().bottom, b, o.top];
  const weg = [0, 1].map((i) => {
    const von = Math.min(p[0][i], p[1][i]), bis = Math.max(p[0][i], p[1][i]), a = frei[i] + (frei[i + 2] - frei[i] > 200 ? rand : 0), z = frei[i + 2] - rand;
    if (i === 0 && !breit.matches && !quer) return 0;                        // hochkant ist nur unten etwas im Weg
    return bis - von > z - a ? (a + z - von - bis) / 2 : bis > z ? z - bis : von < a ? a - von : 0;
  });
  if (Math.hypot(...weg) < 1) return;
  karte.schiebe(...weg); ebenenSetzen(); werteZeigen(); fussZeigen(); meldungZeigen(); sichern();
}
// Mit der Maus gibt es keine zwei Finger
if (matchMedia('(pointer: fine)').matches) for (const h of $$('#messen .hinweis, #schnitt .hinweis')) h.textContent = 'Zieh mit gedrückter Maustaste eine Linie über das Gelände. Danach verschiebst du die Karte wie gewohnt.';
const HINWEIS = $('#schnitt .hinweis').textContent;

let schnittAchse = null;
function schnittZeichnen() {
  if (!profil) return;
  // „+“ macht das Feld höher, solange Platz ist; der Schnitt bleibt immer ganz und in voller Breite zu sehen
  const feld = $('#s-feld'), b = feld.getBoundingClientRect().width, d = Math.min(3, devicePixelRatio || 1);
  if (!b) return;
  const jetzt = feld.style.height; feld.style.height = ''; const grund = feld.getBoundingClientRect().height, hoch = Math.max(grund, Math.min(grund + 190, karte.feld.h * .42));
  const hoechste = groessteStufe(profil, b, hoch); stufe = Math.min(stufe, hoechste);
  const soll = Math.ceil(feldhoehe(profil, b, UEBER[stufe])); feld.style.height = soll > grund ? `${Math.min(soll, Math.ceil(hoch))}px` : '';
  const f = feld.getBoundingClientRect(), c = $('#s-bild');
  $('#schnitt .flacher').disabled = stufe === 0; $('#schnitt .steiler').disabled = stufe === hoechste;
  c.width = Math.round(f.width * d); c.height = Math.round(f.height * d);
  schnittAchse = zeichneSchnitt(c.getContext('2d'), f.width, f.height, d, profil, UEBER[stufe], zeiger);
  $('#s-ueber').textContent = ueberText(UEBER[stufe]);
  if (jetzt !== feld.style.height) requestAnimationFrame(linieFreistellen);          // Tafel ist gewachsen oder geschrumpft
}

// --------------------------------------------------------------------- Merken
const WEG = '<svg class="i"><use href="#i-weg"/></svg>';
const zeitpunkt = (s) => { const d = new Date(s); return Number.isNaN(+d) ? '' : `gemerkt ${d.toLocaleString('de-DE', { day: 'numeric', month: 'numeric', year: 'numeric', hour: '2-digit', minute: '2-digit' })}`; };
function orteZeigen() {
  $('#ortezahl').textContent = orte.length || '';
  const l = [...orte].sort((a, b) => (a.zeit < b.zeit ? 1 : -1)).map((o) => {
    const r = document.createElement('div'); r.className = 'ort';
    const h = document.createElement('button'), t = document.createElement('b'), k = document.createElement('small'), [b, g] = nachGrad(o.e, o.n);
    t.textContent = o.notiz || 'Ohne Notiz'; k.textContent = `${zahl(b, 5)} N  ${zahl(g, 5)} O${o.h !== undefined ? `  ${zahl(o.h, 1)} m` : ''}\n${zeitpunkt(o.zeit)}`;
    if (o.id === offenerOrt) r.classList.add('gewaehlt');
    h.append(t, k); h.onclick = () => { if (ANSICHT[o.ansicht]) z.ansicht = o.ansicht; springe(o.e, o.n, o.m); if (!breit.matches) blattZeigen(null); };
    const w = document.createElement('button'); w.className = 'weg'; w.setAttribute('aria-label', 'Ort löschen'); w.innerHTML = WEG;
    w.onclick = () => { if (w.classList.contains('sicher')) { orte = orte.filter((x) => x.id !== o.id); speicher.orteSichern(orte); stricheSetzen(); orteZeigen(); } else { for (const s of $$('.sicher')) { s.classList.remove('sicher'); s.innerHTML = WEG; } w.classList.add('sicher'); w.textContent = 'Löschen?'; } };
    r.append(h, w); return r;
  });
  if (!l.length) { const p = document.createElement('p'); p.className = 'nichts'; p.textContent = 'Noch nichts gemerkt.'; l.push(p); }
  $('#orteliste').replaceChildren(...l); $('#orte-raus').disabled = !orte.length;
  $('.ort.gewaehlt')?.scrollIntoView({ block: 'nearest' });
}

let merkt = 0;
async function ortMerken(e) {
  e.preventDefault();
  if (Date.now() - merkt < 1500) return;                       // doppelt getippt
  merkt = Date.now();
  const s = karte.sicht, o = { id: `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`, e: +s.e.toFixed(2), n: +s.n.toFixed(2), m: +s.m.toFixed(4), ansicht: z.ansicht, notiz: $('#notiz').value.trim(), zeit: new Date().toISOString() };
  try { const h = await hoehen.bei(o.e, o.n); if (h === h && h !== null) o.h = +h.toFixed(2); } catch { /* ohne Höhe merken */ }
  orte.push(o);
  if (!speicher.orteSichern(orte)) { orte.pop(); $('#notiz').placeholder = 'Speichern ging nicht: Der Browser lässt hier nichts speichern.'; return; }
  speicher.festhalten(); $('#notiz').value = ''; $('#notiz').blur(); document.body.classList.remove('tippt'); stricheSetzen(); orteZeigen();
}

/** Datei weitergeben: auf dem iPhone über das Teilen-Menü, sonst als Download */
async function abgeben(klotz, name) {
  const datei = new File([klotz], name, { type: klotz.type });
  if (matchMedia('(pointer: coarse)').matches && navigator.canShare?.({ files: [datei] })) {
    try { await navigator.share({ files: [datei] }); return; } catch (f) { if (f.name === 'AbortError') return; }
  }
  const a = document.createElement('a'); a.href = URL.createObjectURL(klotz); a.download = name; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 20000);
}
const stempel = () => new Date().toLocaleString('sv').slice(0, 16).replace(/[: ]/g, '-');

async function orteEinlesen(datei) {
  let t;
  try {
    const { neu, doppelt, unlesbar } = speicher.ausDatei(await datei.text(), orte);
    orte.push(...neu); speicher.orteSichern(orte); stricheSetzen(); orteZeigen();
    t = `${neu.length} ${neu.length === 1 ? 'Ort' : 'Orte'} eingelesen${doppelt ? `, ${doppelt} schon da` : ''}${unlesbar ? `, ${unlesbar} nicht lesbar` : ''}.`;
  } catch { t = 'Das ist keine Datei mit gemerkten Orten.'; }
  $('#ortezahl').textContent = t;
}

// ----------------------------------------------------------------------- Bild
let fertigesBild = null;
async function bildMachen() {
  const d = karte.dpr, k = karte.abzug(), F = '"SF Pro Text", system-ui, -apple-system, "DejaVu Sans", sans-serif', b = k.width, g = Math.max(11, Math.min(15, b / d / 30)) * d;
  const s = karte.sicht, [br, lg] = nachGrad(s.e, s.n), h = hoehen.sofort(s.e, s.n);
  // Genannt wird nur, was in diesem Bild wirklich zu sehen ist, nicht was eingeschaltet ist
  const gelaende = zuSehen(quellen[z.ansicht]) && z.deck.luftbild < 100 && z.deck.karte < 100;
  const schichten = [gelaende ? ANSICHT[z.ansicht] + (z.ansicht === 'licht' ? ` (aus ${z.licht.richtung}°, ${z.licht.hoehe}° hoch)` : '') : zuSehen(quellen.grund) && !z.deck.karte ? 'Straßenkarte, abgedunkelt' : '', ...Object.keys(UEBERLAGERUNG).filter((x) => z.deck[x] && zuSehen(quellen[x])).map((x) => `${UEBERLAGERUNG[x].replace(/­/g, '')} ${z.deck[x]} %`), zuSehen(quellen.denkmal) ? 'Denkmal-Linien' : ''].filter(Boolean);
  const zeilen = [[schichten.join(' + '), `Mitte ${zahl(br, 5)} N, ${zahl(lg, 5)} O`, h !== null && h === h ? `${zahl(h, 1)} m` : ''].filter(Boolean).join(' · '), denkmaleFehlen() ? 'Bekannte Denkmale sind in Bayern zurzeit nicht eingezeichnet.' : '', ...nennungen().map((x) => NENNUNG[x].kurz),
    `Daten bearbeitet.${gelaende ? ' Unter Häusern, Dickicht und Wasser ist der Boden vom Amt geschätzt.' : ''}`].filter(Boolean);
  const c = document.createElement('canvas'), x = c.getContext('2d'); x.font = `500 ${g}px ${F}`;
  const umbruch = zeilen.flatMap((t) => { const aus = ['']; for (const w of t.split(' ')) { const v = (aus[aus.length - 1] + ' ' + w).trim(); if (x.measureText(v).width > b - 2.4 * g && aus[aus.length - 1]) aus.push(w); else aus[aus.length - 1] = v; } return aus; });
  const leiste = Math.round(umbruch.length * g * 1.42 + g * 1.5);
  c.width = b; c.height = k.height + leiste; x.drawImage(k, 0, 0);
  // Maßstab und Nordpfeil ins Bild
  const roh = s.m * b / d / 4, p = 10 ** Math.floor(Math.log10(roh)), m = [5, 2, 1].map((f) => f * p).find((v) => v <= roh), w = m / s.m * d, x0 = 1.4 * g, y0 = k.height - 1.5 * g;
  x.lineCap = 'butt'; for (const [f, l] of [['rgba(4,20,26,.7)', 5], ['#fff', 2]]) { x.strokeStyle = f; x.lineWidth = l * d; x.beginPath(); x.moveTo(x0, y0 - 5 * d); x.lineTo(x0, y0); x.lineTo(x0 + w, y0); x.lineTo(x0 + w, y0 - 5 * d); x.stroke(); }
  x.font = `700 ${g * 1.1}px ${F}`; x.textBaseline = 'alphabetic'; x.lineJoin = 'round';
  const schrift = (t, tx, ty) => { x.strokeStyle = 'rgba(4,20,26,.75)'; x.lineWidth = 3.5 * d; x.strokeText(t, tx, ty); x.fillStyle = '#fff'; x.fillText(t, tx, ty); };
  schrift(m >= 1000 ? `${zahl(m / 1000, 0)} km` : `${zahl(m, m < 1 ? 1 : 0)} m`, x0, y0 - 9 * d); x.textAlign = 'center'; schrift('N ↑', b - 2.2 * g, k.height - 1.4 * g); x.textAlign = 'left';
  x.fillStyle = '#0d171d'; x.fillRect(0, k.height, b, leiste); x.font = `500 ${g}px ${F}`; x.textBaseline = 'top';
  umbruch.forEach((t, i) => { x.fillStyle = i ? '#a3bec6' : '#eef6f8'; x.fillText(t, 1.2 * g, k.height + g * .8 + i * g * 1.42); });
  const klotz = await new Promise((ja) => c.toBlob(ja, 'image/png'));
  if (!klotz) return;
  if (fertigesBild) URL.revokeObjectURL(fertigesBild.url);
  fertigesBild = { klotz, url: URL.createObjectURL(klotz), name: `gelaende-${stempel()}.png` };
  const i = new Image(); i.alt = `Vorschau des Bildes. Unterschrift: ${zeilen.join(' ')}`; i.src = fertigesBild.url; $('#bildvorschau').replaceChildren(i);
  parken(); blattZeigen('bildfertig');
}

// ---------------------------------------------------------------------- Suche
let treffer = [];
async function suchenJetzt() {
  const t = $('#suchfeld').value; $('#suche-weg').hidden = !t;
  if (t.trim().length < 2) { $('#treffer').hidden = true; treffer = []; return; }
  let hinweis = 'Nichts gefunden. Die Suche kennt Orte, Berge, Gewässer, Wälder, Burgen, Kirchen und Koordinaten.';
  if (!suche.koordinate(t)) try { await suche.vorbereiten(); } catch { hinweis = 'Die Ortsliste ließ sich nicht laden.'; }
  if ($('#suchfeld').value !== t) return;
  if (/^\s*\d{4,5}\s*$/.test(t)) hinweis = 'Postleitzahlen kennt die Suche nicht. Such nach dem Namen des Ortes.';
  treffer = suche.suchen(t, karte.sicht);
  $('#trefferliste').replaceChildren(...(treffer.length ? treffer.map((o) => {
    const b = document.createElement('button'); b.className = 'treffer'; b.setAttribute('role', 'option');
    for (const [n, x] of [['b', o.name], ['span', o.art], ['small', o.zusatz]]) { const e = document.createElement(n); e.textContent = x; b.append(e); }
    b.onclick = () => nehmen(o); return b;
  }) : [Object.assign(document.createElement('p'), { className: 'treffer leer', textContent: hinweis })]));
  $('#treffer').hidden = false; $('#trefferliste').scrollTop = 0;
}
function nehmen(o) { $('#suchfeld').value = o.name; $('#suchfeld').blur(); $('#treffer').hidden = true; springe(o.e, o.n, o.m); }

function springe(e, n, m, gebiet) {
  geparkt = null; kurzinfo = ''; if (werkzeug) werkzeugAus();
  if (gebiet && gebiet.id.includes('burgstall')) { e = 590540; n = 5344460; }
  karte.setzeSicht(e, n, m || karte.sicht.m); ebenenSetzen(); bedienungZeigen(); ruheAnzeigen(); sichern();
}

// -------------------------------------------------------------- Größe, Ruhe
function maszeAnpassen() {
  // Maß nehmen an der Leinwand selbst: innerHeight stimmt auf dem iPhone beim Start vom Symbol nicht immer
  const { clientWidth: b, clientHeight: h } = $('#leinwand'), w = document.documentElement.style, a = $('#ansicht').getBoundingClientRect(), quer = !breit.matches && b > h && h <= 500;
  w.setProperty('--h', `${h}px`);
  if (breit.matches) { w.setProperty('--ansicht-unten', `${Math.round(a.bottom)}px`); w.setProperty('--unten', '0px'); }
  else if (a.height) {
    const o = blatt === 'schnitt' || blatt === 'messen' ? $('#' + blatt).getBoundingClientRect() : a;
    w.setProperty('--ansicht-oben', `${Math.round(h - a.top)}px`); w.setProperty('--unten', quer ? '0px' : `${Math.round(h - Math.min(a.top, Math.max(o.top, a.top - 90)))}px`);
  }
  // Die Meldung steht über der untersten Tafel, bei offenem Werkzeug über dessen Tafel
  const wz = werkzeug && (!breit.matches || werkzeug === 'schnitt') ? h - $('#' + werkzeug).getBoundingClientRect().top + 12 : 0;
  w.setProperty('--meldung-unten', wz ? `${Math.round(wz)}px` : breit.matches ? '24px' : quer ? 'calc(var(--ansicht-oben) + 8px)' : 'calc(var(--unten) + 12px)');
  // Die Mitte der Karte (Fadenkreuz) liegt dort, wo keine Tafel steht
  const mitte = breit.matches ? { x: Math.round((344 + b - 106) / 2), y: Math.round(h / 2) }
    : quer ? { x: Math.round(($('#ebenenknopf').getBoundingClientRect().right + a.left) / 2), y: Math.round(($('#suche').getBoundingClientRect().bottom + h) / 2) } : { x: b / 2, y: h / 2 };
  w.setProperty('--mx', `${mitte.x}px`); w.setProperty('--my', `${mitte.y}px`);
  // Am Telefon verdeckt ein hohes Blatt die Leisten darunter: dann ganz weg statt angeschnitten
  const o = blatt && !breit.matches ? $('#' + blatt).getBoundingClientRect() : null;
  for (const s of ['#regler', '#werkzeuge', '#ebenenknopf', '#nurbild']) { const e = $(s), r = e.getBoundingClientRect(); e.style.visibility = o && r.bottom > o.top && r.right > o.left && r.left < o.right ? 'hidden' : ''; }
  if (karte.feld.b !== b || karte.feld.h !== h || karte.mitte.x !== mitte.x || karte.mitte.y !== mitte.y) karte.groesse(b, h, mitte);
  if (profil) schnittZeichnen();
}

/** Einmal nach jeder Bewegung, nicht in einer Schleife */
function ruheAnzeigen() {
  // Der Denkmalname gehört zu genau einer Stelle. Woanders ist er falsch, bis der Dienst neu geantwortet hat
  if (denkmalInfo && (denkmalInfo.e !== karte.sicht.e || denkmalInfo.n !== karte.sicht.n)) { denkmalInfo = null; denkmalZeigen(); }
  werteZeigen(); fussZeigen(); meldungZeigen(); lichtTafel(); if (blatt === 'ebenen' || breit.matches) ebenenText(); }

// ---------------------------------------------------------------------- Start
async function start() {
  const [l, g, f] = await Promise.all([holeJson('daten/laender.json'), holeJson('daten/gebiete.json'), holeJson('daten/flurkarten.json')]);
  laender = new Laender(l); gebiete = g; flurkarten = new Laender(f);
  quellen = quellenBauen(laender, gebiete, flurkarten);
  karte = new Karte($('#leinwand'), {
    bewegt: werteZeigen,
    ruhe: () => denkmalSuchen(),
    laden: (offen, fehler) => {
      const e = $('#laedt'); e.hidden = !offen; e.textContent = `lädt ${offen} ${offen === 1 ? 'Bild' : 'Bilder'}`;
      if (fehler.join() !== stoerung.join()) { stoerung = fehler; meldungZeigen(); }
      if (!$('#wechsel').hidden) blickZeigen(offen);
    },
  });
  hoehen = new Hoehen(karte, gebiete);
  karte.sicht = { ...z.sicht };
  const vorherAus = karte.bewegungAus.bind(karte);
  karte.bewegungAus = () => { const war = karte.bewegt; vorherAus(); if (!war) return;
    kurzinfo = ''; if (blatt === 'denkmal') blattZeigen(null);
    if (document.activeElement !== $('#suchfeld')) { $('#suchfeld').value = ''; $('#suche-weg').hidden = $('#treffer').hidden = true; }
    ebenenSetzen(); ruheAnzeigen(); sichern();
  };
  gesten = new Gesten($('#leinwand'), karte, { griff, tipp: () => { tippFrei = $('#treffer').hidden && (blatt !== 'ebenen' || breit.matches); $('#suchfeld').blur(); $('#treffer').hidden = true; if (blatt === 'ebenen' && !breit.matches) blattZeigen(null); }, einzeltipp: antippen });

  $('#huelle').addEventListener('click', (e) => {
    if (!e.target.closest('#suche, #treffer')) $('#treffer').hidden = true;
    const b = e.target.closest('button'); if (!b) return;
    if (b.dataset.ansicht) ansichtSetzen(b.dataset.ansicht);
    else if (b.dataset.modus) { z.modus = b.dataset.modus; kurzinfo = MODUS[z.modus]; bedienungZeigen(); ebenenSetzen(); meldungZeigen(); sichern(); }
    else if (b.dataset.werkzeug === 'merken') { if (blatt === 'orte') schliessen(); else { parken(); blattZeigen('orte'); } }
    else if (b.dataset.werkzeug === 'bild') bildMachen();
    else if (b.dataset.werkzeug) { if (werkzeug === b.dataset.werkzeug) werkzeugAus(); else werkzeugAn(b.dataset.werkzeug, !!werkzeug); }
    else if (b.dataset.oeffne) blattZeigen(b.dataset.oeffne);
    else if (b.classList.contains('zu')) schliessen();
    else if (b.classList.contains('neu')) { linie = null; linieGeaendert(true); }
    else if (b.classList.contains('alsschnitt')) werkzeugAn('schnitt', true);
    else if (b.classList.contains('flacher')) { stufe = Math.max(0, stufe - 1); schnittZeichnen(); }
    else if (b.classList.contains('steiler')) { stufe = Math.min(UEBER.length - 1, stufe + 1); schnittZeichnen(); }
  });
  $('#ebenenknopf').onclick = $('#regler-name').onclick = () => blattZeigen(blatt === 'ebenen' ? null : 'ebenen');
  $('#denkmalname').onclick = () => { denkmalBlatt = denkmalInfo?.liste || []; blattZeigen('denkmal'); }; $('#fuss').onclick = () => blattZeigen('quellen');
  $('#denkmal-schalter').onclick = () => { z.denkmal = !z.denkmal; denkmalInfo = null; denkmalZeigen(); bedienungZeigen(); ebenenSetzen(); ruheAnzeigen(); sichern(); };
  for (const k of Object.keys(UEBERLAGERUNG)) { const i = $(`[data-ebene=${k}] input`); i.addEventListener('input', () => deckSetzen(k, +i.value)); i.addEventListener('change', () => deckSetzen(k, +i.value, true)); }
  senkrechterRegler(); sonnenRegler(); Object.keys(UEBERLAGERUNG).forEach(fingerRegler);
  const nurBild = (an) => { document.body.classList.toggle('nurbild', an); $('#auge').hidden = $('#wechsel').hidden = !an; if (blick) { blick = null; ebenenSetzen(); } blickZeigen(0); stricheSetzen(); if (!an) $('#nurbild').focus({ preventScroll: true }); else $('#auge').focus({ preventScroll: true }); };
  $('#nurbild').onclick = () => nurBild(true); $('#auge').onclick = () => nurBild(false);
  $('#wechsel').onclick = () => blickSetzen(luftbildDa() ? (blick === 'an' ? null : 'aus') : blick === 'aus' ? null : 'an');
  $('#merkform').addEventListener('submit', ortMerken);
  // Beim Tippen rückt das Blatt am Telefon nach oben, sonst läge die Tastatur darüber
  let tippUhr = 0;
  const tippt = (an) => { clearTimeout(tippUhr); document.body.classList.toggle('tippt', an); if (!an) scrollTo(0, 0); };
  // Erst kurz nach dem Verlassen zurück: Safari nimmt dem Feld den Fokus schon beim Drücken auf „Ort merken“. Spränge das Blatt dann, ginge der Tipp ins Leere
  $('#notiz').addEventListener('focus', () => tippt(true)); $('#notiz').addEventListener('blur', () => { clearTimeout(tippUhr); tippUhr = setTimeout(() => { if (document.activeElement !== $('#notiz')) tippt(false); }, 350); });
  $('#suchfeld').addEventListener('blur', () => scrollTo(0, 0));
  $('#orte-raus').onclick = () => orte.length && abgeben(new Blob([speicher.alsDatei(orte)], { type: 'application/json' }), `gemerkte-orte-${stempel()}.json`);
  $('#orte-rein').onclick = () => $('#orte-datei').click();
  $('#orte-datei').addEventListener('change', (e) => { const d = e.target.files[0]; e.target.value = ''; if (d) orteEinlesen(d); });
  $('#bild-sichern').onclick = () => fertigesBild && abgeben(fertigesBild.klotz, fertigesBild.name);
  $('#suchfeld').addEventListener('input', suchenJetzt); $('#suchfeld').addEventListener('focus', () => { suche.vorbereiten().catch(() => {}); if ($('#suchfeld').value) suchenJetzt(); });
  $('#suchfeld').addEventListener('keydown', (e) => { if (e.key === 'Enter' && treffer.length) nehmen(treffer[0]); if (e.key === 'Escape') { $('#suchfeld').blur(); $('#treffer').hidden = true; } });
  $('#suche').addEventListener('click', (e) => { if (!e.target.closest('button, input')) $('#suchfeld').focus(); });      // auch die Lupe
  $('#suche-weg').onclick = () => { $('#suchfeld').value = ''; suchenJetzt(); $('#suchfeld').focus(); };
  const sf = $('#s-feld'), zeig = (e) => { if (!schnittAchse || !profil) return; zeiger = schnittAchse.zuMeter(e.clientX - sf.getBoundingClientRect().left); schnittZeichnen(); stricheSetzen(); };
  sf.addEventListener('pointerdown', (e) => { sf.setPointerCapture(e.pointerId); zeig(e); }); sf.addEventListener('pointermove', (e) => { if (e.buttons || e.pointerType === 'touch') zeig(e); });
  $('#leinwand').addEventListener('keydown', (e) => {
    const d = { ArrowLeft: [80, 0], ArrowRight: [-80, 0], ArrowUp: [0, 80], ArrowDown: [0, -80] }[e.key];
    if (d) { e.preventDefault(); karte.bewegungAn(); karte.schiebe(...d); gesten.gleichRuhe(); } else if (e.key === '+' || e.key === '-') { karte.bewegungAn(); karte.zoome(e.key === '+' ? 1.5 : 1 / 1.5); gesten.gleichRuhe(); }
  });
  addEventListener('keydown', (e) => { if (e.key !== 'Escape') return; if (document.body.classList.contains('nurbild')) nurBild(false); else if (werkzeug || blatt) schliessen(); });
  const wacht = new ResizeObserver(maszeAnpassen); for (const e of [$('#ansicht'), ...$$('.blatt')]) wacht.observe(e);
  addEventListener('resize', maszeAnpassen); breit.addEventListener('change', () => { blattZeigen(null); maszeAnpassen(); bedienungZeigen(); });
  // iOS nimmt Apps im Hintergrund manchmal die Grafik weg. Kommt sie nicht von selbst zurück, hilft nur ein Neustart; Ort und Ebenen sind gesichert
  const grafikFehlt = () => karte.verloren && setTimeout(() => { if (karte.verloren && !document.hidden) { sichern(); location.reload(); } }, 2500);
  $('#leinwand').addEventListener('webglcontextlost', grafikFehlt);
  document.addEventListener('visibilitychange', () => { if (document.hidden) sichern(); else { karte.neuVersuchen(); grafikFehlt(); } });
  addEventListener('online', () => karte.neuVersuchen());
  addEventListener('pagehide', sichern); document.addEventListener('gesturestart', (e) => e.preventDefault());

  bedienungZeigen(); fussZeigen(); stricheSetzen(); maszeAnpassen(); ebenenSetzen(); ruheAnzeigen(); maszeAnpassen();
  window.lidar = { karte, hoehen, zustand: z, gebiete, laender, quellen, springe, get profil() { return profil; }, get linie() { return linie; }, get orte() { return orte; }, get denkmal() { return denkmalInfo; } };
  if ('serviceWorker' in navigator && location.protocol !== 'file:') navigator.serviceWorker.register('dienst.js').catch(() => {});
}

start().catch((f) => {
  const m = $('#meldung'); m.hidden = false; $('.knoepfe', m).hidden = true;
  $('p', m).textContent = /WebGL/.test(f.message) ? 'Dieser Browser kann die Karte nicht zeichnen. Auf dem iPhone brauchst du iOS 15 oder neuer.' : 'Die App ließ sich nicht laden. Prüfe die Verbindung und öffne sie neu.';
  console.error(f);
});
