// Bausteine für die Szenarien: Browser öffnen, Lobby erstellen, beitreten, warten, antworten
import fs from "node:fs";
import path from "node:path";
import { chromium } from "playwright";

export const BASIS = process.env.BASIS;
export const ADMIN = { id: "99999999-0000-0000-0000-000000000009", email: "admin@test" };

const AUSGABE = path.join(import.meta.dirname, "ausgabe");
const NACHBAU = fs.readFileSync(path.join(import.meta.dirname, "supabase-nachbau.js"), "utf8");
const HANDY = { width: 390, height: 844 };

fs.mkdirSync(AUSGABE, { recursive: true });
export const bildpfad = (name) => path.join(AUSGABE, name + ".png");

let fehler = 0;
export function pruefe(stimmt, text) {
  console.log((stimmt ? "ok    " : "FEHLER ") + text);
  if (!stimmt) fehler++;
}

// Wiederholt, bis es stimmt oder die Zeit um ist
export async function pruefeBald(seite, bedingung, text, ms = 9000) {
  const ende = Date.now() + ms;
  let stimmt = false;
  while (!stimmt && Date.now() < ende) {
    stimmt = await bedingung().catch(() => false);
    if (!stimmt) await seite.waitForTimeout(300);
  }
  pruefe(stimmt, text);
}

// Antwort von Deezer für die falschen Vorschläge und die Songsuche
const DEEZER = [
  { title: "Mein Block", artist: { name: "Sido" } },
  { title: "Fuffies im Club", artist: { name: "Sido" } },
];

// Führt ein Szenario aus: lauf({mk}) mit mk(Bildschirm, Name) = neue Seite in einem eigenen Browserprofil
export async function szenario(lauf) {
  const browser = await chromium.launch();
  const seiten = [];

  async function mk(viewport = HANDY, name = "handy", optionen = {}) {
    const kontext = await browser.newContext({ viewport, ...optionen });
    await kontext.route("**/assets/vendor/supabase.js", (r) =>
      r.fulfill({ contentType: "text/javascript", body: NACHBAU }),
    );
    await kontext.route("**/api.deezer.com/**", (r) => {
      const rueckruf = new URL(r.request().url()).searchParams.get("callback");
      r.fulfill({ contentType: "text/javascript", body: `${rueckruf}(${JSON.stringify({ data: DEEZER })})` });
    });
    const seite = await kontext.newPage();
    seite.setDefaultTimeout(8000);
    seite.nm = name;
    seite.on("pageerror", (e) => pruefe(false, `${name}: Fehler auf der Seite: ${e.message}`));
    seiten.push(seite);
    return seite;
  }

  try {
    await lauf({ mk, browser });
  } catch (e) {
    pruefe(false, "Abbruch: " + e.message.split("\n").slice(0, 3).join(" "));
    for (const s of seiten) {
      const text = await s.innerText("body").catch(() => "");
      console.log("   ", s.nm, s.url().replace(BASIS, ""), text.replace(/\s*\n\s*/g, " | ").slice(0, 260));
    }
  }
  await browser.close();
  process.exit(fehler ? 1 : 0);
}

export async function alsAdmin(seite) {
  await seite.addInitScript((admin) => {
    localStorage.uid = admin.id;
    window.__email = admin.email;
  }, ADMIN);
  seite.on("dialog", (d) => d.accept());
}

// mix = {Fragenart: Anzahl}, liefert den Lobby-Code
export async function erstelleLobby(tv, mix, zeit) {
  await tv.goto(BASIS + "/host.html");
  await tv.click("#createLobby");
  await tv.waitForSelector("#mix-quote", { state: "attached" });
  await tv.click("#mehrKnopf");
  for (const feld of await tv.locator("#mix input").all()) {
    const art = (await feld.getAttribute("id")).slice("mix-".length);
    await feld.fill(String(mix[art] || 0));
    await feld.blur();
  }
  if (zeit) {
    await tv.click("#mehrKnopf");
    await tv.click(`label:has(input[name=timeLimit][value="${zeit}"])`);
  }
  await tv.click("#weiterZumCode");
  return (await tv.textContent("#lobbyCode")).trim();
}

export async function treteBei(handy, code, name) {
  await handy.goto(`${BASIS}/join.html?lobby=${code}`);
  await handy.fill("#nameInput", name);
  await handy.click("#nameButton");
  await handy.waitForSelector("#wartenBox", { state: "visible" });
}

const COUCHPLAETZE = 4;
export async function starteQuiz(tv, handys) {
  await tv.waitForFunction(
    (n) => document.querySelectorAll("#players li").length === n,
    Math.min(COUCHPLAETZE, handys.length),
  );
  await tv.click("#startQuiz");
  for (const handy of handys) {
    await handy.waitForURL(/session-v2/);
    await wartAufFrage(handy);
  }
}

export const wartAufFrage = (handy) => handy.waitForSelector("#question:not(.hidden)");
export const wartAufWarten = (handy) => handy.waitForSelector("#waiting:not(.hidden)");
export const wartAufErgebnis = (handy) => handy.waitForSelector("#result:not(.hidden)");
export const wartAufAufloesung = (tv) => tv.waitForSelector("#reveal:not(.hidden)");
export const wartAufFrageNr = (tv, nr) =>
  tv.waitForFunction(
    (nr) =>
      Number(document.querySelector("#questionNumber").textContent) === nr &&
      document.querySelector("#reveal").classList.contains("hidden"),
    nr,
  );

// Antwortet richtig oder falsch, je nach Frage frei getippt oder per Auswahl (Lösungen aus daten/spieldaten.sql)
export async function antworte(handy, richtig, ms = 8000) {
  if (await handy.locator("#textForm").isVisible()) {
    const gesucht = await handy.getAttribute("#textAnswer", "placeholder", { timeout: ms });
    const loesung = /Song/.test(gesucht) ? "Mein Block" : /Rapper/.test(gesucht) ? "Kool Savas" : "Bushido";
    await handy.fill("#textAnswer", richtig ? loesung : "ganz falsch", { timeout: ms });
    await handy.click("#textSubmit", { timeout: ms });
    return;
  }
  const knoepfe = handy.locator("#options button");
  const texte = await knoepfe.allInnerTexts();
  await knoepfe.nth(texte.findIndex((t) => /Ja|Kool/.test(t) === richtig)).click({ timeout: ms });
}
