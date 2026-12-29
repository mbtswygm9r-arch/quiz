// Formular für eine Frage: füllen, prüfen, speichern
import { supabase } from "../db-admin.js";
import { hol } from "../db.js";
import { $, setzeText, zeige } from "../dom.js";
import { PIXEL } from "../pixelbild.js";
import { LEVEL } from "../schwierigkeit.js";
import { fragen, ladeFragen, meldung } from "./fragen.js";
import { speichereZitat } from "./zitate.js";

let bearbeiteId = null;

LEVEL.forEach((name, i) => $("difficulty").add(new Option(name, i + 1)));

export function felderAnpassen() {
  const stufen = $("quizType").value === "music_steps";
  if (stufen) {
    $("answerMode").value = "text";
    $("mediaType").value = "apple";
  }
  const zitat = $("quizType").value === "quote";
  if (zitat) $("answerMode").value = "text";
  $("answerMode").disabled = stufen || zitat;
  zeige("zitatFelder", zitat);
  $("frageLabel").textContent = zitat ? "Songzeile (ohne Anführungszeichen)" : "Fragetext";
  $("mediaType").disabled = stufen;
  for (const id of ["artistFeld", "stufenProbe", "stufenHinweis"]) zeige(id, stufen);
  zeige("probehoeren", !stufen);
  $("antwortenLabel").textContent = stufen
    ? "Songtitel (weitere Schreibweisen je Zeile)"
    : zitat
      ? "Rapper (weitere Schreibweisen je Zeile)"
      : "Richtige Antworten (eine pro Zeile, z. B. „Bushido“ und „Sonny Black“)";
  $("richtigeAntworten").placeholder = stufen ? "Mein Block" : zitat ? "Kool Savas\nSavas" : "Bushido\nSonny Black";
  const typ = $("quizType").value;
  const modus = $("answerMode").value;
  zeige("bildFelder", typ === "image");
  zeige("musicFelder", typ === "music" || typ === "music_steps");
  zeige("laengeFeld", typ === "music");
  zeige("mcFelder", modus === "choice");
  zeige("textFelder", modus === "text");
}

function formularLeeren() {
  bearbeiteId = null;
  $("formTitle").textContent = "Neue Frage";
  for (const id of [
    "zitatSong",
    "artist",
    "difficulty",
    "frageText",
    "mediaUrl",
    "imageUrl",
    "mediaDuration",
    "richtigeAntworten",
    "testAntwort",
    "itunesSuche",
  ])
    $(id).value = "";
  $("mediaStart").value = "0";
  $("toleranz").value = "";
  $("bildPixel").checked = false;
  $("bildDatei").value = "";
  $("testErgebnis").textContent = "";
  [...document.querySelectorAll(".option,.falsch-rapper")].forEach((i) => (i.value = ""));
  document.querySelector('input[name=richtig][value="0"]').checked = true;
  $("itunesTreffer").replaceChildren();
  $("probePlayer").replaceChildren();
  bildVorschau();
  $("abbrechen").classList.add("hidden");
  felderAnpassen();
}

function fuelleMedien({ media_type, media_url, image_url }) {
  const istBild = media_type === "image";
  $("mediaType").value = istBild ? "apple" : media_type || "apple";
  $("mediaUrl").value = istBild ? "" : media_url || "";
  const bild = image_url || (istBild && media_url) || "";
  $("bildPixel").checked = bild.endsWith(PIXEL);
  $("imageUrl").value = bild.replace(PIXEL, "");
}

// überzählige Felder bleiben, wie sie sind
function fuelle(auswahl, texte) {
  document.querySelectorAll(auswahl).forEach((feld, i) => {
    if (i < texte.length) feld.value = texte[i];
  });
}

function fuelleOptionen({ quiz_type, options }) {
  if (quiz_type === "quote")
    fuelle(
      ".falsch-rapper",
      options.filter((o) => !o.is_correct).map((o) => o.option_text),
    );
  fuelle(
    ".option",
    options.map((o) => o.option_text),
  );
  const richtig = options.findIndex((o) => o.is_correct);
  document.querySelectorAll("input[name=richtig]").forEach((r) => {
    r.checked = Number(r.value) === Math.max(0, richtig);
  });
}

export function bearbeite(id) {
  const f = fragen.find((x) => x.id === id);
  if (!f) return;
  formularLeeren();
  bearbeiteId = id;
  $("formTitle").textContent = "Frage bearbeiten";
  $("frageText").value = f.display_text;
  $("quizType").value = f.quiz_type || "multiple_choice";
  $("answerMode").value = f.answer_mode || "choice";
  fuelleMedien(f);
  $("mediaStart").value = f.media_start_s ?? 0;
  $("mediaDuration").value = f.media_duration_s ?? "";
  $("toleranz").value = f.typo_tolerance ?? "";
  $("richtigeAntworten").value = (f.answers || []).join("\n");
  $("artist").value = f.artist || "";
  $("difficulty").value = f.difficulty ?? "";
  $("zitatSong").value = f.song_title || "";
  fuelleOptionen(f);
  bildVorschau();
  felderAnpassen();
  $("abbrechen").classList.remove("hidden");
  $("formTitle").scrollIntoView({ behavior: "smooth", block: "start" });
}

// --- Bild ---
function bildVorschau() {
  const u = $("imageUrl").value.trim();
  $("bildVorschau").src = u || "";
  zeige("bildVorschau", !!u);
}

$("imageUrl").oninput = bildVorschau;

$("bildDatei").onchange = async () => {
  const file = $("bildDatei").files[0];
  if (!file) return;
  if (file.size > 5 * 1024 * 1024) return meldung("Bild ist größer als 5 MB.", "error");
  meldung("Lade Bild hoch …");
  const ext = (file.name.split(".").pop() || "jpg").toLowerCase().replace(/[^a-z0-9]/g, "");
  const pfad = `${crypto.randomUUID()}.${ext}`;
  const { error } = await supabase.storage.from("question-media").upload(pfad, file, { contentType: file.type });
  if (error) return meldung("Upload fehlgeschlagen: " + error.message, "error");
  $("imageUrl").value = supabase.storage.from("question-media").getPublicUrl(pfad).data.publicUrl;
  bildVorschau();
  meldung("Bild hochgeladen.", "success");
};

// --- Freitext testen ---
$("testForm").onsubmit = async (e) => {
  e.preventDefault();
  if (!bearbeiteId) return ($("testErgebnis").textContent = "Erst speichern, dann testen.");
  const { data, error } = await supabase.rpc("admin_test_answer", {
    p_question_id: bearbeiteId,
    p_text: $("testAntwort").value,
  });
  setzeText(
    "testErgebnis",
    error ? "Fehler: " + error.message : data ? "✓ würde als richtig gewertet" : "✗ würde als falsch gewertet",
    "klein " + (error || !data ? "error" : "success"),
  );
};

$("abbrechen").onclick = formularLeeren;

// Was im Formular steht
function leseFormular() {
  const typ = $("quizType").value;
  return {
    text: $("frageText").value.trim(),
    typ,
    modus: $("answerMode").value,
    musik: typ === "music" || typ === "music_steps",
    optionen: [...document.querySelectorAll(".option")].map((i) => i.value.trim()),
    richtigIndex: Number(document.querySelector("input[name=richtig]:checked").value),
    antworten: $("richtigeAntworten")
      .value.split("\n")
      .map((t) => t.trim())
      .filter(Boolean),
    quelle: $("mediaUrl").value.trim(),
    bild: $("imageUrl").value.trim(),
    start: Number($("mediaStart").value) || 0,
    dauer: $("mediaDuration").value.trim(),
    toleranz: $("toleranz").value === "" ? null : Number($("toleranz").value),
  };
}

// Liefert den ersten Fehler als Text, null wenn alles passt
function pruefeFormular({ text, typ, modus, musik, optionen, antworten, quelle, bild, start }) {
  if (!text) return "Bitte einen Fragetext eingeben.";
  if (modus === "choice" && optionen.some((o) => !o)) return "Bitte alle vier Antworten ausfüllen.";
  if (modus === "text" && !antworten.length) return "Bitte mindestens eine richtige Antwort eintragen.";
  if (musik && !quelle) return "Bitte eine Musik-Quelle angeben.";
  if (typ === "music_steps" && /youtu\.?be/i.test(quelle))
    return "Songraten ab 0,5 s geht nur mit iTunes-Vorschauen, YouTube startet dafür zu ungenau.";
  if (typ === "music_steps" && start > 14)
    return "Start höchstens bei 14 s, sonst passt die 15-Sekunden-Stufe nicht mehr in die Vorschau.";
  if (typ === "image" && !bild) return "Bitte ein Bild hochladen oder eine Bild-URL angeben.";
  return null;
}

async function speichereFrage(id, { text, typ, modus, musik, quelle, bild, start, dauer, toleranz }) {
  const daten = {
    display_text: text,
    quiz_type: typ,
    answer_mode: modus,
    media_type: musik ? $("mediaType").value : null,
    media_url: musik ? quelle : null,
    media_start_s: musik ? Math.max(0, start) : 0,
    media_duration_s: typ === "music" && dauer ? Math.max(1, Number(dauer)) : null,
    image_url: typ === "image" ? bild + ($("bildPixel").checked ? PIXEL : "") : null,
    difficulty: typ === "music_steps" ? Number($("difficulty").value) || null : null,
    typo_tolerance: toleranz,
  };
  if (id) {
    await hol(supabase.from("questions").update(daten).eq("id", id));
    return id;
  }
  return (await hol(supabase.from("questions").insert(daten).select("id").single())).id;
}

// Optionen an Ort und Stelle ändern: gespielte Optionen hängen an Spielerantworten
async function speichereOptionen(id, { optionen, richtigIndex }) {
  const alt = await hol(
    supabase.from("question_options").select("id,sort_order").eq("question_id", id).order("sort_order"),
  );
  for (let i = 0; i < optionen.length; i++) {
    const row = { option_text: optionen[i], is_correct: i === richtigIndex, sort_order: i };
    await hol(
      alt[i]
        ? supabase.from("question_options").update(row).eq("id", alt[i].id)
        : supabase.from("question_options").insert({ ...row, question_id: id }),
    );
  }
}

async function speichereAntworten(id, { typ, modus, antworten }) {
  await hol(supabase.from("question_answers").delete().eq("question_id", id));
  if (modus !== "text") return;
  const artist = typ === "music_steps" ? $("artist").value.trim() || null : null;
  await hol(
    supabase
      .from("question_answers")
      .insert(antworten.map((t, i) => ({ question_id: id, answer_text: t, sort_order: i, artist }))),
  );
}

async function speichere() {
  const f = leseFormular();
  const fehler = pruefeFormular(f);
  const was = f.typ === "quote" ? "Zitat" : "Frage";
  const neu = !bearbeiteId;
  if (fehler) return meldung(fehler, "error");
  try {
    if (f.typ === "quote") {
      const falsche = [...document.querySelectorAll(".falsch-rapper")].map((i) => i.value);
      await hol(speichereZitat(bearbeiteId, f.text, f.antworten, $("zitatSong").value, falsche, f.toleranz));
    } else {
      const id = await speichereFrage(bearbeiteId, f);
      if (f.modus === "choice") await speichereOptionen(id, f);
      await speichereAntworten(id, f);
    }
    meldung(`${was} ${neu ? "angelegt" : "aktualisiert"}.`, "success");
    formularLeeren();
    ladeFragen();
  } catch (e) {
    meldung("Fehler: " + e.message, "error");
  }
}

$("speichern").onclick = speichere;

$("quizType").onchange = () => {
  if ($("quizType").value === "music_steps" && !$("frageText").value.trim())
    $("frageText").value = "Wie heißt dieser Song?";
  felderAnpassen();
};

$("answerMode").onchange = felderAnpassen;
