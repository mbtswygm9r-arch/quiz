// Stufen beim Songraten und bei Rapzitaten: bisherige Tipps und Songsuche
import { STEP_S, sek } from "../clip.js";
import { $, el, zeige } from "../dom.js";
import { sucheSongs } from "../songsuche.js";
import { wechsleZu } from "./ansicht.js";
import { spiel } from "./zustand.js";

let suchTimer = null;
let suchNr = 0;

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

export function leereVorschlaege() {
  clearTimeout(suchTimer);
  suchNr++;
  $("vorschlaege").replaceChildren();
  zeige("vorschlaege", false);
}

export function suchen() {
  leereVorschlaege();
  const begriff = $("textAnswer").value.trim();
  if (begriff.length < 2) return;
  const my = suchNr;
  suchTimer = setTimeout(async () => {
    const treffer = await sucheSongs(begriff);
    if (my !== suchNr || !treffer?.length) return;
    $("vorschlaege").replaceChildren(
      ...treffer.map((t) => {
        const b = el("button");
        b.type = "button";
        b.append(el("b", null, t.title), el("span", null, t.artist));
        b.onclick = () => {
          spiel.gewaehlt = t;
          $("textAnswer").value = `${t.title} – ${t.artist}`;
          leereVorschlaege();
          $("textAnswer").blur();
        };
        return b;
      }),
    );
    zeige("vorschlaege");
  }, 300);
}
