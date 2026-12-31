// Bestenliste: gewertete Spiele entfernen, Namen ändern
import { supabase } from "../db-admin.js";
import { $, el, setzeText, zeige } from "../dom.js";

// --- Bestenliste: gewertete Spiele entfernen, Namen ändern ---
const spieleInfo = (t, cls = "") => setzeText("spieleMeldung", t, "klein " + cls);

export async function ladeSpiele() {
  const [spiele, liste] = await Promise.all([supabase.rpc("admin_games"), supabase.rpc("leaderboard")]);
  const error = spiele.error || liste.error;
  if (error) return spieleInfo("Fehler: " + error.message, "error");
  const gespielt = spiele.data || [];
  const namen = liste.data?.players || [];
  $("nameAlt").replaceChildren(...namen.map((p) => new Option(p.name, p.name_key)));
  zeige("nameForm", namen.length > 0);
  if (!gespielt.length) spieleInfo("Noch kein gewertetes Spiel. Gezählt wird ab zwei Spielern.");
  $("spieleListe").replaceChildren(
    ...gespielt.map((s) => {
      const box = el("div", "frage");
      const wann = new Date(s.finished_at).toLocaleString("de-DE", { dateStyle: "medium", timeStyle: "short" });
      box.append(
        el("strong", null, `${wann} · ${s.questions} Fragen`),
        el("p", null, s.players.map((p) => `${p.name} ${p.score}`).join(" · ")),
      );
      const weg = el("button", "danger small", "Nicht werten");
      weg.onclick = async () => {
        if (!confirm("Dieses Spiel aus der Bestenliste nehmen?")) return;
        weg.disabled = true;
        const { error } = await supabase.rpc("admin_delete_game", { p_lobby_id: s.lobby_id });
        if (error) {
          weg.disabled = false;
          return spieleInfo("Fehler: " + error.message, "error");
        }
        spieleInfo("Spiel entfernt.", "success");
        ladeSpiele();
      };
      const act = el("div", "actions");
      act.append(weg);
      box.append(act);
      return box;
    }),
  );
}

$("nameForm").onsubmit = async (e) => {
  e.preventDefault();
  const { error } = await supabase.rpc("admin_rename_player", { p_from: $("nameAlt").value, p_to: $("nameNeu").value });
  if (error) return spieleInfo("Fehler: " + error.message, "error");
  $("nameNeu").value = "";
  spieleInfo("Name geändert.", "success");
  ladeSpiele();
};
