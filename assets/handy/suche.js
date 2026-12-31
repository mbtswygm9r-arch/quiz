// Vorschläge unter dem Eingabefeld beim Songraten und bei Rapzitaten
import { $, el, zeige } from "../dom.js";
import { sucheSongs } from "../songsuche.js";
import { MAX, sucheRapper, sucheSongliste } from "../vorschlaege.js";
import { spiel } from "./zustand.js";

let suchTimer = null;
let suchNr = 0;

export function leereVorschlaege() {
  clearTimeout(suchTimer);
  suchNr++;
  $("vorschlaege").replaceChildren();
  zeige("vorschlaege", false);
}

const schluessel = (t) => `${t.title}|${t.artist}`.toLowerCase();

// Vorschläge kommen sofort aus der mitgelieferten Liste. Findet sie beim Songraten zu wenig, sucht das Handy im
// Netz weiter und hängt die Treffer unten an. Die Knöpfe davor bleiben stehen: Würden sie neu gebaut, ginge ein Tipp
// verloren, der gerade in diesem Moment kommt.
export async function suche(nachRapper) {
  clearTimeout(suchTimer);
  const my = ++suchNr;
  const begriff = $("textAnswer").value.trim();
  if (begriff.length < 2) return leereVorschlaege();
  const sucheInListe = nachRapper ? sucheRapper : sucheSongliste;
  const treffer = await sucheInListe(begriff).catch(() => []);
  if (my !== suchNr) return;
  $("vorschlaege").replaceChildren();
  haengeAn(treffer);
  if (nachRapper || treffer.length >= 3) return;
  suchTimer = setTimeout(async () => {
    const netz = await sucheSongs(begriff);
    if (my !== suchNr || !netz?.length) return;
    const da = new Set(treffer.map(schluessel));
    haengeAn(netz.filter((t) => !da.has(schluessel(t))).slice(0, MAX - treffer.length));
  }, 300);
}

function haengeAn(treffer) {
  const warLeer = !$("vorschlaege").children.length;
  $("vorschlaege").append(
    ...treffer.map((t) => {
      const b = el("button");
      b.type = "button";
      b.append(el("b", null, t.title));
      if (t.artist) b.append(el("span", null, t.artist));
      // Antippen schickt sofort ab
      b.onclick = () => {
        if ($("textAnswer").disabled) return;
        spiel.gewaehlt = t;
        $("textAnswer").value = t.artist ? `${t.title} – ${t.artist}` : t.title;
        $("textForm").requestSubmit();
      };
      return b;
    }),
  );
  zeige("vorschlaege", $("vorschlaege").children.length > 0);
  // Beim Anhängen nicht scrollen, sonst rutscht der Knopf unter dem Finger weg
  if (warLeer) machePlatz();
}

// Die Tastatur verdeckt sonst die Vorschläge: so weit hochschieben, wie das Eingabefeld sichtbar bleibt
function machePlatz() {
  const v = window.visualViewport;
  if (!v || document.activeElement !== $("textAnswer")) return;
  const unten = $("vorschlaege").getBoundingClientRect().bottom - (v.offsetTop + v.height) + 8;
  const oben = $("textAnswer").getBoundingClientRect().top - v.offsetTop - 8;
  const weg = Math.min(unten, oben);
  if (weg > 0) scrollBy(0, weg);
}

$("textAnswer").addEventListener("focus", () => document.body.classList.add("tippt"));
// Das Feld behält beim Antippen den Fokus, sonst verrutscht der Vorschlag unter dem Finger
$("vorschlaege").addEventListener("mousedown", (e) => e.preventDefault());
window.visualViewport?.addEventListener("resize", machePlatz);
