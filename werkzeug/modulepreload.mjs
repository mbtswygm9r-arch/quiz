// Ohne Build-Schritt findet der Browser die Module erst nach und nach: Datei laden, Importe lesen, nächste laden.
// In langsamem WLAN kostet jede Ebene spürbar Zeit. Deshalb stehen auf den Spielseiten alle Module als
// <link rel="modulepreload">, damit sie gleichzeitig laden. Dieses Skript hält die Listen aktuell.
//
//   npm run preload            Listen neu schreiben
//   npm run preload:check      nur prüfen (läuft in jedem Pull Request)
import fs from "node:fs";
import path from "node:path";

const WURZEL = path.join(import.meta.dirname, "..");
const SEITEN = ["host.html", "join.html", "session-v2.html"];
const IMPORT = /^\s*(?:import|export)\b[^;'"]*?["'](\.[^"']+)["']/gm;
const ZEILE = /^[ \t]*<link rel="modulepreload"[^>]*>\n/gm;
const EINSTIEG = /^[ \t]*<script type="module" src="([^"]+)"><\/script>/m;

function sammle(modul, gefunden = new Set()) {
  if (gefunden.has(modul)) return gefunden;
  gefunden.add(modul);
  // die Supabase-Bibliothek ist ein einziges Bündel ohne eigene Importe
  if (modul.includes("/vendor/")) return gefunden;
  const code = fs.readFileSync(path.join(WURZEL, modul), "utf8");
  for (const [, ziel] of code.matchAll(IMPORT)) sammle(path.posix.join(path.posix.dirname(modul), ziel), gefunden);
  return gefunden;
}

const nurPruefen = process.argv.includes("--check");
let veraltet = false;
for (const seite of SEITEN) {
  const datei = path.join(WURZEL, seite);
  const alt = fs.readFileSync(datei, "utf8");
  const ohne = alt.replace(ZEILE, "");
  const module = [...sammle(ohne.match(EINSTIEG)[1])];
  const zeilen = module.map((m) => `<link rel="modulepreload" href="${m}">\n`).join("");
  const neu = ohne.replace("</head>", () => zeilen + "</head>");
  if (neu === alt) continue;
  veraltet = true;
  if (nurPruefen) console.error(`${seite}: Liste ist veraltet, bitte „npm run preload“ ausführen.`);
  else fs.writeFileSync(datei, neu);
}
if (nurPruefen && veraltet) process.exit(1);
