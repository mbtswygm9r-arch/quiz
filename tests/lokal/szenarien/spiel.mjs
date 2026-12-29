// Ganzes Spiel mit n Spielern über alle Fragenarten; Punkte auf Handy und Fernseher sind gleich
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
} from "../helfer.mjs";
const N = Number(process.argv[2]);

szenario(async ({ mk }) => {
  const tv = await mk({ width: 1280, height: 720 }, "tv");
  const ps = [];
  for (let i = 0; i < N; i++) ps.push(await mk(undefined, "s" + i));
  const mix = { multiple_choice: 3, image: 2, music: 2, music_steps: 1, quote: 2 };
  const T = 10;
  const code = await erstelleLobby(tv, mix, 40);
  for (const [i, p] of ps.entries()) await treteBei(p, code, ["Anna", "Ben", "Cem", "Dora"][i]);
  await starteQuiz(tv, ps);
  const arten = {};
  for (let q = 1; q <= T; q++) {
    await wartAufFrageNr(tv, q);
    let runde = 0;
    while (!(await tv.locator("#reveal").isVisible()) && runde < 5) {
      runde++;
      for (const [i, p] of ps.entries()) {
        const st = await Promise.race([
          wartAufFrage(p).then(() => "f"),
          wartAufErgebnis(p).then(() => "e"),
          p
            .waitForFunction(
              () =>
                document.querySelector("#waitingTitle").textContent === "Erraten!" &&
                !document.querySelector("#waiting").classList.contains("hidden"),
            )
            .then(() => "w"),
        ]);
        if (st === "f") {
          const s = (await p.innerText("#qPill")).toLowerCase();
          arten[
            /frei|4 antw|2 antw/.test(s)
              ? "zitat"
              : /stufe/.test(s)
                ? "song"
                : (await p.locator("#textForm").isVisible())
                  ? "text"
                  : "wahl"
          ] = 1;
          const t0 = Date.now();
          const vor = process.env.V && (await p.innerText("body")).replace(/\s+/g, " ").slice(0, 200);
          await Promise.race([
            antworte(p, (i + q + runde) % 4 === 0).catch(async (e) => {
              if (process.env.V)
                console.log(
                  "nicht getippt",
                  q,
                  runde,
                  i,
                  e.message.replace(/\s+/g, " ").slice(0, 300),
                  "##",
                  vor,
                  "##",
                  (await p.innerText("body")).replace(/\s+/g, " ").slice(0, 200),
                );
            }),
            wartAufErgebnis(p).catch(() => {}),
          ]);
          if (process.env.V) console.log(q, runde, i, Date.now() - t0);
        }
      }
      await tv.waitForTimeout(600);
    }
    await wartAufAufloesung(tv);
    for (const p of ps) await wartAufErgebnis(p);
    await tv.waitForTimeout(500);
    const punkteTv = (await tv.locator("#playerStatus li").allInnerTexts())
      .map((t) => +t.match(/(\d+) Pkt/)[1])
      .sort((a, b) => b - a);
    const hs = [];
    for (const p of ps) hs.push(+(await p.innerText("#result .stand")).match(/(\d+) Punkte/)[1]);
    if (JSON.stringify(punkteTv) !== JSON.stringify(hs.sort((a, b) => b - a)))
      pruefe(false, `${N} Spieler Frage ${q}: Punkte TV ${punkteTv} Handy ${hs}`);
    await tv.click("#nextButton");
  }
  await tv.waitForSelector("#end:not(.hidden)");
  for (const p of ps) await p.waitForSelector("#finished:not(.hidden)");
  pruefe(
    (await tv.locator("#finalScores li").count()) === N,
    `${N} Spieler: ${T} Fragen, Endstand ${await tv.innerText("#winner")} ${Object.keys(arten)}`,
  );
  await ps[0].reload();
  await ps[0].waitForSelector("#finished:not(.hidden)");
  await tv.reload();
  await tv.waitForSelector("#end:not(.hidden)");
  pruefe(true, `${N} Spieler: Endstand übersteht Neuladen`);
});
