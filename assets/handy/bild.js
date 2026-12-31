// Bild zur Frage auf dem Handy, gleich scharf wie am Fernseher. Lädt es nicht, bleibt der Fernseher
import { $, zeige } from "../dom.js";
import { PIXEL, pixelbild } from "../pixelbild.js";
import { spiel } from "./zustand.js";

// {runde, url, pixel, fehlt}
let bild = null;

const bildAdresse = (q) =>
  q.quiz_type === "image" ? q.image_url || (q.media_type === "image" ? q.media_url : null) : null;

export function zeigeBild(q, r) {
  const url = bildAdresse(q);
  if (bild?.runde !== r.id || bild.url !== url) ladeBild(url, r);
  if (r.revealed_at) bild?.pixel?.aufdecken();
  zeige("bild", Boolean(bild) && !bild.fehlt);
  $("question").classList.toggle("mit-bild", Boolean(bild));
}

function ladeBild(url, r) {
  bild = null;
  $("bild").replaceChildren();
  if (!url) return;
  const neu = { runde: r.id, url };
  bild = neu;
  if (url.endsWith(PIXEL)) {
    neu.pixel = pixelbild(url);
    neu.pixel.geladen.catch(() => meldeFehlt(neu));
    if (r.paused_remaining_s != null) schaerfeBild(r.paused_remaining_s);
    $("bild").append(neu.pixel.el);
    return;
  }
  const img = new Image();
  img.alt = "Bilderrätsel";
  img.onerror = () => meldeFehlt(neu);
  img.src = url;
  $("bild").append(img);
}

function meldeFehlt(b) {
  b.fehlt = true;
  if (bild !== b) return;
  zeige("bild", false);
  $("ansage").textContent = "Das Bild siehst du am Fernseher. Tippe die richtige Antwort an.";
}

export const bildFehlt = () => Boolean(bild?.fehlt);

export function schaerfeBild(restSekunden) {
  bild?.pixel?.schaerfer(1 - restSekunden / spiel.zeitlimit);
}

// Das Bild wandert mit: über die Frage, beim Warten und in der Auflösung über die Karte
export function haengeBildUm(ansicht) {
  if (ansicht === "question") $("zitatFrage").before($("bild"));
  else $(ansicht).prepend($("bild"));
}
