// Ganzes Spiel im Modus Zeitleiste mit n Spielern
import pg from "pg";
import {
  bildpfad,
  BASIS,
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
const N = Number(process.argv[2]);
const db = new pg.Pool();

szenario(async ({ mk }) => {
  const tv = await mk(N === 4 ? { width: 1920, height: 1080 } : { width: 1280, height: 720 }, "tv");
  await tv.addInitScript(() => {
    window.clips = 0;
    const o = AudioBufferSourceNode.prototype.start;
    AudioBufferSourceNode.prototype.start = function (...a) {
      // das leise Dauerrauschen zählt nicht als Song
      if (!this.loop) window.clips++;
      return o.apply(this, a);
    };
  });
  const G = [
    { width: 390, height: 844 },
    { width: 360, height: 640 },
    { width: 430, height: 932 },
    { width: 320, height: 568 },
  ];
  const ps = [];
  for (let i = 0; i < N; i++) ps.push(await mk(G[i % 4], "s" + i, { deviceScaleFactor: i ? 1 : 2 }));
  const ziel = N === 4 ? 10 : N === 1 ? 5 : 7;
  await tv.goto(BASIS + "/host.html");
  await tv.click("#createLobby");
  await tv.waitForSelector("#mix-music_steps", { state: "attached" });
  await tv.click("label:has(input[value=zeitleiste])");
  await tv.click("#mehrKnopf");
  await tv.click(`label:has(input[name=ziel][value="${ziel}"])`);
  pruefe(
    !(await tv.locator("#mix").isVisible()) && (await tv.locator(".regeln").isVisible()),
    "Einstellungen zeigen Regeln statt Fragenarten",
  );
  await tv.waitForTimeout(900);
  await tv.screenshot({ path: bildpfad(`zeitleiste-${N}-einst`) });
  await tv.click("#weiterZumCode");
  const code = (await tv.textContent("#lobbyCode")).trim();
  const namen = ["Test Flo", "Mehmet", "Maximilian der Allerlängste XY", "Jule <b>x</b>", "Kim", "Aylin"];
  for (const [i, p] of ps.entries()) await treteBei(p, code, namen[i]);
  await starteQuiz(tv, ps);
  let runden = 0;
  for (;;) {
    runden++;
    await wartAufFrageNr(tv, runden);
    const {
      rows: [s],
    } = await db.query(
      "select d.jahr,d.title,r.id from rounds r join lobbies l on l.id=r.lobby_id join timeline_deck d on d.lobby_id=l.id and d.question_id=r.question_id where l.code=$1 and r.status='active'",
      [code],
    );
    await tv.waitForFunction((n) => document.querySelectorAll("#leisten li").length === n, N);
    if (runden === 1) {
      await tv.waitForFunction(() => window.clips === 1, null, { timeout: 6000 });
      pruefe(true, "Song läuft am TV");
      await ps[0].click("#nochmalButton");
      await tv.waitForFunction(() => window.clips === 2);
      pruefe(true, "Nochmal vom Handy");
      await tv.click("#pauseButton");
      await tv.waitForTimeout(400);
      await tv.click("#pauseButton");
      await tv.waitForFunction(() => window.clips === 3);
      pruefe(true, "nach der Pause läuft der Song wieder");
    }
    if (runden === 2) {
      await tv.reload();
      await wartAufFrageNr(tv, 2);
      await tv.waitForFunction((n) => document.querySelectorAll("#leisten li").length === n, N);
      pruefe(true, "TV neu geladen");
    }
    const verrat = (t) => new RegExp(s.title + "(?!\\d)", "i").test(t);
    pruefe(!verrat(await tv.innerText("body")), runden + " Titel vorher nicht am TV");
    const gut = [];
    for (const [i, p] of ps.entries()) {
      await wartAufFrage(p);
      const j = (await p.locator("#options .karte b").allInnerTexts()).map(Number);
      if (j.some((x, k) => k && x < j[k - 1])) pruefe(false, "Reihenfolge " + j);
      if ((await p.locator("#options button").count()) !== j.length + 1) pruefe(false, "Knöpfe");
      if (!(await p.locator("#legenButton").isDisabled())) pruefe(false, "Knopf zu früh aktiv");
      if (verrat(await p.innerText("body"))) pruefe(false, "Titel auf dem Handy verraten");
      let richtig = i === 0 ? runden % 5 !== 0 : (runden + i) % 3 !== 0;
      let k = j.filter((x) => x < s.jahr).length;
      if (!richtig) {
        const f = [...Array(j.length + 1).keys()].filter(
          (q) => (q && j[q - 1] > s.jahr) || (q < j.length && j[q] < s.jahr),
        );
        // Gibt es keinen falschen Platz (die einzige Karte hat dasselbe Jahr), antwortet die Person richtig
        if (f.length) k = f[0];
        else richtig = true;
      }
      gut.push(richtig);
      if (runden === 3 && i === 1) {
        await p.reload();
        await wartAufFrage(p);
      }
      if (i === 3 && runden === 4) {
        gut[3] = null;
        continue;
      }
      await p
        .locator("#options button")
        .nth((k + 1) % (j.length + 1))
        .click();
      await p.locator("#options button").nth(k).click();
      if ((await p.locator("#options button.chosen").count()) !== 1) pruefe(false, "Auswahl");
      if ((runden === 6 && i < 2) || (runden === 1 && i === 3) || (runden === 9 && i === 0))
        await p.screenshot({ path: bildpfad(`zeitleiste-${N}-h${i}-r${runden}`) });
      if (i === N - 1 && runden === 6) {
        await tv.waitForTimeout(3500);
        await tv.screenshot({ path: bildpfad(`zeitleiste-${N}-tv-frage`) });
      }
      const box = await p.locator("#legenButton").boundingBox();
      const vh = p.viewportSize().height;
      if (box.y + box.height > vh + 1) pruefe(false, "Knopf nicht sichtbar " + JSON.stringify(box));
      await p.click("#legenButton");
      if (i < N - 1) await wartAufWarten(p);
    }
    if (gut.includes(null)) await tv.click("#revealButton");
    await wartAufAufloesung(tv);
    for (const p of ps) await wartAufErgebnis(p);
    await tv.waitForFunction(() => document.querySelector(".song-karte"));
    await tv.waitForTimeout(700);
    const t = await tv.innerText("#correctAnswer");
    if (!t.includes(s.jahr) || !t.toLowerCase().includes(s.title.toLowerCase())) pruefe(false, "Auflösung " + t);
    const zahlen = await tv.locator("#leisten .zahl").allInnerTexts();
    for (const [i, p] of ps.entries()) {
      const r = await p.innerText("#resultText");
      const e = gut[i] === null ? /Keine/i : gut[i] ? /gewonnen/i : /falsch/i;
      if (!e.test(r)) pruefe(false, `Runde ${runden} Spieler ${i}: ${r} erwartet ${e}`);
      const st = await p.innerText("#result .stand");
      if (!st.includes(`${zahlen[i].split("/")[0]} von ${ziel}`)) pruefe(false, "Stand " + st + " TV " + zahlen);
    }
    if (runden === 6 || runden === 4) {
      await tv.screenshot({ path: bildpfad(`zeitleiste-${N}-tv-r${runden}`) });
      await ps[0].screenshot({ path: bildpfad(`zeitleiste-${N}-erg-r${runden}`) });
      await ps[1]?.screenshot({ path: bildpfad(`zeitleiste-${N}-erg1-r${runden}`) });
    }
    const m = await tv.evaluate(() => [
      document.documentElement.scrollHeight - innerHeight,
      document.documentElement.scrollWidth - innerWidth,
    ]);
    if (m[0] > 4 || m[1] > 1) pruefe(false, "TV zu groß " + m);
    for (const p of ps) {
      const w = await p.evaluate(() => document.documentElement.scrollWidth - innerWidth);
      if (w > 0) pruefe(false, "Handy zu breit " + w);
    }
    const ende = /Endstand/.test(await tv.innerText("#nextButton"));
    const kz = zahlen.map((z) => +z.split("/")[0]).sort((a, b) => b - a);
    if (ende !== ((kz[0] >= ziel && kz[0] > (kz[1] || 0)) || runden === 3 * ziel)) pruefe(false, "Ende " + kz);
    if (ende) await tv.screenshot({ path: bildpfad(`zeitleiste-${N}-tv-letzte`) });
    if (runden === 3) {
      await tv.reload();
      await wartAufAufloesung(tv);
      await tv.waitForFunction(() => document.querySelector(".song-karte"));
      pruefe(true, "Auflösung übersteht Neuladen");
      await ps[0].reload();
      await wartAufErgebnis(ps[0]);
    }
    await tv.click("#nextButton");
    if (ende) {
      pruefe(true, `${N} Spieler, Ziel ${ziel}: Ende nach ${runden} Songs, Karten ${zahlen}`);
      break;
    }
  }
  await tv.waitForSelector("#end:not(.hidden)");
  await tv.waitForSelector("#finalScores li");
  pruefe(
    /Karten/.test(await tv.innerText("#finalScores")),
    "Endstand: " + (await tv.innerText("#finalScores")).replace(/\s+/g, " "),
  );
  await tv.waitForTimeout(900);
  await tv.screenshot({ path: bildpfad(`zeitleiste-${N}-ende`) });
  for (const p of ps) await p.waitForSelector("#finished:not(.hidden)");
  await ps[0].waitForSelector("#meineStatistik li");
  pruefe(/Karten/.test(await ps[0].innerText("#finished .stand")), await ps[0].innerText("#finished .stand"));
  await ps[0].screenshot({ path: bildpfad(`zeitleiste-${N}-h-ende`) });
  await ps[0].reload();
  await ps[0].waitForFunction(() => /Karten/.test(document.querySelector("#finished .stand").textContent));
  await tv.reload();
  await tv.waitForFunction(() => /Karten/.test(document.querySelector("#finalScores").textContent));
  pruefe(true, "Endstand übersteht Neuladen");
  // danach ein normales Quiz: nichts bleibt vom Modus hängen
  await db.end();
});
