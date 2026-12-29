// Leiste unten: Punkte aller Spieler oder, im Modus Zeitleiste, ihre Karten
import { supabase } from "../db-spiel.js";
import { $, el } from "../dom.js";
import { jahre } from "../zeitleiste.js";
import { zeigeAufloesung } from "./aufloesung.js";
import { avatar } from "./couch.js";
import { fehlerWeg, nochmalVersuchen, zeigeFehler } from "./status.js";
import { spiel } from "./zustand.js";

// ---------- Leiste mit allen Spielern und Punkten ----------
// Gleiche Punkte = gleicher Platz
export const platzVon = (p, players) => 1 + players.filter((o) => o.score > p.score).length;

// fertig = IDs der Spieler, die geantwortet haben; ohne laufende Frage gibt es keinen Haken
export function zeigeSpielerleiste(players, fertig) {
  const offen = fertig && !spiel.runde.revealed_at;
  const mitPlatz = spiel.runde?.revealed_at && players.some((p) => p.score > 0);
  $("playerStatus").replaceChildren(
    ...players.map((p) => {
      const da = offen && fertig.has(p.id);
      const li = el("li", da ? "done" : null);
      if (mitPlatz) li.append(el("span", "rank", `${platzVon(p, players)}.`));
      li.append(avatar(p.display_name), el("span", null, p.display_name), el("span", "pts", `${p.score} Pkt`));
      if (offen) li.append(el("span", "state", da ? "✓" : "⏳"));
      return li;
    }),
  );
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
