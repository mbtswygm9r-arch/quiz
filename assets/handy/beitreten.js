// Beitrittsseite: Name, Lobby-Code, Warteraum mit Figurenwahl
import { meldeAn, supabase } from "../db-spiel.js";
import { $, zeige } from "../dom.js";
import { horche, sendeAuf, steuerkanal } from "../echtzeit.js";
import { figurenwahl } from "../figuren.js";
import { bleibWach } from "../geraet.js";
import { fehlertext } from "../netz.js";

const NAME_KEY = "quiz_player_name";
const CODE_AUS_URL = (new URLSearchParams(location.search).get("lobby") || "").toUpperCase().trim();

// {id, code}, sobald wir in einer Lobby sitzen
let lobby = null;
let leitetWeiter = false;

function zeigeKarte(id) {
  for (const karte of ["nameBox", "joinBox", "wartenBox"]) zeige(karte, karte === id);
}

async function nameEingeben() {
  if ($("nameButton").disabled) return;
  const name = $("nameInput").value.trim();
  if (!name) {
    $("nameStatus").textContent = "Bitte Namen eingeben.";
    return;
  }
  $("nameStatus").textContent = "";
  localStorage.setItem(NAME_KEY, name);
  if (!CODE_AUS_URL) {
    zeigeKarte("joinBox");
    $("codeInput").focus();
    return;
  }
  // Code kommt aus Link oder QR: direkt beitreten, die Code-Seite erscheint nur bei einem Fehler
  $("codeInput").value = CODE_AUS_URL;
  $("nameButton").disabled = true;
  $("nameButton").textContent = "Trete bei …";
  await treteBei();
}

// uebernehmen: eigenen Platz mit einem anderen Handy oder Browser wieder einnehmen
async function treteBei({ uebernehmen = false } = {}) {
  const code = $("codeInput").value.toUpperCase().trim();
  const name = localStorage.getItem(NAME_KEY);
  if (!code) return meldeFehler("Bitte Code eingeben.");
  if (!name) return meldeFehler("Fehler: Kein Name gefunden.");
  $("joinButton").disabled = true;
  $("joinStatus").textContent = "Trete Lobby bei …";
  try {
    await meldeAn();
    const { data, error } = await supabase.rpc("join_lobby", {
      p_code: code,
      p_display_name: name,
      p_uebernehmen: uebernehmen,
    });
    if (error) throw error;
    zeigeWarteraum({ id: data[0].lobby_id, code });
  } catch (e) {
    console.warn("Beitritt fehlgeschlagen:", e.message);
    $("joinButton").disabled = false;
    if (/^Den Namen gibt es/.test(e.message)) frageObPlatzinhaber();
    else meldeFehler(`Fehler: ${fehlertext(e)}`);
  }
}

function meldeFehler(text) {
  $("joinStatus").textContent = text;
  zeigeKarte("joinBox");
}

// Name vergeben: Vielleicht ist es dieselbe Person mit anderem Handy oder Browser
function frageObPlatzinhaber() {
  $("nameStatus").textContent =
    "Den Namen gibt es hier schon. Bist du das, mit einem anderen Handy oder Browser? Sonst nimm einen anderen Namen.";
  zeige("platzButton");
  $("joinStatus").textContent = "";
  zeigeKarte("nameBox");
  $("nameButton").disabled = false;
  $("nameButton").textContent = "Weiter";
  $("nameInput").select();
}

// Seite neu geladen: Wer schon in dieser Lobby sitzt, landet direkt wieder im Warteraum
async function nimmPlatzWiederEin() {
  const { data } = await supabase.auth.getSession();
  if (!CODE_AUS_URL || !data.session) return;
  const { data: gefunden } = await supabase.from("lobbies").select("id").eq("code", CODE_AUS_URL).maybeSingle();
  if (!gefunden || !(await holePlatz(gefunden.id))) return;
  // nicht dazwischenfunken, wenn inzwischen jemand auf „Weiter“ getippt hat
  if (!lobby && !$("nameButton").disabled) zeigeWarteraum({ id: gefunden.id, code: CODE_AUS_URL });
}

async function holePlatz(lobbyId) {
  const { data } = await supabase.auth.getSession();
  const { data: ich } = await supabase
    .from("players")
    .select("id")
    .eq("lobby_id", lobbyId)
    .eq("user_id", data.session.user.id)
    .maybeSingle();
  return ich;
}

function zeigeWarteraum(neueLobby) {
  lobby = neueLobby;
  bleibWach();
  zeigeKarte("wartenBox");
  $("wartenStatus").textContent = `Lobby: ${lobby.code}`;
  document.body.classList.remove("sofa");
  horche(
    `lobby-status-v2-${lobby.id}`,
    { event: "UPDATE", table: "lobbies", filter: `id=eq.${lobby.id}` },
    ({ new: neu }) => {
      if (neu?.status === "running") insSpiel(1000);
    },
  );
  starteFigurenwahl();
  pruefeStart();
  setInterval(pruefeStart, 4000);
}

async function starteFigurenwahl() {
  const ich = await holePlatz(lobby.id);
  if (!ich) return;
  const sende = (action, daten) => sendeAuf(kanal, action, daten);
  const wahl = figurenwahl($("figurenwahl"), sende, ich.id);
  const aktionen = {
    figuren(nachricht) {
      wahl.empfange(nachricht);
      zeige("startButton", nachricht.bereit);
    },
  };
  const kanal = steuerkanal(lobby.id, aktionen, (status) => {
    if (status === "SUBSCRIBED") wahl.frage();
  });
  setInterval(wahl.nachfassen, 3000);
  // „Alle da“ kann im Funkloch verloren gehen: solange der Startknopf fehlt, ab und zu nachfragen
  setInterval(() => {
    if ($("startButton").classList.contains("hidden") && !leitetWeiter) wahl.frage();
  }, 7000);
  $("startButton").onclick = () => {
    $("startButton").disabled = true;
    setTimeout(() => {
      $("startButton").disabled = false;
    }, 3000);
    sende("start");
  };
}

// Startsignal verpasst (Bildschirm aus, WLAN weg, erst nach dem Start zurück): Status selbst nachsehen
async function pruefeStart() {
  if (!lobby || leitetWeiter || document.visibilityState !== "visible") return;
  const { data } = await supabase.from("lobbies").select("status").eq("id", lobby.id).maybeSingle();
  if (data && data.status !== "waiting") insSpiel(0);
}

function insSpiel(verzoegerung) {
  if (leitetWeiter) return;
  leitetWeiter = true;
  $("wartenStatus").textContent = "Das Quiz startet …";
  const ziel = new URL("session-v2.html", location.href);
  ziel.searchParams.set("lobby", lobby.code);
  // ersetzt den Warteraum im Verlauf, damit "Zurück" nicht aus dem Spiel dorthin führt
  setTimeout(() => location.replace(ziel), verzoegerung);
}

$("nameButton").onclick = nameEingeben;
$("nameInput").onkeydown = (e) => {
  if (e.key === "Enter") nameEingeben();
};
$("nameInput").oninput = () => {
  zeige("platzButton", false);
  $("nameStatus").textContent = "";
};
$("platzButton").onclick = () => {
  zeige("platzButton", false);
  localStorage.setItem(NAME_KEY, $("nameInput").value.trim());
  treteBei({ uebernehmen: true });
};
$("joinButton").onclick = () => treteBei();
$("codeInput").onkeydown = (e) => {
  if (e.key === "Enter" && !$("joinButton").disabled) treteBei();
};
document.addEventListener("visibilitychange", pruefeStart);

$("nameInput").value = localStorage.getItem(NAME_KEY) || "";
nimmPlatzWiederEin();
window.quizBereit?.();
