// Gemeinsamer Zustand der Fernsehseite. Alles, was mehrere Module ändern, steht hier an einer Stelle
export const spiel = {
  frage: null,
  zeit: null,
  lobby: null,
  runde: null,
  pausiert: false,
  steuerkanal: null,
  spielerzahl: 4,
  // Wer welche Figur hat: {Spieler-ID: Figur}. Jede gibt es pro Lobby nur einmal, die Vergabe macht der Fernseher.
  figuren: {},
  // Nach „Nochmal spielen“ bekommt jeder seine Figur aus dem letzten Spiel zurück: {Nutzer-ID: Figur}
  stamm: {},
  spielerDa: false,
};

// Songraten: Zeit je Stufe (wie step_time_s in der DB), Ausschnittlängen stehen in assets/clip.js
export const STUFEN_ZEIT_S = [20, 22, 28, 35];

// Zitate: frei tippen, 4 Antworten, 2 Antworten
export const ZITAT_ZEIT_S = [40, 20, 15];
export const ZITAT_STUFE = ["frei tippen", "4 Antworten", "2 Antworten"];

export const istZitat = () => spiel.frage?.quiz_type === "quote";

// Modus Zeitleiste: zeit = letzter Stand aus timeline_state
export const istZeit = () => spiel.lobby?.timeline_target != null;

// hier spielt der TV Ausschnitte über Web Audio, die sich wiederholen lassen
export const istClip = () => istZeit() || (spiel.runde?.step_count > 1 && !istZitat()) || istSong();

// Musikfrage, bei der die ganze Vorschau läuft
export const istSong = () => spiel.frage?.quiz_type === "music" && spiel.frage.media_type === "apple";
