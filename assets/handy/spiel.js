// Spielseite auf dem Handy: Start, Knöpfe und Echtzeit
import { meldeAn } from "../db-spiel.js";
import { $ } from "../dom.js";
import { horche, steuerkanal } from "../echtzeit.js";
import { bleibWach } from "../geraet.js";
import { zeigeCountdown, zeigePause } from "./ansicht.js";
import { findeLobby, holeSpieler, sende } from "./daten.js";
import { zeigeErgebnis } from "./ergebnis.js";
import { sucheNeueRunde } from "./naechste-runde.js";
import { abgleich, lade } from "./runde.js";
import { spiel } from "./zustand.js";

function schaltePause() {
  zeigePause(!spiel.pausiert);
  sende(spiel.pausiert ? "pause" : "resume");
}

$("nochmalButton").onclick = () => {
  const b = $("nochmalButton");
  b.disabled = true;
  setTimeout(() => (b.disabled = false), 1500);
  sende("replay");
};

// Weiterblättern vom Sofa aus; der Knopf kommt erst, wenn alle die Auflösung lesen konnten
$("weiterButton").onclick = () => {
  $("weiterButton").disabled = true;
  sende("weiter", { runde: spiel.runde?.id });
};

$("revancheButton").onclick = () => {
  $("revancheButton").disabled = true;
  $("revancheText").textContent = "Gleich geht’s weiter …";
  sende("revanche");
  setTimeout(() => {
    $("revancheButton").disabled = false;
    $("revancheText").textContent = "Noch nichts passiert? Dann am TV auf „Nochmal spielen“ klicken.";
  }, 6000);
};

// Ohne Echtzeit (gesperrt im WLAN, Funkloch) zählt das Handy selbst herunter
const STILLE_MS = 2500;
function zaehleSelbst() {
  const r = spiel.runde;
  const laeuft = r?.ends_at && !r.revealed_at && !spiel.pausiert && !$("question").classList.contains("hidden");
  if (!laeuft || Date.now() - spiel.letzteZeit < STILLE_MS) return;
  const gesamt = Math.ceil((Date.parse(r.ends_at) - Date.parse(r.started_at)) / 1000);
  const rest = Math.ceil((Date.parse(r.ends_at) - Date.now()) / 1000);
  zeigeCountdown(Math.max(0, Math.min(rest, gesamt)));
}

async function starte() {
  // ohne Verbindung beim Öffnen weiter versuchen
  for (;;) {
    try {
      await meldeAn();
      if (!(await findeLobby())) return window.quizBereit?.();
      // Anderes Handy oder anderer Browser: hier sitzt noch niemand, also erst beitreten
      if (!(await holeSpieler())) return location.replace("join.html" + location.search);
      break;
    } catch (e) {
      console.warn("Start fehlgeschlagen:", e.message);
      await new Promise((r) => setTimeout(r, 3000));
    }
  }
  window.quizBereit?.();
  bleibWach();
  await lade();
  gleicheRegelmaessigAb();
  abonniere();
  $("pauseButton").onclick = schaltePause;
}

function gleicheRegelmaessigAb() {
  setInterval(zaehleSelbst, 1000);
  setInterval(abgleich, 4000);
  document.addEventListener("visibilitychange", abgleich);
  setInterval(sucheNeueRunde, 4000);
  document.addEventListener("visibilitychange", sucheNeueRunde);
}

const NACHRICHTEN = {
  time({ remaining }) {
    spiel.letzteZeit = Date.now();
    zeigeCountdown(remaining);
    if (!spiel.runde) ladeNach();
  },
  neu: sucheNeueRunde,
  pause: () => zeigePause(true),
  resume: () => zeigePause(false),
  // Host hat eine Bewertung korrigiert
  rescored() {
    if (!spiel.runde?.revealed_at) return;
    zeigeErgebnis(spiel.runde).catch(() => {
      spiel.ergebnisRunde = null;
    });
  },
};

// Uhr läuft, aber keine Frage da: das Datenbank-Ereignis kam vor dem fertigen Abo
let laedtNach = false;
async function ladeNach() {
  if (laedtNach) return;
  laedtNach = true;
  await lade();
  laedtNach = false;
}

function abonniere() {
  const id = spiel.lobbyId;
  horche("rounds-" + id, { event: "*", table: "rounds", filter: `lobby_id=eq.${id}` }, lade);
  horche("lobby-" + id, { event: "UPDATE", table: "lobbies", filter: `id=eq.${id}` }, (p) => {
    if (p.new.status === "finished") lade();
  });
  spiel.steuerkanal = steuerkanal(id, NACHRICHTEN);
}

starte();
