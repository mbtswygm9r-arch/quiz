// Fragen laden, durchsuchen, löschen
import { supabase } from "../db-admin.js";
import { $, el, setzeText } from "../dom.js";
import { LEVEL } from "../schwierigkeit.js";
import { ladeSpiele } from "./bestenliste.js";
import { bearbeite } from "./formular.js";
import { ladeMeldungen } from "./meldungen.js";

export const TYP_NAME = {
  multiple_choice: "Textfrage",
  image: "Bilderrätsel",
  music: "Musik",
  music_steps: "Songraten ab 0,5 s",
  quote: "Rapzitat",
  song_facts: "Songwissen",
};

export const meldung = (t, cls) => setzeText("meldung", t, cls);

export let fragen = [];

export async function ladeFragen() {
  const { data, error } = await supabase.rpc("admin_questions");
  if (error) return meldung("Fehler: " + error.message, "error");
  fragen = data || [];
  $("wissenBauen").textContent = fragen.some((f) => f.quiz_type === "song_facts")
    ? "Fragen abgleichen"
    : "Fragen erzeugen";
  zeigeListe();
  ladeMeldungen();
  ladeSpiele();
}

export function antwortZeilen(f) {
  const opts = el("div", "optionen");
  if (f.answer_mode === "text")
    (f.answers.length
      ? f.answers.map((a) => (f.artist || f.song_title ? `${a} – ${f.artist || f.song_title}` : a))
      : ["(keine richtige Antwort hinterlegt)"]
    ).forEach((t) => opts.appendChild(el("div", "klein korrekt", "✓ " + t)));
  else
    f.options.forEach((o) =>
      opts.appendChild(
        el("div", "klein" + (o.is_correct ? " korrekt" : ""), `${o.is_correct ? "✓" : "•"} ${o.option_text}`),
      ),
    );
  return opts;
}

// Bei Tausenden Songs nicht alles auf einmal zeigen
const SEITENLAENGE = 100;
let sichtbar = SEITENLAENGE;

// Alle Suchwörter müssen vorkommen: in Text, Antworten, Künstler, Song oder Schwierigkeit
function passtZu(suche) {
  const worte = suche.toLowerCase().split(/\s+/);
  return (f) => {
    const text = [
      f.display_text,
      f.artist,
      f.song_title,
      LEVEL[f.difficulty - 1],
      ...(f.answers || []),
      ...(f.options || []).map((o) => o.option_text),
    ]
      .join(" ")
      .toLowerCase();
    return worte.every((w) => text.includes(w));
  };
}

function fragenKarte(f) {
  const box = el("div", "frage");
  const musik = f.quiz_type === "music" || f.quiz_type === "music_steps";
  box.append(el("strong", null, f.display_text), el("div"));
  box.append(
    el(
      "span",
      "tag" + (musik ? " music" : ""),
      (TYP_NAME[f.quiz_type] || f.quiz_type) + (musik ? ` · ${f.media_type || "?"}` : ""),
    ),
  );
  if (f.quiz_type === "image" && !f.image_url && !f.media_url) box.append(el("span", "tag fehlt", "Bild fehlt"));
  box.append(el("span", "tag", f.answer_mode === "text" ? "Freitext" : "Multiple Choice"));
  if (f.quiz_type === "music_steps") {
    const l = el("span", "tag", LEVEL[f.difficulty - 1] ?? "ohne Schwierigkeit");
    l.dataset.level = f.difficulty ?? "";
    box.append(l);
  }
  const aendern = el("button", "ghost small", "Bearbeiten");
  const weg = el("button", "danger small", "Löschen");
  const act = el("div", "actions");
  aendern.onclick = () => bearbeite(f.id);
  weg.onclick = () => loesche(f.id);
  act.append(aendern, weg);
  box.append(antwortZeilen(f), act);
  return box;
}

function zeigeListe() {
  const liste = $("liste");
  liste.replaceChildren();
  $("listeSuche").classList.toggle("hidden", !fragen.length);
  $("listeStand").textContent = "";
  if (!fragen.length) {
    liste.appendChild(el("p", null, "Noch keine Fragen."));
    return;
  }
  const suche = $("listeSuche").value.trim();
  const passend = suche ? fragen.filter(passtZu(suche)) : fragen;
  $("listeStand").textContent = suche ? `${passend.length} von ${fragen.length} Fragen` : `${fragen.length} Fragen`;
  liste.append(...passend.slice(0, sichtbar).map(fragenKarte));
  if (passend.length > sichtbar) {
    const mehr = el("button", "ghost", `Weitere anzeigen (${passend.length - sichtbar})`);
    mehr.onclick = () => {
      sichtbar += SEITENLAENGE;
      zeigeListe();
    };
    liste.appendChild(mehr);
  }
}

$("listeSuche").oninput = () => {
  sichtbar = SEITENLAENGE;
  zeigeListe();
};

export async function loesche(id, info = meldung) {
  if (!confirm("Frage wirklich löschen?")) return;
  const { error } = await supabase.rpc("admin_delete_question", { p_question_id: id });
  if (error) return info("Fehler: " + error.message, "error");
  info("Frage gelöscht.", "success");
  ladeFragen();
}
