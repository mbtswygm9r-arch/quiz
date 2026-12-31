// Countdown und Abgleich mit der Uhr des Servers
import { $, zeige } from "../dom.js";
import { pixel } from "./medien.js";
import { STUFEN_ZEIT_S, ZITAT_ZEIT_S, istZitat, spiel } from "./zustand.js";

// Abstand Serveruhr - lokale Uhr in ms, geschätzt bei jeder frisch angelegten Runde
let uhrVersatz = Number(localStorage.getItem("quiz_host_clock_offset") || 0);

export function zeigeCountdown(sec) {
  $("countdown").textContent = sec;
  const total =
    spiel.runde?.step_count > 1
      ? (istZitat() ? ZITAT_ZEIT_S : STUFEN_ZEIT_S)[(spiel.runde.step || 1) - 1]
      : (spiel.lobby?.time_limit_s ?? 40);
  $("timebar").style.setProperty("--p", Math.max(0, Math.min(1, sec / total)));
  if (!spiel.runde?.revealed_at) pixel?.schaerfer(1 - sec / total);
  const urgent = sec <= 10 && !spiel.runde?.revealed_at;
  $("clock").classList.toggle("urgent", urgent);
  $("timebar").classList.toggle("urgent", urgent);
}

export function stelleUhr(serverIso) {
  if (!serverIso) return;
  uhrVersatz = Date.parse(serverIso) - Date.now();
  localStorage.setItem("quiz_host_clock_offset", String(uhrVersatz));
}

function serverZeit() {
  return Date.now() + uhrVersatz;
}

export function restzeit() {
  if (!spiel.runde) return 0;
  if (spiel.runde.paused_remaining_s != null) return spiel.runde.paused_remaining_s;
  if (!spiel.runde.ends_at) return 0;
  return Math.max(0, Math.ceil((Date.parse(spiel.runde.ends_at) - serverZeit()) / 1000));
}

export function uhrAus() {
  $("timebar").style.setProperty("--p", 0);
  $("clock").classList.remove("urgent");
  $("timebar").classList.remove("urgent");
  zeige("clock", false);
}
