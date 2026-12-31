// Auflösung, eigener Stand und Statistik
import { hol } from "../db.js";
import { supabase } from "../db-spiel.js";
import { $, el } from "../dom.js";
import { meineStatistik } from "../statistik.js";
import { wechsleZu } from "./ansicht.js";
import { zeigeBild } from "./bild.js";
import { holeFrage, holeSpieler, ladeLeiste } from "./daten.js";
import { merkeFrage } from "./fragentext.js";
import { zeigeKartenErgebnis } from "./zeitleiste.js";
import { spiel } from "./zustand.js";

let weiterRunde = null;

function sperreWeiter(id) {
  if (weiterRunde === id) return;
  weiterRunde = id;
  $("weiterButton").disabled = true;
  setTimeout(() => {
    if (weiterRunde === id) $("weiterButton").disabled = false;
  }, 3500);
}

// Wer hat die Frage gelöst, wenn ich selbst nicht geantwortet habe?
async function warSchneller(antworten) {
  const id = antworten.find((a) => a.is_correct)?.player_id;
  if (!id) return null;
  const { data } = await supabase.from("players").select("display_name").eq("id", id).maybeSingle();
  return data?.display_name;
}

async function ergebnisText(antworten, meine) {
  if (!meine.length) {
    const name = await warSchneller(antworten);
    return { text: name ? `${name} war schneller.` : "Keine Antwort abgegeben.", schrift: "", karte: "" };
  }
  if (!meine.some((a) => a.is_correct)) return { text: "✗ Leider falsch.", schrift: "falsch", karte: "bad" };
  const punkte = meine.reduce((summe, a) => summe + (a.points || 0), 0);
  return { text: `✓ Richtig! +${punkte}`, schrift: "richtig", karte: "ok" };
}

export async function zeigeErgebnis(r) {
  sperreWeiter(r.id);
  $("weiterButton").textContent = spiel.ziel ? "Nächster Song ⏭" : "Nächste Frage ⏭";
  if (spiel.ziel) return zeigeKartenErgebnis(r);
  const [ich, ergebnis, frage] = await Promise.all([
    holeSpieler(),
    hol(supabase.rpc("round_results", { p_round_id: r.id })),
    holeFrage(r.question_id),
  ]);
  if (spiel.runde?.id !== r.id) return;
  merkeFrage(frage);
  zeigeBild(frage, r);
  spiel.ergebnisRunde = r.id;
  const antworten = ergebnis.answers || [];
  const { text, schrift, karte } = await ergebnisText(
    antworten,
    antworten.filter((a) => a.player_id === ich?.id),
  );
  if (spiel.runde?.id !== r.id) return;
  $("resultText").textContent = text;
  $("resultText").className = schrift;
  $("result").className = "card state " + karte;
  $("solution").textContent = "Richtige Antwort: " + (ergebnis.solution ?? "–");
  if (ergebnis.info) $("solution").append(el("p", "info", ergebnis.info));
  wechsleZu("result");
  await zeigeStand();
}

function zeigePlatz(platz, von) {
  const sieg = platz === 1 && von > 1;
  $("endeIcon").textContent = sieg ? "🏆" : (["🎤", "🎤", "🥈", "🥉"][platz] ?? "🎤");
  $("endeTitel").textContent = sieg ? "Du hast gewonnen!" : platz && von > 1 ? `Platz ${platz}` : "Quiz beendet";
}

// Eigener Punktestand und Platz (gleiche Punkte = gleicher Platz)
export async function zeigeStand() {
  if (spiel.ziel) {
    const { ich, players, target } = await ladeLeiste();
    if (!ich) return;
    const n = ich.cards.length;
    const platz = 1 + players.filter((p) => p.cards.length > n).length;
    zeigePlatz(platz, players.length);
    document
      .querySelectorAll(".stand")
      .forEach((e) => (e.textContent = `Du hast ${n} von ${target} Karten · Platz ${platz} von ${players.length}`));
    return;
  }
  const p = await holeSpieler();
  if (!p) return;
  const players = await hol(supabase.from("players").select("id,score").eq("lobby_id", spiel.lobbyId));
  const me = players?.find((x) => x.id === p.id);
  if (!me) return;
  const platz = 1 + players.filter((x) => x.score > me.score).length;
  zeigePlatz(me.score ? platz : 0, players.length);
  document
    .querySelectorAll(".stand")
    .forEach((e) => (e.textContent = `Du hast ${me.score} Punkte · Platz ${platz} von ${players.length}`));
}

export async function zeigeMeineStatistik() {
  const p = await holeSpieler();
  if (!p) return;
  const { data } = await supabase.rpc("game_stats", { p_lobby_id: spiel.lobbyId });
  const ich = data?.players.find((x) => x.player_id === p.id);
  if (ich) $("meineStatistik").replaceChildren(...meineStatistik(ich));
}
