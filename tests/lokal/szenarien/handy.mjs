// Auf dem Handy steht alles zum Antworten: Frage, Bild und Ansage. Vorschläge schicken beim Antippen sofort ab
import {
  antworte,
  bildpfad,
  erstelleLobby,
  pruefe,
  starteQuiz,
  szenario,
  treteBei,
  wartAufErgebnis,
  wartAufFrage,
  wartAufWarten,
} from "../helfer.mjs";

const ART = process.argv[2];
const MIT_VORSCHLAEGEN = ["quote", "music_steps"].includes(ART);
const KLEIN = { width: 320, height: 568 };
const MIT_TASTATUR = { width: 320, height: 320 };

async function pruefeBreite(handy, stelle) {
  await handy.waitForTimeout(250);
  const passt = await handy.evaluate(() => document.documentElement.scrollWidth <= innerWidth);
  pruefe(passt, `${stelle} ${handy.nm}: nichts zu breit`);
  await handy.screenshot({ path: bildpfad(`handy-${ART}-${stelle}-${handy.nm}`) });
}

// Zahl der Farbwechsel im gepixelten Bild
const leseSchaerfe = (seite) =>
  seite.evaluate(() => {
    const c = document.querySelector(".phone #bild canvas, #media canvas");
    const d = c.getContext("2d").getImageData(0, 0, c.width, c.height).data;
    let n = 0;
    for (let x = 4; x < c.width * 4; x += 4) if (d[x] !== d[x - 4] || d[x + 1] !== d[x - 3]) n++;
    return n;
  });

async function pruefeBild(tv, gross, klein) {
  for (const p of [gross, klein]) {
    const unten = await p.evaluate(
      () => document.querySelector("#options").getBoundingClientRect().bottom - innerHeight,
    );
    pruefe(unten <= 0, `Alle Antworten ohne Scrollen: ${p.nm}`);
  }
  await gross.waitForTimeout(6000);
  const [t, a, b] = [await leseSchaerfe(tv), await leseSchaerfe(gross), await leseSchaerfe(klein)];
  pruefe(t > 0 && Math.abs(t - a) <= t * 0.5 && a === b, `Gleich scharf wie am TV: ${t} ${a} ${b}`);
  await klein.reload();
  await wartAufFrage(klein);
  pruefe(await klein.locator("#bild canvas").isVisible(), "Bild nach dem Neuladen wieder da");
}

const vorschlag = (handy, text) => handy.locator("#vorschlaege button", { hasText: text }).first();

async function antworteMitVorschlag(gross, klein) {
  const eingabe =
    ART === "quote"
      ? { richtig: "ko", loesung: "Kool Savas", falsch: "si", daneben: "Sido" }
      : { richtig: "sido mein block", loesung: "Sido", falsch: "mein b", daneben: "Azad" };
  await gross.locator("#textAnswer").pressSequentially(eingabe.richtig);
  await vorschlag(gross, eingabe.loesung).waitFor();
  await pruefeBreite(gross, "suche");

  await klein.setViewportSize(MIT_TASTATUR);
  await klein.click("#textAnswer");
  await klein.locator("#textAnswer").pressSequentially(eingabe.falsch);
  await vorschlag(klein, "").waitFor();
  await klein.waitForTimeout(200);
  const k = await vorschlag(klein, "").boundingBox();
  pruefe(k.y >= 0 && k.y + k.height <= MIT_TASTATUR.height, "Erster Vorschlag liegt über der Tastatur");
  await vorschlag(klein, eingabe.daneben).click();
  await wartAufWarten(klein);
  pruefe(/falsch|künstler/i.test(await klein.innerText("#waitingTitle")), "Antippen schickt sofort ab");
  await klein.setViewportSize(KLEIN);
  if (ART === "quote") return vorschlag(gross, eingabe.loesung).click();
  await gross.fill("#textAnswer", "");
  await gross.fill("#textAnswer", eingabe.richtig);
  await vorschlag(gross, eingabe.loesung).waitFor();
  await tippeWaehrendNachschub(gross, eingabe.loesung);
}

// Treffer aus dem Netz kommen genau dann an, wenn der Finger schon auf einem Vorschlag liegt
async function tippeWaehrendNachschub(handy, text) {
  const { x, y, width, height } = await vorschlag(handy, text).boundingBox();
  await handy.mouse.move(x + width / 2, y + height / 2);
  await handy.mouse.down();
  await handy.waitForFunction(() => document.querySelectorAll("#vorschlaege button").length > 1);
  await handy.mouse.up();
}

async function antworteMitKnopf(gross, klein) {
  const texte = await klein.locator("#options button").allInnerTexts();
  const richtig = texte.findIndex((t) => /Ja/.test(t));
  await klein
    .locator("#options button")
    .nth(richtig ? 0 : 1)
    .click();
  await wartAufWarten(klein);
  pruefe(/Dein Tipp: /.test(await klein.innerText("#waitingText")), "Eigener Tipp steht beim Warten");
  await gross.locator("#options button").nth(richtig).click();
}

szenario(async ({ mk }) => {
  const tv = await mk({ width: 1280, height: 720 }, "tv");
  const gross = await mk(undefined, "gross", { hasTouch: true });
  const klein = await mk(KLEIN, "klein");
  const code = await erstelleLobby(tv, { [ART]: 1 });
  await treteBei(gross, code, "Test A");
  await treteBei(klein, code, "Test B");
  await starteQuiz(tv, [gross, klein]);
  const frage = await tv.textContent("#questionText");
  for (const p of [gross, klein]) {
    pruefe((await p.textContent("#questionText")) === frage, `Gleiche Frage wie am TV: ${p.nm}`);
    pruefe((await p.innerText("#ansage")).length > 10, `Ansage: ${await p.innerText("#ansage")}`);
    await pruefeBreite(p, "frage");
  }
  if (ART === "image") await pruefeBild(tv, gross, klein);
  if (MIT_VORSCHLAEGEN) await antworteMitVorschlag(gross, klein);
  else if (await gross.locator("#textForm").isVisible()) {
    await antworte(klein, false);
    await wartAufWarten(klein);
    await antworte(gross, true);
  } else await antworteMitKnopf(gross, klein);

  for (const p of [gross, klein]) {
    await wartAufErgebnis(p);
    await pruefeBreite(p, "ende");
    pruefe((await p.innerText("#result .nochmal-lesen")).includes(frage), `Frage steht in der Auflösung: ${p.nm}`);
  }
  pruefe(/Richtig/.test(await gross.innerText("#resultText")), "Vorschlag oder Knopf zählt als richtig");
  if (ART === "image") pruefe(await gross.locator("#result #bild canvas").isVisible(), "Bild in der Auflösung");
});
