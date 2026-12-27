// Massen-Import von Songs über die iTunes-Suche: reine Logik ohne Seite und Datenbank.

import { songname } from "./songsuche.js";

// Apple erlaubt ungefähr 20 Abfragen pro Minute
export const ABSTAND_MS = 3200;

export const STARTLISTE = `Sido
Bushido
Haftbefehl
Kool Savas
Marteria
Peter Fox
Cro
Casper
Apache 207
Capital Bra
RAF Camora
Bonez MC
Gzuz
Luciano
Ufo361
Shirin David
Badmómzjay
Loredana
Juju
SXTN
Kontra K
Alligatoah
K.I.Z
Fler
Farid Bang
Kollegah
Xatar
SSIO
Schwesta Ewa
Eko Fresh
Samy Deluxe
Beginner
Fettes Brot
Die Fantastischen Vier
Deichkind
Azad
Nimo
Celo & Abdi
Olexesh
Veysel
Summer Cem
KC Rebell
Shindy
Mero
Eno
Samra
Pashanim
Reezy
Rin
Bausa
Trettmann
OG Keemo
Prinz Pi
Nina Chuba
Ski Aggu
Makko
01099
Finch
t-low`;

export function norm(t) {
  return (t || "").toLowerCase()
    .replace(/ä/g, "ae").replace(/ö/g, "oe").replace(/ü/g, "ue").replace(/ß/g, "ss")
    .normalize("NFD").replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]+/g, " ").trim();
}

// "Künstler" = beliebteste Songs, "Künstler - Titel" = genau dieser Song
export function leseZeilen(text) {
  const gesehen = new Set(), zeilen = [];
  for (const roh of text.split("\n")) {
    const z = roh.trim();
    if (!z) continue;
    const m = z.match(/^(.+?)\s+[-–—]\s+(.+)$/);
    const zeile = m ? { kuenstler: m[1].trim(), titel: m[2].trim() } : { kuenstler: z, titel: null };
    const key = norm(zeile.kuenstler) + "|" + norm(zeile.titel);
    if (gesehen.has(key)) continue;
    gesehen.add(key);
    zeilen.push(zeile);
  }
  return zeilen;
}

export function suchUrl(zeile) {
  const p = new URLSearchParams({
    term: zeile.titel ? `${zeile.kuenstler} ${zeile.titel}` : zeile.kuenstler,
    media: "music", entity: "song", country: "DE", limit: zeile.titel ? "25" : "200",
  });
  if (!zeile.titel) p.set("attribute", "artistTerm");
  return "https://itunes.apple.com/search?" + p;
}

// Titel ohne Gast-Angaben, sonstige Klammern bleiben: "Song (Untertitel) [feat. X]" -> "Song (Untertitel)"
function ohneGast(t) {
  return (t || "")
    .replace(/\s*[([](feat|ft|with|mit|prod)\b[^)\]]*[)\]]/gi, "")
    .replace(/\s+(feat|ft)\.\s.*$/i, "")
    .trim();
}
// Songname in derselben Schreibweise wie in der Songsuche auf dem Handy
export function titelKurz(t) { return songname(ohneGast(t)); }

const ZUSATZ = /[([-].*\b(remix|rmx|live|instrumental|karaoke|sped up|slowed|nightcore|akustik|acoustic|unplugged|orchester|mixed|a cappella|acapella)\b/i;
const KEIN_SONG = /\b(skit|intro|outro|interlude|snippet|karaoke|instrumental)\b/i;

function passtKuenstler(track, kuenstler) {
  const ziel = norm(kuenstler);
  if (norm(track.artistName) === ziel) return true;
  return (track.artistName || "").split(/,|&|\bfeat\.?|\bx\b|\bund\b/i).some(t => norm(t) === ziel);
}

export function schluessel(titel, kuenstler) {
  const erster = (kuenstler || "").split(/,|&/)[0];
  return norm(titelKurz(titel)) + "|" + norm(erster);
}

// Es gibt Künstler mit gleichem Namen: gemeint ist der mit den meisten Treffern
export function kuenstlerId(ergebnisse, kuenstler) {
  const zahl = new Map();
  for (const t of ergebnisse || [])
    if (t.artistId && norm(t.artistName) === norm(kuenstler)) zahl.set(t.artistId, (zahl.get(t.artistId) || 0) + 1);
  return [...zahl].sort((a, b) => b[1] - a[1])[0]?.[0] ?? null;
}

// Alle Songs eines Künstlers, falls die Suche zu wenig Brauchbares liefert
export function lookupUrl(id) {
  return "https://itunes.apple.com/lookup?" + new URLSearchParams({ id, entity: "song", country: "DE", limit: "200" });
}

// Macht aus einer iTunes-Antwort höchstens `max` brauchbare Songs, Reihenfolge wie von Apple geliefert
export function waehleSongs(ergebnisse, zeile, max) {
  const songs = new Map(), id = kuenstlerId(ergebnisse, zeile.kuenstler);
  for (const t of ergebnisse || []) {
    if (!t.previewUrl || !t.trackName) continue;
    if (!/^https:\/\/[^/]+\.apple\.com\//.test(t.previewUrl)) continue;
    if (!passtKuenstler(t, zeile.kuenstler)) continue;
    if (id && t.artistId !== id && norm(t.artistName) === norm(zeile.kuenstler)) continue;
    const titel = titelKurz(t.trackName);
    if (!norm(titel)) continue;
    if (zeile.titel) {
      if (norm(titel) !== norm(titelKurz(zeile.titel))) continue;
    } else if (ZUSATZ.test(t.trackName) || KEIN_SONG.test(t.trackName)) continue;
    const song = {
      titel, langtitel: ohneGast(t.trackName), kuenstler: t.artistName, album: t.collectionName || "",
      jahr: Number((t.releaseDate || "").slice(0, 4)) || null,
      previewUrl: t.previewUrl, bild: t.artworkUrl100 || t.artworkUrl60 || "", link: t.trackViewUrl || "",
      zensiert: t.trackExplicitness === "cleaned",
    };
    const key = schluessel(titel, t.artistName);
    const alt = songs.get(key);
    // unzensierte Fassung gewinnt, behält aber den Platz in der Reihenfolge
    if (!alt || (alt.zensiert && !song.zensiert)) songs.set(key, song);
  }
  return [...songs.values()].slice(0, zeile.titel ? 1 : max);
}

// Datensätze für questions und question_answers (Songraten ab 0,1 s)
export function alsFrage(song, id) {
  // Untertitel in Klammern zählt als zweite richtige Schreibweise
  const antworten = [...new Set([song.titel, song.langtitel])].filter(a => norm(a));
  return {
    frage: {
      id, display_text: "Wie heißt dieser Song?", quiz_type: "music_steps", answer_mode: "text",
      media_type: "apple", media_url: song.previewUrl, media_start_s: 0,
    },
    antworten: antworten.map((answer_text, sort_order) => ({ question_id: id, answer_text, artist: song.kuenstler, sort_order })),
  };
}
