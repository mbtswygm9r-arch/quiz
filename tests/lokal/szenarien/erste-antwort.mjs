// Die erste richtige Antwort beendet die Frage
import {
  antworte,
  erstelleLobby,
  pruefe,
  starteQuiz,
  szenario,
  treteBei,
  wartAufAufloesung,
  wartAufErgebnis,
  wartAufFrage,
  wartAufFrageNr,
  wartAufWarten,
} from "../helfer.mjs";

szenario(async ({ mk }) => {
  const tv = await mk({ width: 1280, height: 720 }, "tv");
  const anna = await mk(undefined, "anna");
  const ben = await mk(undefined, "ben");
  const n = { multiple_choice: 3, image: 1, music: 1, music_steps: 2, quote: 1 };
  const T = 8;
  const code = await erstelleLobby(tv, n, 40);
  await treteBei(anna, code, "Anna");
  await treteBei(ben, code, "Ben");
  await starteQuiz(tv, [anna, ben]);
  const arten = {};
  let schlaf = 0;
  let pause = 0;
  for (let q = 1; q <= T; q++) {
    await wartAufFrageNr(tv, q);
    await wartAufFrage(anna);
    await wartAufFrage(ben);
    const st = await anna.locator("#skipButton").isVisible();
    const art = (await tv.locator("#zitatFrage").isVisible()) ? "quote" : st ? "steps" : "einfach";
    arten[art] = (arten[art] || 0) + 1;
    // Ben falsch: Frage läuft weiter
    await antworte(ben, false);
    await wartAufWarten(ben);
    await tv.waitForTimeout(900);
    pruefe(!(await tv.locator("#reveal").isVisible()), `${q} ${art}: falsche Antwort beendet nicht`);
    if (st && arten[art] === 2) {
      await anna.click("#skipButton");
      await tv.waitForFunction(() => /2\//.test(document.querySelector("#stepInfo").textContent));
      await wartAufFrage(anna);
      await wartAufFrage(ben);
    }
    const weg = !st && !schlaf++;
    if (weg)
      await tv.evaluate(() => {
        window.__weg = true;
      });
    const inPause = st && !pause++;
    if (inPause) {
      await tv.click("#pauseButton");
      await tv.waitForTimeout(400);
    }
    const t = Date.now();
    await antworte(anna, true);
    if (weg) {
      await tv.waitForTimeout(1500);
      await tv.evaluate(() => {
        window.__weg = false;
      });
    }
    await wartAufAufloesung(tv);
    const ms = Date.now() - t;
    await wartAufErgebnis(anna);
    await wartAufErgebnis(ben);
    await tv.waitForTimeout(500);
    pruefe(
      (await anna.locator("#result").isVisible()) && !(await anna.locator("#waiting").isVisible()),
      `${q} ${art}${weg ? " TV ohne Netz" : ""}${inPause ? " Pause" : ""}: Auflösung nach ${ms} ms`,
    );
    pruefe((await tv.innerText("#answers")).match(/\+\d+/g)?.length === 1, "nur eine Person bekommt Punkte");
    pruefe(/Richtig/.test(await anna.innerText("#resultText")), "Anna richtig");
    await tv.waitForTimeout(1200);
    pruefe(
      (await tv.locator("#reveal").isVisible()) && /in \d/.test(await tv.innerText("#nextIn")),
      "Auflösung bleibt, Weiter zählt",
    );
    if (q === 2) {
      await tv.reload();
      await wartAufAufloesung(tv);
      pruefe(true, "TV neu geladen");
    }
    await tv.click("#nextButton");
  }
  await tv.waitForSelector("#end:not(.hidden)");
  console.log(JSON.stringify(arten));
});
