// Songs importieren: suchen, prüfen, speichern. Der Stand übersteht Neuladen und Schließen der Seite
import { hol } from "../db.js";
import { oeffneFuerAdmin, supabase } from "../db-admin.js";
import { $, el, setzeText, zeige } from "../dom.js";
import { ABSTAND_MS, STARTLISTE, alsFrage, leseZeilen, planeAbfragen, schluessel, sucheSongs } from "../song-import.js";
import { teileEin } from "./einteilen.js";

const SPEICHER = "quiz_song_import";
const PAKET = 50;
const KEINE_ANTWORT = new Error("iTunes antwortet nicht");

// {eingabe, max, plan, pos, songs, ohne, keinRap, schonDa}, null = kein Import offen
let stand = null;
let bekannt = new Set();
let laeuft = false;
let gestoppt = false;
let letzteAbfrage = 0;
const zeilen = new Map();

const warte = (ms) => new Promise((r) => setTimeout(r, ms));
const nameVon = ({ kuenstler, titel }) => (titel ? `${kuenstler} - ${titel}` : kuenstler);
const planOffen = () => Boolean(stand && stand.pos < stand.plan.length);

function merke() {
  try {
    if (stand) localStorage.setItem(SPEICHER, JSON.stringify(stand));
    else localStorage.removeItem(SPEICHER);
  } catch {
    // voll oder gesperrt: dann ohne Fortsetzen
  }
}

function stelleWiederHer() {
  try {
    stand = JSON.parse(localStorage.getItem(SPEICHER));
  } catch {
    // unlesbar: neu anfangen
  }
  if (!stand) return;
  $("eingabe").value = stand.eingabe;
  $("max").value = stand.max;
  stand.songs.forEach(zeigeSong);
  zeigeKnoepfe();
  setzeText(
    "status",
    planOffen()
      ? `Letzter Import: ${stand.pos} von ${stand.plan.length} Abfragen erledigt.`
      : `Letzter Import: ${stand.songs.length} Songs noch nicht gespeichert.`,
  );
}

// --- Suchen ---

// Songs, die es schon als Frage gibt: gleiche Hörprobe oder gleicher Titel vom gleichen Künstler
async function ladeBekannte() {
  const fragen = await hol(supabase.rpc("admin_questions"));
  bekannt = new Set();
  for (const f of fragen || []) {
    if (f.media_url) bekannt.add(f.media_url);
    if (f.artist) for (const a of f.answers || []) bekannt.add(schluessel(a, f.artist));
  }
}

async function frageItunes(url) {
  const r = await fetch(url, { signal: AbortSignal.timeout(20000) });
  if (!r.ok) throw new Error("iTunes antwortet mit " + r.status);
  return (await r.json()).results || [];
}

// Bremst iTunes (Abfragegrenze), 1, 2 und 4 Minuten warten. null = aufgegeben oder gestoppt
async function frageMitPause(url, name) {
  for (const minuten of [1, 2, 4, 0]) {
    await warte(Math.max(0, letzteAbfrage + ABSTAND_MS - Date.now()));
    if (gestoppt) return null;
    letzteAbfrage = Date.now();
    try {
      return await frageItunes(url);
    } catch {
      if (!minuten) return null;
      const dauer = `${minuten} ${minuten === 1 ? "Minute" : "Minuten"}`;
      setzeText("status", `iTunes bremst gerade. Weiter mit ${name} in ${dauer} …`);
      for (let i = 0; i < minuten * 60 && !gestoppt; i++) await warte(1000);
    }
  }
}

// Eine Abfrage aus dem Plan. Liefert false, wenn iTunes nicht mehr antwortet
async function erledige(abfrage) {
  const name = nameVon(abfrage);
  const { plan, pos, songs, max } = stand;
  const minuten = Math.ceil(((plan.length - pos) * 2.5 * ABSTAND_MS) / 60000);
  setzeText(
    "status",
    `Abfrage ${pos + 1} von ${plan.length}: ${name} · ${songs.length} Songs · noch etwa ${minuten} min`,
  );
  $("balken").value = pos / plan.length;
  const frage = async (url) => {
    const roh = await frageMitPause(url, name);
    if (!roh) throw KEINE_ANTWORT;
    return roh;
  };
  let treffer;
  try {
    treffer = await sucheSongs(abfrage, frage, max);
  } catch (e) {
    if (e === KEINE_ANTWORT) return false;
    throw e;
  }
  treffer.songs.forEach(nimmAuf);
  stand.ohne.push(...treffer.ohne.map(nameVon));
  stand.plan.push(...treffer.spaeter);
  return true;
}

function nimmAuf(song) {
  if (song.deutschrap === "nein") {
    stand.keinRap.push(nameVon(song));
    return;
  }
  const key = schluessel(song.titel, song.kuenstler);
  if (bekannt.has(song.previewUrl) || bekannt.has(key)) {
    stand.schonDa++;
    return;
  }
  if (zeilen.has(key)) return;
  Object.assign(song, { key, gewaehlt: song.deutschrap === "ja" });
  stand.songs.push(song);
  zeigeSong(song);
}

function neuerImport() {
  const liste = leseZeilen($("eingabe").value);
  if (!liste.length) return setzeText("status", "Bitte mindestens einen Künstler eintragen.", "error");
  const offen = stand?.songs.length;
  if (offen && !confirm(`${offen} gefundene Songs sind noch nicht gespeichert. Verwerfen und neu suchen?`)) return;
  stand = {
    eingabe: $("eingabe").value,
    max: Math.min(100, Math.max(1, Number($("max").value) || 10)),
    plan: planeAbfragen(liste),
    pos: 0,
    songs: [],
    ohne: [],
    keinRap: [],
    schonDa: 0,
  };
  zeilen.clear();
  $("treffer").replaceChildren();
  setzeText("meldung", "");
  suche();
}

async function suche() {
  laeuft = true;
  gestoppt = false;
  zeigeKnoepfe();
  try {
    await ladeBekannte();
    const blockiert = await arbeitePlanAb();
    const wie = blockiert
      ? "iTunes antwortet gerade nicht. Später auf „Fortsetzen“ klicken"
      : gestoppt
        ? "Gestoppt"
        : "Fertig";
    const doppelte = stand.schonDa ? `, ${stand.schonDa} waren schon im Quiz` : "";
    setzeText("status", `${wie}: ${stand.songs.length} neue Songs${doppelte}.`, blockiert ? "error" : "success");
  } catch (e) {
    setzeText("status", "Fehler: " + e.message, "error");
  }
  laeuft = false;
  merke();
  zeigeKnoepfe();
}

// Liefert true, wenn iTunes blockiert
async function arbeitePlanAb() {
  while (planOffen() && !gestoppt) {
    const abfrage = stand.plan[stand.pos];
    if (!(await erledige(abfrage))) {
      if (!gestoppt) ueberspringeHaenger(abfrage);
      return !gestoppt;
    }
    stand.pos++;
    merke();
  }
  return false;
}

// Scheitert dieselbe Abfrage auch nach dem Fortsetzen, liegt es an ihr: beim nächsten Mal überspringen
function ueberspringeHaenger(abfrage) {
  if (stand.hing !== stand.pos) {
    stand.hing = stand.pos;
    return;
  }
  stand.ohne.push(
    abfrage.gruppe && !abfrage.titel ? `${abfrage.kuenstler} (${abfrage.gruppe.length} Titel)` : nameVon(abfrage),
  );
  stand.pos++;
  merke();
}

// --- Anzeige ---

function zeigeKnoepfe() {
  const offen = planOffen();
  $("suchen").disabled = laeuft;
  zeige("weiter", offen && !laeuft);
  zeige("stopp", laeuft);
  zeige("balken", offen);
  if (offen) $("balken").value = stand.pos / stand.plan.length;
  setzeText("fehlend", stand ? fehlendText() : "", "klein");
  zaehle();
}

function fehlendText() {
  const teil = (name, liste) => (liste.length ? `${name} (${liste.length}): ${liste.join(", ")}` : "");
  return [teil("Nicht gefunden", stand.ohne), teil("Kein Rap", stand.keinRap)].filter(Boolean).join(" · ");
}

function zeigeSong(song) {
  zeige("trefferKarte");
  const zeile = el("label", "treffer");
  const haken = el("input");
  haken.type = "checkbox";
  haken.checked = song.gewaehlt;
  haken.onchange = () => {
    song.gewaehlt = haken.checked;
    zaehle();
    if (!laeuft) merke();
  };
  const bild = el("img");
  bild.loading = "lazy";
  bild.src = song.bild;
  bild.alt = "";
  const info = el("div", "info");
  info.append(
    el("b", null, song.titel),
    el("span", "klein", [song.kuenstler, song.album, song.jahr].filter(Boolean).join(" · ")),
  );
  if (song.deutschrap === "pruefen") {
    zeile.classList.add("pruefen");
    info.append(el("span", "tag fehlt", "Deutschrap?"));
  }
  zeile.append(haken, bild, info, hoerKnopf(song));
  if (/^https:\/\//.test(song.link)) zeile.append(itunesLink(song.link));
  $("treffer").append(zeile);
  zeilen.set(song.key, { zeile, haken });
  zaehle();
}

function hoerKnopf(song) {
  const knopf = el("button", "ghost small", "▶");
  knopf.type = "button";
  knopf.setAttribute("aria-label", `${song.titel} anhören`);
  knopf.onclick = (e) => {
    e.preventDefault();
    zeige("player");
    $("player").src = song.previewUrl;
    $("player").play();
  };
  return knopf;
}

function itunesLink(adresse) {
  const link = el("a", "klein", "iTunes");
  link.href = adresse;
  link.target = "_blank";
  link.rel = "noopener";
  return link;
}

function zaehle() {
  const songs = stand?.songs ?? [];
  const gewaehlt = songs.filter((s) => s.gewaehlt).length;
  const zweifel = songs.filter((s) => s.deutschrap === "pruefen").length;
  zeige("nurPruefenZeile", zweifel > 0);
  $("pruefText").textContent = `Nur Zweifelsfälle zeigen (${zweifel})`;
  $("anzahl").textContent = songs.length;
  $("speichern").textContent = `${gewaehlt} Songs speichern`;
  $("speichern").disabled = laeuft || !gewaehlt;
}

function waehleAlle(an) {
  for (const song of stand.songs) {
    if ($("nurPruefen").checked && song.deutschrap !== "pruefen") continue;
    song.gewaehlt = an;
    zeilen.get(song.key).haken.checked = an;
  }
  zaehle();
  if (!laeuft) merke();
}

// --- Speichern ---

async function speicherePaket(songs) {
  const daten = songs.map((s) => alsFrage(s, crypto.randomUUID()));
  await hol(supabase.from("questions").insert(daten.map((d) => d.frage)));
  const { error } = await supabase.from("question_answers").insert(daten.flatMap((d) => d.antworten));
  if (!error) return;
  // keine Fragen ohne richtige Antwort zurücklassen
  await supabase
    .from("questions")
    .delete()
    .in(
      "id",
      daten.map((d) => d.frage.id),
    );
  throw error;
}

async function speichere() {
  const wahl = stand.songs.filter((s) => s.gewaehlt);
  if (!wahl.length) return;
  laeuft = true;
  zeigeKnoepfe();
  zeige("stopp", false);
  let gespeichert = 0;
  try {
    for (let i = 0; i < wahl.length; i += PAKET) {
      const paket = wahl.slice(i, i + PAKET);
      await speicherePaket(paket);
      gespeichert += paket.length;
      const weg = new Set(paket);
      stand.songs = stand.songs.filter((s) => !weg.has(s));
      merke();
      for (const s of paket) zeilen.get(s.key).zeile.remove();
      setzeText("meldung", `${gespeichert} von ${wahl.length} gespeichert …`);
    }
    setzeText("meldung", `${gespeichert} Songs gespeichert. Du findest sie im Backoffice.`, "success");
    teileEin();
  } catch (e) {
    setzeText("meldung", `${gespeichert} gespeichert, dann Fehler: ${e.message}`, "error");
  }
  laeuft = false;
  if (!planOffen() && !stand.songs.length) {
    stand = null;
    merke();
  }
  zeigeKnoepfe();
}

// Listen werden angehängt, damit sich mehrere in einem Lauf importieren lassen
function haengeAn(liste) {
  $("eingabe").value = [$("eingabe").value.trim(), liste.trim()].filter(Boolean).join("\n");
}

$("suchen").onclick = neuerImport;
$("weiter").onclick = suche;
$("stopp").onclick = () => {
  gestoppt = true;
  setzeText("status", "Stoppe …");
};
$("startliste").onclick = () => haengeAn(STARTLISTE);
$("klassiker").onclick = async () => {
  const r = await fetch("assets/listen/deutschrap-klassiker.txt");
  if (r.ok) haengeAn(await r.text());
  else setzeText("status", "Liste konnte nicht geladen werden.", "error");
};
$("nurPruefen").onchange = () => $("treffer").classList.toggle("nur-pruefen", $("nurPruefen").checked);
$("alle").onclick = () => waehleAlle(true);
$("keine").onclick = () => waehleAlle(false);
$("speichern").onclick = speichere;
if (await oeffneFuerAdmin()) stelleWiederHer();
