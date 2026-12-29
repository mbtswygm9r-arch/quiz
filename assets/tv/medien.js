// Songs, Ausschnitte und Bilder auf dem Fernseher
import { STEP_S, sek, spieleClip, stoppeClip } from "../clip.js";
import { supabase } from "../db-spiel.js";
import { $, el, zeige } from "../dom.js";
import { PIXEL, pixelbild } from "../pixelbild.js";
import { haltFrageUhr, naechsteFrage, pausiere } from "./ablauf.js";
import { zeigeAuswahl } from "./frage.js";
import { fehlerWeg, nochmalVersuchen, zeigeFehler, zeigeStatus } from "./status.js";
import { restzeit } from "./uhr.js";
import { ZITAT_STUFE, istClip, istZeit, istZitat, spiel } from "./zustand.js";

export let pixel = null;
let letzteWiederholung = 0;
let ausschnittUhr = null;

function youtubeId(url) {
  try {
    const u = new URL(url);
    if (u.hostname.includes("youtu.be")) return u.pathname.slice(1);
    if (u.searchParams.get("v")) return u.searchParams.get("v");
    if (u.pathname.startsWith("/embed/")) return u.pathname.split("/")[2];
  } catch (e) {}
  return "";
}

export function stoppeMedien() {
  pixel = null;
  stoppeClip();
  clearTimeout(ausschnittUhr);
  $("media").replaceChildren();
  zeige("replayButton", false);
}

function zeigeBild(q) {
  const url = q.image_url || (q.media_type === "image" ? q.media_url : null);
  if (!url) return stoppeMedien();
  if (url.endsWith(PIXEL)) {
    const p = (pixel = pixelbild(url));
    p.el.className = "q-image pixelbild";
    $("media").replaceChildren(p.el);
    if (spiel.runde.revealed_at) p.aufdecken();
    else p.schaerfer(1 - restzeit() / (spiel.lobby?.time_limit_s ?? 40));
    return p.geladen.then(
      () => {
        if (pixel === p) {
          mediumDa();
          fehlerWeg();
        }
      },
      () => {
        if (pixel === p) mediumFehlt("Bild");
      },
    );
  }
  pixel = null;
  const img = el("img", "q-image");
  img.src = url;
  img.alt = "Bilderrätsel";
  img.onload = mediumDa;
  img.onerror = () => {
    if (img.isConnected) mediumFehlt("Bild");
  };
  $("media").replaceChildren(img);
}

// Spielt den Song ab media_start_s; mit dur nur einen Ausschnitt von dur Sekunden
function spieleAusschnitt(q, dur, hideControls) {
  const m = $("media");
  clearTimeout(ausschnittUhr);
  m.replaceChildren();
  const start = Number(q.media_start_s || 0);
  if (q.media_type === "apple" && q.media_url) {
    const a = document.createElement("audio");
    a.src = q.media_url;
    a.addEventListener(
      "error",
      () => {
        if (a.isConnected) mediumFehlt("Song");
      },
      { once: true },
    );
    a.addEventListener("playing", mediumDa, { once: true });
    a.controls = !hideControls;
    a.preload = "auto";
    a.addEventListener(
      "loadedmetadata",
      () => {
        a.currentTime = start;
        a.play().catch(() => zeigeStatus("Autoplay blockiert: bitte ▶ drücken", "error"));
      },
      { once: true },
    );
    if (dur)
      a.addEventListener(
        "playing",
        () => {
          clearTimeout(ausschnittUhr);
          ausschnittUhr = setTimeout(() => a.pause(), dur * 1000);
        },
        { once: true },
      );
    m.appendChild(a);
    if (hideControls) a.classList.add("hidden-player");
  } else if (q.media_type === "youtube" && q.media_url) {
    const id = youtubeId(q.media_url);
    if (!id) return;
    const u = new URL(`https://www.youtube.com/embed/${encodeURIComponent(id)}`);
    u.searchParams.set("autoplay", "1");
    u.searchParams.set("start", String(Math.floor(start)));
    if (dur) u.searchParams.set("end", String(Math.ceil(start + dur)));
    const f = document.createElement("iframe");
    f.src = u;
    f.allow = "autoplay; encrypted-media";
    if (hideControls) f.classList.add("hidden-player");
    m.appendChild(f);
  }
  if (hideControls) {
    const eq = el("div", "eq");
    eq.setAttribute("aria-hidden", "true");
    for (let i = 0; i < 5; i++) eq.appendChild(el("i"));
    m.appendChild(eq);
  }
}

// Songwissen zum Einsortieren: drei Songs mit Jahr, nach der Auflösung liegt der gesuchte dazwischen
export async function zeigeZeitleiste() {
  const id = spiel.runde.id;
  const offen = !spiel.runde.revealed_at;
  if (offen) stoppeMedien();
  const { data, error } = await supabase.rpc("song_timeline", { p_round_id: id });
  if (spiel.runde?.id !== id || offen !== !spiel.runde.revealed_at) return;
  if (error) {
    zeigeFehler(error);
    return nochmalVersuchen(zeigeZeitleiste);
  }
  if (!data) {
    stoppeMedien();
    return zeigeAuswahl();
  }
  fehlerWeg();
  const box = el("div", "zeitleiste");
  for (const k of data) {
    const karte = el("div", "karte" + (k.neu ? " neu" : ""));
    karte.append(el("b", null, k.jahr), el("span", null, k.title), el("small", null, k.artist));
    box.append(karte);
  }
  $("media").replaceChildren(box);
}

// Songraten: Balken mit allen Stufen, die aktuelle füllt sich beim Abspielen
async function spieleStufe(q, vorlauf) {
  const stufe = (spiel.runde.step || 1) - 1;
  const dur = STEP_S[stufe];
  if (q.media_type !== "apple") return spieleAusschnitt(q, dur, true);
  const box = el("div", "clip");
  const text = el("div", "clip-text", vorlauf ? "Gleich geht’s los …" : "♫ Hör genau hin");
  const bar = el("div", "clip-bar");
  STEP_S.forEach((s, i) => {
    const seg = el("div", "seg" + (i < stufe ? " frei" : i === stufe ? " jetzt" : ""));
    seg.append(el("i"), el("span", null, sek(s)));
    bar.append(seg);
  });
  box.append(text, bar);
  $("media").replaceChildren(box);
  try {
    if (!(await spieleClip(q.media_url, Number(q.media_start_s || 0), dur, vorlauf))) return;
    mediumDa();
    if ($("status").classList.contains("error")) zeigeStatus("");
    text.textContent = "♫ Hör genau hin";
    bar.children[stufe].style.setProperty("--dur", dur + "s");
    bar.children[stufe].classList.add("laeuft");
    ausschnittUhr = setTimeout(
      () => {
        text.textContent = `Das waren ${sek(dur)}. Welcher Song ist das?`;
      },
      Math.max(dur * 1000, 700),
    );
  } catch (e) {
    if (e.message === "blockiert") {
      text.textContent = "Ton ist blockiert";
      return zeigeStatus("Bitte einmal „Ausschnitt nochmal“ anklicken", "error");
    }
    console.warn("Web Audio nicht möglich, nutze Audio-Element:", e.message);
    spieleAusschnitt(q, dur, true);
  }
}

// Zeitleiste: der Song läuft, solange die Vorschau reicht
async function spieleSong(q, vorlauf) {
  const box = el("div", "clip");
  const eq = el("div", "eq");
  eq.setAttribute("aria-hidden", "true");
  for (let i = 0; i < 5; i++) eq.append(el("i"));
  box.append(el("div", "clip-text", "♫ Hör genau hin"), eq);
  $("media").replaceChildren(box);
  try {
    if (await spieleClip(q.media_url, Number(q.media_start_s || 0), 30, vorlauf)) {
      mediumDa();
      fehlerWeg();
    }
  } catch (e) {
    if (e.message === "blockiert") return zeigeStatus("Bitte einmal „Song nochmal“ anklicken", "error");
    console.warn("Web Audio nicht möglich, nutze Audio-Element:", e.message);
    spieleAusschnitt(q, null, true);
  }
}

// Song oder Bild lädt nicht: zweimal neu versuchen, dann weiter zur nächsten Frage. Fallen drei Fragen
// hintereinander aus, liegt es am Netz: anhalten, statt das ganze Spiel durchzurauschen.
export let fehlRunde = null;
let fehlversuche = 0;
let ausfaelle = 0;

function mediumDa() {
  fehlversuche = 0;
  ausfaelle = 0;
}

async function mediumFehlt(was) {
  if (!spiel.runde || spiel.runde.revealed_at || spiel.pausiert) return;
  if (fehlRunde !== spiel.runde.id) {
    fehlRunde = spiel.runde.id;
    fehlversuche = 0;
  }
  const id = spiel.runde.id;
  const text = `${was === "Song" ? "Der Song" : "Das Bild"} lädt nicht`;
  fehlversuche++;
  zeigeStatus(text + ", neuer Versuch …", "error");
  if (fehlversuche < 3) return nochmalVersuchen(starteMedien);
  // Antwortet auch die Datenbank nicht, ist die Verbindung ganz weg: dann weiter warten
  const { error } = await supabase.from("lobbies").select("id").eq("id", spiel.lobby.id).maybeSingle();
  if (spiel.runde?.id !== id || spiel.runde.revealed_at || spiel.pausiert) return;
  if (error) return nochmalVersuchen(starteMedien);
  fehlversuche = 0;
  if (++ausfaelle >= 3) {
    ausfaelle = 0;
    await pausiere(true);
    return zeigeStatus(
      `${was === "Song" ? "Songs" : "Bilder"} kommen in diesem Netz nicht an. Nehmt den Hotspot eines Handys und drückt „Weiter“.`,
      "error",
    );
  }
  haltFrageUhr();
  fehlerWeg();
  $("media").replaceChildren(el("p", "ausfall", `${text}. Gleich kommt die nächste Frage.`));
  setTimeout(() => {
    if (spiel.runde?.id === id && !spiel.runde.revealed_at && !spiel.pausiert) naechsteFrage();
  }, 3500);
}

export function vergissMedien() {
  stoppeMedien();
  fehlRunde = null;
  fehlversuche = ausfaelle = 0;
}

export function zeigeStufe() {
  $("replayButton").textContent = istZeit() ? "▶ Song nochmal" : "▶ Ausschnitt nochmal";
  if (istZeit()) {
    zeige("stepInfo");
    $("stepInfo").textContent = `Ziel: ${spiel.lobby.timeline_target} Karten`;
    return zeige("replayButton", !spiel.runde?.revealed_at);
  }
  const steps = spiel.runde?.step_count > 1;
  zeige("stepInfo", steps);
  zeige("replayButton", steps && !istZitat() && !spiel.runde?.revealed_at);
  if (steps)
    $("stepInfo").textContent =
      `Stufe ${spiel.runde.step}/${spiel.runde.step_count} · ${istZitat() ? ZITAT_STUFE[spiel.runde.step - 1] : sek(STEP_S[spiel.runde.step - 1])}`;
}

export function starteMedien(vorlauf = 1500) {
  const q = spiel.frage;
  if (!q) return;
  stoppeClip();
  clearTimeout(ausschnittUhr);
  if (istZeit()) return spiel.runde?.revealed_at ? stoppeMedien() : spieleSong(q, vorlauf);
  if (q.quiz_type === "image") return zeigeBild(q);
  if (q.quiz_type === "song_facts") return zeigeZeitleiste();
  if (spiel.runde?.revealed_at) return stoppeMedien();
  if (q.quiz_type === "music")
    return spieleAusschnitt(q, q.media_duration_s ? Number(q.media_duration_s) : null, false);
  if (q.quiz_type === "music_steps") return spieleStufe(q, vorlauf);
  stoppeMedien();
}

export function nochmal() {
  if (!spiel.runde || !istClip() || spiel.runde.revealed_at || spiel.pausiert || Date.now() - letzteWiederholung < 1500)
    return;
  letzteWiederholung = Date.now();
  starteMedien(0);
}

export function pausiereTon(on) {
  if (on && (istZeit() || spiel.runde?.step_count > 1) && !spiel.runde.revealed_at) {
    stoppeClip();
    clearTimeout(ausschnittUhr);
  }
  const a = $("media").querySelector("audio");
  if (a) {
    if (on) a.pause();
    else a.play().catch(() => {});
  }
}
