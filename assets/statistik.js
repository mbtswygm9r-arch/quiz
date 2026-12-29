// Statistik nach dem Spiel und ewige Bestenliste (game_stats und leaderboard in der DB)
import { el } from "./dom.js";
import { ARTEN } from "./fragearten.js";

const ART_NAME = { ...ARTEN, timeline: "Zeitleiste" };
const PLATZ_AM_TV = 8;
const sekunden = (s) =>
  `${Number(s).toLocaleString("de-DE", { minimumFractionDigits: 1, maximumFractionDigits: 1 })} s`;
const art = (p) => (p.best_type ? (ART_NAME[p.best_type] ?? p.best_type) : "–");

function tabelle(breiten, kopf, zeilen) {
  const t = el("table");
  const spalten = el("colgroup");
  const oben = el("thead");
  const unten = el("tbody");
  const k = el("tr");
  for (const b of breiten) {
    const c = el("col");
    c.style.width = b + "%";
    spalten.append(c);
  }
  for (const [text, links] of kopf) k.append(el("th", links ? "links-buendig" : "", text));
  oben.append(k);
  for (const { cls, werte } of zeilen) {
    const z = el("tr", cls);
    werte.forEach((w, i) => z.append(el("td", kopf[i][1] ? "links-buendig" : "", w)));
    unten.append(z);
  }
  t.append(spalten, oben, unten);
  return t;
}

// Bestwert der Runde; bei Gleichstand stehen alle da
function rekord(titel, spieler, wert, besser, text) {
  const mit = spieler.filter((p) => wert(p) > 0 || (wert(p) === 0 && besser === Math.min));
  if (!mit.length) return null;
  const best = besser(...mit.map(wert));
  const wer = mit.filter((p) => wert(p) === best).map((p) => p.name);
  const box = el("div", "rekord");
  box.append(
    el("small", "", titel),
    el("b", "", text(best)),
    el("span", "", wer.length > 2 ? `${wer.length} Spieler gleichauf` : wer.join(" & ")),
  );
  return box;
}

export function baueStatistik({ players }) {
  const zahl = (p) => (p.fastest_s == null ? NaN : Number(p.fastest_s));
  const rekorde = el("div", "rekorde");
  rekorde.append(
    ...[
      rekord("⚡ Schnellste Antwort", players, zahl, Math.min, sekunden),
      rekord(
        "🔥 Längste Serie",
        players,
        (p) => p.streak,
        Math.max,
        (n) => `${n} richtig`,
      ),
      rekord(
        "🎯 Meiste Treffer",
        players,
        (p) => p.correct,
        Math.max,
        (n) => `${n} von ${players[0].questions}`,
      ),
    ].filter(Boolean),
  );
  return [
    el("h2", "", "Statistik"),
    rekorde.children.length ? rekorde : el("p", "", "Diesmal war keine Antwort richtig."),
    tabelle(
      [32, 15, 20, 33],
      [["Name", true], ["Richtig"], ["Schnellste"], ["Beste Kategorie"]],
      players.map((p) => ({
        werte: [
          p.name,
          `${p.correct}/${p.questions}`,
          p.fastest_s == null ? "–" : sekunden(p.fastest_s),
          p.best_type ? `${art(p)} ${p.best_correct}/${p.best_questions}` : "–",
        ],
      })),
    ),
  ];
}

// stat = Statistik des gerade beendeten Spiels: Mitspieler werden hervorgehoben und sind immer zu sehen
export function baueBestenliste({ games, fastest, players }, stat) {
  const dabei = new Set(stat?.players.map((p) => p.name_key));
  const alle = players.map((p) => ({ ...p, da: dabei.has(p.name_key) }));
  // Die ersten drei stehen immer da, dann haben Mitspieler Vorrang vor den übrigen
  const zeilen = alle
    .map((p, i) => ({ p, i, rang: i < 3 ? 0 : p.da ? 1 : 2 }))
    .sort((a, b) => a.rang - b.rang || a.i - b.i)
    .slice(0, PLATZ_AM_TV)
    .sort((a, b) => a.i - b.i)
    .map((z) => z.p);
  const teile = [el("h2", "", "Ewige Bestenliste")];
  if (zeilen.length)
    teile.push(
      tabelle(
        [9, 35, 13, 14, 15, 14],
        [["", true], ["Name", true], ["Siege"], ["Spiele"], ["Punkte"], ["Treffer"]],
        zeilen.map((p) => ({
          cls: p.rank === 1 ? "erster" : p.da ? "dabei" : "",
          werte: [
            `${p.rank}.`,
            p.name,
            p.wins,
            p.games,
            p.points,
            p.questions ? `${Math.round((100 * p.correct) / p.questions)} %` : "–",
          ],
        })),
      ),
    );
  else teile.push(el("p", "", "Noch kein gewertetes Spiel."));
  if (stat && !stat.counted)
    teile.push(el("p", "", "Dieses Spiel zählt nicht. Gewertet wird ab zwei Spielern und ohne Testspieler."));
  else if (games)
    teile.push(
      el(
        "p",
        "",
        `${games} ${games === 1 ? "Spiel" : "Spiele"}${fastest ? ` · Schnellste Antwort: ${fastest.name} in ${sekunden(fastest.seconds)}` : ""}`,
      ),
    );
  return teile;
}

// Zeilen für das eigene Handy
export function meineStatistik(p) {
  const zeilen = [["Richtig", `${p.correct} von ${p.questions}`]];
  if (p.fastest_s != null) zeilen.push(["Schnellste Antwort", sekunden(p.fastest_s)]);
  if (p.streak > 1) zeilen.push(["Längste Serie", `${p.streak} richtig`]);
  if (p.best_type) zeilen.push(["Beste Kategorie", art(p)]);
  return zeilen.map(([name, wert]) => {
    const li = el("li");
    li.append(el("span", "", name), el("b", "", wert));
    return li;
  });
}
