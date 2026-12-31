// Song suchen und probehören
import { STEP_S, sek, spieleClip } from "../clip.js";
import { $, el } from "../dom.js";
import { hole, songname } from "../songsuche.js";
import { meldung } from "./fragen.js";

// --- iTunes-Suche ---
function ohneFeat(t) {
  return (t || "").replace(/\s*[([](feat|ft|with)\.?[^)\]]*[)\]]/gi, "").trim();
}

function itunesTreffer(t) {
  const row = el("div", "treffer");
  const img = el("img");
  img.src = t.artworkUrl60 || "";
  img.alt = "";
  const info = el("div", "info");
  info.append(el("b", null, t.trackName), el("span", "klein", `${t.artistName} · ${t.collectionName || ""}`));
  const play = el("button", "ghost small", "▶");
  play.onclick = () => {
    const a = el("audio");
    a.src = t.previewUrl;
    a.controls = true;
    a.autoplay = true;
    $("probePlayer").replaceChildren(a);
  };
  const nimm = el("button", "small", "Übernehmen");
  nimm.onclick = () => uebernimmSong(t);
  row.append(img, info, play, nimm);
  return row;
}

function uebernimmSong(t) {
  $("mediaType").value = "apple";
  $("mediaUrl").value = t.previewUrl;
  const song = $("quizType").value === "music_steps" ? songname(t.trackName) : ohneFeat(t.trackName);
  if ($("quizType").value === "music_steps") {
    $("richtigeAntworten").value = song;
    $("artist").value = t.artistName;
  } else if ($("answerMode").value === "text") {
    if (!$("richtigeAntworten").value.trim()) $("richtigeAntworten").value = song;
  } else {
    const o = document.querySelector(".option");
    if (!o.value.trim()) {
      o.value = song;
      document.querySelector('input[name=richtig][value="0"]').checked = true;
    }
  }
  meldung(
    `Übernommen: ${song} von ${t.artistName}. Antworten bei Bedarf anpassen (z. B. Künstler statt Song).`,
    "success",
  );
}

$("itunesForm").onsubmit = async (e) => {
  e.preventDefault();
  const term = $("itunesSuche").value.trim();
  if (!term) return;
  const box = $("itunesTreffer");
  box.replaceChildren(el("p", "klein", "Suche …"));
  try {
    const d = await hole(
      `https://itunes.apple.com/search?term=${encodeURIComponent(term)}&entity=song&country=DE&limit=8`,
    );
    if (!d) throw new Error("iTunes nicht erreichbar");
    box.replaceChildren();
    if (!d.results?.length) return box.appendChild(el("p", "klein", "Nichts gefunden."));
    box.append(...d.results.filter((t) => t.previewUrl).map(itunesTreffer));
  } catch (err) {
    box.replaceChildren(el("p", "error", err.message));
  }
};

// --- Songraten: jede Stufe probehören ---
$("stufenProbe").append(
  ...STEP_S.map((s) => {
    const b = el("button", "ghost small", "▶ " + sek(s));
    b.type = "button";
    b.onclick = async () => {
      const url = $("mediaUrl").value.trim();
      if (!url) return meldung("Bitte erst einen Song übernehmen.", "error");
      try {
        await spieleClip(url, Number($("mediaStart").value) || 0, s);
      } catch (e) {
        meldung("Vorschau lässt sich nicht abspielen: " + e.message, "error");
      }
    };
    return b;
  }),
);

// --- Probehören mit Start/Länge ---
$("probehoeren").onclick = () => {
  const url = $("mediaUrl").value.trim();
  if (!url) return meldung("Bitte erst eine Musik-Quelle angeben.", "error");
  const start = Number($("mediaStart").value) || 0;
  const dur = Number($("mediaDuration").value) || null;
  const box = $("probePlayer");
  box.replaceChildren();
  if ($("mediaType").value === "apple") {
    const a = el("audio");
    a.src = url;
    a.controls = true;
    a.addEventListener(
      "loadedmetadata",
      () => {
        a.currentTime = start;
        a.play();
      },
      { once: true },
    );
    if (dur) a.addEventListener("playing", () => setTimeout(() => a.pause(), dur * 1000), { once: true });
    box.appendChild(a);
  } else {
    const m = url.match(/(?:youtu\.be\/|v=|embed\/)([\w-]{6,})/);
    if (!m) return meldung("YouTube-Link nicht erkannt.", "error");
    const u = new URL("https://www.youtube.com/embed/" + m[1]);
    u.searchParams.set("autoplay", "1");
    u.searchParams.set("start", String(Math.floor(start)));
    if (dur) u.searchParams.set("end", String(Math.ceil(start + dur)));
    const f = el("iframe");
    f.src = u;
    f.allow = "autoplay; encrypted-media";
    box.appendChild(f);
  }
};
