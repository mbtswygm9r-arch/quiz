// Störfälle: Handy schläft, WLAN weg, Fernseher neu geladen, doppelte Tipper … Welcher, steht im Argument
import {
  BASIS,
  antworte,
  erstelleLobby,
  pruefe,
  pruefeBald,
  starteQuiz,
  szenario,
  treteBei,
  wartAufAufloesung,
  wartAufErgebnis,
  wartAufFrage,
  wartAufFrageNr,
  wartAufWarten,
} from "../helfer.mjs";

const sicht = (p) =>
  p.evaluate(() =>
    ["loading", "question", "waiting", "result", "finished"]
      .filter((i) => document.getElementById(i) && !document.getElementById(i).classList.contains("hidden"))
      .join(),
  );
const STOERUNGEN = {
  async beitritt({ mk }) {
    const tv = await mk({ width: 1280, height: 720 }, "tv");
    const anna = await mk(undefined, "anna");
    const ben = await mk(undefined, "ben");
    const cem = await mk(undefined, "cem");
    const code = await erstelleLobby(tv, { multiple_choice: 2 });
    await treteBei(anna, code, "Anna");
    await treteBei(ben, code, "Ben");
    await treteBei(cem, code, "Cem");
    await anna.reload();
    pruefe(
      (await anna.inputValue("#nameInput")) === "Anna" || (await anna.locator("#wartenBox").isVisible()),
      "Neuladen im Warteraum: Name noch da",
    );
    await ben.evaluate(() => {
      window.__weg = true;
    });
    await tv.waitForFunction(() => document.querySelectorAll("#players li").length === 3);
    await tv.click("#startQuiz");
    await cem.waitForURL(/session-v2/);
    await ben.evaluate(() => {
      window.__weg = false;
      document.dispatchEvent(new Event("visibilitychange"));
    });
    await pruefeBald(ben, async () => /session-v2/.test(ben.url()), "Handy schlief beim Start, kommt nach");
    if (!(await anna.locator("#wartenBox").isVisible()) && /join/.test(anna.url())) {
      await anna.fill("#nameInput", "Anna");
      await anna.click("#nameButton");
    }
    await pruefeBald(
      anna,
      async () => /session-v2/.test(anna.url()),
      "Wieder beitreten im laufenden Spiel führt ins Spiel",
    );
    const falsch = await mk(undefined, "falsch");
    await falsch.goto(BASIS + "/session-v2.html?lobby=XXXXX");
    await falsch.waitForTimeout(800);
    pruefe(
      !/Lade Quiz/.test(await falsch.innerText("body")),
      "Falscher Code auf der Spielseite: verständliche Meldung",
    );
  },
  async schlaf({ mk }) {
    const tv = await mk({ width: 1280, height: 720 }, "tv");
    const anna = await mk(undefined, "anna");
    const ben = await mk(undefined, "ben");
    const code = await erstelleLobby(tv, { multiple_choice: 4 });
    await treteBei(anna, code, "Anna");
    await treteBei(ben, code, "Ben");
    await starteQuiz(tv, [anna, ben]);
    const aus = (p, x) =>
      p.evaluate((x) => {
        window.__weg = x;
        if (!x) document.dispatchEvent(new Event("visibilitychange"));
      }, x);
    await aus(ben, true);
    await tv.click("#revealButton");
    await wartAufAufloesung(tv);
    await wartAufErgebnis(anna);
    await aus(ben, false);
    await pruefeBald(ben, async () => (await sicht(ben)) === "result", "Auflösung verschlafen, wird nachgeholt");
    await aus(ben, true);
    await tv.click("#nextButton");
    await wartAufFrageNr(tv, 2);
    await wartAufFrage(anna);
    const t = await anna.innerText("#questionText");
    await aus(ben, false);
    await pruefeBald(
      ben,
      async () => (await sicht(ben)) === "question" && (await ben.innerText("#questionText")) === t,
      "Neue Frage verschlafen, wird nachgeholt",
    );
    await aus(ben, true);
    await tv.click("#revealButton");
    await wartAufAufloesung(tv);
    await tv.click("#nextButton");
    await wartAufFrageNr(tv, 3);
    await wartAufFrage(anna);
    const t3 = await anna.innerText("#questionText");
    await aus(ben, false);
    await pruefeBald(
      ben,
      async () => (await sicht(ben)) === "question" && (await ben.innerText("#questionText")) === t3,
      "Ganze Runde verschlafen, richtige Frage da",
    );
    // ohne visibilitychange (nur WLAN weg)
    await ben.evaluate(() => {
      window.__weg = true;
    });
    await tv.click("#revealButton");
    await wartAufAufloesung(tv);
    await tv.click("#nextButton");
    await wartAufFrageNr(tv, 4);
    await wartAufFrage(anna);
    const t4 = await anna.innerText("#questionText");
    await ben.evaluate(() => {
      window.__weg = false;
    });
    await pruefeBald(
      ben,
      async () => (await sicht(ben)) === "question" && (await ben.innerText("#questionText")) === t4,
      "WLAN kurz weg, richtige Frage da",
    );
    await ben.evaluate(() => {
      window.__weg = true;
    });
    await tv.click("#revealButton");
    await wartAufAufloesung(tv);
    await tv.click("#nextButton");
    await tv.waitForSelector("#end:not(.hidden)");
    await ben.evaluate(() => {
      window.__weg = false;
    });
    await pruefeBald(ben, async () => (await sicht(ben)) === "finished", "Ende verschlafen, wird nachgeholt");
  },
  async pause({ mk }) {
    const tv = await mk({ width: 1280, height: 720 }, "tv");
    const anna = await mk(undefined, "anna");
    const ben = await mk(undefined, "ben");
    const code = await erstelleLobby(tv, { multiple_choice: 3 });
    await treteBei(anna, code, "Anna");
    await treteBei(ben, code, "Ben");
    await starteQuiz(tv, [anna, ben]);
    await tv.waitForTimeout(2500);
    await anna.click("#pauseButton");
    await tv.waitForFunction(() => document.querySelector("#pauseButton").textContent === "Weiter");
    await ben.waitForFunction(() => document.querySelector("#pauseButton").textContent === "Weiter");
    pruefe(true, "Pause vom Handy kommt überall an");
    const rest = +(await tv.innerText("#countdown"));
    await ben.reload();
    await wartAufFrage(ben);
    await ben.waitForTimeout(500);
    pruefe((await ben.innerText("#pauseButton")) === "Weiter", "Handy neu geladen in der Pause: Knopf heißt Weiter");
    pruefe(
      Math.abs(+(await ben.innerText("#countdown")) - rest) <= 1,
      `Handy neu geladen in der Pause: Restzeit ${await ben.innerText("#countdown")} statt ${rest}`,
    );
    await tv.reload();
    await tv.waitForSelector("#quiz:not(.hidden)");
    await tv.waitForTimeout(1500);
    pruefe(
      (await tv.innerText("#pauseButton")) === "Weiter" && Math.abs(+(await tv.innerText("#countdown")) - rest) <= 1,
      "TV neu geladen in der Pause: bleibt pausiert",
    );
    await ben.click("#pauseButton");
    await pruefeBald(
      tv,
      async () => (await tv.innerText("#pauseButton")) === "Pause" && +(await tv.innerText("#countdown")) < rest,
      "Weiter vom neu geladenen Handy",
    );
    await antworte(anna, false);
    await wartAufWarten(anna);
    await tv.click("#pauseButton");
    await tv.waitForTimeout(400);
    await antworte(ben, true);
    await wartAufAufloesung(tv);
    pruefe(true, "Letzte Antwort in der Pause löst auf");
    await wartAufErgebnis(anna);
    await tv.click("#pauseButton");
    await tv.waitForTimeout(9500);
    pruefe((await tv.innerText("#questionNumber")) === "1", "Pause in der Auflösung hält");
    await tv.click("#pauseButton");
    await tv.waitForTimeout(6000);
    await wartAufFrageNr(tv, 2);
    await wartAufFrage(anna);
    await wartAufFrage(ben);
    pruefe(
      (await anna.innerText("#pauseButton")) === "Pause" && (await ben.innerText("#pauseButton")) === "Pause",
      "Danach Knöpfe wieder auf Pause",
    );
  },
  async pausestufe({ mk }) {
    const tv = await mk({ width: 1280, height: 720 }, "tv");
    const anna = await mk(undefined, "anna");
    const code = await erstelleLobby(tv, { music_steps: 2 });
    await treteBei(anna, code, "Anna");
    await starteQuiz(tv, [anna]);
    await tv.waitForTimeout(1500);
    await tv.click("#pauseButton");
    await tv.waitForTimeout(400);
    await antworte(anna, false);
    await wartAufWarten(anna);
    await tv.waitForTimeout(3500);
    pruefe(
      /1\/4/.test(await tv.innerText("#stepInfo")) && (await tv.innerText("#pauseButton")) === "Weiter",
      "Tipp in der Pause: Stufe wartet",
    );
    await tv.click("#pauseButton");
    await anna.waitForFunction(
      () =>
        /2\/4/.test(document.querySelector("#qPill").textContent) &&
        !document.querySelector("#question").classList.contains("hidden"),
    );
    pruefe((await anna.innerText("#pauseButton")) === "Pause", "Weiter: Stufe 2 beginnt");
    await anna.reload();
    await wartAufFrage(anna);
    pruefe(/2\/4/.test(await anna.innerText("#qPill")), "Handy neu geladen: Stufe 2");
    await tv.reload();
    await tv.waitForSelector("#quiz:not(.hidden)");
    await tv.waitForTimeout(600);
    pruefe(/2\/4/.test(await tv.innerText("#stepInfo")), "TV neu geladen: Stufe 2");
    if ((await tv.innerText("#pauseButton")) === "Weiter") await tv.click("#pauseButton");
    await anna.click("#skipButton");
    await anna.waitForFunction(
      () =>
        /3\/4/.test(document.querySelector("#qPill").textContent) &&
        !document.querySelector("#question").classList.contains("hidden"),
    );
    await antworte(anna, true);
    await wartAufAufloesung(tv);
    pruefe(/\+10/.test(await tv.innerText("#reveal")), "Stufe 3 richtig: +10");
    // Handy verschläft eine Stufe
    await tv.click("#nextButton");
    await wartAufFrageNr(tv, 2);
    await wartAufFrage(anna);
    await anna.evaluate(() => {
      window.__weg = true;
    });
    await tv.evaluate(() => 0);
    await tv.waitForFunction(() => /2\/4/.test(document.querySelector("#stepInfo").textContent), null, {
      timeout: 30000,
    });
    await anna.evaluate(() => {
      window.__weg = false;
    });
    await pruefeBald(
      anna,
      async () => /2\/4/.test(await anna.innerText("#qPill")),
      "Stufenwechsel verschlafen, wird nachgeholt",
    );
  },
  async netz({ mk }) {
    const tv = await mk({ width: 1280, height: 720 }, "tv");
    const anna = await mk(undefined, "anna");
    const code = await erstelleLobby(tv, { multiple_choice: 6 }, 20);
    await treteBei(anna, code, "Anna");
    await starteQuiz(tv, [anna]);
    const k = (p, ...n) =>
      p.evaluate((n) => {
        window.__kaputt = n;
      }, n);
    await k(anna, "submit_answer", "submit_text_answer");
    await antworte(anna, true);
    await anna.waitForTimeout(500);
    const m = await anna.innerText("#answerError");
    pruefe(m && !/TypeError|fetch/.test(m), "Antwort geht nicht raus: Meldung „" + m + "“");
    if (await anna.locator("#options").isVisible())
      pruefe(await anna.locator("#options button").first().isEnabled(), "Danach nochmal möglich");
    await antworte(anna, true);
    await wartAufAufloesung(tv);
    await k(anna);
    await k(tv, "next_question");
    await pruefeBald(
      tv,
      async () => (await tv.innerText("#questionNumber")) === "2",
      "TV: Fehler beim Weiterschalten erholt sich",
      16000,
    );
    if ((await tv.innerText("#questionNumber")) !== "2") {
      await tv.click("#nextButton");
      await wartAufFrageNr(tv, 2);
    }
    await wartAufFrage(anna);
    await k(tv, "reveal_round");
    await antworte(anna, true);
    await pruefeBald(tv, () => tv.locator("#reveal").isVisible(), "TV: Fehler beim Auflösen erholt sich");
    if (!(await tv.locator("#reveal").isVisible())) await tv.click("#revealButton");
    await wartAufAufloesung(tv);
    await k(tv, "questions");
    await tv.click("#nextButton");
    await pruefeBald(
      tv,
      async () => (await tv.innerText("#questionNumber")) === "3" && !(await tv.locator("#reveal").isVisible()),
      "TV: Frage lädt beim ersten Mal nicht, erholt sich",
      12000,
    );
  },
  async netzhandy({ mk }) {
    const tv = await mk({ width: 1280, height: 720 }, "tv");
    const anna = await mk(undefined, "anna");
    const code = await erstelleLobby(tv, { multiple_choice: 9 });
    await treteBei(anna, code, "Anna");
    await starteQuiz(tv, [anna]);
    const k = (p, ...n) =>
      p.evaluate((n) => {
        window.__kaputt = n;
      }, n);
    let n = 1;
    for (const t of ["questions", "question_options", "players", "rounds"]) {
      await tv.click("#revealButton");
      await wartAufAufloesung(tv);
      await wartAufErgebnis(anna);
      await k(anna, t);
      await tv.click("#nextButton");
      await wartAufFrageNr(tv, ++n);
      await pruefeBald(
        anna,
        async () =>
          (await sicht(anna)) === "question" &&
          ((await anna.locator("#options button").count()) > 0 || (await anna.locator("#textForm").isVisible())),
        "Handy: Fehler bei " + t + " erholt sich",
      );
    }
    await tv.click("#revealButton");
    await wartAufErgebnis(anna);
    await tv.click("#nextButton");
    await wartAufFrageNr(tv, n + 1);
    await wartAufFrage(anna);
    if (await anna.locator("#textForm").isVisible()) {
      await anna.fill("#textAnswer", "halb getip");
      await k(anna, "rounds");
      await anna.waitForTimeout(9000);
      pruefe((await anna.inputValue("#textAnswer")) === "halb getip", "Aussetzer beim Tippen: Text bleibt");
    } else console.log("ok   (Wahlfrage, Tippen nicht geprüft)");
    await k(anna, "round_results");
    await tv.click("#revealButton");
    await wartAufAufloesung(tv);
    await pruefeBald(
      anna,
      async () => /Richtige Antwort: ./.test(await anna.innerText("body")),
      "Handy: Auflösung lädt beim ersten Mal nicht",
    );
  },
  async lobbyweg({ mk }) {
    const tv = await mk({ width: 1280, height: 720 }, "tv");
    const anna = await mk(undefined, "anna");
    const ben = await mk(undefined, "ben");
    const code = await erstelleLobby(tv, { multiple_choice: 2, music_steps: 1 });
    await tv.evaluate(() => {
      window.__weg = true;
    });
    await treteBei(anna, code, "Anna");
    await tv.waitForTimeout(500);
    await tv.evaluate(() => {
      window.__weg = false;
    });
    await pruefeBald(
      tv,
      async () => (await tv.locator("#players li").count()) === 1,
      "TV hat Beitritt verpasst, wird nachgeholt",
    );
    await treteBei(ben, code, "Ben");
    await starteQuiz(tv, [anna, ben]);
    // Doppelabgabe und gleichzeitige Antworten
    await Promise.all([antworte(anna, true), antworte(ben, true)].map((x) => x.catch(() => {})));
    let i = 0;
    while (!(await tv.locator("#reveal").isVisible()) && i++ < 20) await tv.waitForTimeout(300);
    await wartAufAufloesung(tv);
    pruefe(
      (await tv.innerText("#reveal")).match(/\+\d+/g).length === 1,
      "Gleichzeitig geantwortet: nur einer gewertet",
    );
    // Umwerten kommt auf dem Handy an
    await wartAufErgebnis(anna);
    await wartAufErgebnis(ben);
    const g = /Richtig/.test(await anna.innerText("#resultText")) ? anna : ben;
    const s = await g.innerText("#result .stand");
    await tv.locator("#answers button.richtig").first().click();
    await pruefeBald(
      g,
      async () => /falsch/i.test(await g.innerText("#resultText")) && (await g.innerText("#result .stand")) !== s,
      "Umwerten am TV kommt am Handy an",
    );
    await tv.waitForTimeout(9000);
    pruefe((await tv.innerText("#questionNumber")) === "1", "Nach dem Umwerten kein automatisches Weiter");
    await tv.click("#nextButton");
    // niemand antwortet: läuft von selbst durch
    await wartAufFrageNr(tv, 2);
  },
  async zeitab({ mk }) {
    const tv = await mk({ width: 1280, height: 720 }, "tv");
    const anna = await mk(undefined, "anna");
    const code = await erstelleLobby(tv, { multiple_choice: 2 }, 20);
    await treteBei(anna, code, "Anna");
    await starteQuiz(tv, [anna]);
    await tv.waitForSelector("#reveal:not(.hidden)", { timeout: 24000 });
    await wartAufErgebnis(anna);
    pruefe(/Keine Antwort/.test(await anna.innerText("#resultText")), "Zeit läuft ab: Auflösung");
    await tv.waitForFunction(() => document.querySelector("#questionNumber").textContent === "2", null, {
      timeout: 12000,
    });
    pruefe(true, "Weiter ohne Klick");
    await wartAufFrage(anna);
    await tv.waitForSelector("#reveal:not(.hidden)", { timeout: 24000 });
    await tv.waitForSelector("#end:not(.hidden)", { timeout: 12000 });
    await anna.waitForSelector("#finished:not(.hidden)");
    pruefe(true, "Ganzes Spiel läuft ohne Eingabe bis zum Ende");
  },
  async tippen({ mk }) {
    const tv = await mk({ width: 1280, height: 720 }, "tv");
    const anna = await mk(undefined, "anna");
    const code = await erstelleLobby(tv, { music_steps: 1 });
    await treteBei(anna, code, "Anna");
    await starteQuiz(tv, [anna]);
    await anna.fill("#textAnswer", "halb getip");
    await anna.evaluate(() => {
      window.__weg = true;
    });
    await anna.waitForTimeout(6000);
    await anna.evaluate(() => {
      window.__weg = false;
    });
    await anna.waitForTimeout(5000);
    pruefe((await anna.inputValue("#textAnswer")) === "halb getip", "Aussetzer beim Tippen: Text bleibt");
    await anna.evaluate(() => {
      window.__kaputt = ["my_tries"];
    });
    await antworte(anna, true);
    await pruefeBald(
      anna,
      async () =>
        (await sicht(anna)) === "result" || (await anna.innerText("#waitingTitle").then((t) => /erraten/i.test(t))),
      "Tipp gewertet, Rückmeldung lädt beim ersten Mal nicht",
    );
  },
  async doppelt({ mk }) {
    const tv = await mk({ width: 1280, height: 720 }, "tv");
    const anna = await mk(undefined, "anna");
    await tv.goto(BASIS + "/host.html");
    await tv.dblclick("#createLobby");
    await tv.waitForSelector("#mix-quote", { state: "attached" });
    await tv.click("#mehrKnopf");
    await tv.waitForTimeout(700);
    const c1 = (await tv.textContent("#lobbyCode")).trim();
    pruefe(new URL(tv.url()).searchParams.get("lobby") === c1, "Doppelklick Lobby erstellen: Code und Adresse gleich");
    pruefe(
      (await tv.locator("#mix .mix-zeile").count()) === 5,
      "Doppelklick: Fragenliste nicht doppelt (" + (await tv.locator("#mix .mix-zeile").count()) + ")",
    );
    for (const f of await tv.locator("#mix input").all()) {
      await f.fill(/multiple/.test(await f.getAttribute("id")) ? "4" : "0");
      await f.blur();
    }
    await tv.click("#weiterZumCode");
    const code = (await tv.textContent("#lobbyCode")).trim();
    await treteBei(anna, code, "Anna");
    await tv.waitForSelector("#startQuiz:not([disabled])");
    await tv.dblclick("#startQuiz");
    await anna.waitForURL(/session-v2/);
    await wartAufFrage(anna);
    await tv.dblclick("#revealButton").catch(() => {});
    await wartAufAufloesung(tv);
    await tv.dblclick("#nextButton");
    await tv.waitForTimeout(1500);
    pruefe(
      (await tv.innerText("#questionNumber")) === "2",
      "Doppelklick Nächste Frage überspringt nichts: " + (await tv.innerText("#questionNumber")),
    );
    await wartAufFrage(anna);
    pruefe(!/Fehler/.test(await tv.innerText("#status")), "Kein Fehler auf dem TV: " + (await tv.innerText("#status")));
    // 2. TV-Fenster / Zurück
    await anna.goBack().catch(() => {});
    await anna.waitForTimeout(800);
    if (/join/.test(anna.url())) {
      await pruefeBald(
        anna,
        async () => {
          if (
            /join/.test(anna.url()) &&
            (await anna.locator("#nameBox").isVisible()) &&
            (await anna.locator("#nameButton").isEnabled())
          ) {
            await anna.fill("#nameInput", "Anna");
            await anna.click("#nameButton");
          }
          return /session-v2/.test(anna.url());
        },
        "Zurück-Taste am Handy: findet wieder ins Spiel",
      );
    }
  },
  async tvreload({ mk }) {
    const tv = await mk({ width: 1280, height: 720 }, "tv");
    const anna = await mk(undefined, "anna");
    const ben = await mk(undefined, "ben");
    const code = await erstelleLobby(tv, { multiple_choice: 1, quote: 1, music: 1 });
    await treteBei(anna, code, "Anna");
    await treteBei(ben, code, "Ben");
    await starteQuiz(tv, [anna, ben]);
    for (let q = 1; q <= 3; q++) {
      await wartAufFrageNr(tv, q);
      await wartAufFrage(anna);
      await wartAufFrage(ben);
      await tv.waitForTimeout(1200);
      const z = +(await tv.innerText("#countdown"));
      await antworte(anna, false);
      await wartAufWarten(anna);
      await tv.reload();
      await tv.waitForSelector("#quiz:not(.hidden)");
      await tv.waitForTimeout(900);
      const z2 = +(await tv.innerText("#countdown"));
      pruefe(
        (await tv.innerText("#questionNumber")) === String(q) && z - z2 >= 0 && z - z2 <= 5,
        `TV neu geladen in Frage ${q}: Uhr ${z} -> ${z2}`,
      );
      await anna.reload();
      await wartAufWarten(anna);
      await antworte(ben, false);
      let i = 0;
      while (!(await tv.locator("#reveal").isVisible()) && i++ < 4) {
        await tv.waitForTimeout(800);
        for (const p of [anna, ben]) if (await p.locator("#question").isVisible()) await antworte(p, false);
      }
      await wartAufAufloesung(tv);
      const s = await tv.innerText("#playerStatus");
      await tv.reload();
      await wartAufAufloesung(tv);
      await tv.waitForTimeout(500);
      pruefe((await tv.innerText("#playerStatus")) === s, "TV neu geladen in der Auflösung: Punkte gleich");
      await ben.reload();
      await wartAufErgebnis(ben);
      pruefe(/falsch/i.test(await ben.innerText("#resultText")), "Handy neu geladen in der Auflösung");
      await tv.click("#nextButton");
    }
    await tv.waitForSelector("#end:not(.hidden)");
  },
};
szenario(STOERUNGEN[process.argv[2]]);
