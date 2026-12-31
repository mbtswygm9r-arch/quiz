// Schwierigkeit für alle Songs bestimmen, die noch keine haben
import { hol } from "../db.js";
import { supabase } from "../db-admin.js";
import { $, setzeText, zeige } from "../dom.js";
import { bestimmeLevel } from "../schwierigkeit.js";
import { hole } from "../songsuche.js";

let laeuft = false;
let gestoppt = false;
let nochmal = false;

async function songsOhneLevel() {
  const fragen = (await hol(supabase.rpc("admin_questions"))) || [];
  return fragen
    .filter((f) => f.quiz_type === "music_steps" && f.difficulty == null && f.artist && f.answers?.length)
    .map((f) => ({ id: f.id, titel: f.answers, kuenstler: f.artist }));
}

function berichte({ gesetzt, unbekannt, fehler, abgebrochen }) {
  const teile = [`${gesetzt} Songs eingeteilt`];
  if (unbekannt) teile.push(`${unbekannt} bei Deezer nicht gefunden (im Backoffice von Hand möglich)`);
  if (fehler) teile.push(`${fehler} ohne Antwort von Deezer, später noch einmal versuchen`);
  const anfang = abgebrochen ? "Gestoppt: " : "Fertig: ";
  setzeText("einteilenStatus", anfang + teile.join(", ") + ".", fehler ? "error" : "success");
}

// Ein zweiter Lauf macht dort weiter, wo der erste aufgehört hat
export async function teileEin() {
  if (laeuft) {
    nochmal = true;
    return;
  }
  laeuft = true;
  gestoppt = nochmal = false;
  $("einteilen").disabled = true;
  zeige("einteilenStopp");
  setzeText("einteilenStatus", "Lade Songs …");
  try {
    const songs = await songsOhneLevel();
    const ergebnis = await bestimmeLevel(songs, {
      hole,
      speichere: (difficulty, ids) =>
        hol(supabase.from("questions").update({ difficulty }).in("id", ids).is("difficulty", null)),
      weiter(n) {
        setzeText("einteilenStatus", `${n} von ${songs.length} Songs geprüft …`);
        return !gestoppt;
      },
    });
    berichte(ergebnis);
  } catch (e) {
    setzeText("einteilenStatus", "Fehler: " + e.message, "error");
  }
  laeuft = false;
  $("einteilen").disabled = false;
  zeige("einteilenStopp", false);
  if (nochmal && !gestoppt) teileEin();
}

$("einteilen").onclick = teileEin;
$("einteilenStopp").onclick = () => {
  gestoppt = true;
};
