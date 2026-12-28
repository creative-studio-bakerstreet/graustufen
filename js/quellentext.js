// Text der Seite „Quellen + Hinweise“. Zahlen kommen aus den gerechneten Gebieten, nicht aus dem Kopf.
import { NENNUNG } from './quellen.js';
import { OEFFENTLICH } from './einstellung.js';

const zahl = (x, s = 0) => x.toLocaleString('de-DE', { minimumFractionDigits: s, maximumFractionDigits: s });
const link = (t, u) => `<a href="${u}" target="_blank" rel="noopener">${t}</a>`;
const quelle = (k, was) => { const n = NENNUNG[k]; return `<li><b>${was}</b><br>${n.kurz}<br>${link('Anbieter', n.seite)} · ${link(`Lizenz ${n.lizenz[0]}`, n.lizenz[1])}</li>`; };
const datum = (d) => d.split('-').reverse().join('.');

export function quellentext(gebiete) {
  const naht = gebiete.map((g) => g.naht?.an_der_grenze && { ...g.naht.an_der_grenze, titel: g.titel }).filter(Boolean)[0];
  const jahre = [...new Set(gebiete.flatMap((g) => g.bw_messjahre))].sort(), alt = gebiete.filter((g) => g.alteKarte), blaetter = alt.flatMap((g) => g.alteKarte.blaetter);
  return `
<h3>Was du siehst</h3>
<ul>
<li><b>Amt</b> ist die fertige Schummerung der Vermessungsämter, live geladen. Nur der Kontrast ist angehoben.</li>
<li><b>Himmelsblick</b> zeigt, wie viel Himmel man von jedem Punkt aus sieht (12 m Umkreis). Gräben und Hohlwege werden dunkel, Kuppen hell.</li>
<li><b>Hügel weg</b> zieht das große Gelände ab. Übrig bleiben kleine Formen: heller heißt höher als die Umgebung, dunkler heißt tiefer.</li>
<li><b>Licht</b> beleuchtet das Gelände aus der Richtung, die du einstellst. Flaches Licht zeigt schwache Wälle am besten.</li>
</ul>
<h3>Die drei Arten zu schauen</h3>
<ul>
<li><b>Tempo</b>: gröbere Bilder, am wenigsten Daten.</li>
<li><b>Kühl + scharf</b>: grob beim Schieben, einmal scharf beim Loslassen, dann Ruhe.</li>
<li><b>Tiefe</b>: auch beim Schieben voll scharf. Braucht am meisten Akku.</li>
</ul>
<h3>Wo das Gelände geschätzt ist</h3>
<p>Unter Häusern, auf Wasser und überall, wo kein Laserpunkt den Boden erreicht hat, füllen die Ämter das Gelände rechnerisch auf. Die Daten sagen nicht, wo genau. Glatte Flächen, schnurgerade Linien, Dreiecke und Sterne im Bild können solche Stellen sein, oft in Orten und auf Seen.</p>
<h3>Wie genau das ist</h3>
<p>Ein Messwert je Meter. Baden-Württemberg gibt die Höhen auf 15 cm genau an${jahre.length ? `, dort gemessen ${jahre.join(', ')}` : ''}. Abgerufen am ${datum(gebiete[0].abruf)}.</p>
${naht ? `<p>An der Landesgrenze stoßen zwei Messungen aneinander. Dort weichen die Höhen im Mittel um ${zahl(naht.mittlerer_betrag_m * 100)} cm voneinander ab, an einzelnen Stellen um mehr. Das ist nicht geglättet. Eine feine Linie genau auf der Grenze ist deshalb kein Wall.</p>` : ''}
<p>In der Ansicht „Amt“ sehen beide Länder verschieden aus, weil jedes Amt sein Gelände anders beleuchtet. Der Helligkeitssprung an der Landesgrenze ist keine Geländestufe.</p>
${alt.length ? `<p>Die alten Karten für Bayern sind eingescannte Blätter der Topographischen Karte 1:25 000 von ${Math.min(...blaetter.map((b) => b.jahr))} bis ${Math.max(...blaetter.map((b) => b.jahr))} (${[...new Set(blaetter.map((b) => `${b.name} ${b.jahr}`))].join(', ')}). Sie sind über ihre vier Kartenecken eingepasst. Rechne damit, dass Wege und Häuser darauf 10 bis 30 Meter neben ihrer heutigen Lage liegen.</p>` : ''}
<p>Schummerung, Luftbild und Flurkarten aus Baden-Württemberg liefert der Dienst bis zu einen Bildpunkt versetzt. Die App rückt sie zurecht; nachgemessen liegen alle Ansichten auf weniger als einen halben Bildpunkt übereinander.</p>
<p>Die Denkmal-Linien zeigen nur, was die Ämter kennen und eingetragen haben. In Baden-Württemberg ist die Liste ausdrücklich nicht verbindlich.</p>
<h3>Quellen</h3>
<ul>
${quelle('bvv', 'Höhen, Schummerung, Luftbild' + (alt.length ? ', alte Karten' : '') + ' in Bayern')}
${quelle('lgl', 'Höhen, Schummerung, Luftbild, Flurkarten 1818 bis 1840 in Baden-Württemberg')}
${OEFFENTLICH ? '<li><b>Bodendenkmale in Bayern</b><br>In dieser Fassung ausgeschaltet, weil die Nutzung noch geklärt wird.</li>' : quelle('blfd', 'Bodendenkmale in Bayern')}
${quelle('lad', 'Archäologische Denkmale in Baden-Württemberg')}
${quelle('bkg', 'Straßenkarte')}
<li><b>Ortsnamen der Suche</b><br>© ${link('BKG', 'https://www.bkg.bund.de')} (2026) ${link('dl-de/by-2-0', 'https://www.govdata.de/dl-de/by-2-0')}, ${link('Datenquellen', 'https://sgx.geodatenzentrum.de/web_public/gdz/datenquellen/datenquellen_gn250.pdf')}; Auswahl</li>
</ul>
<p>Himmelsblick, Hügel weg, Licht, Schnitt und die Umrisslinien sind aus diesen Daten berechnet, die Daten wurden dafür bearbeitet. Die Ämter haben das nicht geprüft.</p>
<h3>Deine Orte</h3>
<p>Gemerkte Orte liegen nur auf diesem Gerät. Starte die App auf dem iPhone immer über das Symbol auf dem Home-Bildschirm: Dort bleiben sie erhalten. In Safari selbst löscht das iPhone Gespeichertes, wenn du die Seite sieben Safari-Tage lang nicht nutzt. Safari und das Symbol haben getrennte Speicher. Sichere deine Orte ab und zu als Datei.</p>`;
}
