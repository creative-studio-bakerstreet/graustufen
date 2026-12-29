// Die Kartendarstellung: zeichnet Kacheln mehrerer Quellen übereinander (WebGL 2).
//
// Grundregel: Gezeichnet, gerechnet und geladen wird nur, wenn sich etwas geändert hat.
// Es gibt keine Dauerschleife. Liegt die Karte still und ist alles geladen, passiert nichts mehr.

const PX_FREI = 1.25;                 // so weit darf eine Kachel vergrößert werden, bevor die feinere kommt
const SAMMELN = 280;                  // ms: neue Kacheln werden gesammelt gezeichnet statt einzeln
const AUFGEBEN = 3;                   // Fehlversuche je Kachel, danach erst wieder nach einer Bewegung

// ------------------------------------------------------------------ Zeichenprogramme
const KOPF = '#version 300 es\nprecision highp float;\nprecision highp sampler2D;\n';

const ECKEN = KOPF + `
in vec2 p; uniform vec4 u_ziel, u_aus; out vec2 uv;
void main() { gl_Position = vec4(mix(u_ziel.xy, u_ziel.zw, p), 0., 1.); uv = mix(u_aus.xy, u_aus.zw, p); }`;

// Vergrößert: bikubisch (glatt und scharf). Verkleinert: Mittel aus vier Proben.
const PROBE = `
in vec2 uv; out vec4 aus;
uniform sampler2D u_tex; uniform vec2 u_px; uniform float u_fein;
vec4 bikubisch(vec2 q) {
  vec2 s = q * u_px, t1 = floor(s - .5) + .5, f = s - t1;
  vec2 w0 = f * (-.5 + f * (1. - .5 * f)), w1 = 1. + f * f * (-2.5 + 1.5 * f);
  vec2 w2 = f * (.5 + f * (2. - 1.5 * f)), w3 = f * f * (-.5 + .5 * f), g = 1. - f;
  // stark vergrößert zunehmend die weiche Spline: sonst sähe man das Raster statt des Geländes
  float w = clamp((.4 - u_fein) * 3.2, 0., .8);
  w0 = mix(w0, g * g * g / 6., w); w1 = mix(w1, (4. - 6. * f * f + 3. * f * f * f) / 6., w);
  w2 = mix(w2, (4. - 6. * g * g + 3. * g * g * g) / 6., w); w3 = mix(w3, f * f * f / 6., w);
  vec2 w12 = w1 + w2;
  vec2 t0 = (t1 - 1.) / u_px, t3 = (t1 + 2.) / u_px, t12 = (t1 + w2 / w12) / u_px;
  return (texture(u_tex, vec2(t0.x, t0.y)) * w0.x + texture(u_tex, vec2(t12.x, t0.y)) * w12.x + texture(u_tex, vec2(t3.x, t0.y)) * w3.x) * w0.y
    + (texture(u_tex, vec2(t0.x, t12.y)) * w0.x + texture(u_tex, vec2(t12.x, t12.y)) * w12.x + texture(u_tex, vec2(t3.x, t12.y)) * w3.x) * w12.y
    + (texture(u_tex, vec2(t0.x, t3.y)) * w0.x + texture(u_tex, vec2(t12.x, t3.y)) * w12.x + texture(u_tex, vec2(t3.x, t3.y)) * w3.x) * w3.y;
}
vec4 probe() {
  if (u_fein < 0.) return texture(u_tex, uv);
  if (u_fein < .95) return bikubisch(uv);
  if (u_fein < 1.15) return texture(u_tex, uv);
  vec2 a = dFdx(uv), b = dFdy(uv);
  return .25 * (texture(u_tex, uv + .125 * a + .375 * b) + texture(u_tex, uv - .125 * a - .375 * b)
    + texture(u_tex, uv + .375 * a - .125 * b) + texture(u_tex, uv - .375 * a + .125 * b));
}
uniform float u_deck; uniform int u_malen;
void raus(vec4 c) {                    // c mit eingerechneter Deckung
  aus = u_malen == 1 ? vec4(mix(vec3(1.), c.rgb + (1. - c.a), u_deck), 1.) : c * u_deck;
}`;

const BILD = KOPF + PROBE + `
uniform vec2 u_ton;                    // Verstärkung und Bezugsgrau: feste Kontrastkurve je Quelle
void main() {
  vec4 c = clamp(probe(), 0., 1.); c.rgb = min(c.rgb, c.a);
  if (u_ton.x > 0. && c.a > 0.) {
    float d = (dot(c.rgb, vec3(1. / 3.)) / c.a - u_ton.y) * u_ton.x;      // neutralgrau, Farbstich weg
    c.rgb = vec3(d > 0. ? .66 + .34 * (1. - exp(-d / .34)) : .66 * exp(d / .66)) * c.a;      // läuft weich aus, nichts wird weiß oder schwarz abgeschnitten
  }
  raus(c);
}`;

const GRAU = KOPF + PROBE + `
void main() { float g = clamp(probe().r, 0., 1.); raus(vec4(g, g, g, 1.)); }`;

// Licht: Gefälle aus der Kachel, Beleuchtung hier. Ebener Boden ist immer gleich hell,
// egal wie tief das Licht steht; sonst wäre das Bild bei flachem Licht nur schwarz.
const LICHT = KOPF + PROBE + `
uniform vec3 u_licht;
void main() {
  vec2 g = probe().xy;
  if (abs(g.x) > 50.) { aus = vec4(0.); return; }
  float h = clamp((-g.x * u_licht.x + g.y * u_licht.y + u_licht.z) * inversesqrt(1. + dot(g, g)), 0., 1.);
  float x = h / u_licht.z;
  float s = x <= 1. ? .62 * pow(x, .85) : .62 + .38 * (1. - exp(-(x - 1.) * 1.35));
  raus(vec4(s, s, s, 1.));
}`;

// Denkmale: Der Dienst liefert gefüllte Flächen mit dünnem Rand. Gezeichnet wird nur der Rand.
const RAND = KOPF + `
in vec2 uv; out vec4 aus;
uniform sampler2D u_tex; uniform vec2 u_px; uniform vec4 u_kante; uniform float u_radius; uniform vec3 u_farbe; uniform float u_deck; uniform vec2 u_schwelle;
float k(vec2 d) { return clamp(dot(texture(u_tex, uv + d / u_px), u_kante), 0., 1.); }
void main() {
  float a = k(vec2(0.));
  if (u_radius > .3) for (int i = 0; i < 12; i++) {
    float w = float(i) * .5235988; vec2 d = vec2(cos(w), sin(w));
    a = max(a, k(d * u_radius)); a = max(a, k(d * u_radius * .5));
  }
  a = smoothstep(u_schwelle.x, u_schwelle.y, a) * u_deck;
  aus = vec4(u_farbe * a, a);
}`;

const STRICH_ECKEN = KOPF + `
in vec4 a_punkte, a_versatz;           // Anfang und Ende in Metern, dazu Versatz in CSS-Pixeln
uniform vec2 u_null, u_mitte, u_feld; uniform float u_mpp, u_dpr, u_halb;
out vec2 v_p; flat out vec2 v_a, v_b;
vec2 lage(vec2 q, vec2 v) { return u_mitte + vec2(q.x + u_null.x, -(q.y + u_null.y)) / u_mpp + v * u_dpr; }
void main() {
  vec2 A = lage(a_punkte.xy, a_versatz.xy), B = lage(a_punkte.zw, a_versatz.zw), d = B - A;
  float L = length(d); d = L > 0. ? d / L : vec2(1., 0.);
  float w = u_halb + 1.; vec2 e = vec2(float(gl_VertexID & 1), float(gl_VertexID >> 1) * 2. - 1.);
  vec2 P = (e.x < .5 ? A - d * w : B + d * w) + vec2(-d.y, d.x) * e.y * w;
  v_p = P; v_a = A; v_b = B;
  gl_Position = vec4(P.x / u_feld.x * 2. - 1., 1. - P.y / u_feld.y * 2., 0., 1.);
}`;
const STRICH = KOPF + `
in vec2 v_p; flat in vec2 v_a, v_b; out vec4 aus; uniform float u_halb; uniform vec4 u_farbe;
void main() {
  vec2 d = v_b - v_a; float t = clamp(dot(v_p - v_a, d) / max(dot(d, d), 1e-6), 0., 1.);
  float a = clamp(u_halb + .5 - distance(v_p, v_a + d * t), 0., 1.) * u_farbe.a;
  aus = vec4(u_farbe.rgb * a, a);
}`;

// ---------------------------------------------------------------------------- Karte
export class Karte {
  /**
   * @param leinwand  canvas
   * @param hoerer    { bewegt(), ruhe(), laden(offen, fehler) }
   */
  constructor(leinwand, hoerer = {}) {
    this.leinwand = leinwand;
    this.hoerer = hoerer;
    this.sicht = { e: 590540, n: 5344460, m: 1 };   // Mitte in Metern, Meter je CSS-Pixel
    this.mitte = { x: 0, y: 0 };                    // Lage der Mitte auf dem Schirm, CSS-Pixel
    this.feld = { b: 0, h: 0 };
    this.modus = 'kuehl';
    this.ebenen = [];                               // von unten nach oben
    this.striche = [];
    this.licht = { richtung: 315, hoehe: 35 };
    this.bewegt = false;
    this.kacheln = new Map();
    this.wunsch = new Map();
    this.laufend = new Map();                       // Rechner → Zahl offener Anfragen
    this.uhrzeit = 0;
    this.imBild = new Set();                       // Quellen, von denen im zuletzt gezeichneten Bild wirklich etwas zu sehen ist
    this.zaehler = { bilder: 0, anfragen: 0, fehler: 0, verworfen: 0 };
    this.nummer = 0;
    this.auftraege = new Map();
    this._gl();
    leinwand.addEventListener('webglcontextlost', (e) => { e.preventDefault(); this.verloren = true; });
    leinwand.addEventListener('webglcontextrestored', () => {
      this.verloren = false; this.kacheln.clear(); this.striche.forEach((s) => { s.puffer = null; }); this._gl(); this.anstossen();
    });
  }

  // ------------------------------------------------------------ Einrichtung
  _gl() {
    const gl = this.leinwand.getContext('webgl2', {
      alpha: false, antialias: false, depth: false, stencil: false, preserveDrawingBuffer: false, powerPreference: 'low-power',
    });
    if (!gl) throw new Error('WebGL 2 fehlt');
    this.gl = gl;
    const bau = (v, f) => {
      const p = gl.createProgram();
      for (const [art, text] of [[gl.VERTEX_SHADER, v], [gl.FRAGMENT_SHADER, f]]) {
        const s = gl.createShader(art); gl.shaderSource(s, text); gl.compileShader(s);
        if (!gl.getShaderParameter(s, gl.COMPILE_STATUS) && !gl.isContextLost()) throw new Error(gl.getShaderInfoLog(s));
        gl.attachShader(p, s);
      }
      gl.bindAttribLocation(p, 0, 'p'); gl.linkProgram(p);
      if (!gl.getProgramParameter(p, gl.LINK_STATUS) && !gl.isContextLost()) throw new Error(gl.getProgramInfoLog(p));
      const u = {};
      for (let i = 0, n = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS) || 0; i < n; i++) {
        const name = gl.getActiveUniform(p, i).name; u[name] = gl.getUniformLocation(p, name);
      }
      return { p, u };
    };
    this.prog = { bild: bau(ECKEN, BILD), grau: bau(ECKEN, GRAU), licht: bau(ECKEN, LICHT), rand: bau(ECKEN, RAND), strich: bau(STRICH_ECKEN, STRICH) };
    this.prog.strich.a = gl.getAttribLocation(this.prog.strich.p, 'a_punkte');
    this.prog.strich.b = gl.getAttribLocation(this.prog.strich.p, 'a_versatz');
    this.viereck = gl.createVertexArray(); gl.bindVertexArray(this.viereck);
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([0, 0, 1, 0, 0, 1, 1, 1]), gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    gl.bindVertexArray(null);
    gl.disable(gl.DEPTH_TEST); gl.disable(gl.CULL_FACE); gl.disable(gl.DITHER);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
    gl.pixelStorei(gl.UNPACK_COLORSPACE_CONVERSION_WEBGL, gl.NONE);
    this.maxTex = gl.getParameter(gl.MAX_TEXTURE_SIZE);
  }

  _arbeiter() {
    if (!this.arbeiter) {
      this.arbeiter = new Worker(new URL('./arbeiter.js', import.meta.url));
      this.arbeiter.onmessage = ({ data }) => {
        const a = this.auftraege.get(data.nr); this.auftraege.delete(data.nr);
        if (a) data.fehler ? a.nein(new Error(data.fehler)) : a.ja(data);
      };
    }
    return this.arbeiter;
  }

  rechnen(puffer, was, zelle) {
    return new Promise((ja, nein) => {
      const nr = ++this.nummer; this.auftraege.set(nr, { ja, nein });
      this._arbeiter().postMessage({ nr, puffer, was, zelle }, [puffer]);
    });
  }

  // ------------------------------------------------------------ Sicht
  get dpr() { return Math.min(window.devicePixelRatio || 1, 3); }

  /** Bildpunkte der Leinwand je CSS-Pixel, in Bewegung und in Ruhe */
  _schaerfe() {
    const d = this.dpr;
    if (this.regelt) return Math.min(d, this.modus === 'tempo' ? 1.5 : this.modus === 'tiefe' ? 3 : 2);
    if (this.modus === 'tempo') return Math.min(d, this.bewegt ? 1 : 1.5);
    if (this.modus === 'tiefe') return d;
    return this.bewegt ? Math.min(d, 1.25) : d;
  }

  /** Gewünschte Kachelpunkte je CSS-Pixel */
  _dichte(q) {
    const d = this.dpr, eigen = q.eigen;
    if (q.fest) return this.bewegt && this.modus !== 'tiefe' ? 0.45 : 0.9;     // Karte mit Schrift: lesbare Größe geht vor
    if (this.modus === 'tempo') return this.bewegt ? 0.5 : eigen ? 1.2 : 0.9;
    if (this.modus === 'tiefe') return d;
    return this.bewegt ? 0.6 : eigen ? d : Math.min(d, 2) * (q.dichter || 1);
  }

  groesse(b, h, mitte) {
    this.feld = { b, h }; this.mitte = mitte || { x: b / 2, y: h / 2 };
    this.anstossen();
  }

  setzeSicht(e, n, m = this.sicht.m) {
    this.sicht = { e, n, m: Math.min(Math.max(m, 0.04), 1500) };
    this.anstossen();
  }

  zuBoden(x, y) { const s = this.sicht; return [s.e + (x - this.mitte.x) * s.m, s.n - (y - this.mitte.y) * s.m]; }
  zuSchirm(e, n) { const s = this.sicht; return [this.mitte.x + (e - s.e) / s.m, this.mitte.y - (n - s.n) / s.m]; }

  schiebe(dx, dy) { const s = this.sicht; this.setzeSicht(s.e - dx * s.m, s.n + dy * s.m); }

  /** Zoomen; der Bodenpunkt unter (x, y) bleibt an seinem Platz */
  zoome(faktor, x = this.mitte.x, y = this.mitte.y) {
    const [e, n] = this.zuBoden(x, y), m = Math.min(Math.max(this.sicht.m / faktor, 0.04), 1500);
    this.setzeSicht(e - (x - this.mitte.x) * m, n + (y - this.mitte.y) * m, m);
  }

  bewegungAn() { if (!this.bewegt) { this.bewegt = true; this.anstossen(); } }
  bewegungAus() {
    if (!this.bewegt) return;
    this.bewegt = false;
    for (const k of this.kacheln.values()) k.versuche = 0;
    this.anstossen();
  }

  // ------------------------------------------------------------ Zeichnen
  anstossen() {
    if (!this.rahmen && !this.verloren) this.rahmen = requestAnimationFrame(() => { this.rahmen = 0; this.zeichne(); });
  }

  _spaeter() {                          // neue Kacheln gesammelt zeigen
    if (this.rahmen || this.wecker) return;
    const offen = this._offen(), seit = performance.now() - this.uhrzeit;
    if (!offen || seit >= SAMMELN || this.bewegt) this.anstossen();
    else this.wecker = setTimeout(() => { this.wecker = 0; this.anstossen(); }, SAMMELN - seit);
  }

  zeichne(schaerfe = this._schaerfe()) {
    const gl = this.gl, { b, h } = this.feld;
    if (!b || !h || gl.isContextLost()) return;
    this.imBild.clear();
    if (this.wecker) { clearTimeout(this.wecker); this.wecker = 0; }
    const B = Math.max(1, Math.round(b * schaerfe)), H = Math.max(1, Math.round(h * schaerfe));
    if (this.leinwand.width !== B || this.leinwand.height !== H) { this.leinwand.width = B; this.leinwand.height = H; }
    this.s = B / b;
    this.uhrzeit = performance.now(); this.zaehler.bilder++; this.takt = (this.takt || 0) + 1;
    gl.viewport(0, 0, B, H);
    gl.clearColor(0.055, 0.086, 0.106, 1); gl.clear(gl.COLOR_BUFFER_BIT);
    gl.enable(gl.BLEND);
    gl.bindVertexArray(this.viereck);
    this.luecken = 0;
    const verdeckt = this._verdeckt();
    this.ebenen.forEach((e, i) => {
      if (!e.an || e.deckkraft <= 0 || i < verdeckt) return;
      for (const q of e.quellen) {
        if (this.sicht.m > (q.bisM || Infinity)) continue;                 // so weit draußen nicht mehr lesbar
        if (e.mischung === 'malen') {
          // erste Hälfte des Reglers: Karte wie Farbe aufs Gelände; zweite Hälfte: Gelände blendet aus
          const a1 = Math.min(1, 2 * e.deckkraft), a2 = Math.max(0, 2 * e.deckkraft - 1);
          gl.blendFunc(gl.DST_COLOR, gl.ZERO); this._quelle(q, a1, 1);
          if (a2 > 0) { gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA); this._quelle(q, a2, 0); }
        } else { gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA); this._quelle(q, e.deckkraft, 0); }
      }
    });
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    for (const s of this.striche) this._strich(s);
    gl.bindVertexArray(null);
    this._planen(verdeckt);
    this._aufraeumen();
    if (this.bewegt) this.hoerer.bewegt?.();
    else if (!this._offen()) this.hoerer.ruhe?.();
  }

  /** Alles unter einer voll deckenden Ebene muss weder gezeichnet noch geladen werden */
  _verdeckt() {
    for (let i = this.ebenen.length - 1; i > 0; i--) {
      const e = this.ebenen[i];
      if (e.an && e.deckkraft >= 1 && e.deckt && this._vollstaendig(e)) return i;
    }
    return 0;
  }

  _vollstaendig(e) {
    return e.quellen.every((q) => this._zellen(q, this._stufe(q)).every(([x, y]) => {
      const k = this.kacheln.get(this._schluessel(q, this._stufe(q), x, y)); return k && k.zustand === 'da' && !k.durchsichtig;
    }));
  }

  _schluessel(q, z, x, y) { return `${q.id}/${z}/${x}/${y}`; }

  _stufe(q, dichte = this._dichte(q)) {
    const soll = this.sicht.m / dichte * PX_FREI;
    let z = 0;
    while (z < q.res.length - 1 && q.res[z + 1] <= soll) z++;
    return z;
  }

  /** Sichtbare Kacheln einer Stufe, von der Mitte nach außen */
  _zellen(q, z, saum = 0) {
    const g = q.kern * q.res[z], [w, n] = this.zuBoden(-saum, -saum), [o, s] = this.zuBoden(this.feld.b + saum, this.feld.h + saum);
    const b = q.bereich, W = Math.max(w, b.west), O = Math.min(o, b.ost), N = Math.min(n, b.nord), S = Math.max(s, b.sued);
    if (W >= O || S >= N) return [];
    const x0 = Math.floor((W - q.ursprung[0]) / g + 1e-9), x1 = Math.ceil((O - q.ursprung[0]) / g - 1e-9) - 1;
    const y0 = Math.floor((q.ursprung[1] - N) / g + 1e-9), y1 = Math.ceil((q.ursprung[1] - S) / g - 1e-9) - 1;
    const aus = [], mx = (this.sicht.e - q.ursprung[0]) / g - .5, my = (q.ursprung[1] - this.sicht.n) / g - .5;
    if ((x1 - x0 + 1) * (y1 - y0 + 1) > 400) return [];
    for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) if (!q.fehlt || !q.fehlt(z, x, y)) aus.push([x, y, Math.hypot(x - mx, y - my)]);
    return aus.sort((a, c) => a[2] - c[2]);
  }

  _quelle(q, deck, malen) {
    const gl = this.gl, z = this._stufe(q), zellen = this._zellen(q, z);
    if (!zellen.length) return;
    const pr = this.prog[q.art === 'hoehe' ? 'licht' : q.art === 'rand' ? 'rand' : q.art], u = pr.u;
    gl.useProgram(pr.p);
    gl.uniform1f(u.u_deck, deck); if (u.u_malen) gl.uniform1i(u.u_malen, malen);
    if (q.art === 'hoehe') {
      const r = this.licht.richtung * Math.PI / 180, h = this.licht.hoehe * Math.PI / 180;
      gl.uniform3f(u.u_licht, Math.sin(r) * Math.cos(h), Math.cos(r) * Math.cos(h), Math.sin(h));
    } else if (q.art === 'bild') gl.uniform2f(u.u_ton, ...(q.ton || [0, 0]));
    else if (q.art === 'rand') { gl.uniform4f(u.u_kante, ...q.kante); gl.uniform3f(u.u_farbe, 1, 0.66, 0.11); gl.uniform2f(u.u_schwelle, ...(q.schwelle || [.12, .62])); }
    const gemalt = new Set();
    for (const [x, y] of zellen) {
      // die Kachel selbst, sonst die nächste gröbere, die schon da ist
      let k = this.kacheln.get(this._schluessel(q, z, x, y)), kz = z, kx = x, ky = y;
      if (!k || k.zustand !== 'da') {
        this.luecken++;
        const fein = z > 0 && this._feinere(q, z, x, y, deck, malen, u);
        if (fein) { this.imBild.add(q); continue; }
        for (kz = z + 1; kz < q.res.length; kz++) {
          const f = Math.round(q.res[kz] / q.res[z]); kx = Math.floor(x / f); ky = Math.floor(y / f);
          k = this.kacheln.get(this._schluessel(q, kz, kx, ky));
          if (k && k.zustand === 'da') break;
          k = null;
        }
        if (!k) continue;
      }
      this._male(q, k, kz, kx, ky, z, x, y, u, gemalt); this.imBild.add(q);
    }
  }

  /** Beim Herauszoomen: Sind alle vier feineren Kacheln da, zeigen wir solange diese */
  _feinere(q, z, x, y, deck, malen, u) {
    const f = Math.round(q.res[z] / q.res[z - 1]), teile = [];
    for (let j = 0; j < f; j++) for (let i = 0; i < f; i++) {
      const k = this.kacheln.get(this._schluessel(q, z - 1, x * f + i, y * f + j));
      if (!k || k.zustand !== 'da') return false;
      teile.push([k, x * f + i, y * f + j]);
    }
    for (const [k, i, j] of teile) this._male(q, k, z - 1, i, j, z - 1, i, j, u);
    return true;
  }

  /** Ausschnitt (z, x, y) aus der Kachel k (kz, kx, ky) zeichnen */
  _male(q, k, kz, kx, ky, z, x, y, u) {
    k.takt = this.takt;
    if (k.leer) return;
    const gl = this.gl, g = q.kern * q.res[z], G = q.kern * q.res[kz], S = this.s, { b, h } = this.feld;
    // Nur im Bereich der Quelle zeichnen: Übersichtskacheln reichen über das Gebiet hinaus, dort steht nichts Echtes
    const e0 = q.ursprung[0] + x * g, n0 = q.ursprung[1] - y * g, r = q.bereich;
    const west = Math.max(e0, r.west), ost = Math.min(e0 + g, r.ost), nord = Math.min(n0, r.nord), sued = Math.max(n0 - g, r.sued);
    if (west >= ost || sued >= nord) return;
    const X = (e) => (this.mitte.x + (e - this.sicht.e) / this.sicht.m) / b * 2 - 1;
    const Y = (n) => 1 - (this.mitte.y - (n - this.sicht.n) / this.sicht.m) / h * 2;
    const E = q.ursprung[0] + kx * G, N = q.ursprung[1] - ky * G, px = q.kern + 2 * q.saum;
    const rand = q.saum + (q.versatz ? q.versatz(kz) : 0);     // versatz: Der Dienst liefert den Inhalt so weit rechts unten
    const U = (e) => ((e - E) / q.res[kz] + rand) / px, V = (n) => ((N - n) / q.res[kz] + rand) / px;
    gl.uniform4f(u.u_ziel, X(west), Y(nord), X(ost), Y(sued));
    gl.uniform4f(u.u_aus, U(west), V(nord), U(ost), V(sued));
    gl.uniform2f(u.u_px, px, px);
    const fein = this.sicht.m / S / q.res[kz];                 // Kachelpunkte je Gerätepunkt
    if (u.u_fein) gl.uniform1f(u.u_fein, this.bewegt && this.modus !== 'tiefe' ? -1 : fein);
    if (u.u_radius) gl.uniform1f(u.u_radius, Math.max(0, this.sicht.m / q.res[kz] * 0.95 - 0.5));
    gl.bindTexture(gl.TEXTURE_2D, k.tex);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
  }

  // ------------------------------------------------------------ Linien
  /** strich = { punkte: [[e, n], …], versatz?: [[x, y], …], farbe: [r, g, b, a], breite, saum? } */
  _strich(s) {
    if (s.punkte.length < 2) return;
    const gl = this.gl, { p, u, a, b } = this.prog.strich;
    if (!s.puffer) {
      const n = s.punkte.length - 1, d = new Float32Array(8 * n), v = s.versatz;
      s.null = s.punkte[0];
      for (let i = 0; i < n; i++) {
        d.set([s.punkte[i][0] - s.null[0], s.punkte[i][1] - s.null[1], s.punkte[i + 1][0] - s.null[0], s.punkte[i + 1][1] - s.null[1]], 8 * i);
        if (v) d.set([...v[i], ...v[i + 1]], 8 * i + 4);
      }
      s.zahl = n; s.puffer = { vao: gl.createVertexArray(), vbo: gl.createBuffer() };
      gl.bindVertexArray(s.puffer.vao); gl.bindBuffer(gl.ARRAY_BUFFER, s.puffer.vbo); gl.bufferData(gl.ARRAY_BUFFER, d, gl.STATIC_DRAW);
      for (const [ort, ab] of [[a, 0], [b, 16]]) {
        gl.enableVertexAttribArray(ort); gl.vertexAttribPointer(ort, 4, gl.FLOAT, false, 32, ab); gl.vertexAttribDivisor(ort, 1);
      }
    }
    gl.useProgram(p); gl.bindVertexArray(s.puffer.vao);
    gl.uniform2f(u.u_null, s.null[0] - this.sicht.e, s.null[1] - this.sicht.n);
    gl.uniform2f(u.u_mitte, this.mitte.x * this.s, this.mitte.y * this.s);
    gl.uniform2f(u.u_feld, this.leinwand.width, this.leinwand.height);
    gl.uniform1f(u.u_mpp, this.sicht.m / this.s); gl.uniform1f(u.u_dpr, this.s);
    if (s.saum) { gl.uniform1f(u.u_halb, (s.breite / 2 + 1.5) * this.s); gl.uniform4f(u.u_farbe, .03, .06, .08, .75); gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, s.zahl); }
    gl.uniform1f(u.u_halb, s.breite / 2 * this.s); gl.uniform4f(u.u_farbe, ...s.farbe);
    gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, s.zahl);
  }

  setzeStriche(liste) {
    for (const s of this.striche) if (s.puffer && !liste.includes(s)) { this.gl.deleteBuffer(s.puffer.vbo); this.gl.deleteVertexArray(s.puffer.vao); s.puffer = null; }
    this.striche = liste; this.anstossen();
  }

  // ------------------------------------------------------------ Laden
  _planen(verdeckt = 0) {
    const w = new Map(), ruhe = !this.bewegt;
    this.ebenen.forEach((e, i) => {
      if (!e.an || e.deckkraft <= 0 || i < verdeckt) return;
      for (const q of e.quellen) {
        if (this.sicht.m > (q.bisM || Infinity)) continue;
        const z = this._stufe(q);
        // grober Unterbau zuerst: Dann ist beim nächsten Schieben sofort etwas da
        if (this.modus !== 'tempo' && ruhe) {
          const grob = Math.min(z + 3, q.res.length - 1);
          if (grob > z) for (const [x, y, d] of this._zellen(q, grob, 120)) w.set(this._schluessel(q, grob, x, y), { q, z: grob, x, y, rang: 1000 + d });
        }
        for (const [x, y, d] of this._zellen(q, z, this.modus === 'tiefe' && this.bewegt ? 160 : 0)) w.set(this._schluessel(q, z, x, y), { q, z, x, y, rang: d });
      }
    });
    this.wunsch = w;
    for (const [s, k] of this.kacheln) {
      if (k.zustand === 'laedt' && !w.has(s)) { k.stop.abort(); this.kacheln.delete(s); this.zaehler.verworfen++; }
    }
    this._naechste();
  }

  _offen() {
    let n = 0;
    for (const s of this.wunsch.keys()) { const k = this.kacheln.get(s); if (!k || k.zustand === 'laedt' || (k.zustand === 'fehler' && k.versuche < AUFGEBEN)) n++; }
    return n;
  }

  _naechste() {
    const offen = [];
    for (const [s, a] of this.wunsch) {
      const k = this.kacheln.get(s);
      if (!k || (k.zustand === 'fehler' && k.versuche < AUFGEBEN)) offen.push([s, a]);
    }
    offen.sort((a, b) => a[1].rang - b[1].rang);
    for (const [s, a] of offen) {
      const rechner = a.q.rechner, n = this.laufend.get(rechner) || 0;
      if (n >= (a.q.eigen ? 8 : a.q.zugleich || 6)) continue;
      this.laufend.set(rechner, n + 1);
      this._laden(s, a).finally(() => {
        this.laufend.set(rechner, this.laufend.get(rechner) - 1); this._naechste(); this._spaeter(); this._melden();
      });
    }
    this._melden();
  }

  _melden() {
    const offen = this._offen(), fehler = new Set();
    for (const s of this.wunsch.keys()) { const k = this.kacheln.get(s); if (k && k.zustand === 'fehler' && k.versuche >= AUFGEBEN && !this.wunsch.get(s).q.still) fehler.add(this.wunsch.get(s).q.amt); }
    const stand = offen + '|' + [...fehler].sort().join(',');
    if (stand !== this.gemeldet) { this.gemeldet = stand; this.hoerer.laden?.(offen, [...fehler]); }
  }

  async _laden(s, { q, z, x, y }) {
    const alt = this.kacheln.get(s), stop = new AbortController();
    const k = { zustand: 'laedt', stop, versuche: alt ? alt.versuche : 0, takt: this.takt, bytes: 0 };
    this.kacheln.set(s, k);
    try {
      this.zaehler.anfragen++;
      const antwort = await fetch(q.adresse(z, x, y), { signal: stop.signal, credentials: 'omit' });
      if (!antwort.ok) throw new Error('HTTP ' + antwort.status);
      if (q.art === 'hoehe') {
        const d = await this.rechnen(await antwort.arrayBuffer(), 'gefaelle', q.res[z]);
        if (stop.signal.aborted) return;
        k.tex = this._textur(d.aus, 'gefaelle', d.W, d.H); k.bytes = d.W * d.H * 4;
      } else {
        const art = antwort.headers.get('content-type') || '';
        if (!art.startsWith('image/')) throw new Error('kein Bild: ' + art);
        const klotz = await antwort.blob();
        let bild = await bildLesen(klotz);
        if (q.nachher) { const neu = await q.nachher(bild, z, x, y); if (neu !== bild) { bild.close?.(); bild = neu; } }
        if (stop.signal.aborted) { bild.close?.(); return; }
        const grau = q.art === 'grau';
        k.durchsichtig = art !== 'image/jpeg' && !q.eigen;
        k.tex = this._textur(bild, grau ? 'grau' : 'bild'); k.bytes = bild.width * bild.height * (grau ? 1 : 4);
        bild.close?.();
      }
      k.zustand = 'da'; k.stop = null; k.takt = this.takt;
    } catch (f) {
      if (stop.signal.aborted) return;
      k.zustand = 'fehler'; k.versuche++; k.grund = String(f && f.message || f); this.zaehler.fehler++;
      if (k.versuche < AUFGEBEN) await new Promise((r) => setTimeout(r, 700 * k.versuche));
    }
  }

  _textur(was, art, W, H) {
    const gl = this.gl, t = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, t);
    for (const [n, v] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, n, v);
    if (art === 'gefaelle') gl.texImage2D(gl.TEXTURE_2D, 0, gl.RG16F, W, H, 0, gl.RG, gl.FLOAT, was);
    else if (art === 'grau') gl.texImage2D(gl.TEXTURE_2D, 0, gl.R8, gl.RED, gl.UNSIGNED_BYTE, was);
    else gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, was);
    return t;
  }

  /** Alte Kacheln wegwerfen, sobald der Speicherrahmen voll ist: zuerst die, die am längsten nicht zu sehen waren */
  _aufraeumen() {
    const rahmen = (this.feld.b * this.feld.h > 700000 ? 420 : 190) * 1e6;
    let summe = 0; const da = [];
    for (const [s, k] of this.kacheln) {
      if (k.zustand === 'da') { summe += k.bytes; da.push([s, k]); }
      else if (k.zustand === 'fehler' && !this.wunsch.has(s)) this.kacheln.delete(s);
    }
    this.speicher = summe;
    if (summe <= rahmen && da.length <= 900) return;
    da.sort((a, b) => a[1].takt - b[1].takt);
    let zahl = da.length;
    for (const [s, k] of da) {
      if (summe <= rahmen * 0.85 && zahl <= 800) break;
      if (k.takt === this.takt || this.wunsch.has(s)) continue;
      this.gl.deleteTexture(k.tex); this.kacheln.delete(s); summe -= k.bytes; zahl--;
    }
    this.speicher = summe;
  }

  leereQuelle(id) {
    for (const [s, k] of this.kacheln) if (s.startsWith(id + '/')) { k.stop?.abort(); if (k.tex) this.gl.deleteTexture(k.tex); this.kacheln.delete(s); }
    this.anstossen();
  }

  neuVersuchen() { for (const k of this.kacheln.values()) k.versuche = 0; this._naechste(); this.anstossen(); }

  /** Liegt der Bodenpunkt in einer gefüllten Fläche dieser Quelle? null = noch nicht bekannt */
  deckungBei(q, e, n) {
    const gl = this.gl;
    for (let z = this._stufe(q); z < q.res.length; z++) {
      const g = q.kern * q.res[z], x = Math.floor((e - q.ursprung[0]) / g), y = Math.floor((q.ursprung[1] - n) / g);
      const k = this.kacheln.get(this._schluessel(q, z, x, y));
      if (!k || k.zustand !== 'da') continue;
      const i = Math.floor((e - q.ursprung[0] - x * g) / q.res[z] + q.saum), j = Math.floor((q.ursprung[1] - y * g - n) / q.res[z] + q.saum);
      const f = gl.createFramebuffer(), p = new Uint8Array(4);
      gl.bindFramebuffer(gl.FRAMEBUFFER, f); gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, k.tex, 0);
      gl.readPixels(i, j, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, p);
      gl.bindFramebuffer(gl.FRAMEBUFFER, null); gl.deleteFramebuffer(f);
      return p[3] > 60;
    }
    return null;
  }

  /** Aktuelles Bild in voller Schärfe auf eine neue Leinwand kopieren (für „Bild“) */
  abzug() {
    this.zeichne(this.dpr);
    const c = document.createElement('canvas'); c.width = this.leinwand.width; c.height = this.leinwand.height;
    c.getContext('2d').drawImage(this.leinwand, 0, 0);
    if (this.dpr !== this._schaerfe()) this.anstossen();
    return c;
  }
}

async function bildLesen(klotz) {
  try {
    return await createImageBitmap(klotz, { premultiplyAlpha: 'premultiply', colorSpaceConversion: 'none' });
  } catch {
    try { return await createImageBitmap(klotz); } catch {
      const url = URL.createObjectURL(klotz), b = new Image();
      try { b.src = url; await b.decode(); return b; } finally { URL.revokeObjectURL(url); }
    }
  }
}
