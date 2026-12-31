// Ton gesperrt wie in Safari und auf dem iPad: Ohne Klick bleibt jeder Player stumm, nach dem Neuladen auch Web Audio
import {
  bildpfad,
  erstelleLobby,
  pruefe,
  starteQuiz,
  szenario,
  treteBei,
  wartAufAufloesung,
  wartAufFrageNr,
} from "../helfer.mjs";

// Läuft im Browser vor der Seite. window.clips sammelt die Längen der abgespielten Ausschnitte
function sperreTon() {
  window.clips = [];
  const starte = AudioBufferSourceNode.prototype.start;
  AudioBufferSourceNode.prototype.start = function (...x) {
    if (!this.loop) window.clips.push(x[2]);
    return starte.apply(this, x);
  };
  let geklickt = false;
  let geste = false;
  for (const e of ["pointerdown", "keydown"])
    addEventListener(
      e,
      () => {
        geklickt = geste = true;
        setTimeout(() => (geste = false), 50);
      },
      true,
    );
  HTMLMediaElement.prototype.play = () =>
    geste ? Promise.resolve() : Promise.reject(new DOMException("gesperrt", "NotAllowedError"));
  Object.defineProperty(AudioContext.prototype, "state", { get: () => (geklickt ? "running" : "suspended") });
  AudioContext.prototype.resume = () => (geklickt ? Promise.resolve() : new Promise(() => {}));
}

const wartAufClips = (tv, n) => tv.waitForFunction((n) => window.clips.length >= n, n);

async function pruefeAbspielen(tv, nr) {
  await wartAufClips(tv, 1);
  pruefe((await tv.locator(".ton-knopf").count()) === 0, `Frage ${nr}: Song startet ohne weiteren Klick`);
  await tv.click("#replayButton");
  await wartAufClips(tv, 2);
  await tv.waitForTimeout(500);
  await tv.click("#pauseButton");
  await tv.waitForTimeout(400);
  await tv.click("#pauseButton");
  await wartAufClips(tv, 3);
  pruefe(true, `Frage ${nr}: nochmal und nach der Pause wieder`);
}

async function pruefeNeuladen(tv, anna, nr) {
  await tv.reload();
  await tv.waitForSelector(".ton-knopf");
  await tv.waitForSelector(".pausiert");
  await anna.locator("#pauseButton", { hasText: "Weiter" }).waitFor();
  await tv.waitForTimeout(500);
  await tv.screenshot({ path: bildpfad(`ton-gesperrt-${nr}`) });
  const zeit = await tv.textContent("#countdown");
  await tv.waitForTimeout(1500);
  pruefe((await tv.textContent("#countdown")) === zeit, `Frage ${nr}: Neuladen zeigt den Knopf, die Zeit steht`);
  if (nr === 2) {
    await anna.click("#pauseButton");
    await tv.waitForTimeout(2500);
    pruefe((await tv.locator(".pausiert .ton-knopf").count()) === 1, "Weiter vom Handy: Knopf am TV bleibt");
  }
  await tv.click(".ton-knopf", { force: true });
  await wartAufClips(tv, 1);
  pruefe((await tv.locator(".pausiert, .ton-knopf").count()) === 0, `Frage ${nr}: Klick, Song und Zeit laufen`);
}

szenario(async ({ mk }) => {
  const tv = await mk({ width: 1920, height: 1080 }, "tv");
  const anna = await mk(undefined, "anna");
  await tv.addInitScript(sperreTon);
  const code = await erstelleLobby(tv, { music_steps: 1, music: 2 });
  await treteBei(anna, code, "Anna");
  await starteQuiz(tv, [anna]);
  for (let nr = 1; nr <= 3; nr++) {
    await wartAufFrageNr(tv, nr);
    await pruefeAbspielen(tv, nr);
    await pruefeNeuladen(tv, anna, nr);
    await tv.click("#revealButton");
    await wartAufAufloesung(tv);
    await tv.evaluate(() => (window.clips = []));
    await tv.click("#nextButton");
  }
});
