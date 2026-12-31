// Vorschläge beim Tippen aus den mitgelieferten Listen (assets/listen, gebaut von werkzeug/suchlisten.py).
// Sie enthalten den ganzen Bestand in fester Reihenfolge und verraten deshalb nichts über die laufende Frage.
export const MAX = 5;

const UMLAUTE = { ä: "ae", ö: "oe", ü: "ue", ß: "ss" };

const normal = (text) =>
  String(text || "")
    .toLowerCase()
    .replace(/[äöüß]/g, (c) => UMLAUTE[c])
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/['’.!?]/g, "")
    .replace(/[^a-z0-9$]+/g, " ")
    .trim();
const ohneLuecken = (text) => normal(text).replace(/ /g, "");

// Wörter haben ein Leerzeichen davor, so findet " wort" nur Wortanfänge
function leseZeile(zeile) {
  const [title, artist] = zeile.split("\t");
  return {
    title,
    artist,
    titelWoerter: " " + normal(title),
    titelEng: ohneLuecken(title),
    kuenstlerWoerter: " " + normal(artist),
  };
}

const listen = {};

async function holeListe(name) {
  const antwort = await fetch(`assets/listen/${name}.txt`);
  if (!antwort.ok) throw new Error("Liste fehlt: " + antwort.status);
  return (await antwort.text()).trim().split("\n").map(leseZeile);
}

// Jede Liste nur einmal laden, nach einem Fehler aber neu versuchen
function lade(name) {
  listen[name] ??= holeListe(name).catch((e) => {
    delete listen[name];
    throw e;
  });
  return listen[name];
}

export function ladeListe(name) {
  lade(name).catch(() => {});
}

// Höchstens ein Buchstabe vertauscht, zu viel oder zu wenig?
function fastGleich(a, b) {
  let anfang = 0;
  let endeA = a.length;
  let endeB = b.length;
  while (anfang < endeA && anfang < endeB && a[anfang] === b[anfang]) anfang++;
  while (endeA > anfang && endeB > anfang && a[endeA - 1] === b[endeB - 1]) {
    endeA--;
    endeB--;
  }
  return endeA - anfang <= 1 && endeB - anfang <= 1;
}

// Ein Tippfehler ist erlaubt, sobald vier Buchstaben da sind
function fastAnfang(begriff, wort) {
  if (begriff.length < 4) return false;
  return [-1, 0, 1]
    .map((mehr) => begriff.length + mehr)
    .some((laenge) => wort.length >= laenge && fastGleich(begriff, wort.slice(0, laenge)));
}

export async function sucheRapper(begriff) {
  const alle = await lade("rapper");
  const woerter = normal(begriff);
  const eng = ohneLuecken(begriff);
  if (eng.length < 2) return [];
  const vorn = alle.filter((x) => x.titelEng.startsWith(eng));
  let treffer = [...vorn, ...alle.filter((x) => !vorn.includes(x) && x.titelWoerter.includes(" " + woerter))];
  if (!treffer.length)
    treffer = alle.filter((x) => [x.titelEng, ...x.titelWoerter.trim().split(" ")].some((w) => fastAnfang(eng, w)));
  return treffer.slice(0, MAX).map(({ title }) => ({ title }));
}

// Songs, bei denen jedes Wort im Titel oder Künstler vorkommt. Nur wenn es mehrere davon gibt oder auch der Titel
// gemeint ist, sonst wäre der Künstler schon die Lösung
function sucheMitKuenstler(songs, begriff) {
  const woerter = begriff.split(" ");
  const treffer = songs.filter((x) => woerter.every((w) => (x.kuenstlerWoerter + x.titelWoerter).includes(" " + w)));
  const titelGemeint = woerter.length > 1 && treffer.some((x) => !x.kuenstlerWoerter.includes(" " + begriff));
  return treffer.length >= 4 || titelGemeint ? treffer : [];
}

export async function sucheSongliste(begriff) {
  const alle = await lade("songs");
  const woerter = normal(begriff);
  const eng = ohneLuecken(begriff);
  if (eng.length < 2) return [];
  let treffer = alle.filter((x) => x.titelEng.startsWith(eng));
  const uebrige = () => alle.filter((x) => !treffer.includes(x));
  if (treffer.length < MAX) treffer = [...treffer, ...uebrige().filter((x) => x.titelWoerter.includes(" " + woerter))];
  if (treffer.length < MAX) treffer = [...treffer, ...sucheMitKuenstler(uebrige(), woerter)];
  if (!treffer.length) treffer = alle.filter((x) => fastAnfang(eng, x.titelEng));
  return treffer.slice(0, MAX).map(({ title, artist }) => ({ title, artist }));
}
