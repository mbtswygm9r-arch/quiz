// Allein testen: Fernseher und Handy nebeneinander auf einer Seite
import { hol } from "../db.js";
import { meldeAn, neueLobby, supabase } from "../db-spiel.js";
import { $, zeige } from "../dom.js";

const TV_BREITE = 1280;

// Host und Spieler teilen sich dieselbe anonyme Anmeldung; die echten Seiten laufen unverändert in den Rahmen
function zeigeSpiel(code) {
  zeigeRahmen(true);
  skaliereTv();
  const lobby = encodeURIComponent(code);
  $("tv").src = `host.html?lobby=${lobby}&spieler=1`;
  $("handy").src = `session-v2.html?lobby=${lobby}`;
}

function zeigeRahmen(an) {
  zeige("start", !an);
  zeige("spiel", an);
  zeige("neu", an);
}

function zeigeFehler(e) {
  zeigeRahmen(false);
  $("tv").src = $("handy").src = "about:blank";
  $("status").textContent = "Fehler: " + e.message;
}

async function neuesSpiel() {
  $("los").disabled = $("neu").disabled = true;
  $("status").textContent = "";
  try {
    const lobby = await neueLobby();
    await hol(supabase.rpc("join_lobby", { p_code: lobby.code, p_display_name: "Testspieler" }));
    history.replaceState(null, "", `?lobby=${lobby.code}`);
    zeigeSpiel(lobby.code);
  } catch (e) {
    zeigeFehler(e);
  }
  $("los").disabled = $("neu").disabled = false;
}

// Das TV-Bild wird wie auf einem großen Bildschirm aufgebaut und in den Rahmen verkleinert
function skaliereTv() {
  const { clientWidth: breite, clientHeight: hoehe } = $("tvRahmen");
  if (!breite) return;
  const faktor = matchMedia("(max-width:900px)").matches ? 1 : Math.min(1, breite / TV_BREITE);
  Object.assign($("tv").style, {
    width: breite / faktor + "px",
    height: hoehe / faktor + "px",
    transform: `scale(${faktor})`,
  });
}

addEventListener("resize", skaliereTv);
$("los").onclick = $("neu").onclick = neuesSpiel;

// Nach dem Neuladen im selben Testspiel weitermachen
const code = new URLSearchParams(location.search).get("lobby");
if (code)
  meldeAn()
    .then(() => zeigeSpiel(code))
    .catch(zeigeFehler);
