// Rapzitate: falsche Rapper losen, viele auf einmal eintragen
import { supabase } from "../db-admin.js";
import { $ } from "../dom.js";
import { leseXlsx } from "../xlsx-lesen.js";
import { fragen, ladeFragen, meldung } from "./fragen.js";

// --- Rapzitate ---
const klein = (t) => t.trim().toLowerCase();

// Rapper aus den Songs und Zitaten im Bestand, ohne Feature-Kombinationen
function rapperListe() {
  const namen = new Map();
  for (const f of fragen)
    for (const n of [f.artist, ...(f.quiz_type === "quote" ? f.options.map((o) => o.option_text) : [])])
      if (n && !/[,&]|\bfeat|\bund\b| x /i.test(n) && !namen.has(klein(n))) namen.set(klein(n), n.trim());
  return [...namen.values()];
}

function loseFalsche(richtig) {
  // ganze Wörter vergleichen: "Savas" sperrt "Kool Savas", aber ein kurzes "RA" nicht jeden Namen mit "ra"
  const worte = (t) => ` ${klein(t)} `;
  const tabu = richtig.map(worte);
  const pool = rapperListe().filter((n) => !tabu.some((t) => worte(n).includes(t) || t.includes(worte(n))));
  for (let i = pool.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [pool[i], pool[j]] = [pool[j], pool[i]];
  }
  return pool.slice(0, 3);
}

export function speichereZitat(id, zeile, rapper, song, falsche, toleranz = null) {
  return supabase.rpc("admin_save_quote", {
    p_id: id,
    p_line: zeile,
    p_artists: rapper,
    p_wrong: falsche,
    p_song: song || null,
    p_tolerance: toleranz,
  });
}

$("rapperVorschlagen").onclick = () => {
  const richtig = $("richtigeAntworten")
    .value.split("\n")
    .map((t) => t.trim())
    .filter(Boolean);
  if (!richtig.length) return meldung("Trag zuerst den richtigen Rapper ein.", "error");
  const neu = loseFalsche(richtig);
  if (neu.length < 3) return meldung("Zu wenige Rapper im Bestand. Bitte von Hand eintragen.", "error");
  document.querySelectorAll(".falsch-rapper").forEach((n, i) => (n.value = neu[i]));
};

// Excel füllt nur das Listenfeld; gespeichert wird erst mit dem Knopf
$("zitatDatei").onchange = async () => {
  const datei = $("zitatDatei").files[0];
  const m = $("zitatMeldung");
  if (!datei) return;
  m.className = "";
  m.textContent = "Lese Datei …";
  try {
    const [kopf = [], ...zeilen] = await leseXlsx(datei);
    const spalte = (name) => kopf.findIndex((k) => klein(k).startsWith(name));
    const z = spalte("zeile");
    const r = spalte("rapper");
    const s = spalte("song");
    if (z < 0 || r < 0) throw new Error("In der ersten Zeile fehlen die Spalten „Zeile“ und „Rapper“");
    const sauber = (t) =>
      (t || "")
        .replace(/\s*\n\s*/g, " / ")
        .replaceAll("|", " ")
        .trim();
    const neu = zeilen.filter((w) => w[z]).map((w) => [w[z], w[r], s < 0 ? "" : w[s]].map(sauber).join(" | "));
    if (neu.length) $("zitatListe").value = [$("zitatListe").value.trim(), ...neu].filter(Boolean).join("\n");
    m.textContent = neu.length
      ? `${neu.length} Zitate gelesen. Mit „Zitate speichern“ kommen sie ins Quiz.`
      : "In der Datei ist noch keine Zeile ausgefüllt.";
    m.className = neu.length ? "success" : "error";
  } catch (e) {
    m.textContent = "Datei nicht lesbar: " + e.message;
    m.className = "error";
  }
  $("zitatDatei").value = "";
};

$("zitateSpeichern").onclick = async () => {
  const zeilen = $("zitatListe")
    .value.split("\n")
    .map((t) => t.trim())
    .filter(Boolean);
  const m = $("zitatMeldung");
  if (!zeilen.length) return;
  $("zitateSpeichern").disabled = true;
  m.className = "";
  const fehler = [];
  let letzter = "";
  for (const [i, z] of zeilen.entries()) {
    m.textContent = `Speichere ${i + 1} von ${zeilen.length} …`;
    const [zeile = "", wer = "", song = ""] = z.split("|").map((t) => t.trim());
    const rapper = wer
      .split("/")
      .map((t) => t.trim())
      .filter(Boolean);
    const falsche = loseFalsche(rapper);
    const { error } =
      !zeile || !rapper.length
        ? { error: { message: "Songzeile oder Rapper fehlt" } }
        : falsche.length < 3
          ? { error: { message: "zu wenige Rapper im Bestand" } }
          : await speichereZitat(null, zeile, rapper, song, falsche);
    if (error) {
      fehler.push(z);
      letzter = error.message;
    }
  }
  // nicht gespeicherte Zeilen bleiben zum Korrigieren stehen
  $("zitatListe").value = fehler.join("\n");
  m.textContent =
    `${zeilen.length - fehler.length} gespeichert.` +
    (fehler.length ? ` ${fehler.length} nicht gespeichert, sie stehen noch oben (zuletzt: ${letzter}).` : "");
  m.className = fehler.length ? "error" : "success";
  $("zitateSpeichern").disabled = false;
  ladeFragen();
};
