// Leiste unten: alle Spieler auf der Couch oder, im Modus Zeitleiste, ihre Karten
import { supabase } from "../db-spiel.js";
import { $, el } from "../dom.js";
import { baueFigur } from "../figuren.js";
import { jahre } from "../zeitleiste.js";
import { zeigeAufloesung } from "./aufloesung.js";
import { avatar } from "./couch.js";
import { fehlerWeg, nochmalVersuchen, zeigeFehler } from "./status.js";
import { spiel } from "./zustand.js";

// ---------- Alle Spieler auf der Couch ----------
// Gleiche Punkte = gleicher Platz
export const platzVon = (p, players) => 1 + players.filter((o) => o.score > p.score).length;

// Unten auf der Couch: jede Figur von hinten, davor Name und Punkte; ein Haken, sobald geantwortet ist.
// Die Plätze bleiben stehen, damit die Figuren beim Nachladen nicht aus dem Takt kommen.
const sitze = new Map();

function baueSitz(figur) {
  const sitz = el("li", "sitz");
  sitz.dataset.fig = figur;
  const box = el("span", "ausguck");
  box.setAttribute("aria-hidden", "true");
  if (figur) box.append(baueFigur(figur));
  sitz.append(box, el("b"), el("span", "pts"), el("span", "state", "✓"));
  return sitz;
}

// fertig = IDs der Spieler, die geantwortet haben
export function zeigeSitze(players, fertig) {
  const reihe = [...players]
    .sort((a, b) => (a.joined_at < b.joined_at ? -1 : 1))
    .map((p) => {
      const figur = spiel.figuren[p.id] ?? "";
      if (sitze.get(p.id)?.dataset.fig !== figur) sitze.set(p.id, baueSitz(figur));
      const sitz = sitze.get(p.id);
      sitz.querySelector("b").textContent = p.display_name;
      sitz.querySelector(".pts").textContent = `${p.score} Pkt`;
      sitz.classList.toggle("done", !spiel.runde.revealed_at && fertig.has(p.id));
      return sitz;
    });
  const bisher = [...$("playerStatus").children];
  if (reihe.length !== bisher.length || reihe.some((s, i) => s !== bisher[i]))
    $("playerStatus").replaceChildren(...reihe);
}

// ---------- Zeitleisten aller Spieler ----------
let fertigeSpieler = new Set();
let leistenBild = "";

export function vergissLeisten() {
  fertigeSpieler = new Set();
  leistenBild = "";
}

export async function ladeLeisten() {
  const id = spiel.runde.id;
  const offen = !spiel.runde.revealed_at;
  const { data, error } = await supabase.rpc("timeline_state", { p_lobby_id: spiel.lobby.id });
  if (spiel.runde?.id !== id || offen !== !spiel.runde.revealed_at) return false;
  if (error) {
    zeigeFehler(error);
    nochmalVersuchen(offen ? ladeLeisten : zeigeAufloesung);
    return false;
  }
  fehlerWeg();
  spiel.zeit = data;
  zeigeLeisten();
  return true;
}

export function zeigeLeisten(fertig) {
  if (fertig) fertigeSpieler = fertig;
  // Stand gehört zu einer anderen Runde oder ist noch von vor der Auflösung
  if (
    !spiel.zeit ||
    spiel.zeit.round_id !== spiel.runde?.id ||
    Boolean(spiel.zeit.song) !== Boolean(spiel.runde.revealed_at)
  )
    return;
  const bild = JSON.stringify([spiel.zeit, [...fertigeSpieler]]);
  if (bild === leistenBild) return;
  leistenBild = bild;
  const offen = !spiel.runde.revealed_at;
  const meiste = Math.max(...spiel.zeit.players.map((p) => p.cards.length));
  $("leisten").replaceChildren(
    ...spiel.zeit.players.map((p) => {
      const li = el("li", offen && fertigeSpieler.has(p.id) ? "fertig" : !offen && p.tipp?.richtig ? "richtig" : null);
      const reihe = jahre(p.cards);
      if (!offen && !p.tipp?.richtig)
        reihe.append(el("span", "daneben", p.tipp ? `✗ ${p.tipp.text}` : "– keine Antwort"));
      li.append(
        avatar(p.name),
        el("span", "name", p.name),
        el("span", "zahl" + (p.cards.length === meiste ? " vorn" : ""), `${p.cards.length}/${spiel.zeit.target}`),
        reihe,
        el("span", "state", offen ? (fertigeSpieler.has(p.id) ? "✓" : "⏳") : ""),
      );
      return li;
    }),
  );
}
