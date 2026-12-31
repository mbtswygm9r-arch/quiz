// Aktuelle Runde laden und die passende Ansicht aufbauen
import { STEP_S, sek } from "../clip.js";
import { hol } from "../db.js";
import { supabase } from "../db-spiel.js";
import { $, zeige } from "../dom.js";
import { wechsleZu, zeigeCountdown, zeigePause } from "./ansicht.js";
import { baueEingabe, baueOptionen, baueSkip, ladeOptionen } from "./antworten.js";
import { bildFehlt, zeigeBild } from "./bild.js";
import { holeFrage, holeSpieler, ladeZiel } from "./daten.js";
import { zeigeErgebnis, zeigeMeineStatistik, zeigeStand } from "./ergebnis.js";
import { ansage, merkeFrage } from "./fragentext.js";
import { ladeMeldung } from "./melden.js";
import { ZITAT_STUFE, zeigeStufeWarten, zeigeTipps } from "./songraten.js";
import { zeigeEinsortieren, zeigeKarteLiegt } from "./zeitleiste.js";
import { spiel } from "./zustand.js";

// Die Echtzeit kann lade() mehrfach kurz hintereinander auslösen: nur der jüngste Aufruf darf rendern,
// und eine Frage wird pro Runde nur einmal aufgebaut (sonst verschwindet z. B. "Antwort gespeichert").
let ladeNr = 0;
let laedt = 0;

export async function lade() {
  if (!spiel.lobbyId) return;
  laedt++;
  // bei einem Funkloch nichts Halbes stehen lassen: der nächste Abgleich baut neu auf.
  // Eine fertig angezeigte Frage bleibt, sonst ginge der getippte Text verloren
  try {
    await zeigeRunde();
  } catch (e) {
    console.warn("Laden fehlgeschlagen:", e.message);
    if (spiel.fertigerStand !== spiel.gezeigterStand) spiel.gezeigterStand = null;
  } finally {
    laedt--;
  }
}

// Handys verpassen Ereignisse, wenn der Bildschirm aus oder das WLAN kurz weg ist: regelmäßig abgleichen
export function abgleich() {
  if (!laedt && document.visibilityState === "visible" && $("finished").classList.contains("hidden")) lade();
}

async function zeigeRunde() {
  const my = ++ladeNr;
  const r = await hol(
    supabase
      .from("rounds")
      .select("*")
      .eq("lobby_id", spiel.lobbyId)
      .eq("status", "active")
      .order("started_at", { ascending: false })
      .limit(1)
      .maybeSingle(),
  );
  if (my !== ladeNr) return;
  if (!r) return zeigeOhneRunde(my);
  await ladeZiel();
  if (my !== ladeNr) return;
  const key = r.id + ":" + (r.step || 1);
  if (spiel.runde?.id !== r.id && spiel.pausiert) zeigePause(false);
  spiel.runde = r;
  ladeMeldung(r);
  if (r.revealed_at) {
    if (spiel.ergebnisRunde !== r.id) await zeigeErgebnis(r);
    return;
  }
  zeigePause(r.paused_remaining_s != null);
  if (spiel.pausiert) zeigeCountdown(r.paused_remaining_s);
  // pro Runde und Stufe nur einmal aufbauen
  if (spiel.gezeigterStand === key) return;
  spiel.gezeigterStand = key;
  spiel.beantwortet = false;
  $("answerError").textContent = "";
  if (await hatGeantwortet(r)) spiel.beantwortet = true;
  if (spiel.ziel) {
    zeigeTipps([]);
    if (!spiel.beantwortet) return zeigeEinsortieren(r, key);
    spiel.fertigerStand = key;
    return zeigeKarteLiegt();
  }
  await zeigeFrage(r, key);
}

// keine aktive Runde: Quiz vorbei oder noch nicht gestartet (Realtime-Reihenfolge ist nicht garantiert)
async function zeigeOhneRunde(my) {
  const l = await hol(supabase.from("lobbies").select("status").eq("id", spiel.lobbyId).single());
  if (my !== ladeNr) return;
  if (l?.status === "finished") {
    wechsleZu("finished");
    await ladeZiel();
    await zeigeStand();
    await zeigeMeineStatistik();
    return;
  }
  $("loading").textContent = "Warte auf Host …";
  wechsleZu("loading");
}

async function hatGeantwortet(r) {
  const p = await holeSpieler();
  return Boolean(
    p &&
    (await hol(
      supabase
        .from("player_answers")
        .select("id")
        .eq("round_id", r.id)
        .eq("player_id", p.id)
        .eq("step", r.step || 1)
        .maybeSingle(),
    )),
  );
}

// --- Frage aufbauen ---
// f = {r: Runde, key: Runde und Stufe, q: Frage, steps, zitat, tippen}. Nach jedem await prüft gezeigterStand,
// ob inzwischen eine andere Frage oder Stufe dran ist
async function zeigeFrage(r, key) {
  const steps = r.step_count > 1;
  const q = await holeFrage(r.question_id);
  if (spiel.gezeigterStand !== key) return;
  merkeFrage(q);
  zeigeBild(q, r);
  const zitat = q.quiz_type === "quote";
  const tippen = q.answer_mode === "text" && !(zitat && r.step > 1);
  const f = { r, key, q, steps, zitat, tippen };
  if (steps) {
    const tries = await hol(supabase.rpc("my_tries", { p_round_id: r.id }));
    if (spiel.gezeigterStand !== key) return;
    zeigeTipps(tries || [], zitat);
    if (tries?.some((t) => t.result === "correct" || t.step === r.step)) {
      spiel.beantwortet = true;
      spiel.fertigerStand = key;
      return zeigeStufeWarten(tries, r.step >= r.step_count, zitat);
    }
  } else zeigeTipps([]);
  $("qPill").textContent = steps
    ? `Stufe ${r.step}/${r.step_count} · ${zitat ? ZITAT_STUFE[r.step - 1] : sek(STEP_S[r.step - 1])}`
    : "Deine Antwort";
  $("waitingTitle").textContent = "Antwort ist drin";
  $("waitingText").textContent = "Warte auf die Auflösung …";
  if (spiel.beantwortet) {
    spiel.fertigerStand = key;
    wechsleZu("waiting");
    return;
  }
  const options = tippen ? [] : await ladeOptionen(f);
  // Songwissen zum Einsortieren: zwischen den Knöpfen liegen die Songs der Zeitleiste
  const karten = q.quiz_type === "song_facts" ? await hol(supabase.rpc("song_timeline", { p_round_id: r.id })) : null;
  if (spiel.gezeigterStand !== key || spiel.beantwortet) return;
  baueFrage(f, options, karten);
}

function baueFrage(f, options, karten) {
  const { r, q, steps, zitat, tippen } = f;
  if (!bildFehlt()) $("ansage").textContent = ansage(q, r.step, karten);
  $("questionText").textContent = q.display_text;
  $("questionText").classList.toggle("zitat", zitat);
  zeige("zitatFrage", zitat);
  zeige("options", !tippen);
  zeige("textForm", tippen);
  zeige("stufenKnoepfe", steps);
  zeige("nochmalButton", !zitat);
  zeige("skipButton");
  zeige("legenButton", false);
  if (steps) baueSkip(f);
  baueEingabe(f);
  baueOptionen(f, options, karten);
  spiel.fertigerStand = f.key;
  wechsleZu("question");
  // beim Songraten bleibt die Tastatur erst zu, damit „Nochmal“ und „Skip“ sichtbar sind
  if (tippen && (!steps || zitat)) setTimeout(() => $("textAnswer").focus(), 50);
}
