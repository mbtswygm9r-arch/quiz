// Schwierigkeit fürs Songraten: Je bekannter ein Song, desto leichter. Wie bekannt er ist, sagt der
// "rank" von Deezer (0 bis 1 Mio., danach wie viel ein Song dort gerade gehört wird).
// Reine Logik ohne Seite und Datenbank.

import { norm, titelKurz, teiltKuenstler } from "./song-import.js";

export const LEVEL = ["Easy", "Medium", "Hard", "Expert", "Impossible"];

// Ab diesem Wert Easy, Medium, Hard, Expert; darunter Impossible
export const GRENZEN = [400000, 300000, 200000, 100000];

// 1 = Easy bis 5 = Impossible, so steht es auch in questions.difficulty
export const levelFuer = (rank) => GRENZEN.findIndex((g) => rank >= g) + 1 || LEVEL.length;

const eng = (t) => norm(titelKurz(t)).replace(/ /g, "");

// Höchster Wert aller Fassungen des Songs (Album, Single, Best-of), null wenn er nicht dabei ist
export function bekanntheit(treffer, titel, kuenstler) {
  const ziel = new Set(titel.map(eng));
  const werte = treffer
    .filter((t) => ziel.has(eng(t.title)) && teiltKuenstler({ artistName: t.artist?.name }, kuenstler))
    .map((t) => t.rank || 0);
  return werte.length ? Math.max(...werte) : null;
}

export function deezerUrl(titel, kuenstler) {
  const erster = kuenstler.split(/[,;&]/)[0].trim();
  return "https://api.deezer.com/search?limit=50&output=jsonp&q=" + encodeURIComponent(`${erster} ${titelKurz(titel)}`);
}

const pause = (ms) => new Promise((r) => setTimeout(r, ms));
// Deezer erlaubt 50 Abfragen in 5 Sekunden: vier gleichzeitig, jede mindestens eine halbe Sekunde
const PARALLEL = 4;
const ABSTAND_MS = 500;
const WARTEN_MS = 5000;
const VERSUCHE = 3;
const ABBRUCH_NACH = 8;

// Bestimmt das Level für songs = [{id, titel: [Schreibweisen], kuenstler}].
// hole(url) liefert die Antwort von Deezer oder null, speichere(level, ids) schreibt ein Paket weg.
// weiter(erledigt) meldet den Fortschritt und stoppt mit false.
export async function bestimmeLevel(songs, { hole, speichere, weiter, wartenMs = WARTEN_MS }) {
  const erg = { gesetzt: 0, unbekannt: 0, fehler: 0, abgebrochen: false };
  const stapel = LEVEL.map(() => []);
  let pos = 0;
  let fertig = 0;
  let inFolge = 0;

  const leere = async (i) => {
    const ids = stapel[i];
    if (!ids.length) return;
    stapel[i] = [];
    await speichere(i + 1, ids);
    erg.gesetzt += ids.length;
  };
  const frage = async (s) => {
    for (let v = 1; v <= VERSUCHE; v++) {
      const d = await hole(deezerUrl(s.titel[0], s.kuenstler));
      if (d?.data) return d.data;
      if (v < VERSUCHE) await pause(wartenMs);
    }
    return null;
  };
  const arbeite = async () => {
    while (pos < songs.length && !erg.abgebrochen) {
      if (weiter(fertig) === false) {
        erg.abgebrochen = true;
        break;
      }
      const s = songs[pos++];
      const start = Date.now();
      const treffer = await frage(s);
      if (!treffer) {
        erg.fehler++;
        if (++inFolge >= ABBRUCH_NACH) erg.abgebrochen = true;
      } else {
        inFolge = 0;
        const rank = bekanntheit(treffer, s.titel, s.kuenstler);
        if (rank === null) erg.unbekannt++;
        else {
          const i = levelFuer(rank) - 1;
          stapel[i].push(s.id);
          if (stapel[i].length >= 50) await leere(i);
        }
      }
      fertig++;
      await pause(Math.max(0, start + ABSTAND_MS - Date.now()));
    }
  };
  try {
    await Promise.all(Array.from({ length: PARALLEL }, arbeite));
  } catch (e) {
    // Speichern fehlgeschlagen: die übrigen Abfragen beenden, nichts weiter schreiben
    erg.abgebrochen = true;
    stapel.forEach((s) => {
      s.length = 0;
    });
    throw e;
  } finally {
    // auch nach Stopp behalten, was schon bestimmt ist
    for (let i = 0; i < stapel.length; i++) await leere(i);
  }
  return erg;
}
