// Songwissen: Fragen aus den Songdaten erzeugen
import { supabase } from "../db-admin.js";
import { $ } from "../dom.js";
import { ladeFragen } from "./fragen.js";

// --- Songwissen: nur Zahlen anzeigen, damit nichts verraten wird ---
const WISSEN = { year: "Jahr", album: "Album", timeline: "Zeitleiste", guest: "Gast" };

$("wissenBauen").onclick = async () => {
  const b = $("wissenBauen");
  const m = $("wissenMeldung");
  b.disabled = true;
  m.className = "";
  m.textContent = "Einen Moment …";
  const { data, error } = await supabase.rpc("admin_build_song_facts");
  b.disabled = false;
  m.className = error ? "error" : "success";
  if (error) {
    m.textContent = "Fehler: " + error.message;
    return;
  }
  const arten = Object.entries(WISSEN)
    .map(([k, name]) => `${name} ${data.arten[k] || 0}`)
    .join(", ");
  m.textContent = `${data.neu} neu, ${data.geaendert} geändert, ${data.entfernt} entfernt. Jetzt im Quiz: ${arten}.`;
  ladeFragen();
};
