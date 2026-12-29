// Bilderrätsel: startet grob, wird schärfer, übersteht Pause, Neuladen und Ladefehler
import {
  bildpfad,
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
} from "../helfer.mjs";

// Anzahl verschiedener Farbblöcke in der mittleren Zeile = grobe Schärfe
const sch = (h) =>
  h.evaluate(() => {
    const c = document.querySelector("canvas.pixelbild");
    if (!c || c.width < 700) return 0;
    const d = c.getContext("2d").getImageData(0, (c.height * 0.52) | 0, c.width, 1).data;
    let n = 1;
    for (let i = 4; i < d.length; i += 4) if (d[i] !== d[i - 4] || d[i + 1] !== d[i - 3] || d[i + 2] !== d[i - 2]) n++;
    return n;
  });
szenario(async (s) => {
  const tv = await s.mk({ width: 1280, height: 720 }, "tv");
  const ps = [
    await s.mk(undefined, "a"),
    await s.mk({ width: 320, height: 568 }, "b"),
    await s.mk(undefined, "c"),
    await s.mk(undefined, "d"),
  ];
  const netz = [];
  for (const p of ps)
    p.on("request", (r) => {
      if (/raum\.webp\?n/.test(r.url())) netz.push(r.url());
    });
  const code = await erstelleLobby(tv, { image: 2 }, 20);
  await treteBei(ps[0], code, "Anna");
  await treteBei(ps[1], code, "Ben");
  await treteBei(ps[2], code, "Mehmet");
  await treteBei(ps[3], code, "Jule");
  await starteQuiz(tv, ps);
  netz.length = 0;
  await tv.waitForTimeout(700);
  const a = await sch(tv);
  await tv.screenshot({ path: bildpfad("bilderraetsel-1") });
  await ps[1].screenshot({ path: bildpfad("bilderraetsel-k") });
  pruefe(
    await tv.evaluate(() => document.documentElement.scrollHeight <= innerHeight + 1),
    "Frage passt " + (await tv.evaluate(() => document.documentElement.scrollHeight - innerHeight)),
  );
  pruefe(a > 1 && a <= 7, "Start grob " + a);
  pruefe((await ps[0].locator("#question img,#question canvas").count()) === 0, "Handy ohne Bild");
  await tv.waitForTimeout(7000);
  const b = await sch(tv);
  pruefe(b > a && b <= 26, "schärfer " + b);
  await tv.screenshot({ path: bildpfad("bilderraetsel-2") });
  await ps[0].click("#pauseButton");
  await tv.waitForTimeout(700);
  const c = await sch(tv);
  await tv.waitForTimeout(4000);
  pruefe((await sch(tv)) === c, "Pause hält Schärfe " + c);
  await tv.reload();
  await tv.waitForSelector("canvas.pixelbild");
  await tv.waitForTimeout(700);
  const c2 = await sch(tv);
  pruefe(c2 === c, "Reload in Pause " + c2);
  await tv.click("#pauseButton");
  await antworte(ps[0], true);
  await tv.waitForTimeout(300);
  await tv.waitForSelector("#reveal:not(.hidden)", { timeout: 20000 });
  const z = await sch(tv);
  pruefe(z > 100, "Zeit um, scharf " + z);
  await tv.waitForTimeout(500);
  await tv.screenshot({ path: bildpfad("bilderraetsel-3") });
  pruefe(
    await tv.evaluate(() => document.documentElement.scrollHeight <= innerHeight + 1),
    "passt " + (await tv.evaluate(() => document.documentElement.scrollHeight - innerHeight)),
  );
  await wartAufErgebnis(ps[0]);
  pruefe(/Richtig/.test(await ps[0].innerText("#resultText")), "Punkte " + (await ps[0].innerText("#resultText")));
  await tv.click("#pauseButton");
  await tv.reload();
  await wartAufAufloesung(tv);
  await tv.waitForTimeout(500);
  pruefe((await sch(tv)) > 100, "Reload in der Auflösung scharf");
  // Bild lädt erst nicht: Meldung, dann von selbst da
  let kaputt = 1;
  await tv.route("**/raum.webp?n*", (r) => (kaputt ? r.abort() : r.continue()));
  const sperre = tv.waitForFunction(() => /Bild lädt nicht/.test(document.querySelector("#status").textContent));
  await tv.click("#nextButton");
  await wartAufFrageNr(tv, 2);
  await sperre;
  pruefe(true, "Meldung bei Ladefehler");
  kaputt = 0;
  await tv.waitForFunction(
    () => document.querySelector("canvas.pixelbild")?.width === 720 && !document.querySelector("#status").textContent,
  );
  pruefe(true, "Bild kommt nach");
  for (const p of ps) await wartAufFrage(p);
  await antworte(ps[0], true);
  await wartAufAufloesung(tv);
  pruefe((await sch(tv)) > 100, "beide fertig, sofort scharf");
  await tv.click("#nextButton");
  await tv.waitForSelector("#end:not(.hidden)");
  pruefe(!netz.length, "Handys laden kein Bild");
});
