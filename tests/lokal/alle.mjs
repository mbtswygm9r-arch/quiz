// Führt alle lokalen Tests aus: Datenbank aus den Migrationen aufbauen, dann Datenbank-Tests und Browser-Szenarien,
// jeweils in einer eigenen Kopie der Datenbank.
//
//   npm run test:lokal                  alles
//   npm run test:lokal -- stoer zeit    nur Tests, deren Name eines der Wörter enthält
//
// Braucht ein Postgres ab Version 16, erreichbar über die üblichen Variablen (PGHOST, PGUSER, PGPASSWORD).
import { execFile, spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { promisify } from "node:util";
import { starteServer } from "./server.mjs";

process.env.PGHOST ??= "127.0.0.1";
process.env.PGUSER ??= "postgres";

const HIER = import.meta.dirname;
const DATENBANK_TESTS = path.join(HIER, "../datenbank");
const MIGRATIONEN = path.join(HIER, "../../supabase/migrations");
const VORLAGE = "quiztest_vorlage";
const GLEICHZEITIG = Number(process.env.GLEICHZEITIG) || 3;
const ZEITLIMIT_MS = 200_000;

const SZENARIEN = [
  ...[1, 2, 3, 4].map((n) => ["spiel", "spieldaten", n]),
  ...["schlaf", "pause", "pausestufe", "netz", "netzhandy", "doppelt"].map((s) => ["stoerungen", "spieldaten", s]),
  ...["tvreload", "lobbyweg", "zeitab", "tippen", "beitritt"].map((s) => ["stoerungen", "spieldaten", s]),
  ...["ausfall", "tontest", "uhr", "platz"].map((s) => ["technik", "spieldaten", s]),
  ["ton", "spieldaten"],
  ...["multiple_choice", "music", "music_steps", "quote"].map((art) => ["handy", "spieldaten", art]),
  ["handy", "bilderraetsel", "image"],
  ["abend", "abend"],
  ...[1, 4].map((n) => ["zeitleiste", "zeitleiste", n]),
  ["erste-antwort", "spieldaten"],
  ["bilderraetsel", "bilderraetsel"],
  ["bild-backoffice", "leer"],
  ["bestenliste", "bestenliste"],
  ["songimport", "leer"],
  ["einzel", "einzel"],
];

const psql = (datenbank, ...args) =>
  promisify(execFile)("psql", ["-X", "-q", "-v", "ON_ERROR_STOP=1", "-d", datenbank, ...args], {
    maxBuffer: 1 << 26,
  });

async function baueVorlage() {
  const { stdout } = await psql("postgres", "-Atc", "select datname from pg_database where datname like 'quiztest%'");
  for (const alt of stdout.split("\n").filter(Boolean))
    await psql("postgres", "-c", `drop database ${alt} with (force)`);
  await psql("postgres", "-c", `create database ${VORLAGE}`);
  const dateien = fs.readdirSync(MIGRATIONEN).filter((f) => f.endsWith(".sql"));
  const alle = [path.join(HIER, "daten/grundlage.sql"), ...dateien.sort().map((f) => path.join(MIGRATIONEN, f))];
  for (const datei of alle) await psql(VORLAGE, "-f", datei);
}

let kopien = 0;
async function kopiere(daten) {
  const datenbank = `quiztest_${++kopien}`;
  await psql("postgres", "-c", `create database ${datenbank} template ${VORLAGE}`);
  if (daten) await psql(datenbank, "-f", path.join(HIER, "daten", daten + ".sql"));
  return datenbank;
}

const loesche = (datenbank) => psql("postgres", "-c", `drop database ${datenbank} with (force)`);

async function pruefeDatenbank(datei, daten) {
  const datenbank = await kopiere(daten);
  try {
    await psql(datenbank, "-f", path.join(DATENBANK_TESTS, datei));
    return { gut: true, ausgabe: "" };
  } catch (e) {
    return { gut: false, ausgabe: e.stderr };
  } finally {
    await loesche(datenbank);
  }
}

async function spieleSzenario(datei, daten, arg) {
  const datenbank = await kopiere(daten);
  const server = await starteServer(datenbank);
  const kind = spawn(process.execPath, [path.join(HIER, "szenarien", datei + ".mjs"), String(arg ?? "")], {
    env: { ...process.env, BASIS: server.adresse, PGDATABASE: datenbank },
    timeout: ZEITLIMIT_MS,
  });
  let ausgabe = "";
  kind.stdout.on("data", (d) => (ausgabe += d));
  kind.stderr.on("data", (d) => (ausgabe += d));
  const code = await new Promise((r) => kind.on("close", r));
  await server.beende();
  await loesche(datenbank);
  return { gut: code === 0, ausgabe };
}

// Zeile 1 eines Datenbank-Tests nennt die Testdaten: -- Daten: spieldaten
function datenVon(datei) {
  const [zeile] = fs.readFileSync(path.join(DATENBANK_TESTS, datei), "utf8").split("\n");
  return zeile.match(/^-- Daten: ([\w-]+)/)?.[1];
}

const tests = [
  ...fs.readdirSync(DATENBANK_TESTS).map((datei) => ({
    name: "datenbank/" + datei,
    lauf: () => pruefeDatenbank(datei, datenVon(datei)),
  })),
  ...SZENARIEN.map(([datei, daten, arg]) => ({
    name: arg ? `${datei}:${arg}` : datei,
    lauf: () => spieleSzenario(datei, daten === "leer" ? null : daten, arg),
  })),
];

const woerter = process.argv.slice(2);
const offen = tests.filter((t) => !woerter.length || woerter.some((w) => t.name.includes(w)));
const gescheitert = [];

async function arbeite() {
  for (let test; (test = offen.shift());) {
    const start = Date.now();
    const { gut, ausgabe } = await test.lauf();
    const anzahl = (ausgabe.match(/^ok/gm) || []).length;
    const dauer = Math.round((Date.now() - start) / 1000);
    console.log(`${gut ? "✓" : "✗"} ${test.name}${anzahl ? ` (${anzahl} Prüfungen, ${dauer} s)` : ""}`);
    if (!gut) {
      gescheitert.push(test.name);
      console.log(ausgabe.replace(/^/gm, "    "));
    }
  }
}

await baueVorlage();
await Promise.all(Array.from({ length: GLEICHZEITIG }, arbeite));
await loesche(VORLAGE);
console.log(gescheitert.length ? `\nFehlgeschlagen: ${gescheitert.join(", ")}` : "\nAlles grün.");
process.exit(gescheitert.length ? 1 : 0);
