// Spielmodus Zeitleiste: Bausteine für TV und Handy (Regeln stehen in der DB, timeline_state und submit_timeline)
import { el } from "./dom.js";

// Beschriftung für den Platz, vor dem n eigene Karten liegen. Gleicher Wortlaut wie submit_timeline
export function platzText(karten, n) {
  const vor = karten[n - 1]?.jahr;
  const nach = karten[n]?.jahr;
  if (vor == null) return `vor ${nach}`;
  if (nach == null) return `nach ${vor}`;
  return vor === nach ? `neben ${vor}` : `zwischen ${vor} und ${nach}`;
}

// Nur die Jahre, eine frisch gewonnene Karte ist hervorgehoben
export function jahre(karten) {
  const box = el("div", "jahre");
  box.append(...karten.map((k) => el("b", k.neu ? "neu" : "", k.jahr)));
  return box;
}

// Karte auf dem Handy: Jahr, Titel und Künstler
export function zeitKarte(k) {
  const karte = el("div", "karte");
  const titel = el("span", "", k.title);
  titel.append(el("small", "", k.artist));
  karte.append(el("b", "", k.jahr), titel);
  return karte;
}

// Eigene Karten mit einem Knopf an jedem möglichen Platz; waehle(n) meldet den angetippten
export function einsortieren(karten, waehle) {
  const teile = [];
  for (let n = 0; n <= karten.length; n++) {
    const b = el("button", "", n === 0 ? "Davor" : n === karten.length ? "Danach" : "Dazwischen");
    b.type = "button";
    b.dataset.key = "+";
    b.dataset.platz = n;
    b.setAttribute("aria-label", platzText(karten, n));
    b.setAttribute("aria-pressed", "false");
    b.onclick = () => {
      for (const x of teile)
        if (x.tagName === "BUTTON") {
          x.classList.toggle("chosen", x === b);
          x.setAttribute("aria-pressed", x === b);
        }
      waehle(n);
    };
    teile.push(b);
    if (karten[n]) teile.push(zeitKarte(karten[n]));
  }
  return teile;
}
