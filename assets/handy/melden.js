// Schlechte Frage melden: ein Tipp, nochmal tippen nimmt es zurück
import { supabase } from "../db-spiel.js";
import { $ } from "../dom.js";
import { spiel } from "./zustand.js";

let meldeRunde = null;

function zeigeMeldung(an) {
  $("melden").setAttribute("aria-pressed", an);
  $("melden").textContent = an ? "👎 Gemeldet, danke" : "👎 Schlechte Frage";
}

export async function ladeMeldung(r) {
  if (meldeRunde === r.id) return;
  meldeRunde = r.id;
  zeigeMeldung(false);
  const { data } = await supabase
    .from("question_flags")
    .select("question_id")
    .eq("question_id", r.question_id)
    .maybeSingle();
  if (data && meldeRunde === r.id) zeigeMeldung(true);
}

$("melden").onclick = async () => {
  const id = spiel.runde?.id;
  const an = $("melden").getAttribute("aria-pressed") !== "true";
  if (!id) return;
  zeigeMeldung(an);
  $("melden").disabled = true;
  const { error } = await supabase.rpc("flag_question", { p_round_id: id, p_on: an });
  $("melden").disabled = false;
  if (error && meldeRunde === id) {
    zeigeMeldung(!an);
    $("melden").textContent = "Hat nicht geklappt, nochmal tippen";
  }
};
