// Backoffice: Namen in der Bestenliste ändern, Spiel entfernen; Bestenliste auf dem Startbild des Fernsehers
import { BASIS, alsAdmin, bildpfad, pruefe, szenario } from "../helfer.mjs";

szenario(async ({ mk }) => {
  const admin = await mk({ width: 900, height: 1000 }, "admin");
  await alsAdmin(admin);
  await admin.goto(BASIS + "/admin.html");
  await admin.waitForSelector("#spieleListe .frage");
  const n = await admin.locator("#spieleListe .frage").count();
  await admin.selectOption("#nameAlt", "testo");
  await admin.fill("#nameNeu", "Florian");
  await admin.click("#nameForm button");
  await admin.waitForFunction(() => /Personen/.test(document.querySelector("#spieleMeldung").textContent));
  pruefe(true, "zwei Personen werden nicht vermischt");
  await admin.fill("#nameNeu", "Gästin");
  await admin.click("#nameForm button");
  await admin.waitForFunction(() => /geändert/.test(document.querySelector("#spieleMeldung").textContent));
  await admin.waitForFunction(() => document.querySelector("#spieleListe").textContent.includes("Gästin"));
  pruefe(true, "umbenannt");
  await admin.locator("#spiele").screenshot({ path: bildpfad("bestenliste-backoffice") });
  await admin.locator("#spieleListe .danger").last().click();
  await admin.waitForFunction((n) => document.querySelectorAll("#spieleListe .frage").length === n - 1, n);
  pruefe(true, "Spiel entfernt");
  const tv = await mk({ width: 1920, height: 1080 }, "tv");
  await tv.goto(BASIS + "/host.html");
  await tv.click("#zeigeListe");
  await tv.waitForSelector("#startListe:not(.hidden) h2");
  await tv.waitForTimeout(300);
  await tv.screenshot({ path: bildpfad("bestenliste-tv") });
  const klein = await mk({ width: 390, height: 700 }, "klein");
  await klein.goto(BASIS + "/host.html");
  await klein.click("#zeigeListe");
  await klein.waitForTimeout(500);
  await klein.screenshot({ path: bildpfad("bestenliste-klein") });
});
