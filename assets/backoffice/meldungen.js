// Von Spielern gemeldete Fragen
import { supabase } from "../db-admin.js";
import { $, el, setzeText } from "../dom.js";
import { bearbeite } from "./formular.js";
import { TYP_NAME, antwortZeilen, fragen, loesche } from "./fragen.js";

// --- Von Spielern gemeldete Fragen: Text und Antwort erst auf Klick, damit nichts verraten wird ---
const meldungenInfo = (t, cls = "") => setzeText("meldungenStand", t, "klein " + cls);

export async function ladeMeldungen() {
  const { data, error } = await supabase.rpc("admin_flagged_questions");
  $("meldungenListe").replaceChildren();
  if (error) return meldungenInfo("Fehler: " + error.message, "error");
  const gemeldet = (data || [])
    .map((m) => ({ ...m, f: fragen.find((f) => f.id === m.question_id) }))
    .filter((m) => m.f);
  meldungenInfo(
    gemeldet.length
      ? `${gemeldet.length} ${gemeldet.length === 1 ? "Frage" : "Fragen"}. Text und Antwort siehst du erst, wenn du sie aufklappst.`
      : "Noch keine Meldungen.",
  );
  gemeldet.forEach(({ f, flags, players }) => {
    const box = el("div", "frage");
    box.append(
      el("strong", null, `Gemeldet von ${flags} von ${players} ${players === 1 ? "Spieler" : "Spielern"}`),
      el("div"),
      el("span", "tag", TYP_NAME[f.quiz_type] || f.quiz_type),
    );
    const auf = el("details");
    auf.append(el("summary", null, "Frage und Antwort zeigen"), el("p", null, f.display_text), antwortZeilen(f));
    const b0 = el("button", "ghost small", "Bearbeiten");
    b0.onclick = () => bearbeite(f.id);
    auf.append(b0);
    const b1 = el("button", "ghost small", "Behalten");
    b1.onclick = async () => {
      b1.disabled = true;
      const { error } = await supabase.rpc("admin_clear_flags", { p_question_id: f.id });
      if (error) {
        b1.disabled = false;
        return meldungenInfo("Fehler: " + error.message, "error");
      }
      ladeMeldungen();
    };
    const b2 = el("button", "danger small", "Löschen");
    b2.onclick = () => loesche(f.id, meldungenInfo);
    const act = el("div", "actions");
    act.append(b1, b2);
    box.append(auf, act);
    $("meldungenListe").append(box);
  });
}
