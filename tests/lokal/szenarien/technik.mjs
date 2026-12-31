// Technik: Ausfall von Medien, Ton-Test, Netz-Check, Uhr ohne Echtzeit, letztes Spiel fortsetzen
import {
  antworte,
  BASIS,
  bildpfad,
  erstelleLobby,
  pruefe,
  starteQuiz,
  szenario,
  treteBei,
  wartAufAufloesung,
  wartAufErgebnis,
  wartAufFrage,
  wartAufFrageNr,
} from "../helfer.mjs";

async function gibNamenEin(handy, code, name) {
  await handy.goto(`${BASIS}/join.html?lobby=${code}`);
  await handy.fill("#nameInput", name);
  await handy.click("#nameButton");
}

async function lesePunkte(handy) {
  const stand = handy.locator("#result .stand", { hasText: /\d+ Punkte/ });
  return Number((await stand.innerText()).match(/(\d+) Punkte/)[1]);
}

const FAELLE = {
  async ausfall({ mk }) {
    const tv = await mk({ width: 1280, height: 720 }, "tv");
    const anna = await mk(undefined, "anna");
    let sperr = true;
    await tv.route("**/clip.wav", (r) => (sperr ? r.abort() : r.continue()));
    const code = await erstelleLobby(tv, { music_steps: 4, multiple_choice: 1 });
    await treteBei(anna, code, "Anna");
    await starteQuiz(tv, [anna]);
    let vor = "";
    const t0 = Date.now();
    while (Date.now() - t0 < 70000) {
      const x =
        (await tv.innerText("#status")) +
        "|" +
        (await tv.innerText("#questionNumber")) +
        "|" +
        (await tv.innerText("#pauseButton"));
      if (x !== vor) {
        console.log("   ", ((Date.now() - t0) / 1000).toFixed(0) + "s", x);
        vor = x;
      }
      if (/Weiter/.test(x)) break;
      if ((await tv.locator("#stepInfo").isVisible()) === false && (await tv.locator("#reveal").isHidden())) {
        await tv.click("#revealButton").catch(() => {});
        await tv.click("#nextButton");
      }
      await tv.waitForTimeout(400);
    }
    // Der Hinweis erscheint erst, wenn die Datenbank die Pause bestätigt hat, also kurz nach dem Knopf
    await tv.locator("#status", { hasText: "Hotspot" }).waitFor();
    pruefe(/Weiter/.test(vor), "Drei Ausfälle: angehalten mit Hinweis");
    sperr = false;
    await tv.click("#pauseButton");
    await tv.waitForFunction(() => document.querySelector(".clip-bar .laeuft"));
    pruefe(true, "Nach „Weiter“ läuft der Song");
    pruefe(!(await tv.innerText("#status")), "Meldung weg");
  },
  async tontest({ mk }) {
    const tv = await mk({ width: 1280, height: 720 }, "tv");
    await erstelleLobby(tv, { multiple_choice: 1 });
    await tv.waitForTimeout(800);
    pruefe(
      (await tv.innerText("#technik")) === "",
      "Netz in Ordnung: kein Hinweis: " + (await tv.innerText("#technik")),
    );
    await tv.click("#tonTest");
    await tv.waitForTimeout(700);
    await tv.screenshot({ path: bildpfad("technik-ton") });
    await tv.waitForFunction(() => /in Ordnung/.test(document.querySelector("#technik").textContent));
    pruefe(true, "Ton-Test meldet alles in Ordnung");
    const tv2 = await mk({ width: 1280, height: 720 }, "tv2");
    await tv2.route("**/clip.wav", (r) => r.abort());
    await erstelleLobby(tv2, { multiple_choice: 1 });
    await tv2.waitForFunction(() => /Songs kommen/.test(document.querySelector("#technik").textContent));
    await tv2.waitForTimeout(500);
    await tv2.screenshot({ path: bildpfad("technik-ton2") });
    pruefe(true, "Songs gesperrt: Hinweis");
  },
  async uhr({ mk }) {
    const tv = await mk({ width: 1280, height: 720 }, "tv");
    const anna = await mk(undefined, "anna");
    const code = await erstelleLobby(tv, { multiple_choice: 3 });
    await treteBei(anna, code, "Anna");
    await starteQuiz(tv, [anna]);
    await anna.evaluate(() => {
      window.__stumm = true;
    });
    await anna.waitForTimeout(6000);
    const x = +(await anna.innerText("#countdown"));
    const y = +(await tv.innerText("#countdown"));
    pruefe(Math.abs(x - y) <= 1, `Ohne Echtzeit läuft die Uhr am Handy: ${x} / TV ${y}`);
    const c = tv.context();
    const n = await c.newPage();
    await n.route("**/assets/vendor/supabase.js", (r) => r.fallback());
    await tv.goto("about:blank");
    await n.goto(BASIS + "/host.html");
    await n.click("#fortsetzen");
    await n.waitForSelector("#quiz:not(.hidden)");
    pruefe(true, "Letztes Spiel fortsetzen");
    const fremd = await mk(undefined, "fremd");
    await fremd.goto(BASIS + "/session-v2.html?lobby=" + code);
    await fremd.waitForURL(/join/);
    pruefe(true, "Fremdes Handy auf der Spielseite landet beim Beitreten");
    const kurz = await mk(undefined, "kurz");
    await kurz.goto(BASIS + "/index.html?lobby=" + code);
    await kurz.waitForURL(/join.html\?lobby/);
    const kurz2 = await mk({ width: 1280, height: 720 }, "kurz2", { screen: { width: 1280, height: 720 } });
    await kurz2.goto(BASIS + "/index.html");
    await kurz2.waitForURL(/host/);
    pruefe(true, "Kurzadresse leitet richtig");
  },
  // Wiedereinstieg mit anderem Handy, vor und während des Spiels, und eine Nachzüglerin
  async platz({ mk }) {
    const tv = await mk({ width: 1280, height: 720 }, "tv");
    const anna = await mk(undefined, "anna");
    const ben = await mk(undefined, "ben");
    const code = await erstelleLobby(tv, { multiple_choice: 4 });
    await treteBei(anna, code, "Anna");
    await treteBei(ben, code, "Ben");
    await ben.goto("about:blank");

    const ben2 = await mk({ width: 360, height: 640 }, "ben2");
    await gibNamenEin(ben2, code, "ben");
    await ben2.click("#platzButton");
    await ben2.waitForSelector("#wartenBox", { state: "visible" });
    await tv.waitForTimeout(500);
    pruefe((await tv.locator("#players li").count()) === 2, "Platz in der Lobby übernommen, kein dritter Spieler");

    await starteQuiz(tv, [anna, ben2]);
    pruefe((await tv.innerText("#codeInfo")).endsWith(code), "TV zeigt den Lobby-Code im Spiel");
    await antworte(ben2, true);
    await wartAufAufloesung(tv);
    const punkte = await lesePunkte(ben2);
    await tv.click("#nextButton");
    await wartAufFrageNr(tv, 2);

    const ben3 = await mk(undefined, "ben3");
    await gibNamenEin(ben3, code, "Ben");
    await ben3.click("#platzButton");
    await ben3.waitForURL(/session-v2/);
    await wartAufFrage(ben3);
    pruefe(true, "Platz im laufenden Spiel übernommen");

    const dora = await mk(undefined, "dora");
    await gibNamenEin(dora, code, "Dora");
    await dora.waitForURL(/session-v2/);
    await wartAufFrage(dora);
    pruefe(true, "Nachzüglerin steigt ein");

    await wartAufFrage(anna);
    await antworte(dora, true);
    await wartAufAufloesung(tv);
    await wartAufErgebnis(ben3);
    pruefe((await lesePunkte(ben3)) === punkte, `Punkte nach Übernahme erhalten: ${punkte}`);
    pruefe((await tv.locator("#playerStatus li").count()) === 3, "TV zeigt drei");

    await tv.click("#nextButton");
    await wartAufFrageNr(tv, 3);
    const frage = await tv.innerText("#questionText");
    for (const handy of [anna, ben3, dora]) await handy.locator("#question", { hasText: frage }).waitFor();
    await antworte(anna, false);
    await antworte(ben3, false);
    await tv.waitForTimeout(600);
    pruefe(await tv.locator("#reveal").isHidden(), "wartet auf alle drei");
    await antworte(dora, false);
    await wartAufAufloesung(tv);
    pruefe(true, "Nach der dritten Antwort kommt die Auflösung");
  },
};
szenario(FAELLE[process.argv[2]]);
