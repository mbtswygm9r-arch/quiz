// Texte rund um die Frage: was gerade zu tun ist und die Frage zum Nachlesen
const ANSAGE = {
  image: "Das Bild wird langsam schärfer. Tippe an, was du erkennst.",
  music: "Der Song läuft am Fernseher. Tippe die richtige Antwort an.",
};

export function ansage(q, stufe, zumEinsortieren) {
  if (q.quiz_type === "quote")
    return stufe > 1 ? "Tippe den richtigen Namen an." : "Zwei Buchstaben reichen, dann den Namen antippen.";
  if (q.quiz_type === "music_steps")
    return "Der Ausschnitt läuft am Fernseher. Tippe den Anfang vom Titel und wähle den Song aus.";
  if (q.answer_mode === "text")
    return `${q.quiz_type === "music" ? "Der Song läuft am Fernseher. " : ""}Tippe deine Antwort. Kleine Tippfehler sind egal.`;
  if (zumEinsortieren) return "Tippe auf die Stelle, an die der Song gehört.";
  return ANSAGE[q.quiz_type] ?? "Tippe die richtige Antwort an.";
}

// Beim Warten und in der Auflösung steht die Frage klein darüber
export function merkeFrage(q) {
  const text = q.quiz_type === "quote" ? `„${q.display_text}“` : q.display_text;
  for (const e of document.querySelectorAll(".nochmal-lesen")) e.textContent = text;
}
