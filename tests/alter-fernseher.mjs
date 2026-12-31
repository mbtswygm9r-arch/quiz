// Spielt mit einem echten alten Chromium als Fernseher und einem aktuellen Handy ein kurzes Quiz gegen die echte Datenbank.
// Aufruf: node tests/alter-fernseher.mjs CHROMIUM-PROGRAMM   (braucht playwright, dazu puppeteer@1.4.0 für Chromium 68, puppeteer-core@1.20.0 für neuere)
// Alte Chromium-Pakete können kein AAC, deshalb ohne Songs. Gibt nie Fragen oder Lösungen aus, die Logs sind öffentlich.
import { chromium, devices } from "playwright";

const { default: puppeteer } = await import(process.env.PUPPETEER || "puppeteer-core");
const BASE = process.env.QUIZ_BASE || "https://mbtswygm9r-arch.github.io/quiz";
const warte = (ms) => new Promise((r) => setTimeout(r, ms));
let fehler = 0;
const ok = (c, m) => {
  if (!c) fehler++;
  console.log(`${c ? "✓" : "✗ FEHLER"} ${m}`);
};
const br = await puppeteer.launch({ executablePath: process.argv[2], args: ["--no-sandbox", "--disable-gpu"] });
const alt = await chromium.launch();
try {
  console.log(await br.version());
  const tv = await br.newPage();
  await tv.setViewport({ width: 1920, height: 1080 });
  tv.on("pageerror", (e) => ok(false, "Seitenfehler am Fernseher: " + e.message.slice(0, 200)));
  const bis = (f, ...a) => tv.waitForFunction(f, { timeout: 20000 }, ...a);
  await tv.goto(BASE + "/host.html");
  await warte(2500);
  ok(/tv\.html/.test(tv.url()), "landet auf der Fassung für alte Browser");
  await tv.evaluate(() =>
    localStorage.setItem(
      "quiz_mix",
      JSON.stringify({ multiple_choice: 1, image: 1, music: 0, music_steps: 0, quote: 1, song_facts: 1 }),
    ),
  );
  await tv.reload();
  await tv.click("#createLobby");
  await bis(
    () =>
      !document.querySelector("#lobby").classList.contains("hidden") &&
      !document.querySelector("#weiterZumCode").disabled,
  );
  await warte(500);
  await tv.click("#weiterZumCode");
  const code = await tv.$eval("#lobbyCode", (e) => e.textContent.trim());
  const p = await (await alt.newContext(devices["Pixel 7"])).newPage();
  p.setDefaultTimeout(20000);
  await p.goto(`${BASE}/join.html?lobby=${code}`);
  await p.fill("#nameInput", "Test Alt");
  await p.click("#nameButton");
  await bis(() => document.querySelectorAll("#players li").length === 1);
  ok(true, "Handy sitzt auf der Couch");
  await tv.click("#startQuiz");
  for (let n = 1; n <= 4; n++) {
    await bis(
      (n) =>
        +document.querySelector("#questionNumber").textContent === n &&
        document.querySelector("#reveal").classList.contains("hidden"),
      n,
    );
    await p.waitForSelector("#question:not(.hidden)");
    await warte(1500);
    const [w, h] = await tv.evaluate(() => [
      document.documentElement.scrollWidth - innerWidth,
      document.documentElement.scrollHeight - innerHeight,
    ]);
    ok(w <= 1 && h <= 1, `Frage ${n} passt auf den Bildschirm`);
    if (n === 2) {
      await tv.reload();
      await bis(() => +document.querySelector("#questionNumber").textContent === 2);
      ok(true, "nach dem Neuladen wieder da");
      await warte(1500);
    }
    // Das Handy pausiert: kommt nur an, wenn die Echtzeitverbindung steht
    if (n === 3) {
      await warte(3000);
      await p.click("#pauseButton");
      await tv.waitForSelector(".pausiert", { timeout: 6000 });
      ok(true, "Echtzeit: Pause vom Handy kommt an");
      await p.click("#pauseButton");
      await bis(() => !document.querySelector(".pausiert"));
    }
    await warte(500);
    await tv.click("#revealButton").catch(() => {});
    await bis(() => !document.querySelector("#reveal").classList.contains("hidden"));
    await warte(1200);
    ok(await tv.$eval("#correctAnswer", (e) => e.textContent.trim().length > 18), "Auflösung steht da");
    await tv.click("#nextButton");
  }
  await bis(() => !document.querySelector("#end").classList.contains("hidden"));
  await bis(() => !document.querySelector("#endAnsichten").classList.contains("hidden"));
  ok(true, "Endstand und Statistik");
} catch (e) {
  ok(false, "Abbruch: " + e.message.split("\n")[0]);
}
await alt.close();
br.process().kill();
process.exit(fehler ? 1 : 0);
