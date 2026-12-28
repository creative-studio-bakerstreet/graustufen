// Alle Kartenquellen an einem Ort: Adresse, Raster, Nutzungsbedingung, Nennung.
import { OEFFENTLICH } from './einstellung.js';

const JAHR = new Date().getFullYear();
const LAND = { west: 380000, sued: 5200000, ost: 900000, nord: 5650000 };
const DE = { west: 270000, sued: 5200000, ost: 930000, nord: 6110000 };
const BY = 'https://geoservices.bayern.de/od/wms/';
const BW = 'https://owsproxy.lgl-bw.de/owsproxy/ows/';

export const LIZENZ = {
  ccby: ['CC BY 4.0', 'https://creativecommons.org/licenses/by/4.0/deed.de'],
  ccbynd: ['CC BY-ND 4.0', 'https://creativecommons.org/licenses/by-nd/4.0/deed.de'],
  dlde: ['dl-de/by-2-0', 'https://www.govdata.de/dl-de/by-2-0'],
};

// Nennungen: kurz = steht in der App und auf gespeicherten Bildern
export const NENNUNG = {
  bvv: { kurz: 'Bayerische Vermessungsverwaltung – www.geodaten.bayern.de, CC BY 4.0', seite: 'https://www.geodaten.bayern.de', lizenz: LIZENZ.ccby },
  lgl: { kurz: 'Datenquelle: LGL, www.lgl-bw.de, dl-de/by-2-0', seite: 'https://www.lgl-bw.de', lizenz: LIZENZ.dlde },
  blfd: { kurz: '© BLfD, CC BY-ND 4.0', seite: 'https://www.blfd.bayern.de', lizenz: LIZENZ.ccbynd },
  lad: { kurz: 'dl-de/by-2-0: Landesamt für Denkmalpflege im Regierungspräsidium Stuttgart, www.denkmalpflege-bw.de', seite: 'https://www.denkmalpflege-bw.de', lizenz: LIZENZ.dlde },
  bkg: { kurz: `© GeoBasis-DE / BKG (${JAHR}) CC BY 4.0`, seite: 'https://www.bkg.bund.de', lizenz: LIZENZ.ccby },
};

const reihe = (a, n) => Array.from({ length: n }, (_, i) => a * 2 ** i);
export const FLURKARTE_BIS = 4;           // Meter je Punkt: weiter draußen zerfallen die feinen Linien der Flurkarten zu Punkten
export const AMT = { by: 'Bayern', bw: 'Baden-Württemberg', bund: 'BKG (Bund)', eigen: 'eigene Kacheln' };

// Die Bilddienste des LGL liefern ihr Bild ein Stück neben der bestellten Stelle. Gemessen am 27.12.2026 gegen die
// Höhen-Rohdaten (Schummerung) und gegen die feinste Auflösung (Luftbild, Flurkarten); pruefung/5-lage.mjs misst nach.
// Schummerung: um [Ost, Nord] Bildpunkte versetzt bestellen. Der krumme Rest schaltet dort zugleich das glatte Verkleinern ein.
const SCHUMMERUNG_BW = [1.02, -1.02];
// Luftbild, Flurkarten: Der Dienst nimmt beim Verkleinern immer den Punkt links oben statt der Mitte. Beim Zeichnen ausgleichen.
const LINKS_OBEN = (z) => .5 * (1 - 2 ** -z);
const gerueckt = ([w, s, o, n], r, v) => (v ? [w + v[0] * r, s + v[1] * r, o + v[0] * r, n + v[1] * r].map((x) => +x.toFixed(4)) : [w, s, o, n]);

/** Bilddienst (WMS) als Kachelquelle: 500 Punkte Kern, 6 Punkte Saum, gemeinsames UTM-Raster */
function wms(laender, land, { id, art, basis, ebene, fein, stufen, ton, kante, format, stil = '', deckt = true, papier = false, nur, bisM, dichter, ruecken, versatz, schwelle }) {
  const q = {
    id, art, land, amt: AMT[land], rechner: basis.split('/')[2], ursprung: [0, 6000000], kern: 500, saum: 6, res: reihe(fein, stufen), bereich: LAND, ton, kante, versatz, bisM, dichter, schwelle,
    fehlt(z, x, y) { const k = q.kasten(z, x, y); return laender.anteil(land, ...k) === 0 || (nur && nur.anteil('da', ...k) === 0); },
    kasten(z, x, y, saum = 0) { const r = q.res[z], g = 500 * r, a = saum * r; return [x * g - a, 6000000 - (y + 1) * g - a, (x + 1) * g + a, 6000000 - y * g + a]; },
    adresse(z, x, y) {
      const ganz = deckt && laender.anteil(land, ...q.kasten(z, x, y, 6)) === 2, f = format || (ganz ? 'jpeg' : 'png');   // JPEG ist viel kleiner, kann aber keine durchsichtigen Ränder
      return `${basis}?service=WMS&version=1.3.0&request=GetMap&layers=${ebene}&styles=${stil}&crs=EPSG:25832`
        + `&bbox=${gerueckt(q.kasten(z, x, y, 6), q.res[z], ruecken).join(',')}&width=512&height=512&format=image/${f}&transparent=${f === 'png' && !papier}`;
    },
    // Papier endet genau am Land. Bilder von Baden-Württemberg dürfen ein Stück überstehen: Bayern liegt genau geschnitten darüber,
    // und am Bodensee steht sonst ein Rest See als Treppe im Bild.
    nachher: (papier || land === 'bw') && art === 'bild' && ((bild, z, x, y) => {
      const k = q.kasten(z, x, y, 6);
      return laender.anteil(land, ...k) === 2 && (!nur || nur.anteil('da', ...k) === 2) ? bild : amLandAbschneiden(bild, land, k, papier ? 0 : 60, nur);
    }),
    auskunft(e, n, m) {
      const g = Math.max(0.2, m), k = [e - 50.5 * g, n - 50.5 * g, e + 50.5 * g, n + 50.5 * g];
      return `${basis}?service=WMS&version=1.3.0&request=GetFeatureInfo&layers=${ebene}&query_layers=${ebene}&styles=${stil}&crs=EPSG:25832`
        + `&bbox=${k.join(',')}&width=101&height=101&i=50&j=50&feature_count=8&format=image/png`;
    },
  };
  return q;
}

// Landesgrenze zum Ausschneiden. Wird erst geholt, wenn eine Kachel sie wirklich braucht.
let ringe = null;
const grenzeHolen = () => ringe ||= fetch('daten/grenzen.json').then((a) => { if (!a.ok) throw new Error('HTTP ' + a.status); return a.json(); }).then((d) => {
  const auf = (r) => { const p = new Float64Array(r.length); p[0] = r[0]; p[1] = r[1]; for (let i = 2; i < r.length; i += 2) { p[i] = p[i - 2] + r[i]; p[i + 1] = p[i - 1] + r[i + 1]; } return p; };
  return { bw: d.bw.map(auf), by: d.by.map(auf) };
}).catch((f) => { ringe = null; throw f; });

/** Alles außerhalb des Landes durchsichtig machen, ueber = so viele Meter darf es überstehen; nur = Raster belegter Zellen */
async function amLandAbschneiden(bild, land, [w, s, o, n], ueber, nur) {
  const r = (await grenzeHolen())[land], c = document.createElement('canvas'); c.width = bild.width; c.height = bild.height;
  const x = c.getContext('2d'), f = bild.width / (o - w);
  x.beginPath();
  for (const p of r) { x.moveTo((p[0] - w) * f, (n - p[1]) * f); for (let i = 2; i < p.length; i += 2) x.lineTo((p[i] - w) * f, (n - p[i + 1]) * f); x.closePath(); }
  x.fill('evenodd'); if (ueber) { x.lineWidth = 2 * ueber * f; x.lineJoin = 'round'; x.stroke(); }
  if (nur) for (let e = Math.floor(w / 500) * 500; e < o; e += 500) for (let m = Math.floor(s / 500) * 500; m < n; m += 500) if (!nur.hat(e + 250, m + 250)) x.clearRect((e - w) * f, (n - m - 500) * f, 500 * f, 500 * f);
  x.globalCompositeOperation = 'source-in'; x.drawImage(bild, 0, 0);
  try { return await createImageBitmap(c, { premultiplyAlpha: 'premultiply', colorSpaceConversion: 'none' }); } catch { return c; }
}

/** Fertig gerechnete Kacheln eines Gebiets */
function eigen(g, art, ordner, endung) {
  const leer = new Set(g.leer);
  return {
    id: `${ordner}:${g.id}`, art: art === 'grau' && g.luecken ? 'bild' : art, eigen: true, amt: AMT.eigen, rechner: 'eigen', ursprung: [g.west, g.nord], kern: g.kern, saum: g.saum, res: reihe(g.res0 || 1, g.stufen),
    bereich: { west: g.west, sued: g.sued, ost: g.ost, nord: g.nord },
    fehlt: (z, x, y) => leer.has(`${z}/${x}_${y}`),
    adresse: (z, x, y) => `daten/gebiete/${g.id}/${ordner}/${z}/${x}_${y}.${endung}?v=${g.version}`,
  };
}

const WMTS0 = 17471320.750897426 * 0.00028;
const wmts = (stufen) => Array.from({ length: stufen }, (_, i) => WMTS0 / 2 ** (stufen - 1 - i));

export function quellenBauen(laender, gebiete, flurkarten) {
  const q = {};
  // Amt: Schummerung. Baden-Württemberg zuerst, Bayern darüber: Bayern ist genau an der Grenze ausgeschnitten.
  q.amt = [
    wms(laender, 'bw', { id: 'amt-bw', art: 'bild', basis: BW + 'WMS_LGL-BW_ATKIS_DGM_025_Schummerung', ebene: 'Schummerung_DGM_025_BW', fein: 0.25, stufen: 13, ton: [1.9, 0.503], ruecken: SCHUMMERUNG_BW }),
    wms(laender, 'by', { id: 'amt-by', art: 'bild', basis: BY + 'dgm/v1/relief', ebene: 'by_relief_schraeglicht', fein: 0.5, stufen: 12, ton: [2.3, 0.745] }),
  ];
  q.luftbild = [
    wms(laender, 'bw', { id: 'luft-bw', art: 'bild', basis: BW + 'WMS_LGL-BW_ATKIS_DOP_20_C', ebene: 'IMAGES_DOP_20_RGB', fein: 0.2, stufen: 13, versatz: LINKS_OBEN }),
    wms(laender, 'by', { id: 'luft-by', art: 'bild', basis: BY + 'dop/v1/dop20', ebene: 'by_dop20c', fein: 0.2, stufen: 13 }),
  ];
  q.karte = [{
    id: 'karte', art: 'bild', amt: AMT.bund, rechner: 'sgx.geodatenzentrum.de', ursprung: [-46133.17, 6301219.54], kern: 256, saum: 0, res: wmts(14), bereich: DE,
    fest: true, zugleich: 4,
    adresse: (z, x, y) => `https://sgx.geodatenzentrum.de/wmts_basemapde/tile/1.0.0/de_basemapde_web_raster_farbe/default/DE_EPSG_25832_ADV/${String(13 - z).padStart(2, '0')}/${y}/${x}.png`,
  }];
  // Außerhalb der Gebiete liegt dieselbe Straßenkarte stark abgedunkelt im Hintergrund, zur Orientierung.
  // Kacheln, die ganz in einem Gebiet liegen, werden dafür gar nicht erst geladen.
  q.grund = [{ ...q.karte[0], still: true, fehlt(z, x, y) {          // still: Fällt sie aus, stört das niemanden
    const g = this.kern * this.res[z], w = this.ursprung[0] + x * g, n = this.ursprung[1] - y * g;
    return gebiete.some((b) => w >= b.west && w + g <= b.ost && n <= b.nord && n - g >= b.sued);
  } }];
  q.alt = [
    wms(laender, 'bw', { id: 'alt-bw', art: 'bild', basis: BW + 'WMS_LGL-BW_HIST_FKWue_25_K', ebene: 'RDS.LY_HISTFK25_SWKOMBI', fein: 0.25, stufen: 9, format: 'png', papier: true, nur: flurkarten, bisM: FLURKARTE_BIS, dichter: 1.25, versatz: LINKS_OBEN }),
    ...gebiete.filter((g) => g.alteKarte).map((g) => eigen({ ...g, ...g.alteKarte }, 'bild', 'alt', 'webp')),
  ];
  q.denkmal = [
    wms(laender, 'bw', { id: 'denkmal-bw', art: 'rand', basis: BW + 'WMS_LAD_Archaeologische_Kulturdenkmale_BW', ebene: 'v_archaeologie_kulturdenkmale', fein: 0.1, stufen: 10, kante: [-2.2, 0, 0, 2.2], schwelle: [.05, .26], format: 'png' }),
  ];
  if (!OEFFENTLICH) q.denkmal.push(
    wms(laender, 'by', { id: 'denkmal-by', art: 'rand', basis: BY + 'gdi/v1/denkmal', ebene: 'bodendenkmalO', fein: 0.1, stufen: 10, kante: [0, 0, 1.6, 0], format: 'png' }));
  q.himmel = gebiete.map((g) => eigen(g, 'grau', 'himmel', 'webp'));
  q.huegel = gebiete.map((g) => eigen(g, 'grau', 'huegel', 'webp'));
  q.licht = gebiete.map((g) => eigen(g, 'hoehe', 'hoehe', 'hk'));
  return q;
}
