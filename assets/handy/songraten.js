// Stufen beim Songraten und bei Rapzitaten: bisherige Tipps und Warten auf die nächste Stufe
import { STEP_S, sek } from "../clip.js";
import { $, el } from "../dom.js";
import { wechsleZu } from "./ansicht.js";
import { spiel } from "./zustand.js";

const ERGEBNIS = { correct: ["✓", "ok"], artist: ["~", "fast"], wrong: ["✗", "bad"], skip: ["⏭", "skip"] };

export const ZITAT_STUFE = ["Frei tippen", "4 Antworten", "2 Antworten"];

export function zeigeTipps(tries, zitat = false) {
  for (const id of ["tipps", "tippsWarten"])
    $(id).replaceChildren(
      ...tries.map((t) => {
        const [icon, cls] = ERGEBNIS[t.result] || ERGEBNIS.wrong;
        const li = el("li", cls);
        li.append(
          el("b", null, zitat ? ["Frei", "4er", "2er"][t.step - 1] : sek(STEP_S[t.step - 1])),
          el(
            "span",
            null,
            t.result === "skip" ? "Übersprungen" : t.text + (t.result === "artist" ? " (Künstler stimmt!)" : ""),
          ),
          el("i", null, icon),
        );
        return li;
      }),
    );
}

// Nach Tipp oder Skip: sofort zeigen, wie es stand, dann auf die nächste Stufe warten
export function zeigeStufeWarten(tries, letzteStufe, zitat) {
  zeigeTipps(tries, zitat);
  const last = tries.at(-1)?.result;
  const geloest = tries.some((t) => t.result === "correct");
  $("waitingTitle").textContent = geloest
    ? "Erraten!"
    : last === "skip"
      ? "Übersprungen"
      : last === "artist"
        ? "Fast! Künstler stimmt"
        : "Leider falsch";
  $("waitingText").textContent = geloest
    ? "Gleich kommt die Auflösung."
    : letzteStufe
      ? "Das war die letzte Stufe. Gleich kommt die Auflösung."
      : `Sobald alle getippt oder geskippt haben, ${zitat ? `kommen ${spiel.runde?.step === 1 ? 4 : 2} Antworten zur Auswahl` : "kommt ein längerer Ausschnitt"}.`;
  wechsleZu("waiting");
}
