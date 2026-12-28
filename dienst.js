// Hintergrunddienst des Browsers. Zwei Aufgaben:
//  1. Schon geladene eigene Kacheln vom Gerät statt aus dem Netz holen (spart Daten und Wärme).
//  2. Die App auch ohne Netz öffnen. Mit Netz gilt immer die neueste Fassung.
// Karten der Ämter rührt er nicht an, die kommen immer live.
'use strict';
const HUELLE = 'huelle-1', KACHELN = 'kacheln-1', PLATZ = 3000;       // 3000 Kacheln sind grob 300 MB
const KERN = ['./', 'index.html', 'stil.css', 'manifest.webmanifest', 'js/start.js', 'js/karte.js', 'js/arbeiter.js', 'js/hoehen.js', 'js/laender.js', 'js/gesten.js',
  'js/quellen.js', 'js/quellentext.js', 'js/einstellung.js', 'js/speicher.js', 'js/suche.js', 'js/schnittbild.js', 'js/utm.js', 'daten/laender.json', 'daten/flurkarten.json', 'daten/gebiete.json', 'zeichen/zeichen-180.png'];
let neu = 0;

self.addEventListener('install', (e) => { self.skipWaiting(); e.waitUntil(caches.open(HUELLE).then((c) => c.addAll(KERN.map((u) => new Request(u, { cache: 'no-cache' }))))); });
self.addEventListener('activate', (e) => e.waitUntil(caches.keys().then((n) => Promise.all(n.filter((x) => ![HUELLE, KACHELN].includes(x)).map((x) => caches.delete(x)))).then(() => self.clients.claim())));

async function kachel(anfrage) {
  const c = await caches.open(KACHELN), da = await c.match(anfrage);
  if (da) return da;
  const a = await fetch(anfrage);
  if (a.ok) {
    const kopie = a.clone();
    c.delete(anfrage, { ignoreSearch: true }).then(() => c.put(anfrage, kopie)).then(async () => {     // eine ältere Fassung derselben Kachel fliegt raus
      if (++neu < 150) return;
      neu = 0;
      const k = await c.keys();                       // älteste zuerst
      for (const x of k.slice(0, Math.max(0, k.length - PLATZ))) await c.delete(x);
    }).catch(() => {});                               // Speicher voll: Dann eben ohne Vorrat
  }
  return a;
}

async function frisch(anfrage) {
  const c = await caches.open(HUELLE);
  try {
    const a = await fetch(anfrage, { cache: 'no-cache' });
    if (a.ok) c.put(anfrage, a.clone()).catch(() => {});
    return a;
  } catch (f) {
    const da = await c.match(anfrage, { ignoreSearch: true }); if (da) return da;
    throw f;
  }
}

self.addEventListener('fetch', (e) => {
  const u = new URL(e.request.url);
  if (e.request.method !== 'GET' || u.origin !== location.origin) return;
  e.respondWith(u.pathname.includes('/daten/gebiete/') ? kachel(e.request) : frisch(e.request));
});
