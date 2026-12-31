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
const FRIST_MS = 30_000;

async function leseArt(handy) {
  const stufe = (await handy.innerText("#qPill")).toLowerCase();
  if (/frei|4 antw|2 antw/.test(stufe)) return "zitat";
  if (/stufe/.test(stufe)) return "song";
  return (await handy.locator("#textForm").isVisible()) ? "text" : "wahl";
}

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
    // Handys hängen dem Fernseher etwas nach: erst antworten, wenn keines mehr das alte Ergebnis zeigt
    for (const p of ps) await wartAufFrage(p);
    const ende = Date.now() + FRIST_MS;
    for (let versuch = 1; !(await tv.locator("#reveal").isVisible()) && Date.now() < ende; versuch++) {
      for (const [i, p] of ps.entries()) {
        // hat schon geantwortet oder die Auflösung ist da
        if (!(await p.locator("#question").isVisible())) continue;
        arten[await leseArt(p)] = 1;
        // Kommt die Auflösung dazwischen, geht der Klick ins Leere. Kurze Frist, damit er nicht die nächste Frage trifft
        await antworte(p, (i + q + versuch) % 4 === 0, 1000).catch(() => {});
      }
      await tv.waitForTimeout(300);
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
