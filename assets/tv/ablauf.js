// Spielablauf: Frage laden, Stufen, Pause, auflösen, weiter
import { supabase } from "../db-spiel.js";
import { $, zeige } from "../dom.js";
import { zeigeAufloesung } from "./aufloesung.js";
import { setzeMitspieler, verteileFiguren } from "./couch.js";
import { zeigeEnde } from "./ende.js";
import { zeigeArt, zeigeFragenkopf } from "./frage.js";
import { sende } from "./kanaele.js";
import { startErlauben } from "./lobby.js";
import { fehlRunde, pausiereTon, starteMedien, stoppeMedien, zeigeStufe } from "./medien.js";
import { ladeLeisten, vergissLeisten, zeigeLeisten, zeigeSpielerleiste } from "./spielerleiste.js";
import { fehlerWeg, keinVersuch, nochmalVersuchen, versucheSpaeter, zeigeFehler } from "./status.js";
import { restzeit, stelleUhr, zeigeCountdown } from "./uhr.js";
import { istZeit, spiel } from "./zustand.js";

// Schutz vor doppelten Klicks und Ereignissen: Runde auf dem Schirm, Runde mit fertiger Auflösung, laufende Schritte
export let gezeigteRunde = null;
let aufgeloesteRunde = null;
let loestAuf = false;
let blaettert = false;
let wechseltStufe = false;

let frageNr = 0;
let frageUhr = null;
let weiterUhr = null;

const rundenStand = () => spiel.runde?.id + ":" + spiel.runde?.step;

export async function ladeSpieler() {
  if (!spiel.lobby) return;
  const lobbyId = spiel.lobby.id;
  const stand = rundenStand();
  const { data: players } = await supabase
    .from("players")
    .select("*")
    .eq("lobby_id", lobbyId)
    .order("score", { ascending: false })
    .order("joined_at");
  if (!players || spiel.lobby.id !== lobbyId) return;
  verteileFiguren(players);
  if (!spiel.runde) setzeMitspieler(players);
  spiel.spielerDa = players.length > 0;
  startErlauben();
  if (!spiel.runde) return zeigeSpielerleiste(players);
  const fortschritt = await ladeFortschritt(players.length);
  if (!fortschritt) return;
  if (istZeit()) zeigeLeisten(fortschritt.fertig);
  else zeigeSpielerleiste(players, fortschritt.fertig);
  // inzwischen läuft eine andere Frage oder Stufe: das Ergebnis gilt nicht mehr
  if (stand !== rundenStand()) return;
  $("revealButton").disabled = Boolean(spiel.runde.revealed_at);
  if (spiel.runde.revealed_at) return zeigeAufgeloest();
  if (players.length) await geheWeiterWennFertig(fortschritt);
}

// Wer ist mit der laufenden Frage oder Stufe fertig? null, wenn die Antwort nicht zur aktuellen Stufe passt
async function ladeFortschritt(anzahl) {
  if (istZeit()) {
    const { data } = await supabase.from("player_answers").select("player_id").eq("round_id", spiel.runde.id);
    const fertig = new Set(data?.map((a) => a.player_id));
    return { fertig, geloest: false, alleFertig: fertig.size === anzahl };
  }
  const { data } = await supabase.rpc("round_progress", { p_round_id: spiel.runde.id });
  if (!data || data.step !== spiel.runde.step) return null;
  const fertig = new Set(data.done_ids);
  return {
    fertig,
    geloest: data.correct > 0,
    alleFertig: spiel.runde.step_count > 1 ? data.done >= data.players : fertig.size === anzahl,
  };
}

async function geheWeiterWennFertig({ geloest, alleFertig }) {
  if (loestAuf) return;
  // die erste richtige Antwort beendet die Frage, auch in der Pause (nicht im Modus Zeitleiste)
  if (geloest) return loeseAuf();
  if (wechseltStufe || !alleFertig) return;
  if (spiel.runde.step_count > 1) {
    // in der Pause nicht zur nächsten Stufe springen, das passiert beim Weitermachen
    if (spiel.pausiert) return;
    if (spiel.runde.step < spiel.runde.step_count) return naechsteStufe();
  }
  await loeseAuf();
}

export function haltFrageUhr() {
  clearInterval(frageUhr);
}

export function haltWeiterUhr() {
  clearInterval(weiterUhr);
}

export function vergissAblauf() {
  haltFrageUhr();
  haltWeiterUhr();
  keinVersuch();
  spiel.runde = spiel.frage = spiel.zeit = gezeigteRunde = aufgeloesteRunde = null;
  frageNr = 0;
  spiel.pausiert = loestAuf = wechseltStufe = blaettert = false;
  $("quiz").classList.remove("pausiert");
  $("pauseButton").textContent = "Pause";
  zeige("reveal", false);
}

async function naechsteStufe() {
  if (!spiel.runde || wechseltStufe || spiel.runde.revealed_at) return;
  wechseltStufe = true;
  // vor dem Aufruf merken: die Echtzeit kann runde.step schon vor der Antwort erhöhen
  const before = spiel.runde.step;
  try {
    const { data, error } = await supabase.rpc("next_step", { p_round_id: spiel.runde.id });
    if (error) throw error;
    spiel.runde = { ...spiel.runde, ...data };
    if (spiel.runde.step === before) return loeseAuf();
    zeigeStufe();
    starteMedien();
    starteFrageUhr();
    ladeSpieler();
    fehlerWeg();
  } catch (e) {
    zeigeFehler(e);
    nochmalVersuchen(starteFrageUhr);
  } finally {
    wechseltStufe = false;
  }
}

function ladeSpaeter(e) {
  zeigeFehler(e);
  versucheSpaeter(ladeFrage);
}

// Lädt die aktive Runde. Rendert nur neu, wenn es wirklich eine neue Runde ist.
export async function ladeFrage() {
  if (!spiel.lobby) return;
  const { data: r, error: rundeFehlt } = await supabase
    .from("rounds")
    .select("*")
    .eq("lobby_id", spiel.lobby.id)
    .eq("status", "active")
    .order("started_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  if (rundeFehlt) return ladeSpaeter(rundeFehlt);
  if (!r) {
    const { data: l } = await supabase.from("lobbies").select("*").eq("id", spiel.lobby.id).single();
    if (l?.status === "finished") zeigeEnde();
    return;
  }
  if (r.id === gezeigteRunde) {
    spiel.runde = { ...spiel.runde, ...r };
    return zeigeAufgeloest();
  }
  // gezeigteRunde sperrt die Auflösung, bis die Frage fertig aufgebaut ist
  gezeigteRunde = aufgeloesteRunde = r.id;
  spiel.runde = r;
  loestAuf = false;
  spiel.pausiert = false;
  haltFrageUhr();
  haltWeiterUhr();
  const { data: q, error } = await supabase.from("questions").select("*").eq("id", r.question_id).single();
  if (error) {
    gezeigteRunde = null;
    return ladeSpaeter(error);
  }
  fehlerWeg();
  const { count } = await supabase
    .from("rounds")
    .select("id", { count: "exact", head: true })
    .eq("lobby_id", spiel.lobby.id);
  frageNr = count ?? 0;
  spiel.frage = q;
  zeigeFragenkopf(count);
  zeigeArt();
  starteMedien();
  if (istZeit() && !r.revealed_at) {
    vergissLeisten();
    ladeLeisten();
  }
  $("reveal").classList.add("hidden");
  $("nextButton").disabled = false;
  $("nextButton").textContent = weiterText();
  $("revealButton").disabled = Boolean(r.revealed_at);
  zeige("lobby", false);
  zeige("quiz");
  zeigePause(r.paused_remaining_s != null);
  if (r.revealed_at) {
    await zeigeAufloesung();
    if (!spiel.pausiert) starteWeiterUhr();
  } else {
    aufgeloesteRunde = null;
    starteFrageUhr();
  }
  ladeSpieler();
}

function starteFrageUhr() {
  haltFrageUhr();
  zeige("clock");
  const tick = async () => {
    const remaining = restzeit();
    zeigeCountdown(remaining);
    sende("time", { remaining });
    if (spiel.pausiert) return;
    // Antworten auch ohne Realtime-Ereignis bemerken (das Abo ist erst Sekunden nach dem Laden aktiv)
    if (remaining > 0 && remaining % 3 === 0) ladeSpieler();
    if (remaining <= 0 && !wechseltStufe) {
      haltFrageUhr();
      if (spiel.runde && !spiel.runde.revealed_at && !loestAuf) {
        if (spiel.runde.step_count > 1 && spiel.runde.step < spiel.runde.step_count) await naechsteStufe();
        else await loeseAuf();
      }
    }
  };
  tick();
  frageUhr = setInterval(tick, 1000);
}

export function zeigePause(on) {
  spiel.pausiert = on;
  $("pauseButton").textContent = on ? "Weiter" : "Pause";
  $("quiz").classList.toggle("pausiert", on);
  if (on) $("nextIn").textContent = "Pausiert";
  pausiereTon(on);
}

export async function pausiere(broadcast) {
  if (!spiel.runde || spiel.pausiert) return;
  zeigePause(true);
  haltWeiterUhr();
  if (broadcast) sende("pause");
  if (!spiel.runde.revealed_at) {
    const { data, error } = await supabase.rpc("pause_round", { p_round_id: spiel.runde.id });
    if (error) return zeigeFehler(error);
    spiel.runde = { ...spiel.runde, ...data };
    zeigeCountdown(restzeit());
    sende("time", { remaining: restzeit() });
  }
}

export async function setzeFort(broadcast) {
  if (!spiel.runde || !spiel.pausiert) return;
  if (broadcast) sende("resume");
  if (!spiel.runde.revealed_at) {
    const before = spiel.runde.paused_remaining_s;
    const { data, error } = await supabase.rpc("resume_round", { p_round_id: spiel.runde.id });
    if (error) return zeigeFehler(error);
    spiel.runde = { ...spiel.runde, ...data };
    if (before != null && data.ends_at) stelleUhr(new Date(Date.parse(data.ends_at) - before * 1000).toISOString());
    zeigePause(false);
    starteFrageUhr();
    fehlerWeg();
    if (istZeit() || spiel.runde.step_count > 1 || fehlRunde === spiel.runde.id) {
      starteMedien(500);
      ladeSpieler();
    }
  } else {
    zeigePause(false);
    starteWeiterUhr();
  }
}

// Nach der letzten Frage folgt der Endstand statt einer weiteren Frage
function istLetzteFrage() {
  return istZeit()
    ? Boolean(spiel.zeit?.round_id === spiel.runde?.id && spiel.zeit.fertig)
    : frageNr >= (spiel.lobby?.question_count ?? 3);
}

function weiterInText(t) {
  return `${istLetzteFrage() ? "Endstand" : istZeit() ? "Nächster Song" : "Nächste Frage"} in ${t} Sekunden …`;
}

function starteWeiterUhr() {
  haltWeiterUhr();
  let t = 8;
  $("nextIn").textContent = weiterInText(t);
  weiterUhr = setInterval(() => {
    if (spiel.pausiert) return;
    t--;
    $("nextIn").textContent = weiterInText(t);
    if (t <= 0) {
      haltWeiterUhr();
      naechsteFrage();
    }
  }, 1000);
}

export const weiterText = () => (istLetzteFrage() ? "Zum Endstand" : istZeit() ? "Nächster Song" : "Nächste Frage");

// Die Datenbank löst bei der ersten richtigen Antwort selbst auf, der Fernseher zieht nach
export function zeigeAufgeloest() {
  if (spiel.runde?.revealed_at) loeseAuf();
}

export async function loeseAuf() {
  if (!spiel.runde || loestAuf || aufgeloesteRunde === spiel.runde.id) return;
  loestAuf = true;
  haltFrageUhr();
  $("revealButton").disabled = true;
  try {
    const { data, error } = await supabase.rpc("reveal_round", { p_round_id: spiel.runde.id });
    if (error) throw error;
    spiel.runde = { ...spiel.runde, ...data };
    aufgeloesteRunde = spiel.runde.id;
    sende("revealed");
    await zeigeAufloesung();
    ladeSpieler();
    if (spiel.pausiert) zeigePause(false);
    starteWeiterUhr();
  } catch (e) {
    zeigeFehler(e);
    $("revealButton").disabled = false;
    nochmalVersuchen(() => {
      if (spiel.runde.revealed_at) loeseAuf();
      else if (!loestAuf) starteFrageUhr();
    });
  }
  loestAuf = false;
}

export async function naechsteFrage() {
  if (!spiel.lobby || blaettert) return;
  blaettert = true;
  haltFrageUhr();
  haltWeiterUhr();
  stoppeMedien();
  try {
    const { data, error } = await supabase.rpc("next_question", {
      p_lobby_id: spiel.lobby.id,
      p_after_round_id: spiel.runde?.id ?? null,
    });
    if (error) {
      zeigeFehler(error);
      return nochmalVersuchen(() => {
        if (!spiel.pausiert) naechsteFrage();
      });
    }
    fehlerWeg();
    if (!data || !data.id) return zeigeEnde();
    if (data.id !== gezeigteRunde) stelleUhr(data.started_at);
    await ladeFrage();
  } finally {
    blaettert = false;
  }
}

// Spiel vorzeitig beenden: zweimal tippen, damit es nicht aus Versehen passiert
let sicherTimer = null;

export function fragNach(an) {
  clearTimeout(sicherTimer);
  $("endButton").classList.toggle("sicher", an);
  $("endButton").textContent = an ? "Wirklich beenden?" : "Spiel beenden";
  if (an) sicherTimer = setTimeout(() => fragNach(false), 4000);
}

export async function beendeSpiel() {
  if (!$("endButton").classList.contains("sicher")) return fragNach(true);
  fragNach(false);
  const { error } = await supabase.rpc("end_lobby", { p_code: spiel.lobby.code });
  if (error) return zeigeFehler(error);
  zeigeEnde();
}
