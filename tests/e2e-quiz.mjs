// E2E-Test gegen die veröffentlichte Seite (GitHub Pages + Live-Supabase).
// Ablauf: Host erstellt Lobby, wählt bis zu 5 Fragen/40 s, 2 Spieler treten bei, alle Fragen werden gespielt.
// Geprüft: Antwort über submit_answer, keine Doppelantwort, Pause behält
// Restzeit, Auflösung bleibt stehen, "Keine Antwort", Ende nach N Fragen,
// Host-Reload stellt das Spiel wieder her.
import { chromium } from "playwright";

const BASE = process.env.QUIZ_BASE || "https://mbtswygm9r-arch.github.io/quiz";

const browser = await chromium.launch({ slowMo: Number(process.env.SLOWMO || 300) });
const errors = [];
const pages = [];
const contexts = [];

async function newPage(label) {
  const mobile = label !== "host";
  const context = await browser.newContext({
    viewport: mobile ? { width: 390, height: 844 } : { width: 1280, height: 720 },
    recordVideo: { dir: `videos/${label}`, size: mobile ? { width: 390, height: 844 } : { width: 1280, height: 720 } },
  });
  contexts.push(context);
  const page = await context.newPage();
  // Meldungen aus eingebetteten Fremd-Playern (z. B. YouTube) sind keine Fehler der App
  const fremd = /Permissions policy violation/;
  // Wer knapp nach der ersten richtigen Antwort tippt, bekommt zu Recht eine Absage (Status 400)
  const zuSpaet = (m) => /status of 400/.test(m.text()) && /\/rpc\/submit_\w+$/.test(m.location().url);
  page.on("console", (m) => {
    if (m.type() === "error" && !fremd.test(m.text()) && !zuSpaet(m)) errors.push(`${label}: ${m.text()}`);
  });
  page.on("pageerror", (e) => errors.push(`${label}: ${e.message}`));
  pages.push([label, page]);
  return page;
}

function check(cond, msg) {
  if (!cond) throw new Error(msg);
  console.log("✓ " + msg);
}

// Antwortet je nach Fragetyp: Freitext tippen oder erste Option antippen
async function answer(page, text = "Testantwort") {
  if (await page.locator("#textForm").isVisible()) {
    await page.locator("#textAnswer").fill(text);
    await page.locator("#textSubmit").click();
    return "text";
  }
  await page.locator("#options button").first().click();
  return "choice";
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

try {
  const host = await newPage("host");
  const anna = await newPage("anna");
  const ben = await newPage("ben");

  await host.goto(`${BASE}/host.html`);
  await host.getByRole("button", { name: "Lobby erstellen" }).click();
  await host.locator("#lobby").waitFor({ state: "visible", timeout: 20000 });
  const code = (await host.locator("#lobbyCode").innerText()).trim();
  check(/^[A-Z2-9]{5}$/.test(code), `Lobby erstellt (${code})`);
  check(new URL(host.url()).searchParams.get("lobby") === code, "Lobby-Code steht in der Host-URL");

  // Erst die Einstellungen auf dem Fernseher, dann der QR-Code mit der Couch
  await host.locator('label:has(input[name="spielerzahl"][value="2"])').click();
  check((await host.locator("#figuren .figur").count()) === 2, "Zwei Figuren auf der Couch");
  // Fragen-Mix: höchstens 5 Fragen, je nach Bestand mindestens 2, 40 s
  check(!(await host.locator("#mix").isVisible()), "Fragen je Art liegen hinter „Weitere Einstellungen“");
  await host.getByRole("button", { name: "Weitere Einstellungen" }).click();
  await host.locator("#mix input").first().waitFor({ timeout: 20000 });
  for (const [art, n] of [
    ["multiple_choice", 2],
    ["image", 1],
    ["music", 2],
    ["music_steps", 0],
    ["quote", 0],
    ["song_facts", 0],
  ]) {
    const feld = host.locator(`#mix-${art}`);
    if (!(await feld.count())) continue;
    await feld.fill(String(n));
    await feld.blur();
  }
  await host.getByRole("button", { name: "Zurück" }).click();
  await host.locator('label:has(input[name="timeLimit"][value="40"])').click();
  await host.getByRole("button", { name: "Weiter zum QR-Code" }).click();

  // „Test …“ im Namen: Das Spiel zählt nicht für die Bestenliste
  for (const [page, name] of [
    [anna, "Test Anna <b>x</b>"],
    [ben, "Test Ben"],
  ]) {
    await page.goto(`${BASE}/join.html?lobby=${code}`);
    await page.locator("#nameInput").fill(name);
    await page.getByRole("button", { name: "Weiter" }).click();
    // Code steckt im Link: nach dem Namen geht es ohne Code-Seite direkt in die Lobby
    await page.locator("#wartenBox").waitFor({ state: "visible", timeout: 20000 });
  }
  await host.locator("#players li").nth(1).waitFor({ timeout: 20000 });
  check((await host.locator("#figuren .figur.da").count()) === 2, "Beide Figuren haben sich umgedreht");
  // Ben wählt am Handy eine andere Figur, bei Anna ist sie dann vergeben
  await ben.locator('#figurenwahl button[data-figur="f"]:enabled').click({ timeout: 20000 });
  await host.locator('#figuren .figur.da[data-figur="f"]').waitFor({ timeout: 20000 });
  check(
    await anna
      .locator('#figurenwahl button.vergeben[data-figur="f"]')
      .waitFor({ timeout: 20000 })
      .then(
        () => true,
        () => false,
      ),
    "Gewählte Figur sitzt auf der Couch und ist für andere vergeben",
  );
  check((await host.locator("#players b").count()) === 0, "Spielername wird als Text angezeigt (kein HTML)");

  await host.getByRole("button", { name: "Quiz starten" }).click();
  await host.locator("#quiz").waitFor({ state: "visible", timeout: 20000 });
  const total = Number((await host.locator("#questionTotal").innerText()).trim());
  check(total >= 2 && total <= 5, `Anzeige „Frage 1/${total}“`);

  for (const p of [anna, ben]) {
    await p.waitForURL(/session-v2\.html/, { timeout: 30000 });
    await p.locator("#question").waitFor({ state: "visible", timeout: 30000 });
  }

  // Pause behält Restzeit
  await sleep(4000);
  await host.locator("#pauseButton").click();
  await sleep(1500);
  const pausedAt = Number(await host.locator("#countdown").innerText());
  await sleep(3000);
  check(
    Number(await host.locator("#countdown").innerText()) === pausedAt,
    `Countdown steht in der Pause (${pausedAt} s)`,
  );
  await host.locator("#pauseButton").click();
  await sleep(2500);
  const afterResume = Number(await host.locator("#countdown").innerText());
  check(
    afterResume < pausedAt && afterResume > pausedAt - 5,
    `Weiter macht bei der Restzeit weiter (${afterResume} s), kein Reset auf 40`,
  );

  // Frage 1: nur Anna antwortet, Host löst auf
  const mode1 = await answer(anna);
  // Liegt Anna zufällig richtig, ist die Frage sofort vorbei
  await anna.locator("#waiting, #result").filter({ visible: true }).first().waitFor({ timeout: 15000 });
  check(true, `Anna hat geantwortet (${mode1 === "text" ? "Freitext" : "Multiple Choice"})`);
  await host
    .getByRole("button", { name: "Auflösen" })
    .click({ timeout: 3000 })
    .catch(() => {});
  await host.locator("#reveal").waitFor({ state: "visible", timeout: 15000 });
  await ben.locator("#result").waitFor({ state: "visible", timeout: 15000 });
  check(
    /Keine Antwort|war schneller/.test(await ben.locator("#resultText").innerText()),
    "Ben sieht „Keine Antwort“ oder wer schneller war",
  );
  check(/keine Antwort|zu langsam/.test(await host.locator("#answers").innerText()), "Host listet Ben ohne Antwort");
  await sleep(2000);
  check(await host.locator("#reveal").isVisible(), "Auflösung bleibt nach dem Realtime-Update stehen");

  // Host korrigiert Annas Bewertung per Klick
  await host.locator("#answers button.antwort").first().click();
  await host.locator("#answers .antwort.korrigiert").waitFor({ timeout: 15000 });
  check(
    (await host.locator("#nextIn").innerText()).includes("Korrigiert"),
    "Host-Korrektur per Klick, automatisches Weiter stoppt",
  );
  await anna.locator("#result .stand").filter({ hasText: "Punkte" }).waitFor({ timeout: 15000 });
  check(true, `Handy zeigt Stand: ${await anna.locator("#result .stand").innerText()}`);

  // Host-Reload während der Auflösung
  await host.reload();
  await host.locator("#quiz").waitFor({ state: "visible", timeout: 20000 });
  check((await host.locator("#questionNumber").innerText()).trim() === "1", "Host-Reload stellt Frage 1 wieder her");

  // Frage 2 und 3: beide antworten, automatische Auflösung und Weiter
  for (let n = 2; n <= total; n++) {
    await host.locator("#questionNumber", { hasText: String(n) }).waitFor({ timeout: 30000 });
    for (const p of [anna, ben]) await p.locator("#question").waitFor({ state: "visible", timeout: 30000 });
    await sleep(1500);
    // Musikfragen: Player nur am TV, nichts auf den Handys
    const hostMedia = await host.locator("#media .song, #media .ton-knopf, #media iframe").count();
    const phoneMedia = (await anna.locator("audio, iframe").count()) + (await ben.locator("audio, iframe").count());
    // Stufen-Fragen: pro Stufe antworten, bis der Host auflöst
    const modes = new Set();
    let steps = 0;
    while (!(await host.locator("#reveal").isVisible())) {
      let answered = false;
      for (const p of [anna, ben]) {
        if ((await p.locator("#question").isVisible()) && !(await p.locator("#waiting").isVisible())) {
          // eine richtige Antwort des anderen beendet die Frage
          const ergebnis = p
            .locator("#result")
            .waitFor({ timeout: 15000 })
            .catch(() => {});
          await Promise.race([
            answer(p, "falsch geraten")
              .then((m) => modes.add(m))
              .catch(() => ergebnis),
            ergebnis,
          ]);
          await Promise.race([
            p
              .locator("#waiting")
              .waitFor({ timeout: 15000 })
              .catch(() => {}),
            ergebnis,
          ]);
          answered = true;
        }
      }
      if (answered) steps++;
      if (steps > 6) throw new Error(`Frage ${n}: Host löst nicht auf`);
      await sleep(1000);
    }
    console.log(
      `  Frage ${n}: Antwortart ${[...modes].join("/")}, ${steps} Runde(n) getippt, Stufe am TV: ${await host
        .locator("#stepInfo")
        .innerText()
        .catch(() => "")}`,
    );
    console.log(`  Frage ${n}: Medien am TV: ${hostMedia}, auf Handys: ${phoneMedia}`);
    check(phoneMedia === 0, `Frage ${n}: kein Audio/Video auf den Handys`);
    await host.locator("#reveal").waitFor({ state: "visible", timeout: 20000 });
    check(true, `Frage ${n}: automatisch aufgelöst`);
    const hinweis = n === total ? "Endstand in" : "Nächste Frage in";
    await host.locator("#nextIn").filter({ hasText: hinweis }).waitFor({ timeout: 5000 });
    check(true, `Frage ${n}: Hinweis „${hinweis} …“`);
  }

  await host.locator("#end").waitFor({ state: "visible", timeout: 30000 });
  check(true, `Quiz endet nach ${total} Fragen`);
  await anna.locator("#finished").waitFor({ state: "visible", timeout: 20000 });

  await host.getByRole("button", { name: "Statistik" }).click();
  await host.locator("#statistik").waitFor({ state: "visible", timeout: 15000 });
  await host.getByRole("button", { name: "Bestenliste" }).click();
  const liste = await host.locator("#bestenliste").innerText();
  check(liste.includes("zählt nicht"), "Statistik und Bestenliste am TV, Testspiel zählt nicht");

  if (errors.length) throw new Error("Browserfehler:\n" + errors.join("\n"));
  console.log("E2E-Test erfolgreich.");
} catch (error) {
  console.error("E2E-Test fehlgeschlagen:", error.message);
  for (const [label, page] of pages)
    await page.screenshot({ path: `${label}-failure.png`, fullPage: true }).catch(() => {});
  process.exitCode = 1;
} finally {
  for (const c of contexts) await c.close().catch(() => {});
  await browser.close();
}
