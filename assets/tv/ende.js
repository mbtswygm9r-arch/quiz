// Endstand, Statistik und ewige Bestenliste
import { meldeAn, supabase } from "../db-spiel.js";
import { $, el, zeige } from "../dom.js";
import { posiere } from "../figuren.js";
import { istNetzfehler } from "../netz.js";
import { baueBestenliste, baueStatistik } from "../statistik.js";
import { haltFrageUhr, haltWeiterUhr } from "./ablauf.js";
import { PLAETZE, avatar, setzeFiguren, verteileFiguren } from "./couch.js";
import { stoppeMedien } from "./medien.js";
import { platzVon } from "./spielerleiste.js";
import { fehlerWeg, zeigeFehler, zeigeStatus } from "./status.js";
import { istZeit, spiel } from "./zustand.js";

export let endeSeit = 0;

export async function zeigeEnde() {
  const lobbyId = spiel.lobby.id;
  const nochmal = () =>
    setTimeout(() => {
      if (spiel.lobby.id === lobbyId) zeigeEnde();
    }, 2000);
  if ($("end").classList.contains("hidden")) endeSeit = Date.now();
  haltFrageUhr();
  haltWeiterUhr();
  stoppeMedien();
  zeige("lobby", false);
  zeige("quiz", false);
  zeige("end");
  const { data: players, error } = await supabase
    .from("players")
    .select("*")
    .eq("lobby_id", spiel.lobby.id)
    .order("score", { ascending: false });
  if (spiel.lobby.id !== lobbyId) return;
  if (error) {
    zeigeFehler(error);
    return nochmal();
  }
  // Zeitleiste: gewonnen hat, wer die meisten Karten hat
  const karten = new Map();
  if (istZeit()) {
    const { data, error } = await supabase.rpc("timeline_state", { p_lobby_id: spiel.lobby.id });
    if (spiel.lobby.id !== lobbyId) return;
    if (error) {
      zeigeFehler(error);
      return nochmal();
    }
    for (const p of data.players) karten.set(p.id, p.cards.length);
  }
  fehlerWeg();
  verteileFiguren(players || []);
  const top = (players || []).filter((p) => p.score === players[0].score).map((p) => p.display_name);
  $("winner").textContent = !top.length
    ? "Kein Sieger."
    : top.length === 1
      ? `${top[0]} gewinnt!`
      : `${top.slice(0, -1).join(", ")} und ${top.at(-1)} gewinnen!`;
  $("finalScores").replaceChildren(
    ...(players || []).map((p) => {
      const rank = platzVon(p, players);
      const n = karten.get(p.id);
      const li = el("li", "platz" + rank);
      li.append(
        el("span", "rank", rank),
        avatar(p.display_name),
        el("span", "name", p.display_name),
        el("span", "pts", n === undefined ? `${p.score} Pkt` : `${n} ${n === 1 ? "Karte" : "Karten"}`),
      );
      return li;
    }),
  );
  zeigeSiegerCouch(players || []);
  zeigeAuswertung();
}

// Auf der Couch sitzt jeder wieder mit der Figur aus der Lobby: Sieger feiern, die anderen drehen sich nach ihrer Pose wieder zum Fernseher
function zeigeSiegerCouch(players) {
  const couch = [...players].sort((a, b) => (a.joined_at < b.joined_at ? -1 : 1)).slice(0, PLAETZE.length);
  if (couch.length) setzeFiguren($("endFiguren"), $("endNamen"), couch, couch.length);
  couch.forEach((p, i) => {
    const sieg = p.score === players[0].score;
    posiere($("endFiguren").children[i], sieg ? "sieg" : "daneben", !sieg);
  });
}

// ---------- Statistik und ewige Bestenliste ----------
// Nach dem Endstand wechseln sich die drei Ansichten ab, bis jemand eine auswählt
const ANSICHTEN = ["endstand", "statistik", "bestenliste"];

let wechsel = null;
let ausgewertet = false;

function zeigeAnsicht(a) {
  document
    .querySelectorAll("#end [data-ansicht]")
    .forEach((n) => n.classList.toggle("hidden", n.dataset.ansicht !== a));
  document.querySelectorAll("#endAnsichten button").forEach((b) => {
    const an = b.dataset.zeigt === a;
    b.setAttribute("aria-pressed", an);
    b.classList.toggle("ghost", !an);
  });
}

export function vergissAuswertung() {
  clearInterval(wechsel);
  ausgewertet = false;
  zeige("endAnsichten", false);
  zeigeAnsicht("endstand");
}

async function zeigeAuswertung() {
  if (ausgewertet) return;
  ausgewertet = true;
  const lobbyId = spiel.lobby.id;
  const [stat, liste] = await Promise.all([
    supabase.rpc("game_stats", { p_lobby_id: spiel.lobby.id }),
    supabase.rpc("leaderboard"),
  ]);
  if (spiel.lobby.id !== lobbyId) return;
  if (stat.error || liste.error) {
    // der Endstand steht auch ohne Auswertung; nur bei Funkloch lohnt ein neuer Versuch
    console.warn("Auswertung fehlt:", (stat.error || liste.error).message);
    ausgewertet = false;
    if (istNetzfehler(stat.error || liste.error))
      setTimeout(() => {
        if (spiel.lobby.id === lobbyId) zeigeAuswertung();
      }, 3000);
    return;
  }
  $("statistik").replaceChildren(...baueStatistik(stat.data));
  $("bestenliste").replaceChildren(...baueBestenliste(liste.data, stat.data));
  zeigeAnsicht("endstand");
  zeige("endAnsichten");
  let i = 0;
  clearInterval(wechsel);
  wechsel = setInterval(() => zeigeAnsicht(ANSICHTEN[++i % ANSICHTEN.length]), 12000);
}

$("endAnsichten").onclick = (e) => {
  const a = e.target.dataset.zeigt;
  if (a) {
    clearInterval(wechsel);
    zeigeAnsicht(a);
  }
};

// Auf dem Startbild lässt sich die Bestenliste auch ohne Spiel ansehen
$("zeigeListe").onclick = async (e) => {
  e.preventDefault();
  const offen = $("startListe").classList.contains("hidden");
  if (offen) {
    try {
      await meldeAn();
      const { data, error } = await supabase.rpc("leaderboard");
      if (error) throw error;
      $("startListe").replaceChildren(...baueBestenliste(data));
      zeigeStatus("");
    } catch (e) {
      return zeigeFehler(e);
    }
  }
  zeige("startListe", offen);
  document.querySelector("#start .titel").classList.toggle("hidden", offen);
  $("zeigeListe").textContent = offen ? "Bestenliste schließen" : "Bestenliste";
};
