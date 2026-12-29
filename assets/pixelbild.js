// Bilderrätsel, die verpixelt starten und nach und nach schärfer werden.
// Erkennungszeichen ist "#pixel" am Ende der Bildadresse (questions.image_url).
export const PIXEL = "#pixel";
// Kästchen auf der längeren Seite. In der letzten Stufe ist große Schrift auf einem Cover lesbar, kleine
// nicht. Ganz scharf wird das Bild erst in der Auflösung.
const KAESTCHEN = [6, 8, 11, 15, 20, 26, 33, 42];

export function pixelbild(url) {
  const bild = new Image();
  const el = document.createElement("canvas");
  let stufe = 0;
  let scharf = false;
  el.width = el.height = 720;
  el.setAttribute("role", "img");
  el.setAttribute("aria-label", "Bilderrätsel");
  function male() {
    if (!bild.naturalWidth) return;
    const lang = Math.max(bild.naturalWidth, bild.naturalHeight);
    const mass = (n) => [bild.naturalWidth, bild.naturalHeight].map((s) => Math.max(1, Math.round((s / lang) * n)));
    const ctx = el.getContext("2d");
    [el.width, el.height] = mass(720);
    ctx.imageSmoothingQuality = "high";
    if (scharf) return ctx.drawImage(bild, 0, 0, el.width, el.height);
    // schrittweise halbieren, damit jedes Kästchen den Mittelwert seiner Fläche zeigt
    let quelle = bild;
    for (let n = Math.max(KAESTCHEN[stufe], lang / 2); ; n = Math.max(KAESTCHEN[stufe], n / 2)) {
      const klein = document.createElement("canvas");
      [klein.width, klein.height] = mass(n);
      klein.getContext("2d").drawImage(quelle, 0, 0, klein.width, klein.height);
      quelle = klein;
      if (n === KAESTCHEN[stufe]) break;
    }
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(quelle, 0, 0, el.width, el.height);
  }
  bild.onload = male;
  const geladen = new Promise((ja, nein) => {
    bild.addEventListener("load", ja);
    bild.addEventListener("error", () => nein(new Error("Das Bild lädt nicht")));
  });
  bild.src = url.slice(0, -PIXEL.length);
  return {
    el,
    geladen,
    // anteil: 0 = Frage beginnt, 1 = Zeit ist um
    schaerfer(anteil) {
      const neu = Math.min(KAESTCHEN.length - 1, Math.max(0, Math.floor(anteil * KAESTCHEN.length)));
      if (neu !== stufe && !scharf) {
        stufe = neu;
        male();
      }
    },
    aufdecken() {
      if (!scharf) {
        scharf = true;
        male();
      }
    },
  };
}
