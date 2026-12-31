// Echtzeit: Änderungen der Datenbank und Nachrichten der Handys
import { $ } from "../dom.js";
import { horche, sendeAuf, steuerkanal } from "../echtzeit.js";
import {
  gezeigteRunde,
  ladeFrage,
  ladeSpieler,
  naechsteFrage,
  pausiere,
  setzeFort,
  zeigeAufgeloest,
  zeigePause,
} from "./ablauf.js";
import { aufgeloestSeit } from "./aufloesung.js";
import { sendeFiguren, waehleFigur } from "./couch.js";
import { endeSeit, zeigeEnde } from "./ende.js";
import { bereit, nochmalSpielen } from "./lobby.js";
import { nochmal } from "./medien.js";
import { spiel } from "./zustand.js";

export function sende(action, daten) {
  return sendeAuf(spiel.steuerkanal, action, daten);
}

// Erst kurz nach der Auflösung und dem Endstand reagieren: Vorher hat noch niemand das Ergebnis gesehen
const WEITER_AB_MS = 2500;
const REVANCHE_AB_MS = 3000;

const NACHRICHTEN = {
  pause: () => pausiere(false),
  resume: () => setzeFort(false),
  replay: nochmal,
  start() {
    if (bereit) $("startQuiz").click();
  },
  weiter({ runde }) {
    if (!spiel.runde?.revealed_at || runde !== spiel.runde.id || Date.now() - aufgeloestSeit <= WEITER_AB_MS) return;
    if (spiel.pausiert) zeigePause(false);
    naechsteFrage();
  },
  revanche() {
    if (Date.now() - endeSeit > REVANCHE_AB_MS) nochmalSpielen();
  },
  "figur?": sendeFiguren,
  figur: waehleFigur,
};

export function abonniere() {
  const id = spiel.lobby.id;
  horche("lobby-" + id, { event: "*", table: "players", filter: `lobby_id=eq.${id}` }, ladeSpieler);
  horche("rounds-" + id, { event: "*", table: "rounds", filter: `lobby_id=eq.${id}` }, uebernimmRunde);
  horche("answers-" + id, { event: "INSERT", table: "player_answers" }, (p) => {
    if (p.new.round_id === spiel.runde?.id) ladeSpieler();
  });
  horche("lobby-status-" + id, { event: "UPDATE", table: "lobbies", filter: `id=eq.${id}` }, uebernimmLobby);
  spiel.steuerkanal = steuerkanal(id, NACHRICHTEN);
}

// Updates der aktuellen Runde (Auflösung, Pause) nur übernehmen, nicht neu laden
function uebernimmRunde({ new: neu }) {
  if (neu?.id && neu.id === gezeigteRunde) {
    spiel.runde = { ...spiel.runde, ...neu };
    return zeigeAufgeloest();
  }
  if (neu?.status === "active") ladeFrage();
}

function uebernimmLobby({ new: neu }) {
  if (neu.id !== spiel.lobby.id) return;
  spiel.lobby = { ...spiel.lobby, ...neu };
  if (neu.status === "finished") zeigeEnde();
}

// Beitritte auch bemerken, wenn das Echtzeit-Ereignis ausbleibt
setInterval(() => {
  if (spiel.lobby?.status === "waiting" && !spiel.runde) ladeSpieler();
}, 3000);
