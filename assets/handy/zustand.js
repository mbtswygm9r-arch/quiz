// Gemeinsamer Zustand der Handyseite
export const spiel = {
  lobbyId: null,
  runde: null,
  beantwortet: false,
  pausiert: false,
  steuerkanal: null,
  gezeigterStand: null,
  ergebnisRunde: null,
  fertigerStand: null,
  // --- Songraten in Stufen ---
  gewaehlt: null,
  // --- Modus Zeitleiste: Song in die eigenen Karten einsortieren ---
  // ziel = Karten zum Gewinnen, null = normales Quiz; steht fest, sobald das Spiel läuft
  ziel: undefined,
  // Sekunden je Frage, danach richtet sich die Schärfe der Bilder
  zeitlimit: 40,
  // letzte Uhrzeit vom Fernseher
  letzteZeit: 0,
};
