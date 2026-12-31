// Nächste Runde: Der Fernseher legt eine neue Lobby an, das Handy zieht von selbst mit um
import { hol } from "../db.js";
import { supabase } from "../db-spiel.js";
import { $ } from "../dom.js";
import { istNetzfehler } from "../netz.js";
import { holeSpieler } from "./daten.js";
import { spiel } from "./zustand.js";

const HOECHSTENS_SPAETER_MS = 12 * 3600e3;

let alteLobby = null;
let versucht = null;
let ziehtUm = false;

// Neueste Lobby desselben Fernsehers, null wenn es seit dieser keine offene gibt
async function findeNaechsteLobby() {
  alteLobby ??= await hol(supabase.from("lobbies").select("host_user_id,created_at").eq("id", spiel.lobbyId).single());
  const neu = await hol(
    supabase
      .from("lobbies")
      .select("id,code,status,created_at")
      .eq("host_user_id", alteLobby.host_user_id)
      .order("created_at", { ascending: false })
      .limit(1)
      .maybeSingle(),
  );
  if (!neu || neu.id === spiel.lobbyId || neu.status === "finished") return null;
  const spaeter = Date.parse(neu.created_at) - Date.parse(alteLobby.created_at);
  return spaeter > 0 && spaeter < HOECHSTENS_SPAETER_MS ? neu : null;
}

export async function sucheNeueRunde() {
  if (ziehtUm || document.visibilityState !== "visible" || $("finished").classList.contains("hidden")) return;
  ziehtUm = true;
  try {
    const neu = await findeNaechsteLobby();
    if (!neu || versucht === neu.id + neu.status) return;
    const ich = await holeSpieler();
    if (!ich) return;
    const { error } = await supabase.rpc("join_lobby", { p_code: neu.code, p_display_name: ich.display_name });
    // z. B. „Das Quiz läuft bereits“: nicht alle paar Sekunden neu versuchen
    if (error) {
      if (!istNetzfehler(error)) versucht = neu.id + neu.status;
      return;
    }
    const ziel = new URL(neu.status === "waiting" ? "join.html" : "session-v2.html", location.href);
    ziel.searchParams.set("lobby", neu.code);
    location.replace(ziel);
  } catch (e) {
    console.warn("Suche nach der nächsten Runde:", e.message);
  } finally {
    ziehtUm = false;
  }
}
