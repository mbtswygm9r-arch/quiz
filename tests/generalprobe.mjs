// Generalprobe gegen die Live-Seite: ganzer Quizabend mit vier Handys und allen Fragearten (quiz)
// oder der Modus Zeitleiste (zeitleiste). Aufruf: node tests/generalprobe.mjs quiz|zeitleiste
// Gibt nie Fragen oder Lösungen aus, die Logs sind öffentlich. „Test …“-Namen zählen nicht für die Bestenliste.
import { chromium, webkit, firefox, devices } from "playwright";

const BASE = process.env.QUIZ_BASE || "https://mbtswygm9r-arch.github.io/quiz";
const MODUS = process.argv[2] || "quiz";
const NAMEN = ["Test Anna", "Test Ben", "Test Cem", "Test Dana"];
const GROESSEN = [
  [390, 844],
  [360, 640],
  [430, 932],
  [320, 568],
];
const MIX = { multiple_choice: 4, image: 2, music: 1, music_steps: 2, quote: 3, song_facts: 3 };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const t0 = Date.now();
let fehler = 0;
let frage = 0;
let art = "";
const log = (m) => console.log(`${((Date.now() - t0) / 1000).toFixed(0).padStart(4)}s ${m}`);
function ok(c, m) {
  if (!c) fehler++;
  log(`${c ? "✓" : "✗ FEHLER"} ${frage ? `[${frage} ${art}] ` : ""}${m}`);
  return c;
}
const ohneUrl = (t) =>
  t
    .replace(/https?:\/\/\S+/g, (u) => {
      try {
        return new URL(u).host + "/…";
      } catch {
        return "…";
      }
    })
    .slice(0, 200);

// BUNT=1: iPhones (WebKit wie in Safari), Android und Firefox statt vier Chromium-Fenstern. TVBROWSER=webkit: Safari am Fernseher
const BUNT = process.env.BUNT
  ? [
      [webkit, "iPhone 13"],
      [webkit, "iPhone SE"],
      [chromium, "Pixel 7"],
      [firefox, null],
    ]
  : [];
const offen = new Map();
const browserFuer = async (art) => {
  if (!offen.has(art)) offen.set(art, await art.launch());
  return offen.get(art);
};
async function seite(label, width, height, [art, geraet] = [chromium, null]) {
  const c = await (await browserFuer(art)).newContext(geraet ? devices[geraet] : { viewport: { width, height } });
  await c.addInitScript(() => {
    window.clips = 0;
    const s = AudioBufferSourceNode.prototype.start;
    AudioBufferSourceNode.prototype.start = function (...a) {
      window.clips++;
      return s.apply(this, a);
    };
  });
  const p = await c.newPage();
  p.label = label;
  p.offline = false;
  p.setDefaultTimeout(20000);
  // Wer knapp nach der ersten richtigen Antwort tippt, bekommt zu Recht eine Absage (Status 400)
  const zuSpaet = (m) => /status of 400/.test(m.text()) && /\/rpc\/(submit_\w+|skip_step)$/.test(m.location().url);
  p.on("console", (m) => {
    if (m.type() === "error" && !zuSpaet(m) && !/Permissions policy|Cookie .__cf_bm/.test(m.text()) && !p.offline)
      ok(false, `${label} Konsole: ${ohneUrl(m.text())}`);
  });
  p.on("pageerror", (e) => ok(false, `${label} Seitenfehler: ${ohneUrl(e.message)}`));
  return p;
}
const sichtbar = (p, s) => p.locator(s).isVisible();
async function breite(p) {
  // Einblendungen starten vergrößert, gemessen wird erst danach
  await p.evaluate(() =>
    Promise.race([
      Promise.all(
        document
          .getAnimations()
          .filter((a) => a.effect.getComputedTiming().endTime < 3000)
          .map((a) => a.finished.catch(() => {})),
      ),
      new Promise((r) => setTimeout(r, 3000)),
    ]).then(() => 0),
  );
  const [w, h] = await p.evaluate(() => [
    document.documentElement.scrollWidth - innerWidth,
    document.documentElement.scrollHeight - innerHeight,
  ]);
  if (w > 1 || (p.label === "TV" && h > 4)) {
    const wo = await p.evaluate(
      () =>
        [
          ".topbar",
          ".q-head",
          ".q-stage",
          "#questionText",
          "#media",
          "#reveal",
          "#correctAnswer",
          "#answers",
          "#playerStatus",
          "#leisten",
          ".controls",
        ]
          .map((q) => `${q} ${Math.round(document.querySelector(q)?.getBoundingClientRect().height ?? 0)}`)
          .join(", ") + `, Text ${document.querySelector("#questionText")?.textContent.length} Zeichen`,
    );
    ok(false, `${p.label} läuft über: ${w}px breit, ${h}px hoch (${wo})`);
  }
}
// Wartet, bis das Handy genau den erwarteten Stand zeigt
async function stand(p, regex) {
  const t = p.locator("#result .stand");
  const gut = await t
    .filter({ hasText: regex })
    .waitFor({ timeout: 10000 })
    .then(
      () => true,
      () => false,
    );
  if (!gut) ok(false, `${p.label} zeigt „${await t.innerText().catch(() => "?")}“ statt ${regex}`);
}

const tv = await seite("TV", ...(process.env.TV || "1280x720").split("x").map(Number), [
  { webkit, firefox, chromium }[process.env.TVBROWSER || "chromium"],
  null,
]);
const handys = [];
for (let i = 0; i < 4; i++) handys.push(await seite(NAMEN[i], ...GROESSEN[i], BUNT[i]));

async function beitreten() {
  await tv.goto(`${BASE}/host.html`);
  await tv.click("#createLobby");
  await tv.locator("#mix-multiple_choice").waitFor({ state: "attached" });
  if (MODUS === "zeitleiste") {
    await tv.click("label:has(input[value=zeitleiste])");
    await tv.click("#mehrKnopf");
    await tv.click('label:has(input[name=ziel][value="5"])');
  } else {
    await tv.click("#mehrKnopf");
    for (const [a, n] of Object.entries(MIX)) {
      await tv.fill(`#mix-${a}`, String(n));
      await tv.locator(`#mix-${a}`).blur();
    }
  }
  await tv.click("#weiterZumCode");
  const code = (await tv.innerText("#lobbyCode")).trim();
  await Promise.all(
    handys.map(async (p, i) => {
      await p.goto(`${BASE}/join.html?lobby=${code}`);
      await p.fill("#nameInput", NAMEN[i]);
      await p.click("#nameButton");
      await p.locator("#wartenBox").waitFor();
    }),
  );
  await tv.waitForFunction(() => document.querySelectorAll("#figuren .figur.da").length === 4);
  ok(true, `Lobby ${code}, vier Handys gleichzeitig beigetreten`);
  await tv.click("#startQuiz");
  await tv.locator("#quiz").waitFor();
}

const neueFrage = (n) =>
  tv.waitForFunction(
    (n) =>
      document.querySelector("#questionNumber").textContent === String(n) &&
      document.querySelector("#reveal").classList.contains("hidden"),
    n,
    { timeout: 30000 },
  );

// Kurze Frist: ein Klick, der die Auflösung verpasst, darf nicht erst in der nächsten Frage landen
const T = { timeout: 4000 };
async function antworte(p, i, stufe) {
  if ((await sichtbar(p, "#skipButton")) && i === 2 && stufe === 1) {
    await p.click("#skipButton", T);
    return "skip";
  }
  if (await sichtbar(p, "#textForm")) {
    if (art === "music_steps" && i === 0) {
      await p.fill("#textAnswer", "Sido Mein Block", T);
      const v = p.locator("#vorschlaege button").first();
      if (
        ok(
          await v.waitFor({ timeout: 6000 }).then(
            () => true,
            () => false,
          ),
          "Songsuche liefert Vorschläge",
        )
      ) {
        await v.click(T);
        return "Vorschlag";
      }
    } else await p.fill("#textAnswer", "ganz falsch", T);
    await p.click("#textSubmit", T);
    return "text";
  }
  const o = p.locator("#options button");
  const n = await o.count();
  await o.nth((i + frage) % n).click(T);
  return `1 aus ${n}`;
}

async function quiz() {
  const gesamt = Object.values(MIX).reduce((a, b) => a + b);
  const punkte = Object.fromEntries(NAMEN.map((n) => [n, 0]));
  const gesehen = {};
  const treffer = {};
  ok(Number(await tv.innerText("#questionTotal")) === gesamt, `${gesamt} Fragen`);
  for (frage = 1; frage <= gesamt; frage++) {
    art = "";
    await neueFrage(frage);
    const start = Date.now();
    await tv.waitForFunction(() => document.querySelector("#countdown").offsetParent);
    await Promise.all(
      handys.map((p) =>
        p
          .locator("#question")
          .waitFor()
          .catch(() => ok(false, `${p.label} bekommt die Frage nicht`)),
      ),
    );
    const da = Date.now() - start;
    const step = (await sichtbar(tv, "#stepInfo")) ? await tv.innerText("#stepInfo") : "";
    art = (await sichtbar(tv, "#zitatFrage"))
      ? "quote"
      : /Stufe/.test(step)
        ? "music_steps"
        : (await tv.locator("#media .pixelbild").count())
          ? "image"
          : (await tv.locator("#media .song, #media .ton-knopf, #media iframe").count())
            ? "music"
            : (await handys[0].locator("#options.zeitleiste").count()) ||
                (await tv.locator("#media .zeitleiste").count())
              ? "song_facts"
              : "text/wissen";
    const nr = (gesehen[art] = (gesehen[art] || 0) + 1);
    if (da > 6000) ok(false, `Handys brauchen ${da} ms bis zur Frage`);
    await breite(tv);
    for (const p of handys) await breite(p);
    if (art === "image")
      ok(
        await tv
          .waitForFunction(
            () => {
              const c = document.querySelector(".pixelbild");
              return (
                c &&
                c.getBoundingClientRect().height > 100 &&
                !document.querySelector("#status").classList.contains("error")
              );
            },
            null,
            { timeout: 8000 },
          )
          .then(
            () => true,
            () => false,
          ),
        "Cover am TV geladen",
      );
    // Störungen
    const fehlt = frage === 2 ? 3 : -1;
    if (frage === 3) {
      await handys[1].reload();
      await handys[1].locator("#question").waitFor();
      ok(true, "Handy neu geladen");
    }
    if (frage === 6) {
      // Akku leer: Das Spiel geht auf einem anderen Handy mit demselben Platz weiter. Die Absage „Name vergeben“ gehört dazu
      const code = (await tv.innerText("#codeInfo")).split(" ").pop();
      const neu = await seite(NAMEN[3], ...GROESSEN[0]);
      await handys[3].context().close();
      neu.offline = true;
      await neu.goto(`${BASE}/join.html`);
      await neu.fill("#nameInput", NAMEN[3]);
      await neu.click("#nameButton");
      await neu.fill("#codeInput", code);
      await neu.click("#joinButton");
      await neu.click("#platzButton");
      await neu.locator("#question").waitFor();
      neu.offline = false;
      handys[3] = neu;
      ok((await tv.locator("#playerStatus li").count()) === 4, "Platz mit anderem Handy übernommen");
    }
    if (frage === 4) {
      handys[2].offline = true;
      await handys[2].context().setOffline(true);
    }
    if (frage === 5) {
      await handys[0].click("#pauseButton");
      await tv.waitForFunction(() => document.querySelector("#pauseButton").textContent === "Weiter");
      await sleep(1500);
      const a = await tv.innerText("#countdown");
      await sleep(2500);
      ok(a === (await tv.innerText("#countdown")), "Pause vom Handy hält die Uhr an");
      await handys[1].locator("#pauseButton", { hasText: "Weiter" }).click();
      await tv.waitForFunction(() => document.querySelector("#pauseButton").textContent === "Pause");
    }
    let stufe = 0;
    const arten = [];
    const tippe = async (p, i) => {
      try {
        if (i === fehlt || p.offline || !(await sichtbar(p, "#question"))) return;
        await sleep(i * 400);
        // die erste richtige Antwort beendet die Frage für alle
        if (!(await sichtbar(p, "#question")) || (await sichtbar(tv, "#reveal"))) return;
        await antworte(p, i, stufe).then((a) => arten.push(a));
        await Promise.race([p.locator("#waiting").waitFor(), p.locator("#result").waitFor()]);
      } catch (e) {
        if (!(await sichtbar(tv, "#reveal")))
          ok(false, `${p.label} kann nicht antworten: ${ohneUrl(e.message.split("\n")[0])}`);
      }
    };
    for (;;) {
      stufe++;
      if (stufe > 5) {
        ok(false, "löst nicht auf");
        await tv.click("#revealButton");
        break;
      }
      if (art === "music_steps")
        ok(
          await tv
            .waitForFunction(() => window.clips > 0, null, { timeout: 8000 })
            .then(
              () => true,
              () => false,
            ),
          `Ausschnitt ${stufe} läuft`,
        );
      if (art === "quote" && nr === 1 && stufe === 2) {
        await tv.reload();
        await tv.locator("#quiz").waitFor();
        ok(/Stufe 2/.test(await tv.innerText("#stepInfo")), "TV in Stufe 2 neu geladen");
      }
      const vorher = await tv.innerText("#stepInfo").catch(() => "");
      await Promise.all(handys.map(tippe));
      if (fehlt >= 0 || handys[2].offline) {
        if (handys[2].offline) {
          await handys[2].context().setOffline(false);
          await sleep(1500);
          handys[2].offline = false;
        }
        if (stufe === 1 && !(await sichtbar(tv, "#reveal")))
          await tv.click("#revealButton", { timeout: 3000 }).catch(() => {});
      }
      const r = await tv
        .waitForFunction(
          (v) =>
            !document.querySelector("#reveal").classList.contains("hidden")
              ? "auf"
              : document.querySelector("#stepInfo").textContent !== v
                ? "stufe"
                : null,
          vorher,
          { timeout: 60000 },
        )
        .then(
          (x) => x.jsonValue(),
          () => "hängt",
        );
      if (r === "hängt") {
        ok(false, "TV hängt nach den Antworten");
        await tv.click("#revealButton");
      }
      if (r !== "stufe") break;
      await tv.evaluate(() => {
        window.clips = 0;
      });
      await Promise.all(
        handys.map((p) =>
          p
            .waitForFunction(
              (s) =>
                (!document.querySelector("#waiting").classList.contains("hidden") &&
                  /Erraten/.test(document.querySelector("#waitingTitle").textContent)) ||
                (document.querySelector("#qPill").textContent.includes(`Stufe ${s}/`) &&
                  !document.querySelector("#question").classList.contains("hidden")),
              stufe + 1,
            )
            .catch(() => ok(false, `${p.label} kommt nicht in Stufe ${stufe + 1}`)),
        ),
      );
    }
    await tv.locator("#reveal").waitFor();
    await tv.waitForFunction(() => document.querySelectorAll("#answers .antwort").length === 4);
    await Promise.all(
      handys.map((p) =>
        p
          .locator("#result")
          .waitFor()
          .catch(() => ok(false, `${p.label} bekommt die Auflösung nicht`)),
      ),
    );
    const zeilen = await tv.evaluate(() =>
      [...document.querySelectorAll("#answers .antwort")].map((z) => [
        z.querySelector("b").textContent,
        z.querySelector(".icon").textContent,
      ]),
    );
    for (const [n, icon] of zeilen) {
      const x = icon.startsWith("+") ? Number(icon.slice(1)) : 0;
      punkte[n] += x;
      if (x) treffer[n] = (treffer[n] || 0) + 1;
    }
    if (zeilen.filter((z) => z[1].startsWith("+")).length > 1) ok(false, "Mehr als eine Person bekommt Punkte");
    await Promise.all(handys.map((p) => stand(p, new RegExp(`Du hast ${punkte[p.label]} Punkte`))));
    await breite(tv);
    for (const p of handys) await breite(p);
    log(
      `  [${frage} ${art}] ${stufe} Stufe(n), ${arten.join(" | ")} -> ${zeilen.map((z) => z[1]).join(" ")} (Handys nach ${da} ms)`,
    );
    if (frage === 6) {
      await tv.evaluate(() => {
        window.clips = 0;
      });
      log("  warte auf automatisches Weiter");
      continue;
    }
    await tv.evaluate(() => {
      window.clips = 0;
    });
    // Weiter geht es auch vom Handy aus
    if (frage === 2) {
      const vor = await tv.innerText("#questionNumber");
      await handys[3].locator("#weiterButton:enabled").click();
      ok(
        await tv
          .waitForFunction((v) => document.querySelector("#questionNumber").textContent !== v, vor, { timeout: 10000 })
          .then(
            () => true,
            () => false,
          ),
        "Nächste Frage vom Handy",
      );
      continue;
    }
    await tv.click("#nextButton");
  }
  frage = 0;
  log(`Arten: ${JSON.stringify(gesehen)}`);
  await tv.locator("#endAnsichten").waitFor();
  const text = (await tv.locator("#finalScores li").allInnerTexts()).map((t) => t.replace(/\s+/g, " "));
  for (const n of NAMEN)
    ok(
      text.some((t) => t.includes(n) && t.includes(`${punkte[n]} Pkt`)),
      `Endstand ${n}: ${punkte[n]} Punkte`,
    );
  return { gesamt, treffer };
}

async function zeitleiste() {
  art = "zeitleiste";
  const zeiten = [];
  for (frage = 1; ; frage++) {
    await neueFrage(frage);
    const start = Date.now();
    await Promise.all(
      handys.map((p) =>
        p
          .locator("#question")
          .waitFor()
          .catch(() => ok(false, `${p.label} bekommt den Song nicht`)),
      ),
    );
    zeiten.push(Date.now() - start);
    ok(
      await tv
        .waitForFunction(() => window.clips > 0, null, { timeout: 8000 })
        .then(
          () => true,
          () => false,
        ),
      "Song läuft am TV",
    );
    if (frage === 2) {
      await tv.reload();
      await neueFrage(2);
      await tv.waitForFunction(() => document.querySelectorAll("#leisten li").length === 4);
      ok(true, "TV neu geladen");
    }
    if (frage === 3) {
      await handys[1].reload();
      await handys[1].locator("#question").waitFor();
      ok(true, "Handy neu geladen");
    }
    const fehlt = frage === 4 ? 3 : -1;
    await Promise.all(
      handys.map(async (p, i) => {
        if (i === fehlt) return;
        const o = p.locator("#options button");
        const n = await o.count();
        const k = await p.locator("#options .karte").count();
        if (n !== k + 1) ok(false, `${p.label}: ${n} Plätze bei ${k} Karten`);
        await o.nth((frage * (i + 1) + i) % n).click();
        await p.click("#legenButton");
        await Promise.race([p.locator("#waiting").waitFor(), p.locator("#result").waitFor()]).catch(() =>
          ok(false, `${p.label}: Karte kommt nicht an`),
        );
      }),
    );
    if (fehlt >= 0) await tv.click("#revealButton");
    await tv.locator("#reveal").waitFor();
    await tv.locator(".song-karte").waitFor();
    await Promise.all(
      handys.map((p) =>
        p
          .locator("#result")
          .waitFor()
          .catch(() => ok(false, `${p.label} bekommt die Auflösung nicht`)),
      ),
    );
    const zahlen = await tv.evaluate(() =>
      Object.fromEntries(
        [...document.querySelectorAll("#leisten li")].map((l) => [
          l.querySelector(".name").textContent,
          l.querySelector(".zahl").textContent,
        ]),
      ),
    );
    await Promise.all(
      handys.map((p) => stand(p, new RegExp(`Du hast ${zahlen[p.label]?.split("/")[0]} von 5 Karten`))),
    );
    await breite(tv);
    for (const p of handys) await breite(p);
    const k = Object.values(zahlen)
      .map((z) => parseInt(z))
      .sort((a, b) => b - a);
    const ende = /Endstand/.test(await tv.innerText("#nextButton"));
    ok(
      ende === ((k[0] >= 5 && k[0] > k[1]) || frage === 15),
      `Karten ${NAMEN.map((n) => zahlen[n]).join(" ")}${ende ? ", Spiel zu Ende" : ""}`,
    );
    await tv.evaluate(() => {
      window.clips = 0;
    });
    await tv.click("#nextButton");
    if (ende) break;
  }
  log(`Handys hatten den Song nach ${Math.max(...zeiten)} ms (längste Zeit)`);
  frage = 0;
  await tv.locator("#endAnsichten").waitFor();
  ok(/Karten/.test(await tv.innerText("#finalScores")), "Endstand zeigt Karten");
}

try {
  await beitreten();
  const e = MODUS === "zeitleiste" ? await zeitleiste() : await quiz();
  await Promise.all(
    handys.map((p) =>
      p
        .locator("#meineStatistik li")
        .first()
        .waitFor()
        .catch(() => ok(false, `${p.label} sieht keine eigene Statistik`)),
    ),
  );
  await tv.click("#endAnsichten [data-zeigt=statistik]");
  const zeilen = await tv.locator("#statistik tbody tr").allInnerTexts();
  ok(zeilen.length === 4, "Statistik mit vier Spielern");
  if (e)
    for (const n of NAMEN)
      ok(
        zeilen.some((z) => z.includes(n) && z.includes(`${e.treffer[n] || 0}/${e.gesamt}`)),
        `Statistik ${n}: ${e.treffer[n] || 0} von ${e.gesamt} richtig`,
      );
  await breite(tv);
  await tv.click("#endAnsichten [data-zeigt=bestenliste]");
  const liste = await tv.innerText("#bestenliste");
  ok(/zählt nicht/.test(liste) && !NAMEN.some((n) => liste.includes(n)), "Bestenliste ohne Testspieler");
  await tv.reload();
  await tv.locator("#endAnsichten").waitFor();
  ok(true, "Endstand übersteht Neuladen");
  // Nochmal spielen: ohne neuen Scan sitzen alle wieder da, gestartet wird vom Handy
  const alt = await tv.evaluate(() => Object.values(JSON.parse(localStorage.quiz_host_lobby).figuren).sort().join());
  await tv.click("#nochmalSpielen");
  await Promise.all(handys.map((p) => p.locator("#wartenBox").waitFor({ timeout: 20000 })));
  await tv.waitForFunction(() => document.querySelectorAll("#players li").length === 4);
  ok(
    (await tv.evaluate(() => Object.values(JSON.parse(localStorage.quiz_host_lobby).figuren).sort().join())) === alt,
    "Nochmal spielen: alle vier mit ihrer Figur wieder da",
  );
  await handys[0].click("#startButton");
  await Promise.all(handys.map((p) => p.locator("#question").waitFor({ timeout: 20000 })));
  ok(true, "Zweites Spiel vom Handy gestartet");
  await tv.click("#endButton");
  await tv.click("#endButton");
  await Promise.all(handys.map((p) => p.locator("#finished").waitFor({ timeout: 20000 })));
  ok(await tv.locator("#nochmalSpielen").isVisible(), "Spiel vorzeitig beendet");
} catch (e) {
  ok(false, "ABBRUCH " + ohneUrl(e.message));
}
log(fehler ? `${fehler} Fehler` : "Generalprobe ohne Fehler");
for (const b of offen.values()) await b.close();
process.exit(fehler ? 1 : 0);
