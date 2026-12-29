import { el } from "./dom.js";
import { POSEN } from "./posen.js";
// Die zehn Figuren. Größe und Lage je Figur stehen in style.css ([data-figur]).
export const FIGUREN = {
  a: "Stuntman Mic",
  b: "Xatar seine Kette",
  c: "FLAAAVOR FLAAAAVE",
  d: "Samy Delauscher",
  e: "Baggy Smalls",
  f: "Rille",
  g: "Kool Saftas",
  h: "2Tape Shakur",
  i: "Krakel-One",
  j: "Bucket",
};
// Wer nichts wählt, bekommt die nächste freie Figur: erst die Standardcrew, dann der Rest
export const REIHENFOLGE = ["a", "b", "i", "j", "c", "d", "e", "f", "g", "h"];
export const bild = (figur, seite) => `assets/bilder/figur-${figur}-${seite}.webp`;
const vorgeladen = [];

function ladeBild(figur, seite) {
  const b = new Image();
  b.src = bild(figur, seite);
  // Verweis behalten, sonst räumt der Browser das Bild vielleicht wieder weg
  vorgeladen.push(b);
  return b;
}

// Beide Ansichten vorab laden und dekodieren, damit beim Umdrehen und Auswählen nichts flackert
export function ladeVor() {
  for (const figur of REIHENFOLGE) {
    for (const seite of ["hinten", "vorn"]) {
      ladeBild(figur, seite)
        .decode()
        .catch(() => {});
    }
    // Posen nur laden: alle auf einmal zu dekodieren wäre für schwache Fernseher zu viel
    for (const pose of Object.keys(POSEN[figur] ?? {})) ladeBild(figur, pose);
  }
}

// ---------- Bewegte Figuren auf dem Fernseher ----------
// Aufbau: .figur > .wippe > .seite.hinten und .seite.vorn. Die Klasse "da" dreht die Figur zu uns um,
// data-pose ("sieg", "daneben", "cool") tauscht das vordere Bild, wenn es eins gibt, und die Bewegung.
const TAKT = 1300;
const POSE_MS = 2600;
// Nur Mic hat einen Hals, an dem sich der Kopf einzeln bewegen lässt; alle anderen nicken im Ganzen
const MIT_HALS = new Set(["a"]);
const elem = (klasse, ...kinder) => {
  const e = el("div", klasse);
  e.append(...kinder);
  return e;
};
export function baueFigur(id) {
  const seite = (name) => {
    const teile = (MIT_HALS.has(id) ? ["rumpf", "kopf"] : ["ganz"]).map((teil) => {
      const b = el("img", teil);
      b.decoding = "sync";
      b.src = bild(id, name);
      b.alt = "";
      return b;
    });
    return elem("seite " + name, ...teile);
  };
  const f = elem("figur", elem("wippe", seite("hinten"), seite("vorn")));
  f.dataset.figur = id;
  // Alle im selben Takt, egal wann sie dazukommen
  f.style.setProperty("--versatz", `-${Math.round(performance.now() % TAKT)}ms`);
  return f;
}
function setzePose(f, pose) {
  const id = f.dataset.figur;
  const oben = POSEN[id]?.[pose];
  const hat = oben !== undefined;
  f.style.setProperty("--oben", oben ?? 1);
  if (pose) f.dataset.pose = pose;
  else delete f.dataset.pose;
  f.classList.toggle("posenbild", hat);
  f.querySelectorAll(".vorn img").forEach((b) => (b.src = bild(id, hat ? pose : "vorn")));
}
// Umdrehen und die Pose zeigen; mit kurz=true danach wieder zum Fernseher drehen
export function posiere(f, pose, kurz = false) {
  clearTimeout(f.heim);
  setzePose(f, pose);
  f.classList.add("da");
  if (kurz) f.heim = setTimeout(() => dreheWeg(f), POSE_MS);
}
export function dreheWeg(f) {
  clearTimeout(f.heim);
  f.classList.remove("da");
}
// Beitreten: umdrehen und sitzen bleiben, mit Posenbild erst die coole Pose
export function begruesse(f) {
  const cool = POSEN[f.dataset.figur]?.cool !== undefined;
  posiere(f, cool ? "cool" : null);
  if (cool)
    f.heim = setTimeout(() => {
      setzePose(f, null);
      f.querySelector(".vorn").animate(
        [{ transform: "scale(1.05,.86)" }, { transform: "scale(.98,1.02)", offset: 0.5 }, { transform: "none" }],
        { duration: 380, easing: "ease-out" },
      );
    }, POSE_MS);
}

// Auswahl auf dem Handy. Der Fernseher vergibt die Figuren und meldet den Stand über den
// Steuerkanal: "figur?" fragt danach, "figur" wünscht eine, "figuren" ist die Antwort {Spieler-ID: Figur}.
export function figurenwahl(box, sende, spielerId) {
  let stand = null;
  let wunsch = null;
  const knoepfe = Object.entries(FIGUREN).map(([id, name]) => {
    const b = el("button");
    const img = el("img");
    b.type = "button";
    b.dataset.figur = id;
    b.disabled = true;
    img.src = bild(id, "vorn");
    img.alt = "";
    b.setAttribute("aria-label", name);
    b.append(img);
    b.onclick = () => {
      wunsch = id;
      zeige();
      frage();
    };
    return b;
  });
  // Der Name der eigenen Figur steht groß darunter, für die Kärtchen sind manche zu lang
  const titel = el("p", "figuren-name");
  titel.setAttribute("aria-live", "polite");
  box.replaceChildren(...knoepfe, titel);
  function zeige() {
    const meine = wunsch ?? stand?.[spielerId];
    const weg = new Set(
      Object.entries(stand ?? {})
        .filter(([id]) => id !== spielerId)
        .map(([, f]) => f),
    );
    titel.textContent = FIGUREN[meine] ?? "";
    for (const b of knoepfe) {
      b.disabled = !stand || weg.has(b.dataset.figur);
      b.classList.toggle("vergeben", weg.has(b.dataset.figur));
      b.setAttribute("aria-pressed", b.dataset.figur === meine);
    }
  }
  function frage() {
    wunsch ? sende("figur", { spieler: spielerId, figur: wunsch }) : sende("figur?");
  }
  return {
    frage,
    // Solange der Fernseher nicht geantwortet hat, in Abständen nachfragen
    nachfassen() {
      if (!stand || wunsch) frage();
    },
    empfange({ figuren }) {
      stand = figuren;
      if (wunsch && (stand[spielerId] === wunsch || Object.values(stand).includes(wunsch))) wunsch = null;
      zeige();
    },
  };
}
