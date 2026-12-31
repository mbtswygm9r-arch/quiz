// Modus Zeitleiste: Song in die eigenen Karten einsortieren
import { supabase } from "../db-spiel.js";
import { $, el, zeige } from "../dom.js";
import { fehlertext } from "../netz.js";
import { einsortieren, jahre, platzText } from "../zeitleiste.js";
import { wechsleZu } from "./ansicht.js";
import { istAngekommen, istZuSpaet } from "./antworten.js";
import { ladeLeiste } from "./daten.js";
import { zeigeStand } from "./ergebnis.js";
import { spiel } from "./zustand.js";

export async function zeigeEinsortieren(r, key) {
  const { ich, target } = await ladeLeiste();
  if (spiel.gezeigterStand !== key || spiel.beantwortet || !ich) return;
  const karten = ich.cards;
  const legen = $("legenButton");
  $("qPill").textContent = `${karten.length} von ${target} Karten`;
  $("questionText").textContent = "Wann kam dieser Song raus?";
  $("ansage").textContent = "Hör auf den Fernseher und tippe auf den Platz, an den der Song gehört.";
  $("questionText").classList.remove("zitat");
  zeige("zitatFrage", false);
  zeige("textForm", false);
  zeige("options");
  zeige("stufenKnoepfe");
  zeige("nochmalButton");
  zeige("skipButton", false);
  zeige("legenButton");
  let platz = null;
  legen.disabled = true;
  legen.textContent = "Tippe auf einen Platz";
  $("options").classList.add("zeitleiste");
  $("options").replaceChildren(
    ...einsortieren(karten, (n) => {
      platz = n;
      legen.disabled = false;
      legen.textContent = `${platzText(karten, n).replace(/^./, (c) => c.toUpperCase())} einsortieren`;
    }),
  );
  legen.onclick = async () => {
    const knoepfe = [legen, ...$("options").querySelectorAll("button")];
    knoepfe.forEach((b) => {
      b.disabled = true;
    });
    $("answerError").textContent = "";
    const { error } = await supabase.rpc("submit_timeline", { p_round_id: r.id, p_platz: platz });
    if (spiel.gezeigterStand !== key || spiel.runde?.revealed_at) return;
    if (istAngekommen(error)) {
      spiel.beantwortet = true;
      zeigeKarteLiegt();
      return;
    }
    $("answerError").textContent = fehlertext(error);
    if (!istZuSpaet(error))
      knoepfe.forEach((b) => {
        b.disabled = false;
      });
  };
  spiel.fertigerStand = key;
  wechsleZu("question");
  scrollTo(0, 0);
}

export function zeigeKarteLiegt() {
  $("waitingTitle").textContent = "Karte liegt";
  $("waitingText").textContent = "Warte auf die Auflösung …";
  wechsleZu("waiting");
  scrollTo(0, 0);
}

export async function zeigeKartenErgebnis(r) {
  const { ich, song } = await ladeLeiste();
  if (spiel.runde?.id !== r.id || !ich) return;
  spiel.ergebnisRunde = r.id;
  const t = ich.tipp;
  $("resultText").textContent = !t ? "Keine Antwort abgegeben." : t.richtig ? "✓ Karte gewonnen!" : "✗ Leider falsch.";
  $("resultText").className = !t ? "" : t.richtig ? "richtig" : "falsch";
  $("result").className = "card state " + (!t ? "" : t.richtig ? "ok" : "bad");
  $("solution").textContent = song ? `${song.jahr}: ${song.title} – ${song.artist}` : "–";
  if (t && !t.richtig) $("solution").append(el("p", "info", "Dein Platz: " + t.text));
  $("solution").append(jahre(ich.cards));
  wechsleZu("result");
  scrollTo(0, 0);
  await zeigeStand();
}
