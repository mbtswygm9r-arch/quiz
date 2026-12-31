// Song-Metadaten aus einer Datei in die Datenbank laden
import { hol } from "../db.js";
import { oeffneFuerAdmin, supabase } from "../db-admin.js";
import { $, setzeText, zeige } from "../dom.js";

const PAKET = 200;
// Supabase liefert höchstens 1000 Zeilen auf einmal
const SEITE = 1000;

let songs = null;

async function zeigeBestand() {
  const { count, error } = await supabase.from("song_metadata").select("id", { count: "exact", head: true });
  if (error) setzeText("bestand", "Die Tabelle für Metadaten ist noch nicht eingerichtet.", "error");
  else setzeText("bestand", `${count} Songs mit Metadaten in der Datenbank.`);
}

const istMetadaten = (d) => Array.isArray(d) && d.length > 0 && d.every((s) => s.question_id && s.title && s.artist);

async function leseDatei() {
  songs = null;
  $("laden").disabled = true;
  const datei = $("datei").files[0];
  if (!datei) return setzeText("meldung", "");
  const inhalt = await datei
    .text()
    .then(JSON.parse)
    .catch(() => null);
  if (!istMetadaten(inhalt)) return setzeText("meldung", "Das ist keine gültige Metadaten-Datei.", "error");
  songs = inhalt;
  $("laden").disabled = false;
  setzeText("meldung", `${songs.length} Songs in der Datei.`);
}

async function holeFragenIds() {
  const ids = new Set();
  for (let von = 0; ; von += SEITE) {
    const seite = await hol(
      supabase
        .from("questions")
        .select("id")
        .order("id")
        .range(von, von + SEITE - 1),
    );
    seite.forEach((frage) => ids.add(frage.id));
    if (seite.length < SEITE) return ids;
  }
}

async function ladeHoch() {
  $("laden").disabled = $("datei").disabled = true;
  zeige("balken");
  let fertig = 0;
  try {
    // Songs, deren Frage inzwischen gelöscht ist, auslassen
    const ids = await holeFragenIds();
    const da = songs.filter((s) => ids.has(s.question_id));
    const updated_at = new Date().toISOString();
    for (let i = 0; i < da.length; i += PAKET) {
      const paket = da.slice(i, i + PAKET).map((s) => ({ ...s, updated_at }));
      await hol(supabase.from("song_metadata").upsert(paket, { onConflict: "question_id" }));
      fertig += paket.length;
      $("balken").value = fertig / da.length;
      setzeText("meldung", `${fertig} von ${da.length} geladen …`);
    }
    const weg = songs.length - da.length;
    const rest = weg ? `, ${weg} ausgelassen, weil es die Frage nicht mehr gibt` : "";
    setzeText("meldung", `Fertig: ${fertig} Songs geladen${rest}.`, "success");
  } catch (e) {
    const text = `${fertig} geladen, dann Fehler: ${e.message}. Du kannst es einfach noch einmal starten.`;
    setzeText("meldung", text, "error");
  }
  zeige("balken", false);
  $("laden").disabled = $("datei").disabled = false;
  await zeigeBestand();
}

$("datei").onchange = leseDatei;
$("laden").onclick = ladeHoch;
if (await oeffneFuerAdmin()) await zeigeBestand();
