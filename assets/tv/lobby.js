// Lobby: erstellen, wiederherstellen, noch einmal spielen
import { meldeAn, neueLobby, supabase } from "../db-spiel.js";
import { $, zeige } from "../dom.js";
import { istNetzfehler } from "../netz.js";
import { ladeFrage, ladeSpieler, vergissAblauf } from "./ablauf.js";
import { vergissPosen } from "./aufloesung.js";
import { PLAETZE, mitspieler, sendeFiguren, vergissFiguren, zeigeFiguren } from "./couch.js";
import { MAX_FRAGEN, gewaehlt, ladeBestand, levelFilter, mixSumme, mixWerte, modus } from "./einstellungen.js";
import { vergissAuswertung, zeigeEnde } from "./ende.js";
import { abonniere, sende } from "./kanaele.js";
import { vergissMedien } from "./medien.js";
import { vergissLeisten } from "./spielerleiste.js";
import { zeigeFehler, zeigeStatus } from "./status.js";
import { stelleUhr } from "./uhr.js";
import { spiel } from "./zustand.js";

function zeigeQr(url) {
  const box = $("qr");
  box.replaceChildren();
  if (typeof qrcode !== "function") return box.classList.add("hidden");
  const qr = qrcode(0, "M");
  qr.addData(url);
  qr.make();
  box.innerHTML = qr.createSvgTag({ cellSize: 8, margin: 0, scalable: true });
}

function zeigeLobby() {
  $("lobbyCode").textContent = spiel.lobby.code;
  $("codeInfo").textContent = "Lobby-Code " + spiel.lobby.code;
  const u = new URL("join.html", location.href);
  u.search = "";
  u.searchParams.set("lobby", spiel.lobby.code);
  $("joinLink").textContent = u;
  zeigeQr(u.toString());
  const h = new URL(location.href);
  h.searchParams.set("lobby", spiel.lobby.code);
  history.replaceState(null, "", h);
  zeige("start", false);
  const m = merker();
  const wunsch = Number(m.spieler || new URLSearchParams(location.search).get("spieler"));
  if (wunsch >= 1 && wunsch <= PLAETZE.length) spiel.spielerzahl = wunsch;
  spiel.figuren = m.figuren || {};
  spiel.stamm = m.stamm || spiel.stamm;
  $("spielerzahl").querySelector(`[value="${spiel.spielerzahl}"]`).checked = true;
  zeigeSchritt(m.schritt === "code" ? "code" : "einstellungen");
  zeigeFiguren();
}

// Schritt und Spielerzahl überstehen einen Reload; gemerkt wird nur die aktuelle Lobby
function merker() {
  try {
    const m = JSON.parse(localStorage.getItem("quiz_host_lobby"));
    return m?.code === spiel.lobby.code ? m : {};
  } catch (e) {
    return {};
  }
}

export function merke() {
  localStorage.setItem(
    "quiz_host_lobby",
    JSON.stringify({
      code: spiel.lobby.code,
      schritt: $("lobby").dataset.schritt,
      spieler: spiel.spielerzahl,
      figuren: spiel.figuren,
      stamm: spiel.stamm,
    }),
  );
}

export function zeigeSchritt(s) {
  $("lobby").dataset.schritt = s;
  merke();
  // Verdeckte Knöpfe sollen auch per Tastatur nicht erreichbar sein
  document.querySelector(".einstellungen").inert = s === "code";
  document.querySelector(".beitritt").inert = $("startQuiz").inert = s !== "code";
  pruefeBereit();
}

export function aendereSpielerzahl(anzahl) {
  spiel.spielerzahl = anzahl;
  merke();
  zeigeFiguren();
  pruefeBereit();
}

// bereit: Alle sind da, dann darf auch ein Handy das Quiz starten
export let bereit = false;

export function pruefeBereit() {
  const jetzt =
    !$("startQuiz").disabled && $("lobby").dataset.schritt === "code" && mitspieler.length >= spiel.spielerzahl;
  if (jetzt !== bereit) {
    bereit = jetzt;
    sendeFiguren();
  }
}

let erstellt = false;

export async function erstelleLobby() {
  if (erstellt) return;
  erstellt = true;
  try {
    spiel.lobby = await neueLobby();
    zeigeLobby();
    zeige("lobby");
    abonniere();
    zeigeStatus("Lobby bereit", "success");
  } catch (e) {
    zeigeFehler(e);
  } finally {
    erstellt = false;
  }
}

// Nochmal spielen: neue Lobby mit denselben Einstellungen, direkt beim QR-Code. Die Handys suchen nach dem
// Endstand selbst nach der neuen Lobby desselben Fernsehers; „neu“ auf dem Steuerkanal beschleunigt das nur.
export async function nochmalSpielen() {
  if (erstellt || $("end").classList.contains("hidden")) return;
  erstellt = true;
  $("nochmalSpielen").disabled = true;
  try {
    const neu = await neueLobby();
    await Promise.race([sende("neu"), new Promise((r) => setTimeout(r, 800))]);
    const { data: alle } = await supabase.from("players").select("*").eq("lobby_id", spiel.lobby.id);
    for (const p of alle || []) if (spiel.figuren[p.id]) spiel.stamm[p.user_id] = spiel.figuren[p.id];
    const alteKanaele = [...supabase.getChannels()];
    raeumeAuf();
    spiel.lobby = neu;
    localStorage.setItem(
      "quiz_host_lobby",
      JSON.stringify({ code: neu.code, schritt: "code", spieler: spiel.spielerzahl, figuren: {}, stamm: spiel.stamm }),
    );
    zeigeLobby();
    zeige("end", false);
    zeige("lobby");
    abonniere();
    ladeBestand();
    // erst jetzt abmelden: Ohne einen offenen Kanal schließt die Bibliothek die Verbindung, auch für die neuen
    for (const k of alteKanaele) supabase.removeChannel(k);
    zeigeStatus("Lobby bereit", "success");
  } catch (e) {
    zeigeFehler(e);
  } finally {
    erstellt = false;
    $("nochmalSpielen").disabled = false;
  }
}

// Alles vergessen, was zum letzten Spiel gehört
function raeumeAuf() {
  vergissAblauf();
  vergissMedien();
  vergissFiguren();
  vergissLeisten();
  vergissPosen();
  vergissAuswertung();
  spiel.steuerkanal = null;
  spiel.spielerDa = bereit = false;
}

// Nach einem Reload die Lobby aus der URL wieder aufnehmen
export async function stelleWiederHer(codeParam) {
  try {
    const uid = await meldeAn();
    const { data: l, error } = await supabase
      .from("lobbies")
      .select("*")
      .eq("code", codeParam.toUpperCase())
      .maybeSingle();
    if (error) throw error;
    if (!l) return zeigeStatus("Lobby " + codeParam + " nicht gefunden.", "error");
    if (l.host_user_id !== uid) return zeigeStatus("Du bist nicht der Host dieser Lobby.", "error");
    spiel.lobby = l;
    zeigeLobby();
    abonniere();
    if (l.status === "waiting") {
      zeige("lobby");
      ladeSpieler();
      zeigeStatus("Lobby wiederhergestellt", "success");
      return;
    }
    if (l.status === "finished") return zeigeEnde();
    await ladeFrage();
    zeigeStatus("Quiz wiederhergestellt", "success");
  } catch (e) {
    zeigeFehler(e);
    if (istNetzfehler(e)) setTimeout(() => stelleWiederHer(codeParam), 3000);
  }
}

// Fenster aus Versehen geschlossen: Auf dem Startbild lässt sich das laufende Spiel wieder öffnen
export async function bieteFortsetzen() {
  let code;
  try {
    code = JSON.parse(localStorage.getItem("quiz_host_lobby"))?.code;
  } catch (e) {}
  const {
    data: { session },
  } = await supabase.auth.getSession();
  if (!code || !session) return;
  const { data: l } = await supabase
    .from("lobbies")
    .select("status,host_user_id,created_at")
    .eq("code", code)
    .maybeSingle();
  if (
    l?.status !== "running" ||
    l.host_user_id !== session.user.id ||
    Date.now() - Date.parse(l.created_at) > 12 * 3600e3
  )
    return;
  $("fortsetzen").href = "?lobby=" + encodeURIComponent(code);
  zeige("fortsetzen");
}

export function startErlauben() {
  const n = mixSumme();
  const mixOk = modus() === "zeitleiste" || (n >= 1 && n <= MAX_FRAGEN);
  $("weiterZumCode").disabled = !mixOk;
  $("startQuiz").disabled = !mixOk || !spiel.spielerDa || spiel.lobby?.status !== "waiting";
  pruefeBereit();
}

export async function starteSpiel() {
  $("startQuiz").disabled = true;
  const zeitleiste = modus() === "zeitleiste";
  const levels = levelFilter();
  const { data, error } = await supabase.rpc(zeitleiste ? "start_timeline" : "start_lobby", {
    p_code: spiel.lobby.code,
    p_time_limit_s: Number(gewaehlt("timeLimit")) || 40,
    ...(zeitleiste
      ? { p_target: Number(gewaehlt("ziel")) || 10 }
      : { p_question_count: mixSumme(), p_type_counts: mixWerte() }),
    ...(levels && { p_song_levels: levels }),
  });
  if (error) {
    zeigeFehler(error);
    startErlauben();
    return;
  }
  spiel.lobby = data;
  const { data: r } = await supabase
    .from("rounds")
    .select("started_at")
    .eq("lobby_id", spiel.lobby.id)
    .eq("status", "active")
    .maybeSingle();
  stelleUhr(r?.started_at);
  zeige("lobby", false);
  ladeFrage();
}
