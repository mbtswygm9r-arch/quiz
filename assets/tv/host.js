// Fernsehseite: verbindet die Knöpfe mit den Funktionen und startet die Seite
import { haltTonBereit } from "../clip.js";
import { $ } from "../dom.js";
import { bleibWach, vollbildKnopf, zeigerAusblenden } from "../geraet.js";
import { beendeSpiel, loeseAuf, naechsteFrage, pausiere, setzeFort } from "./ablauf.js";
import { ladeBestand, zeigeModus } from "./einstellungen.js";
import {
  aendereSpielerzahl,
  bieteFortsetzen,
  erstelleLobby,
  nochmalSpielen,
  starteSpiel,
  stelleWiederHer,
  zeigeSchritt,
} from "./lobby.js";
import { nochmal } from "./medien.js";
import { spiel } from "./zustand.js";

bleibWach();
haltTonBereit();
vollbildKnopf($("vollbild"));
zeigerAusblenden();

$("createLobby").onclick = () => {
  erstelleLobby();
  ladeBestand();
};
$("spielerzahl").onchange = (e) => aendereSpielerzahl(Number(e.target.value));
$("zuEinstellungen").onclick = () => zeigeSchritt("einstellungen");
$("startQuiz").onclick = starteSpiel;

$("replayButton").onclick = nochmal;
$("pauseButton").onclick = () => (spiel.pausiert ? setzeFort(true) : pausiere(true));
$("revealButton").onclick = loeseAuf;
$("nextButton").onclick = naechsteFrage;
$("endButton").onclick = beendeSpiel;
$("nochmalSpielen").onclick = nochmalSpielen;

zeigeModus();
const lobbyCode = new URLSearchParams(location.search).get("lobby");
if (lobbyCode) {
  ladeBestand();
  stelleWiederHer(lobbyCode);
} else bieteFortsetzen().catch(() => {});

// Meldet start.js, dass die Seite steht
window.quizBereit?.();
