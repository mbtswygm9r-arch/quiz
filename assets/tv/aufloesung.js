// Auflösung mit den Antworten aller Spieler
import { supabase } from "../db-spiel.js";
import { $, el, zeige } from "../dom.js";
import { baueFigur, posiere } from "../figuren.js";
import { haltWeiterUhr, ladeSpieler, weiterText } from "./ablauf.js";
import { avatar, verteileFiguren } from "./couch.js";
import { versteckeFrage } from "./frage.js";
import { sende } from "./kanaele.js";
import { pixel, stoppeMedien, zeigeZeitleiste } from "./medien.js";
import { ladeLeisten, platzVon } from "./spielerleiste.js";
import { fehlerWeg, nochmalVersuchen, zeigeFehler } from "./status.js";
import { uhrAus } from "./uhr.js";
import { istZeit, spiel } from "./zustand.js";

async function zeigeSong() {
  zeige("replayButton", false);
  stoppeMedien();
  if (await ladeLeisten()) {
    const s = spiel.zeit.song;
    const box = el("div", "song-karte");
    const text = el("div");
    text.append(el("span", "", s?.title ?? "–"), el("small", "", s?.artist ?? ""));
    box.append(el("b", "", s?.jahr ?? "?"), text);
    $("correctAnswer").replaceChildren(box);
  } else $("correctAnswer").replaceChildren();
  $("answers").replaceChildren();
  zeige("korrekturHint", false);
  $("nextButton").textContent = weiterText();
  uhrAus();
  versteckeFrage();
  zeige("reveal");
}

// Gezeigt wird der erste richtige Tipp, sonst der letzte
function wichtigsterTipp(tipps) {
  return tipps.find((t) => t.points > 0) || tipps.find((t) => t.is_correct) || tipps.at(-1);
}

function offeneKarte(jemandRichtig) {
  const text = jemandRichtig ? "zu langsam" : "keine Antwort";
  return { karte: el("div", "antwort offen"), pose: null, text, zeichen: "–" };
}

// Ein Tipp auf die Karte wertet die Antwort um
function beantworteteKarte(a) {
  const klasse = (a.is_correct ? "richtig" : "falsch") + (a.overridden ? " korrigiert" : "");
  const karte = el("button", "antwort " + klasse);
  karte.type = "button";
  karte.title = a.is_correct ? "Als falsch werten" : "Als richtig werten";
  karte.onclick = () => korrigiere(a.answer_id, !a.is_correct);
  return {
    karte,
    pose: a.is_correct ? "sieg" : "daneben",
    text: a.text + (spiel.runde.step_count > 1 ? ` · Stufe ${a.step}` : ""),
    zeichen: a.is_correct ? `+${a.points || 0}` : "✗",
  };
}

// Karte eines Spielers: Figur, Antwort, Punkte
function antwortKarte(p, i, players, answers) {
  const tipp = wichtigsterTipp(answers.filter((a) => a.player_id === p.id));
  const { karte, pose, text, zeichen } = tipp
    ? beantworteteKarte(tipp)
    : offeneKarte(answers.some((a) => a.is_correct));
  const platz = players.some((x) => x.score > 0) ? `${platzVon(p, players)}. · ` : "";
  karte.append(
    jubelFigur(p, i, pose),
    avatar(p.display_name),
    el("b", null, p.display_name),
    el("span", "was", text),
    el("span", "icon", zeichen),
    el("span", "gesamt", `${platz}${p.score} Pkt`),
  );
  return karte;
}

export async function zeigeAufloesung() {
  if (istZeit()) return zeigeSong();
  const { data: res, error } = await supabase.rpc("round_results", { p_round_id: spiel.runde.id });
  if (error) {
    zeigeFehler(error);
    nochmalVersuchen(() => {
      if (spiel.runde.revealed_at) zeigeAufloesung();
    });
  } else fehlerWeg();
  $("correctAnswer").replaceChildren(
    el("small", null, "Richtige Antwort"),
    document.createTextNode(res?.solution ?? "–"),
  );
  const { data: players } = await supabase
    .from("players")
    .select("id,display_name,score")
    .eq("lobby_id", spiel.lobby.id)
    .order("joined_at");
  verteileFiguren(players || []);
  $("answers").replaceChildren(...(players || []).map((p, i) => antwortKarte(p, i, players, res?.answers || [])));
  // Umwerten geht immer, nötig ist es praktisch nur bei getippten Antworten
  zeige("korrekturHint", spiel.frage?.answer_mode === "text" && (res?.answers || []).some((a) => !a.is_correct));
  zeige("replayButton", false);
  if (spiel.frage?.quiz_type === "song_facts") zeigeZeitleiste();
  else if (spiel.frage?.quiz_type !== "image") stoppeMedien();
  pixel?.aufdecken();
  uhrAus();
  versteckeFrage();
  aufgeloestSeit = Date.now();
  zeige("reveal");
}

// Bei der Auflösung schaut jede Figur über ihre Antwortkarte wie sonst über die Couch: richtig = Sieg,
// falsch = daneben, ohne Antwort bleibt sie mit dem Rücken zu uns sitzen
const gezeigtePosen = new Map();

export let aufgeloestSeit = 0;

export function vergissPosen() {
  gezeigtePosen.clear();
}

function jubelFigur(p, i, pose) {
  const box = el("span", "ausguck");
  box.setAttribute("aria-hidden", "true");
  if (!spiel.figuren[p.id]) return box;
  const f = baueFigur(spiel.figuren[p.id]);
  const stand = `${spiel.runde.id} ${pose}`;
  box.append(f);
  // Nach einer Korrektur drehen sich nur die um, bei denen sich etwas geändert hat
  if (pose) {
    if (gezeigtePosen.get(p.id) === stand) posiere(f, pose);
    else setTimeout(() => posiere(f, pose), 350 + i * 140);
  }
  gezeigtePosen.set(p.id, stand);
  return box;
}

// Host wertet eine Antwort per Klick um; Punkte werden neu berechnet
async function korrigiere(answerId, richtig) {
  haltWeiterUhr();
  $("nextIn").textContent = `Korrigiert. Weiter mit „${$("nextButton").textContent}“.`;
  const { error } = await supabase.rpc("host_set_correct", { p_answer_id: answerId, p_correct: richtig });
  if (error) return zeigeFehler(error);
  await zeigeAufloesung();
  ladeSpieler();
  sende("rescored");
}
