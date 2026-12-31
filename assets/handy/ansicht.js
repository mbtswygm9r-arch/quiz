// Welche Ansicht zu sehen ist, dazu Countdown und Pause
import { $, zeige } from "../dom.js";
import { haengeBildUm, schaerfeBild } from "./bild.js";
import { spiel } from "./zustand.js";

let zeitRunde = null;
let zeitMax = 0;

export function zeigeCountdown(sec) {
  $("countdown").textContent = sec;
  // Gesamtzeit = höchster Wert, den der Host in dieser Runde gesendet hat (mind. 1)
  if (zeitRunde !== spiel.runde?.id) {
    zeitRunde = spiel.runde?.id;
    zeitMax = 0;
  }
  zeitMax = Math.max(zeitMax, sec, 1);
  $("timebar").style.setProperty("--p", Math.max(0, Math.min(1, sec / zeitMax)));
  if (spiel.runde && !spiel.runde.revealed_at) schaerfeBild(sec);
  $("countdown").parentElement.classList.toggle("urgent", sec <= 10);
  $("timebar").classList.toggle("urgent", sec <= 10);
}

// Es ist immer genau eine Ansicht zu sehen; pausieren lässt sich nur im laufenden Spiel
const ANSICHTEN = ["loading", "question", "waiting", "result", "finished"];
const IM_SPIEL = ["question", "waiting", "result"];

export function wechsleZu(ansicht) {
  document.body.classList.remove("tippt");
  for (const a of ANSICHTEN) zeige(a, a === ansicht);
  const imSpiel = IM_SPIEL.includes(ansicht);
  zeige("pauseButton", imSpiel);
  if (imSpiel) haengeBildUm(ansicht);
}

// Die richtige Antwort löst sofort auf: ein schon gezeigtes Ergebnis nicht wieder verdecken
export function antwortDrin(tipp) {
  spiel.beantwortet = true;
  $("waitingText").textContent = `${tipp ? `Dein Tipp: ${tipp}. ` : ""}Warte auf die Auflösung …`;
  if (!spiel.runde?.revealed_at) {
    wechsleZu("waiting");
  }
}

export function zeigePause(on) {
  spiel.pausiert = on;
  $("pauseButton").textContent = spiel.pausiert ? "Weiter" : "Pause";
  $("pauseButton").classList.toggle("ghost", !spiel.pausiert);
}
