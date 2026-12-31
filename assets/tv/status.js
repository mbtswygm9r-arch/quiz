// Statuszeile oben und neue Versuche nach Fehlern
import { $ } from "../dom.js";
import { fehlertext } from "../netz.js";
import { spiel } from "./zustand.js";

export function zeigeStatus(t, c = "") {
  const s = $("status");
  s.textContent = t;
  s.className = "status " + c;
}

// Fehler verständlich in die Statuszeile schreiben
export function zeigeFehler(e) {
  zeigeStatus("Fehler: " + fehlertext(e), "error");
}

// Nach einem WLAN-Aussetzer von selbst weitermachen, solange noch dieselbe Frage läuft
let versuch = null;

export function keinVersuch() {
  clearTimeout(versuch);
}

export function versucheSpaeter(f) {
  keinVersuch();
  versuch = setTimeout(f, 2000);
}

export function nochmalVersuchen(f) {
  const id = spiel.runde?.id;
  versucheSpaeter(() => {
    if (spiel.runde?.id === id) f();
  });
}

export function fehlerWeg() {
  if ($("status").classList.contains("error")) zeigeStatus("");
}
