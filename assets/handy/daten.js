// Zugriff auf Datenbank und Steuerkanal
import { hol } from "../db.js";
import { supabase } from "../db-spiel.js";
import { $, el } from "../dom.js";
import { sendeAuf } from "../echtzeit.js";
import { spiel } from "./zustand.js";

export function sende(action, daten = {}) {
  sendeAuf(spiel.steuerkanal, action, daten);
}

export async function findeLobby() {
  const code = (new URLSearchParams(location.search).get("lobby") || "").trim().toUpperCase();
  const data = await hol(supabase.from("lobbies").select("id").eq("code", code).maybeSingle());
  spiel.lobbyId = data?.id;
  if (spiel.lobbyId) return true;
  const a = el("a", null, "Code neu eingeben");
  a.href = "join.html";
  $("loading").replaceChildren("Diese Lobby gibt es nicht. ", a);
}

export async function holeSpieler() {
  const {
    data: { session },
  } = await supabase.auth.getSession();
  return hol(
    supabase
      .from("players")
      .select("id,display_name")
      .eq("lobby_id", spiel.lobbyId)
      .eq("user_id", session.user.id)
      .maybeSingle(),
  );
}

export async function ladeZiel() {
  if (spiel.ziel === undefined)
    spiel.ziel =
      (await hol(supabase.from("lobbies").select("*").eq("id", spiel.lobbyId).single())).timeline_target ?? null;
}

export async function ladeLeiste() {
  const [p, z] = await Promise.all([holeSpieler(), hol(supabase.rpc("timeline_state", { p_lobby_id: spiel.lobbyId }))]);
  return { ...z, ich: z.players.find((x) => x.id === p?.id) };
}
