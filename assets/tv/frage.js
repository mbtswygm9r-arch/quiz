// Darstellung der laufenden Frage
import { supabase } from "../db-spiel.js";
import { $, el, zeige } from "../dom.js";
import { LEVEL } from "../schwierigkeit.js";
import { ARTEN } from "../fragearten.js";
import { zeigeStufe } from "./medien.js";
import { istZeit, istZitat, spiel } from "./zustand.js";

export function zeigeFragenkopf(nummer) {
  $("questionNumber").textContent = nummer;
  $("questionTotal").textContent = spiel.lobby.question_count ?? 3;
  $("questionText").textContent = istZeit() ? "Wann kam dieser Song raus?" : spiel.frage.display_text;
  $("quiz").classList.toggle("zeit", istZeit());
  zeige("leisten", istZeit());
  $("questionWort").textContent = istZeit() ? "Song" : "Frage";
  zeige("zitatFrage", istZitat());
  $("questionText").classList.toggle("zitat", istZitat());
  zeigeStufe();
  const level = spiel.frage.quiz_type === "music_steps" && !istZeit() ? LEVEL[spiel.frage.difficulty - 1] : null;
  zeige("levelInfo", Boolean(level));
  $("levelInfo").textContent = level ?? "";
  $("levelInfo").dataset.level = spiel.frage.difficulty ?? "";
}

// Frageart als Schild; beim ersten Mal steht dazu, wie sie funktioniert
const REGEL = {
  zeitleiste: "Sortiert den Song auf dem Handy in eure Zeitleiste ein. Liegt er richtig, gehört die Karte euch.",
  multiple_choice: "Tippt auf dem Handy. Die erste richtige Antwort holt die Punkte.",
  image: "Das Bild wird langsam schärfer. Die erste richtige Antwort holt die Punkte.",
  music: "Hört zu und antwortet auf dem Handy. Die erste richtige Antwort holt die Punkte.",
  music_steps: "Vier Ausschnitte, jeder länger als der letzte. Je früher ihr den Song erkennt, desto mehr Punkte.",
  quote: "Erst frei tippen, dann gibt es vier Antworten, dann zwei. Je früher, desto mehr Punkte.",
  song_facts: "Alles rund um Songs, Alben und Jahre. Die erste richtige Antwort holt die Punkte.",
};

const erklaert = new Map();

export function zeigeArt() {
  const art = istZeit() ? "zeitleiste" : spiel.frage.quiz_type;
  const name = !istZeit() && ARTEN[art];
  zeige("artInfo", Boolean(name));
  $("artInfo").textContent = name || "";
  if (!erklaert.has(art)) erklaert.set(art, spiel.runde.id);
  const text =
    !spiel.runde.revealed_at &&
    (erklaert.get(art) === spiel.runde.id
      ? REGEL[art]
      : !istZeit() &&
        spiel.runde.step_count === 1 &&
        spiel.frage.answer_mode === "text" &&
        "Tippt eure Antwort ins Handy. Kleine Tippfehler sind egal.");
  zeige("regel", Boolean(text));
  $("regel").textContent = text || "";
  zeige("auswahl", false);
  if (!istZeit() && spiel.frage.answer_mode === "choice" && !["quote", "song_facts"].includes(art)) zeigeAuswahl();
}

// Antworten zum Mitlesen, mit denselben Buchstaben und Farben wie auf den Handys
export async function zeigeAuswahl() {
  const id = spiel.runde.id;
  if (spiel.runde.revealed_at) return;
  const { data } = await supabase
    .from("question_options")
    .select("id,option_text,sort_order")
    .eq("question_id", spiel.runde.question_id)
    .order("sort_order");
  if (spiel.runde?.id !== id || spiel.runde.revealed_at || !data?.length) return;
  $("auswahl").replaceChildren(
    ...data.map((o, i) => {
      const li = el("li");
      li.append(el("b", null, "ABCDEFGH"[i] ?? ""), el("span", null, o.option_text));
      return li;
    }),
  );
  zeige("auswahl");
}

export function versteckeFrage() {
  zeige("auswahl", false);
  zeige("regel", false);
}

// Lange Texte oder viele Antworten: Inhalt verkleinern, bis alles auf den Fernseher passt
function passeAn() {
  if ($("quiz").classList.contains("hidden")) return;
  const buehne = document.querySelector(".q-stage");
  const rahmen = document.querySelector(".shell");
  const platz = innerHeight * 0.948 + 1;
  const passt = () => rahmen.offsetHeight <= platz;
  let z = 1;
  buehne.style.zoom = "";
  buehne.dataset.figuren = "an";
  // Die Figuren sind Beiwerk: Wird es eng, gehen sie zuerst, damit Frage und Antworten groß bleiben
  if (!passt()) {
    buehne.style.zoom = 0.92;
    if (!passt()) buehne.dataset.figuren = "aus";
    buehne.style.zoom = "";
  }
  while (!passt() && z > 0.6) buehne.style.zoom = z = Math.round((z - 0.04) * 100) / 100;
}

new MutationObserver(passeAn).observe($("quiz"), {
  childList: true,
  subtree: true,
  attributes: true,
  attributeFilter: ["class"],
});

addEventListener("resize", passeAn);
$("media").addEventListener("load", passeAn, true);
document.fonts.ready.then(passeAn);
