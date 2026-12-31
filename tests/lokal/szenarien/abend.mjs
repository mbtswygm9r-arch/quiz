// Ein ganzer Abend: jede Fragenart, Start und Weiter vom Handy, Nochmal spielen, vorzeitig beenden
import {
  BASIS,
  antworte,
  bildpfad,
  erstelleLobby,
  pruefe,
  szenario,
  treteBei,
  wartAufAufloesung,
  wartAufErgebnis,
  wartAufFrage,
  wartAufFrageNr,
  wartAufWarten,
} from "../helfer.mjs";

szenario(async ({ mk }) => {
  const W = +(process.env.W || 1920);
  const H = +(process.env.H || 1080);
  const tv = await mk({ width: W, height: H }, "tv");
  const ps = [];
  for (const [w, x] of [
    [390, 844],
    [375, 667],
    [360, 640],
    [844, 390],
  ])
    ps.push(await mk({ width: w, height: x }, w + "", { isMobile: true, hasTouch: true }));
  const s = async (p, n) => {
    await p.waitForTimeout(700);
    await p.screenshot({ path: bildpfad("abend-" + n) });
  };
  await tv.goto(BASIS + "/host.html");
  await tv.waitForTimeout(400);
  await s(tv, "t00-start");
  const code = await erstelleLobby(
    tv,
    { multiple_choice: 3, image: 2, music: 1, music_steps: 1, quote: 1, song_facts: 2 },
    60,
  );
  await tv.click("#zuEinstellungen");
  await s(tv, "t01-einst");
  await tv.click("#mehrKnopf");
  await s(tv, "t02-weitere");
  await tv.click("#weiterZumCode");
  const N = ["Anna", "Maximilian", "Mehmet", "Jule"];
  for (const [i, p] of ps.entries()) {
    if (i === 3) pruefe(!(await ps[0].locator("#startButton").isVisible()), "Startknopf erst, wenn alle da sind");
    await treteBei(p, code, N[i]);
  }
  await ps[0].locator("#startButton").waitFor({ state: "visible" });
  await s(ps[0], "h00-warten");
  await s(ps[1], "h01-warten");
  await s(ps[3], "h02-warten");
  await ps[1].click(".figurenwahl [data-figur=d]:not([disabled])");
  await tv.waitForSelector("#figuren [data-figur=d]");
  await s(tv, "t03-lobby");
  await ps[0].click("#startButton");
  pruefe(true, "Start vom Handy");
  for (const p of ps) {
    await p.waitForURL(/session-v2/);
  }
  const da = {};
  for (let q = 1; q <= 10; q++) {
    await wartAufFrageNr(tv, q);
    for (const p of ps) await wartAufFrage(p);
    const art = await tv.textContent("#artInfo");
    const wahl = (await ps[0].locator("#options button").count()) > 0;
    const k = art + (wahl ? "-wahl" : "-text");
    const neu = !da[k];
    da[k] = 1;
    if (neu) {
      await s(tv, `t1-${k}`);
      for (const [i, p] of ps.entries()) await s(p, `h1-${k}-${i}`);
    }
    const o = await tv.evaluate(() => [
      document.documentElement.scrollHeight - innerHeight,
      document.documentElement.scrollWidth - innerWidth,
    ]);
    if (o[0] > 2 || o[1] > 2) pruefe(false, k + " TV zu groß " + o);
    if (wahl && !(await tv.locator(".zeitleiste").count()))
      pruefe(
        await tv
          .locator("#auswahl li")
          .allInnerTexts()
          .then(
            async (t) =>
              JSON.stringify(t.map((x) => x.replace(/\s+/g, ""))) ===
              JSON.stringify(
                (
                  await ps[0].locator("#options button").evaluateAll((b) => b.map((x) => x.dataset.key + x.textContent))
                ).map((x) => x.replace(/\s+/g, "")),
              ),
          ),
        k + ": TV und Handy gleiche Antworten",
      );
    if (q === 2) {
      await ps[0].click("#pauseButton");
      await tv.waitForSelector(".pausiert");
      await s(tv, "t2-pause");
      await s(ps[0], "h2-pause");
      await ps[0].click("#pauseButton");
      await tv.waitForSelector("#quiz:not(.pausiert)");
    }
    if (wahl) {
      await antworte(ps[1], false).catch(() => {});
      await Promise.race([wartAufWarten(ps[1]), wartAufErgebnis(ps[1])]).catch(() => {});
      if (neu) await s(ps[1], `h3-${k}`);
      // Beim Songwissen kann schon der erste Tipp zufällig stimmen. Dann ist die Frage vorbei: nicht lange warten,
      // sonst blättert der Fernseher weiter und der Tipp landet in der nächsten Frage
      await antworte(ps[2], true, 1000).catch(() => {});
    } else {
      await antworte(ps[1], false);
      await antworte(ps[2], true);
    }
    await tv.waitForTimeout(500);
    if (!(await tv.locator("#reveal").isVisible())) await tv.click("#revealButton");
    await wartAufAufloesung(tv);
    for (const p of ps) await wartAufErgebnis(p);
    if (neu) {
      await tv.waitForTimeout(1300);
      await s(tv, `t4-${k}`);
      await s(ps[2], `h4-${k}`);
      await s(ps[1], `h5-${k}`);
      await s(ps[3], `h6-${k}`);
    }
    const o2 = await tv.evaluate(() => [
      document.documentElement.scrollHeight - innerHeight,
      document.documentElement.scrollWidth - innerWidth,
    ]);
    if (o2[0] > 2 || o2[1] > 2) pruefe(false, k + " Auflösung TV zu groß " + o2);
    if (q < 10) {
      await ps[0].waitForFunction(() => !document.querySelector("#weiterButton").disabled);
      await ps[0].click("#weiterButton");
      await ps[3].click("#weiterButton").catch(() => {});
    } else await tv.click("#nextButton");
  }
  pruefe(true, "Weiter vom Handy, ohne doppelt zu springen");
  await tv.waitForSelector("#end:not(.hidden)");
  for (const p of ps) await p.waitForSelector("#finished:not(.hidden)");
  await tv.waitForSelector("#endAnsichten:not(.hidden)");
  await s(tv, "t5-ende");
  await s(ps[0], "h7-ende");
  await s(ps[2], "h8-sieger");
  await s(ps[1], "h9-ende");
  const vor = await tv.evaluate(() => JSON.parse(localStorage.quiz_host_lobby).figuren);
  await tv.waitForTimeout(2500);
  await ps[2].click("#revancheButton");
  for (const p of ps) {
    await p.waitForURL(/join\.html/, { timeout: 15000 });
    await p.waitForSelector("#wartenBox", { state: "visible" });
  }
  await tv.waitForFunction(() => document.querySelectorAll("#players li").length === 4);
  const neu = (await tv.textContent("#lobbyCode")).trim();
  pruefe(neu !== code, "neue Lobby, alle vier ohne Scan wieder da");
  const nach = await tv.evaluate(() => JSON.parse(localStorage.quiz_host_lobby).figuren);
  pruefe(
    JSON.stringify(Object.values(vor).sort()) === JSON.stringify(Object.values(nach).sort()) &&
      (await tv.evaluate(() => [...document.querySelectorAll("#players li")].length)) === 4,
    "gleiche Figuren " + Object.values(nach),
  );
  pruefe(
    (await ps[1].locator(".figurenwahl [data-figur=d][aria-pressed=true]").count()) === 1,
    "Maximilian hat wieder Ohr",
  );
  await s(tv, "t6-nochmal");
  await tv.reload();
  await tv.waitForFunction(() => document.querySelectorAll("#players li").length === 4);
  pruefe(await tv.locator("#startQuiz").isEnabled(), "neue Lobby übersteht Neuladen");
  await tv.click("#startQuiz");
  for (const p of ps) {
    await p.waitForURL(/session-v2/);
    await wartAufFrage(p);
  }
  pruefe((await tv.textContent("#questionNumber")) === "1", "zweites Spiel läuft");
  await tv.click("#endButton");
  await tv.waitForTimeout(300);
  await s(tv, "t7-beenden");
  await tv.click("#endButton");
  await tv.waitForSelector("#end:not(.hidden)");
  for (const p of ps) await p.waitForSelector("#finished:not(.hidden)");
  pruefe(true, "vorzeitig beendet");
  // ohne Steuerkanal: Handys finden die neue Runde selbst
  for (const p of ps)
    await p.evaluate(() => {
      window.__stumm = true;
    });
  await tv.click("#nochmalSpielen");
  for (const p of ps) await p.waitForURL(/join\.html/, { timeout: 15000 });
  await tv.waitForFunction(() => document.querySelectorAll("#players li").length === 4);
  pruefe(true, "drittes Spiel, alle da");
});
