// Kurze Song-Ausschnitte exakt abspielen (TV und Admin-Vorschau).
// Ein <audio>-Element startet und stoppt zu ungenau für kurze Ausschnitte, deshalb Web Audio:
// Vorschau laden, dekodieren und auf das Sample genau abspielen.

// Songraten: Ausschnitt je Stufe in Sekunden
export const STEP_S = [0.5, 2, 8, 15];
export const sek = (s) => String(s).replace(".", ",") + " s";

let ctx = null;
let quelle = null;
let lauf = 0;
const puffer = new Map();
function kontext() {
  return (ctx ??= new (window.AudioContext || window.webkitAudioContext)());
}

// Auf dem Fernseher einmal aufrufen. Beim ersten Klick oder Tastendruck den Ton freischalten (Safari verlangt
// das, sonst bleibt der erste Song stumm) und danach unhörbar leise rauschen: Fernseher, AirPlay und
// Bluetooth-Boxen schlafen bei Stille ein und verschlucken sonst den Anfang, beim Songraten also alles.
let rauschen = null;

// Muss direkt in einem Klick oder Tastendruck laufen
export function entsperreTon() {
  const c = kontext();
  if (c.state !== "running") c.resume().catch(() => {});
  if (rauschen) return;
  const buf = c.createBuffer(1, c.sampleRate * 2, c.sampleRate);
  const d = buf.getChannelData(0);
  for (let i = 0; i < d.length; i++) d[i] = (Math.random() - 0.5) * 4e-4;
  rauschen = c.createBufferSource();
  rauschen.buffer = buf;
  rauschen.loop = true;
  rauschen.connect(c.destination);
  rauschen.start();
}

export function haltTonBereit() {
  // iPhone und iPad: Ton auch dann, wenn der Stummschalter an ist
  try {
    if (navigator.audioSession) navigator.audioSession.type = "playback";
  } catch (e) {}
  for (const e of ["pointerdown", "touchend", "keydown"])
    addEventListener(e, entsperreTon, { capture: true, passive: true });
}

// Zwei Takte Schlagzeug zum Prüfen der Lautstärke, ohne fremden Server. Ergebnis: true = Ton läuft
export async function spieleTestton() {
  const c = kontext();
  if (c.state !== "running") await Promise.race([c.resume(), new Promise((r) => setTimeout(r, 800))]);
  if (c.state !== "running") return false;
  stoppeClip();
  const sr = c.sampleRate;
  const achtel = 0.31;
  const buf = c.createBuffer(1, Math.ceil(sr * achtel * 8.5), sr);
  const d = buf.getChannelData(0);
  const dazu = (t, dauer, f) => {
    const a = Math.floor(t * sr);
    for (let i = 0; i < dauer * sr && a + i < d.length; i++) d[a + i] += f(i / sr);
  };
  for (let i = 0; i < 8; i++) {
    if ([0, 3, 5].includes(i))
      dazu(
        i * achtel,
        0.35,
        (t) => 0.8 * Math.sin(2 * Math.PI * (48 * t + 9 * (1 - Math.exp(-t * 30)))) * Math.exp(-t * 9),
      );
    if (i % 4 === 2) dazu(i * achtel, 0.2, (t) => 0.45 * (Math.random() * 2 - 1) * Math.exp(-t * 22));
    dazu(i * achtel, 0.05, (t) => 0.13 * (Math.random() * 2 - 1) * Math.exp(-t * 80));
  }
  const s = c.createBufferSource();
  s.buffer = buf;
  s.connect(c.destination);
  s.start();
  quelle = s;
  return true;
}

const zeitlimit = (ms) => {
  const a = new AbortController();
  setTimeout(() => a.abort(), ms);
  return a.signal;
};
export function ladeClip(url) {
  if (!puffer.has(url)) {
    // Bricht ab, wenn der Server hängt: Sonst wartet die ganze Runde auf einen Song, der nicht kommt
    const p = fetch(url, { signal: zeitlimit(20000) })
      .then((r) => {
        if (!r.ok) throw new Error("Vorschau nicht ladbar (" + r.status + ")");
        return r.arrayBuffer();
      })
      .then((b) => kontext().decodeAudioData(b));
    p.catch(() => puffer.delete(url));
    puffer.set(url, p);
  }
  return puffer.get(url);
}

// Stille am Anfang überspringen, sonst wäre der erste Ausschnitt stumm
function hoerbarAb(buf, start) {
  const d = buf.getChannelData(0);
  const n = Math.floor(buf.sampleRate / 100);
  const bis = Math.min(d.length - n, Math.floor((start + 5) * buf.sampleRate));
  for (let i = Math.floor(start * buf.sampleRate); i < bis; i += n) {
    let e = 0;
    for (let k = i; k < i + n; k++) e += d[k] * d[k];
    if (Math.sqrt(e / n) > 0.02) return i / buf.sampleRate;
  }
  return start;
}

export function stoppeClip() {
  lauf++;
  if (quelle) {
    try {
      quelle.stop();
    } catch (e) {}
    quelle = null;
  }
}

// Spielt dur Sekunden ab start, nach vorlauf Millisekunden.
// Ergebnis: true = läuft, false = inzwischen abgebrochen. Fehler "blockiert", wenn der Browser Ton sperrt.
export async function spieleClip(url, start, dur, vorlauf = 0) {
  stoppeClip();
  const my = lauf;
  const c = kontext();
  const [buf] = await Promise.all([ladeClip(url), new Promise((r) => setTimeout(r, vorlauf))]);
  if (my !== lauf) return false;
  if (c.state !== "running") {
    await Promise.race([c.resume(), new Promise((r) => setTimeout(r, 600))]);
    if (my !== lauf) return false;
    if (c.state !== "running") throw new Error("blockiert");
  }
  const ab = hoerbarAb(buf, start);
  const t = c.currentTime + 0.03;
  const blende = 0.004;
  const s = c.createBufferSource();
  const g = c.createGain();
  s.buffer = buf;
  s.connect(g).connect(c.destination);
  // winzige Blenden gegen Knackser
  g.gain.setValueAtTime(0, t);
  g.gain.linearRampToValueAtTime(1, t + blende);
  g.gain.setValueAtTime(1, t + dur - blende);
  g.gain.linearRampToValueAtTime(0, t + dur);
  s.start(t, ab, dur);
  quelle = s;
  return true;
}
