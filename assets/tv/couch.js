// Figuren auf der Couch: wer sitzt wo, wer hat welche Figur
import { $, el } from "../dom.js";
import { FIGUREN, REIHENFOLGE, baueFigur, begruesse, bild, dreheWeg, ladeVor } from "../figuren.js";
import { ladeSpieler } from "./ablauf.js";
import { sende } from "./kanaele.js";
import { bereit, merke } from "./lobby.js";
import { spiel } from "./zustand.js";

const AV_COLORS = ["#ea5a2b", "#cb9ace", "#fcb116", "#4fa39a", "#fcebd3", "#fa5a3e"];

export function avatar(name) {
  const a = el("span", "avatar", (name || "?").trim().charAt(0).toUpperCase() || "?");
  let h = 0;
  for (const c of name || "") h = (h * 31 + c.charCodeAt(0)) >>> 0;
  a.style.setProperty("--av", AV_COLORS[h % AV_COLORS.length]);
  // Mit Figur zeigt der Kreis deren Kopf statt der Initiale
  const f = figurVonName.get(name);
  if (f) {
    a.textContent = "";
    a.dataset.figur = f;
    a.style.backgroundImage = `url("${bild(f, "vorn")}")`;
  }
  return a;
}

// ---------- Lobby auf der Couch ----------
// Mitte der Sitzplätze auf der 1536 px breiten Bühne, je nach Anzahl der Figuren
export const PLAETZE = [[765], [624, 910], [480, 767, 1054], [335, 624, 910, 1196]];

export let mitspieler = [];

ladeVor();

$("startFiguren").append(...REIHENFOLGE.slice(0, 4).map(baueFigur));

const figurVonName = new Map();

const freieFiguren = () => REIHENFOLGE.filter((f) => !Object.values(spiel.figuren).includes(f));

export function verteileFiguren(players) {
  const ohne = [...players].sort((a, b) => (a.joined_at < b.joined_at ? -1 : 1)).filter((p) => !spiel.figuren[p.id]);
  let neu = false;
  const reserviert = Object.entries(spiel.stamm)
    .filter(([id]) => !players.some((p) => p.user_id === id))
    .map(([, f]) => f);
  for (const p of ohne) {
    const frei = freieFiguren();
    const f = frei.includes(spiel.stamm[p.user_id])
      ? spiel.stamm[p.user_id]
      : (frei.find((x) => !reserviert.includes(x)) ?? frei[0]);
    if (f) {
      spiel.figuren[p.id] = f;
      neu = true;
    }
  }
  for (const p of players) figurVonName.set(p.display_name, spiel.figuren[p.id]);
  if (neu) {
    merke();
    sendeFiguren();
  }
}

export function sendeFiguren() {
  sende("figuren", { figuren: spiel.figuren, bereit });
}

// Wunsch von einem Handy: gilt nur in der Lobby und nur, wenn die Figur noch frei ist
export async function waehleFigur({ spieler, figur }) {
  if (!mitspieler.some((p) => p.id === spieler)) await ladeSpieler();
  if (
    spiel.lobby.status === "waiting" &&
    FIGUREN[figur] &&
    mitspieler.some((p) => p.id === spieler) &&
    freieFiguren().includes(figur)
  ) {
    spiel.figuren[spieler] = figur;
    merke();
    verteileFiguren(mitspieler);
    zeigeFiguren();
  }
  sendeFiguren();
}

// Figuren von hinten; wer beigetreten ist, dreht sich um. n = Zahl der Plätze auf der Couch
export function setzeFiguren(box, liste, dabei, n) {
  // Freie Plätze zeigen die Figur, die der nächste Gast ohne eigene Wahl bekommt
  const frei = freieFiguren();
  const wer = Array.from({ length: n }, (_, i) => (dabei[i] && spiel.figuren[dabei[i].id]) || frei.shift());
  while (box.children.length > n) box.lastChild.remove();
  wer.forEach((id, i) => {
    const alt = box.children[i];
    if (!alt) box.append(baueFigur(id));
    else if (alt.dataset.figur !== id) alt.replaceWith(baueFigur(id));
    const f = box.children[i];
    f.style.setProperty("--x", PLAETZE[n - 1][i]);
    if (i >= dabei.length) dreheWeg(f);
    else if (!f.classList.contains("da")) begruesse(f);
  });
  const alt = new Set([...liste.children].map((li) => li.dataset.id));
  liste.replaceChildren(
    ...dabei.map((p, i) => {
      const li = el("li", alt.has(p.id) ? null : "neu");
      li.dataset.id = p.id;
      li.style.setProperty("--x", PLAETZE[n - 1][i]);
      li.append(el("span", "name", p.display_name));
      return li;
    }),
  );
}

export function setzeMitspieler(players) {
  if (JSON.stringify(players) === JSON.stringify(mitspieler)) return;
  mitspieler = players;
  zeigeFiguren();
}

// Kommen mehr als erwartet, rücken sie nach
export function zeigeFiguren() {
  const max = PLAETZE.length;
  const dabei = mitspieler.slice(0, max);
  const n = Math.max(spiel.spielerzahl, dabei.length);
  setzeFiguren($("figuren"), $("players"), dabei, n);
  const weitere = mitspieler.slice(max).map((p) => p.display_name);
  $("dabei").textContent = !mitspieler.length
    ? `Noch niemand da. ${spiel.spielerzahl === 1 ? "Ein Platz ist" : spiel.spielerzahl + " Plätze sind"} frei.`
    : mitspieler.length < n
      ? `${mitspieler.length} von ${n} sind da`
      : weitere.length
        ? `Außerdem dabei: ${weitere.join(", ")}`
        : "Alle da, es kann losgehen!";
}

export function vergissFiguren() {
  mitspieler = [];
  spiel.figuren = {};
  figurVonName.clear();
  $("figuren").replaceChildren();
  $("players").replaceChildren();
}
