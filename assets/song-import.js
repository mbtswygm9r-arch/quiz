// Massen-Import von Songs über die iTunes-Suche: reine Logik ohne Seite und Datenbank.

import { songname } from "./songsuche.js";

// Apple erlaubt ungefähr 20 Abfragen pro Minute
export const ABSTAND_MS = 3200;

// Deutschsprachiger Rap von den 90ern bis heute. Die Liste entscheidet auch, was beim Import
// ohne Nachfrage als Deutschrap gilt.
export const STARTLISTE = `Advanced Chemistry
Afrob
Ahzumjot
AK Ausserkontrolle
Al-Gear
Ali As
Ali Bumaye
Alligatoah
Amewu
Antifuchs
Apache 207
Apsilon
ASD
Audio88 & Yassin
Azad
Azet
B-Tight
Baba Saad
Badmómzjay
Bass Sultan Hengzt
Bausa
Beginner
Blokkmonsta
Blumentopf
Blumio
Bonez MC
Bozza
Bushido
Capital Bra
Capo
Casper
Cashmo
Celo & Abdi
Chakuza
Chefket
Cora E.
Credibil
Creutzfeld & Jakob
Crème de la Crème
Cro
Curse
Das Bo
D-Flame
Dardan
Deichkind
Dendemann
Dexter
Die Firma
Die Orsons
Dynamite Deluxe
Ebow
Edgar Wasser
Eins Zwo
Eko Fresh
Eno
Fard
Farid Bang
Fatoni
Favorite
Ferris MC
Finch
Fiva
Fler
Freundeskreis
Fünf Sterne deluxe
Genetikk
Gringo
Grim104
Gzuz
Haftbefehl
Haiyti
Hanybal
Haze
Herzog
Huss und Hodn
Hustensaft Jüngling
Jalil
Jan Delay
JAW
Jamule
Joker Bra
Joshi Mizu
Juju
Juse Ju
K.I.Z
Kalim
Kaas
Kamp
Karate Andi
Kasimir1441
Katja Krasavice
KC Rebell
King Orgasmus One
Kianush
Kitty Kat
Kollegah
Kontra K
Kool Savas
Kurdo
Kwam.E
Lance Butters
LGoony
Liquit Walker
Loredana
Luciano
LX
Luvre47
Main Concept
Majan
Majoe
Makko
Manuellsen
Marsimoto
Marteria
Massiv
Massive Töne
Max Herre
Maxwell
MC Bogy
MC Fitti
MC Rene
MC Smook
Megaloh
Mero
Milonair
Money Boy
Moqui Marbles
Morlockk Dilemma
Moses Pelham
Motrip
Mudi
Mosh36
Nazar
Negatiiv OG
Neonschwarz
Nate57
Nico Suave
Nimo
Nina Chuba
Nura
Olexesh
OG Keemo
Olli Banjo
Olson
Pashanim
Pa Sports
Peter Fox
Plusmacher
Prezident
Prinz Pi
Prinz Porno
RAF Camora
Rapsoul
Reezy
Retrogott
Rin
Rödelheim Hartreim Projekt
Samra
Sabrina Setlur
Samy Deluxe
Schwester S.
Schwesta Ewa
Sentino
Sero
Shacke One
Shindy
Shirin David
Sido
Sierra Kidd
Silla
Ski Aggu
Snaga & Pillath
Sookee
Spezializtz
SSIO
Stieber Twins
Summer Cem
SXTN
Sylabil Spill
Symba
t-low
Tarek K.I.Z
Taktloss
Tefla & Jaleel
Tiavo
Toni-L
Toony
Torch
Trailerpark
Trettmann
Tua
Ufo361
Vega
Veysel
Waving the Guns
Westberlin Maskulin
Xatar
XAVAS
Yassin
Yung Hurn
Zugezogen Maskulin
Zuna
01099
102 Boyz
187 Strassenbande
257ers
3Plusss
Absztrakkt
Tic Tac Toe
Thomas D
Fischmob
Skero
A.I.D.S.
Sonny Black
Hausmarke
RAG
Spax
Metrickz
Der Wolf
Deine Lieblingsrapper
Too Strong
M.O.R.
ABS
Berlins Most Wanted
Sun Diego
SpongeBOZZ
Alpa Gun
Kinderzimmer Productions
Der Tobi & das Bo
Jonesmann
Fresh Familee
Kay One
Nyze
DJ Tomekk
KitschKrieg
Umse
Doppelkopf
Weekend
Coup
Frauenarzt`;

export function norm(t) {
  return (t || "")
    .toLowerCase()
    .replace(/ä/g, "ae")
    .replace(/ö/g, "oe")
    .replace(/ü/g, "ue")
    .replace(/ß/g, "ss")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

const teile = (name) =>
  (name || "")
    .split(/,|;|&|\bfeat\.?|\bft\.?|\bx\b|\bund\b/i)
    .map(norm)
    .filter(Boolean);

// "Künstler" = beliebteste Songs, "Künstler - Titel" = genau dieser Song
export function leseZeilen(text) {
  const gesehen = new Set();
  const zeilen = [];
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
    term: zeile.titel ? `${zeile.kuenstler.split(/[,;]/)[0]} ${titelKurz(zeile.titel)}` : zeile.kuenstler,
    media: "music",
    entity: "song",
    country: "DE",
    limit: zeile.titel ? "25" : "200",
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
// "Song - SaMTV Unplugged" -> "Song"
export function titelKurz(t) {
  return songname(ohneGast(t).replace(/\s+-\s+[^-]*\b(unplugged|original|remix|live|extended|präsentiert)\b.*$/i, ""));
}

const ZUSATZ =
  /[([-].*\b(remix|rmx|live|instrumental|karaoke|sped up|slowed|nightcore|akustik|acoustic|unplugged|orchester|mixed|a cappella|acapella)\b/i;
const KEIN_SONG = /\b(skit|intro|outro|interlude|snippet|karaoke|instrumental)\b/i;

function passtKuenstler(track, kuenstler) {
  const ziel = norm(kuenstler);
  return norm(track.artistName) === ziel || teile(track.artistName).includes(ziel);
}

// Frühere Namen, unter denen iTunes die alten Alben führt
const ALIAS = { "absolute beginner": "beginner" };

// Spotify nennt oft alle Beteiligten ("Sido, Apache 207"), iTunes nur einen: ein gemeinsamer Name reicht
export function teiltKuenstler(track, kuenstler) {
  if (passtKuenstler(track, kuenstler)) return true;
  if (ALIAS[norm(track.artistName)] === norm(kuenstler)) return true;
  const da = teile(track.artistName);
  return teile(kuenstler).some((k) => da.includes(k) || k === norm(track.artistName));
}

export function schluessel(titel, kuenstler) {
  const erster = (kuenstler || "").split(/,|;|&/)[0];
  return norm(titelKurz(titel)) + "|" + norm(erster);
}

const RAP = /hip-hop|rap|dirty south/i;
const istRap = (t) => RAP.test(t.primaryGenreName || "");

// Es gibt Künstler mit gleichem Namen: gemeint ist der mit den meisten Rap-Titeln, null wenn keiner rappt
export function kuenstlerId(ergebnisse, kuenstler) {
  const zahl = new Map();
  for (const t of ergebnisse || [])
    if (t.artistId && istRap(t) && norm(t.artistName) === norm(kuenstler))
      zahl.set(t.artistId, (zahl.get(t.artistId) || 0) + 1);
  return [...zahl].sort((a, b) => b[1] - a[1])[0]?.[0] ?? null;
}

// Künstler der Liste, bei "Celo & Abdi" auch jeder einzeln
const DEUTSCHRAP = new Set([...STARTLISTE.split("\n"), "Absolute Beginner"].flatMap((k) => [norm(k), ...teile(k)]));
const DE_WORT =
  /\b(der|die|das|den|dem|ein|eine|ich|du|er|wir|ihr|sie|mein|dein|nicht|kein|und|oder|mit|von|zu|im|am|auf|ist|bin|bist|wie|was|wenn|nur|so)\b/;
const EN_WORT =
  /\b(the|you|your|my|me|i|we|are|is|it|this|that|with|love|don t|can t|i m|of|and|to|for|on|in|no|never|when|what)\b/g;

// Sprache kennt iTunes nicht. Auffällig sind fremde Schriftzeichen, Sprachfassungen und rein englische Titel
export function fremdsprachig(titel) {
  if (/[ğışçİŞÇĞ]|[\u0370-\u03ff\u0400-\u04ff\u0590-\u06ff]/.test(titel)) return true;
  if (/\b(english|englisch|turkish|türkisch|french|spanish|international)\b/i.test(titel)) return true;
  const n = norm(titel);
  return !DE_WORT.test(n) && (n.match(EN_WORT) || []).length >= 2;
}

// "ja" = deutscher Rap, "pruefen" = Mensch muss entscheiden, "nein" = kein Rap
export function deutschrap(track, id) {
  const namen = teile(track.artistName);
  const ganz = norm(track.artistName);
  const bekannt = DEUTSCHRAP.has(ganz) || DEUTSCHRAP.has(namen[0]);
  // gleicher Künstler wie die Rap-Titel: auch seine Pop-Songs zählen
  const rap = istRap(track) || (id && track.artistId === id);
  if (!rap) return bekannt || namen.some((n) => DEUTSCHRAP.has(n)) ? "pruefen" : "nein";
  if (fremdsprachig(track.trackName)) return "pruefen";
  return bekannt || namen.some((n) => DEUTSCHRAP.has(n)) ? "ja" : "pruefen";
}

const adresse = (pfad, werte) =>
  `https://itunes.apple.com/${pfad}?` + new URLSearchParams({ country: "DE", limit: "200", ...werte });

// Songs zu einem Künstler oder zu Alben (mehrere ids mit Komma). Die Suche von iTunes lässt alle Titel
// mit "Explicit"-Kennzeichnung weg, hier sind sie dabei
export function lookupUrl(id) {
  return adresse("lookup", { id, entity: "song" });
}

function alsSong(t, id) {
  return {
    deutschrap: deutschrap(t, id),
    titel: titelKurz(t.trackName),
    langtitel: ohneGast(t.trackName),
    kuenstler: t.artistName,
    album: t.collectionName || "",
    jahr: Number((t.releaseDate || "").slice(0, 4)) || null,
    previewUrl: t.previewUrl,
    bild: t.artworkUrl100 || t.artworkUrl60 || "",
    link: t.trackViewUrl || "",
    zensiert: t.trackExplicitness === "cleaned",
  };
}
// Künstler, die im Quiz nicht vorkommen sollen, auch nicht als Gast
const UNERWUENSCHT = /\b(fettes brot|(die )?fantastischen? (vier|4)|fanta (vier|4)|seeed)\b/;
const erwuenscht = (t) => !UNERWUENSCHT.test(norm(`${t.artistName} ${t.trackName}`));

const brauchbar = (t) =>
  t.previewUrl &&
  t.trackName &&
  /^https:\/\/[^/]+\.apple\.com\//.test(t.previewUrl) &&
  norm(titelKurz(t.trackName)) &&
  erwuenscht(t);
const sonderfassung = (titel) => ZUSATZ.test(titel) || KEIN_SONG.test(titel);

// Macht aus einer iTunes-Antwort höchstens `max` brauchbare Songs, Reihenfolge wie von Apple geliefert
export function waehleSongs(ergebnisse, zeile, max) {
  const songs = new Map();
  const id = kuenstlerId(ergebnisse, zeile.kuenstler);
  for (const t of ergebnisse || []) {
    if (!brauchbar(t) || sonderfassung(t.trackName) || !passtKuenstler(t, zeile.kuenstler)) continue;
    if (t.artistId !== id && norm(t.artistName) === norm(zeile.kuenstler)) continue;
    const song = alsSong(t, id);
    const key = schluessel(song.titel, song.kuenstler);
    const alt = songs.get(key);
    if (song.deutschrap === "nein") continue;
    // unzensierte Fassung gewinnt, behält aber den Platz in der Reihenfolge
    if (!alt || (alt.zensiert && !song.zensiert)) songs.set(key, song);
  }
  return [...songs.values()].slice(0, max);
}

// Sucht einen bestimmten Titel in einer iTunes-Antwort. Ist ein Remix oder Live-Mitschnitt gemeint,
// zuerst genau diese Fassung, sonst das Original.
export function findeTitel(ergebnisse, kuenstler, titel) {
  const eng = (t) => norm(t).replace(/ /g, "");
  const kurz = eng(titelKurz(titel));
  const ganz = eng(ohneGast(titel));
  const sonder = sonderfassung(titel);
  const id = kuenstlerId(ergebnisse, kuenstler.split(/[,;]/)[0]);
  const rang = (t) => {
    const s = sonderfassung(t.trackName);
    if (sonder && eng(ohneGast(t.trackName)) === ganz) return 0;
    return s ? -1 : eng(titelKurz(t.trackName)) === kurz ? 1 : -1;
  };
  const wert = { ja: 0, pruefen: 1, nein: 2 };
  return (
    (ergebnisse || [])
      .filter((t) => brauchbar(t) && teiltKuenstler(t, kuenstler) && rang(t) >= 0)
      .map((t) => ({ rang: rang(t), song: alsSong(t, id) }))
      .sort(
        (a, b) =>
          a.rang - b.rang || wert[a.song.deutschrap] - wert[b.song.deutschrap] || a.song.zensiert - b.song.zensiert,
      )[0]?.song ?? null
  );
}

// Plant die Abfragen: Titel desselben Künstlers werden zusammen gesucht
export function planeAbfragen(zeilen) {
  const titel = new Map();
  const plan = [];
  for (const z of zeilen) {
    if (!z.titel) {
      plan.push({ kuenstler: z.kuenstler });
      continue;
    }
    const erster = z.kuenstler.split(/[,;]/)[0].trim();
    const key = norm(erster);
    if (!titel.has(key)) titel.set(key, { kuenstler: erster, gruppe: [] });
    titel.get(key).gruppe.push(z);
  }
  for (const g of titel.values())
    if (g.gruppe.length > 1) plan.push(g);
    else plan.push(...g.gruppe);
  return plan;
}

const ALBEN_JE_ABFRAGE = 40;

// Künstlerseite: alle Songs, die iTunes auf einmal herausgibt (höchstens 200), dazu Treffer der Suche mit Gästen.
async function katalog(kuenstler, hole) {
  const suche = await hole(suchUrl({ kuenstler }));
  let id = kuenstlerId(suche, kuenstler);
  if (!id) {
    // nur "Explicit"-Titel: Die Songsuche ist leer, die Künstlersuche nicht
    const wer = await hole(adresse("search", { term: kuenstler, media: "music", entity: "musicArtist", limit: "10" }));
    id = wer.find((k) => istRap(k) && norm(k.artistName) === norm(kuenstler))?.artistId ?? null;
  }
  return { id, songs: id ? [...(await hole(lookupUrl(id))), ...suche] : suche };
}

// Alben, von denen noch nicht alle Titel bekannt sind
async function restlicheAlben(id, songs, hole) {
  const da = new Map();
  for (const t of songs)
    if (t.collectionId) da.set(t.collectionId, (da.get(t.collectionId) || new Set()).add(t.trackId));
  return (await hole(adresse("lookup", { id, entity: "album" })))
    .filter(
      (a) =>
        a.wrapperType === "collection" &&
        !sonderfassung(a.collectionName || "") &&
        (da.get(a.collectionId)?.size || 0) < a.trackCount,
    )
    .map((a) => a.collectionId);
}

// Erledigt eine Abfrage aus dem Plan. `hole(url)` liefert die Ergebnisse von iTunes oder wirft einen Fehler.
// Ergebnis: gefundene Songs, nicht gefundene Zeilen und Zeilen, die noch einzeln gesucht werden sollen.
export async function sucheSongs(a, hole, max) {
  const songs = [];
  const suche = (roh, zeilen) =>
    zeilen.filter((z) => {
      const s = findeTitel(roh, z.kuenstler, z.titel);
      if (s) songs.push(s);
      return !s;
    });
  if (!a.titel && !a.gruppe) {
    const gefunden = waehleSongs((await katalog(a.kuenstler, hole)).songs, a, max);
    return { songs: gefunden, ohne: gefunden.length ? [] : [a], spaeter: [] };
  }
  let fehlt = a.gruppe || suche(await hole(suchUrl(a)), [a]);
  if (!fehlt.length || a.nurSuche) return { songs, ohne: fehlt, spaeter: [] };
  const { id, songs: alle } = await katalog(a.kuenstler.split(/[,;]/)[0].trim(), hole);
  fehlt = suche(alle, fehlt);
  if (fehlt.length && id) {
    const alben = await restlicheAlben(id, alle, hole);
    for (let i = 0; i < alben.length && fehlt.length; i += ALBEN_JE_ABFRAGE)
      fehlt = suche(await hole(lookupUrl(alben.slice(i, i + ALBEN_JE_ABFRAGE).join(","))), fehlt);
  }
  // Gastauftritte stehen nicht beim Künstler, die findet nur die Suche nach dem Titel
  return a.gruppe
    ? { songs, ohne: [], spaeter: fehlt.map((z) => ({ ...z, nurSuche: true })) }
    : { songs, ohne: fehlt, spaeter: [] };
}

// Datensätze für questions und question_answers (Songraten ab 0,5 s)
export function alsFrage(song, id) {
  // Untertitel in Klammern zählt als zweite richtige Schreibweise
  const antworten = [...new Set([song.titel, song.langtitel])].filter((a) => norm(a));
  return {
    frage: {
      id,
      display_text: "Wie heißt dieser Song?",
      quiz_type: "music_steps",
      answer_mode: "text",
      media_type: "apple",
      media_url: song.previewUrl,
      media_start_s: 0,
    },
    antworten: antworten.map((answer_text, sort_order) => ({
      question_id: id,
      answer_text,
      artist: song.kuenstler,
      sort_order,
    })),
  };
}
