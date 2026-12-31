// Einstellungen vor dem Spiel und Technik-Check
import { spieleTestton } from "../clip.js";
import { supabase } from "../db-spiel.js";
import { $, el, zeige } from "../dom.js";
import { ARTEN } from "../fragearten.js";
import { pruefeNetz } from "../netzcheck.js";
import { LEVEL } from "../schwierigkeit.js";
import { startErlauben, zeigeSchritt } from "./lobby.js";
import { fehlerWeg, zeigeStatus } from "./status.js";

// Zeit pro Frage: letzte Wahl merken
const wahlknopf = (name, val) => document.querySelector(`input[name=${name}][value="${val}"]`);

export const gewaehlt = (name) => document.querySelector(`input[name=${name}]:checked`)?.value;

for (const [name, key] of [
  ["timeLimit", "quiz_time_limit"],
  ["modus", "quiz_modus"],
  ["ziel", "quiz_timeline_target"],
]) {
  const v = localStorage.getItem(key);
  if (v && wahlknopf(name, v)) wahlknopf(name, v).checked = true;
  document
    .querySelectorAll(`input[name=${name}]`)
    .forEach((i) => i.addEventListener("change", () => localStorage.setItem(key, i.value)));
}

// Quiz oder Zeitleiste
export function modus() {
  return gewaehlt("modus");
}

export function zeigeModus() {
  const z = modus() === "zeitleiste";
  zeige("mixWahl", !z);
  zeige("questionPool", !z);
  zeige("zeitWahl", z);
  $("zeitLabel").textContent = z ? "Zeit pro Song" : "Zeit pro Frage";
  startErlauben();
}

$("modus").addEventListener("change", zeigeModus);

// Fragen-Mix: Anzahl je Fragenart, begrenzt auf die vorhandenen Fragen
const ARTEN_LISTE = Object.entries(ARTEN);

export const MAX_FRAGEN = 100;
const STANDARD_ANZAHL = 3;

// übliche Dauer je Frage samt Auflösung, grob geschätzt
const MINUTEN = { music_steps: 1.2, quote: 1 };

let mix = {};

try {
  mix = JSON.parse(localStorage.getItem("quiz_mix")) || {};
} catch {}

const mixFelder = {};

export function mixWerte() {
  return Object.fromEntries(Object.entries(mixFelder).map(([art, f]) => [art, Number(f.value) || 0]));
}

export function mixSumme() {
  return Object.values(mixWerte()).reduce((a, b) => a + b, 0);
}

function mixGeaendert() {
  const n = mixSumme();
  $("questionPool").textContent =
    n === 0
      ? "Wähle mindestens eine Frage aus."
      : n > MAX_FRAGEN
        ? `${n} Fragen gewählt, höchstens ${MAX_FRAGEN} sind möglich.`
        : `${n} ${n === 1 ? "Frage" : "Fragen"}, zufällig gemischt, etwa ${Math.max(1, Math.round(Object.entries(mixWerte()).reduce((s, [art, k]) => s + k * (MINUTEN[art] ?? 0.7), 0)))} Min.`;
  startErlauben();
}

// Schwierigkeit fürs Songraten. Ohne eigene Wahl nur Songs, die eine normale Runde kennen kann. Alle Level gewählt = kein Filter, dann sind auch Songs ohne Level dabei
let levelZahlen = [];
let levels = new Set();

export const levelFilter = () => (levels.size < LEVEL.length ? [...levels].sort() : null);

const songZahl = (alle) => levelFilter()?.reduce((n, l) => n + levelZahlen[l - 1], 0) ?? alle;

function zeigeLevels(geaendert) {
  // ohne eingestufte Songs (oder vor der Migration) gibt es nichts zu wählen
  levels = new Set(LEVEL.map((_, i) => i + 1));
  if (!levelZahlen.some(Boolean)) return;
  let wahl = [];
  try {
    wahl = JSON.parse(localStorage.getItem("quiz_song_levels")) || [];
  } catch {}
  wahl = wahl.filter((l) => levelZahlen[l - 1]);
  if (!wahl.length) wahl = [1, 2, 3].filter((l) => levelZahlen[l - 1]);
  if (wahl.length) levels = new Set(wahl);
  $("levels").replaceChildren(
    ...LEVEL.map((name, i) => {
      const f = el("input");
      const label = el("label");
      const chip = el("span", null, name);
      f.type = "checkbox";
      f.value = i + 1;
      f.checked = levels.has(i + 1);
      f.disabled = !levelZahlen[i];
      chip.dataset.level = i + 1;
      chip.append(el("small", null, levelZahlen[i]));
      f.onchange = () => {
        f.checked ? levels.add(i + 1) : levels.delete(i + 1);
        // mindestens ein Level mit Songs bleibt gewählt
        if (![...levels].some((l) => levelZahlen[l - 1])) {
          levels.add(i + 1);
          f.checked = true;
        }
        localStorage.setItem("quiz_song_levels", JSON.stringify([...levels]));
        geaendert();
      };
      label.append(f, chip);
      return label;
    }),
  );
  zeige("levelWahl");
}

// Eine Zeile im Fragen-Mix: Name, Vorrat und Anzahl mit Plus und Minus. grenze() = so viele gibt es gerade
function mixZeile(art, name, grenze) {
  let max = grenze();
  const f = el("input");
  f.type = "number";
  f.id = "mix-" + art;
  f.min = 0;
  f.max = max;
  f.inputMode = "numeric";
  f.setAttribute("aria-label", `Anzahl ${name}`);
  const setze = (v) => {
    f.value = Math.min(max, Math.max(0, Math.round(v) || 0));
    mixGeaendert();
  };
  const merke = () => {
    mix[art] = Number(f.value);
    localStorage.setItem("quiz_mix", JSON.stringify(mix));
  };
  f.onchange = () => {
    setze(Number(f.value));
    merke();
  };
  const knopf = (t, d, titel) => {
    const b = el("button", "", t);
    b.type = "button";
    b.setAttribute("aria-label", `${name}: ${titel}`);
    b.onclick = () => {
      setze(Number(f.value) + d);
      merke();
    };
    return b;
  };
  const zeile = el("div", "mix-zeile");
  const text = el("span", "mix-name", name);
  const vorrat = el("small", "", `von ${max}`);
  text.append(vorrat);
  zeile.append(text, knopf("−", -1, "eine weniger"), f, knopf("+", 1, "eine mehr"));
  mixFelder[art] = f;
  setze(mix[art] ?? STANDARD_ANZAHL);
  return {
    el: zeile,
    grenzeNeu() {
      f.max = max = grenze();
      vorrat.textContent = `von ${max}`;
      setze(mix[art] ?? STANDARD_ANZAHL);
    },
  };
}

export async function ladeBestand() {
  const zaehle = () => supabase.from("questions").select("id", { count: "exact", head: true });
  const [zahlen, jeLevel] = await Promise.all([
    Promise.all(ARTEN_LISTE.map(([art]) => zaehle().eq("quiz_type", art))),
    Promise.all(
      LEVEL.map((_, i) =>
        zaehle()
          .eq("quiz_type", "music_steps")
          .eq("difficulty", i + 1),
      ),
    ),
  ]);
  levelZahlen = jeLevel.map((z) => z.count ?? 0);
  if (zahlen.some((z) => z.count == null)) {
    zeigeStatus("Keine Verbindung zu den Fragen, neuer Versuch …", "error");
    return setTimeout(ladeBestand, 3000);
  }
  fehlerWeg();
  $("mix").replaceChildren();
  let songsNeu = () => {};
  zeigeLevels(() => songsNeu());
  ARTEN_LISTE.forEach(([art, name], i) => {
    const anzahl = zahlen[i].count;
    if (!anzahl) return;
    const zeile = mixZeile(art, name, () => (art === "music_steps" ? songZahl(anzahl) : anzahl));
    if (art === "music_steps") songsNeu = zeile.grenzeNeu;
    $("mix").append(zeile.el);
  });
  mixGeaendert();
}

// Zweite Seite der Einstellungen: Fragen je Art, Kartenziel und Bekanntheit der Songs
function zeigeWeitere(an) {
  zeige("einfach", !an);
  zeige("weitere", an);
  $("mehrKnopf").textContent = an ? "← Zurück" : "Weitere Einstellungen";
  $("mehrKnopf").setAttribute("aria-expanded", an);
}

$("mehrKnopf").onclick = () => zeigeWeitere($("weitere").classList.contains("hidden"));

$("weiterZumCode").onclick = () => {
  zeigeSchritt("code");
  zeigeWeitere(false);
  technikPruefen();
};

// Bevor es losgeht: Kommen Songs, Bilder und Echtzeit in diesem Netz an?
async function technikPruefen() {
  const fehlt = await pruefeNetz(supabase);
  $("technik").textContent = fehlt.length
    ? `${fehlt.join(" und ")} kommen in diesem Netz nicht an. Besser den Hotspot eines Handys nehmen.`
    : "";
  $("technik").classList.toggle("warnung", fehlt.length > 0);
  return !fehlt.length;
}

$("tonTest").onclick = async () => {
  $("tonTest").disabled = true;
  $("technik").classList.remove("warnung");
  $("technik").textContent = "♫ Hört ihr den Beat aus dem Fernseher?";
  const an = await spieleTestton();
  setTimeout(async () => {
    if (!an) $("technik").textContent = "Der Browser sperrt den Ton. Bitte nochmal klicken.";
    else if (await technikPruefen()) $("technik").textContent = "Songs, Bilder und Verbindung sind in Ordnung.";
    $("tonTest").disabled = false;
  }, 2600);
};
