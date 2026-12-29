// Kleine Helfer für die Seite
export const $ = (id) => document.getElementById(id);

export function zeige(id, an = true) {
  $(id).classList.toggle("hidden", !an);
}

// Text immer über textContent: Spielernamen sind Nutzereingaben
export function el(tag, klasse, text) {
  const n = document.createElement(tag);
  if (klasse) n.className = klasse;
  if (text != null) n.textContent = text;
  return n;
}

// Meldung mit Farbe, z. B. setzeText("status", "Gespeichert.", "success")
export function setzeText(id, text, klasse = "") {
  $(id).textContent = text;
  $(id).className = klasse;
}
