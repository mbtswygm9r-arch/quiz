// Eingaben zur Frage: Knöpfe, Freitext, Skip
import { hol } from "../db.js";
import { supabase } from "../db-spiel.js";
import { $, el } from "../dom.js";
import { fehlertext } from "../netz.js";
import { ladeListe } from "../vorschlaege.js";
import { zeitKarte } from "../zeitleiste.js";
import { antwortDrin } from "./ansicht.js";
import { lade } from "./runde.js";
import { zeigeStufeWarten } from "./songraten.js";
import { leereVorschlaege, suche } from "./suche.js";
import { spiel } from "./zustand.js";

export function ladeOptionen({ r, zitat }) {
  return hol(
    zitat
      ? supabase.rpc("quote_options", { p_round_id: r.id })
      : supabase
          .from("question_options")
          .select("id,option_text,sort_order")
          .eq("question_id", r.question_id)
          .order("sort_order"),
  );
}

// Die Datenbank meldet „bereits …“, wenn die Antwort schon da ist: auch das zählt als angekommen
export const istAngekommen = (error) => !error || /bereits/.test(error.message);

// Frage vorbei oder Zeit abgelaufen: ein neuer Versuch lohnt nicht
export const istZuSpaet = (error) => /vorbei|abgelaufen/.test(error.message);

// wartet nach Tipp/Skip auf die nächste Stufe, falls die nicht schon läuft
async function stufeFertig({ r, key, zitat }) {
  const { data: tries, error } = await supabase.rpc("my_tries", { p_round_id: r.id });
  if (spiel.gezeigterStand !== key || spiel.runde?.revealed_at) return;
  if (error) {
    spiel.gezeigterStand = null;
    return lade();
  }
  spiel.beantwortet = true;
  $("textAnswer").blur();
  zeigeStufeWarten(tries || [], r.step >= r.step_count, zitat);
}

export function baueSkip(f) {
  const knopf = $("skipButton");
  const { r, key } = f;
  knopf.disabled = false;
  knopf.textContent = r.step < r.step_count ? "Skip ⏭" : "Aufgeben";
  knopf.onclick = async () => {
    knopf.disabled = true;
    $("answerError").textContent = "";
    const { error } = await supabase.rpc("skip_step", { p_round_id: r.id, p_step: r.step });
    if (istAngekommen(error)) return stufeFertig(f);
    if (spiel.gezeigterStand !== key) return;
    $("answerError").textContent = fehlertext(error);
    knopf.disabled = istZuSpaet(error);
  };
}

export function baueEingabe(f) {
  const { r, key, steps, zitat, tippen } = f;
  const songSuche = steps && !zitat;
  spiel.gewaehlt = null;
  leereVorschlaege();
  if (steps && tippen) ladeListe(zitat ? "rapper" : "songs");
  $("textAnswer").oninput = steps
    ? () => {
        spiel.gewaehlt = null;
        suche(zitat);
      }
    : null;
  $("textAnswer").placeholder = zitat ? "Rapper suchen …" : steps ? "Song suchen …" : "Deine Antwort";
  // Mit Vorschlägen ist das Absenden von Hand nur der Notweg
  $("textSubmit").classList.toggle("ghost", steps);
  $("textSubmit").textContent = steps ? "So abschicken" : "Absenden";
  if (!tippen) return;
  const sperre = (an) => {
    $("textAnswer").disabled = an;
    $("textSubmit").disabled = an;
  };
  $("textAnswer").value = "";
  sperre(false);
  $("textForm").onsubmit = async (e) => {
    e.preventDefault();
    const text = $("textAnswer").value.trim();
    if (!text) return;
    sperre(true);
    $("answerError").textContent = "";
    leereVorschlaege();
    const { error } = songSuche
      ? await supabase.rpc("submit_song_guess", {
          p_round_id: r.id,
          p_text: spiel.gewaehlt?.title ?? text,
          p_artist: spiel.gewaehlt?.artist ?? null,
        })
      : await supabase.rpc("submit_text_answer", { p_round_id: r.id, p_text: text });
    if (steps && istAngekommen(error)) return stufeFertig(f);
    if (spiel.gezeigterStand !== key) return;
    if (istAngekommen(error)) {
      $("textAnswer").blur();
      return antwortDrin(error ? "" : text);
    }
    $("answerError").textContent = fehlertext(error);
    if (!istZuSpaet(error)) sperre(false);
  };
}

export function baueOptionen(f, options, karten) {
  const box = $("options");
  box.replaceChildren();
  box.classList.toggle("zeitleiste", Boolean(karten));
  options.forEach((o, i) => {
    const b = el("button", null, o.option_text);
    b.dataset.key = karten ? "+" : ("ABCDEFGH"[i] ?? "");
    b.onclick = () => waehleOption(f, o.id, b);
    box.append(b);
    if (karten?.[i]) box.append(zeitKarte(karten[i]));
  });
}

async function waehleOption({ steps, ...f }, optionId, knopf) {
  const knoepfe = [...$("options").querySelectorAll("button")];
  knoepfe.forEach((x) => {
    x.disabled = true;
    x.classList.toggle("chosen", x === knopf);
  });
  $("answerError").textContent = "";
  const { error } = await supabase.rpc("submit_answer", { p_round_id: f.r.id, p_option_id: optionId });
  if (istAngekommen(error)) return steps ? stufeFertig(f) : antwortDrin(error ? "" : knopf.textContent);
  $("answerError").textContent = fehlertext(error);
  if (!istZuSpaet(error))
    knoepfe.forEach((x) => {
      x.disabled = false;
    });
}
