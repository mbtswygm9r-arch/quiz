// Technik: Ausfall von Medien, Ton-Test, Netz-Check, Uhr ohne Echtzeit, letztes Spiel fortsetzen
import { BASIS, bildpfad, erstelleLobby, pruefe, starteQuiz, szenario, treteBei } from "../helfer.mjs";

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
    pruefe(/Hotspot/.test(vor), "Drei Ausfälle: angehalten mit Hinweis");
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
};
szenario(FAELLE[process.argv[2]]);
