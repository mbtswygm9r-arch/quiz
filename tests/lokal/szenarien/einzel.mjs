// Allein testen: Fernseher und Handy auf einer Seite, Neuladen in der Lobby und im Spiel, neues Spiel
import { BASIS, pruefe, szenario } from "../helfer.mjs";

const FRAGEN = 5;

szenario(async ({ mk }) => {
  const seite = await mk({ width: 1440, height: 810 }, "einzel");
  await seite.goto(BASIS + "/host.html");
  await seite.click("text=Allein testen");
  await seite.waitForURL(/einzel/);
  const tv = seite.frameLocator("#tv");
  const handy = seite.frameLocator("#handy");
  const spieler = tv.locator("#players li");

  await seite.click("#los");
  await spieler.waitFor({ state: "attached" });
  pruefe((await spieler.count()) === 1, "Spieler sitzt von allein in der Lobby");
  await seite.reload();
  await spieler.waitFor({ state: "attached" });
  pruefe(true, "Neuladen in der Lobby");
  await tv.locator("#weiterZumCode").click();
  await tv.locator("#startQuiz").click();

  const gespielt = new Set();
  for (let nr = 1; nr <= FRAGEN; nr++) {
    await tv.locator("#questionNumber", { hasText: String(nr) }).waitFor({ timeout: 20000 });
    await handy.locator("#question:not(.hidden)").waitFor();
    const frage = await handy.locator("#questionText").innerText();
    gespielt.add(frage);
    if (nr === 2) {
      await seite.reload();
      await handy.locator("#question:not(.hidden)").waitFor();
      await tv.locator("#questionText", { hasText: frage }).waitFor();
      pruefe(true, "Neuladen mitten im Spiel");
    }
    await antworteRichtig(handy);
    await tv.locator("#reveal:not(.hidden)").waitFor();
    await handy.locator("#result:not(.hidden)").waitFor();
    const ergebnis = await handy.locator("#resultText").innerText();
    pruefe(ergebnis.includes("Richtig"), `${frage} ${ergebnis}`);
    await tv.locator("#nextButton").click();
  }
  await tv.locator("#end:not(.hidden)").waitFor();
  await handy.locator("#finished:not(.hidden)").waitFor();
  pruefe(gespielt.size === FRAGEN, "Endstand nach allen Fragen, keine doppelt");

  const vorher = seite.url();
  await seite.click("#neu");
  await seite.waitForFunction((alt) => location.href !== alt, vorher);
  await tv.locator("#lobby:not(.hidden) #players li").waitFor({ state: "attached" });
  pruefe(true, "Neues Spiel");
});

// absichtlich mit Tippfehler: Freitext verzeiht kleine Fehler
async function antworteRichtig(handy) {
  const auswahl = handy.locator("#options button");
  if (await auswahl.count()) return auswahl.filter({ hasText: "Ja" }).click();
  await handy.locator("#textAnswer").fill("Buschido");
  await handy.locator("#textSubmit").click();
}
