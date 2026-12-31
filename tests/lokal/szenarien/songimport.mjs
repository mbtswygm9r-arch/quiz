// Backoffice-Seiten neben dem Formular: Songs importieren, Schwierigkeit einteilen, Metadaten laden.
// Die Datenbank ist hier nur nachgestellt, geprüft wird, was die Seiten speichern wollen.
import { BASIS, pruefe, szenario } from "../helfer.mjs";

const HOERPROBE = "https://audio-ssl.itunes.apple.com/hoerprobe";

// merkt sich jedes insert, update und upsert in window.gespeichert
const DATENBANK = `
window.gespeichert = [];
const fragen = [
  { id: "alt", quiz_type: "music_steps", answers: ["Mein Block"], artist: "Sido", difficulty: null },
  { id: "fertig", quiz_type: "music_steps", answers: ["Alt"], artist: "Sido", difficulty: 3 },
];
function tabelle(name) {
  const abfrage = new Proxy(() => abfrage, {
    get(_, was) {
      if (was === "then") return (gut) => gut({ data: name === "questions" ? [{ id: "alt" }] : [], count: 7, error: null });
      return (daten) => {
        if (["insert", "update", "upsert"].includes(was)) window.gespeichert.push({ tabelle: name, was, daten });
        return abfrage;
      };
    },
  });
  return abfrage;
}
export const createClient = () => ({
  auth: { getSession: async () => ({ data: { session: { user: { email: "x" } } } }) },
  from: tabelle,
  rpc: async (fn) => ({ data: fn === "is_admin" ? true : fragen, error: null }),
});`;

const ITUNES = ["Mein Block", "Bilder im Kopf"].map((titel, i) => ({
  kind: "song",
  wrapperType: "track",
  trackId: i + 1,
  trackName: titel,
  artistName: "Sido",
  artistId: 1,
  collectionName: "Album",
  releaseDate: "2004-01-01T00:00:00Z",
  previewUrl: HOERPROBE + i,
  artworkUrl100: BASIS + "/favicon.svg",
  trackViewUrl: "https://example.com/song",
  primaryGenreName: "Hip-Hop/Rap",
  country: "DEU",
}));

szenario(async ({ mk }) => {
  const seite = await mk({ width: 1000, height: 1200 }, "import");
  await seite.route("**/assets/vendor/supabase.js", (r) =>
    r.fulfill({ contentType: "text/javascript", body: DATENBANK }),
  );
  await seite.route("**/itunes.apple.com/**", (r) =>
    r.fulfill({ json: { results: ITUNES }, headers: { "access-control-allow-origin": "*" } }),
  );
  const gespeichert = (tabelle) => seite.evaluate((t) => window.gespeichert.filter((g) => g.tabelle === t), tabelle);

  await seite.goto(BASIS + "/songs.html");
  await seite.fill("#eingabe", "Sido");
  await seite.click("#suchen");
  await seite.waitForSelector("#status.success, #status.error", { timeout: 20000 });
  const status = await seite.innerText("#status");
  pruefe(/Fertig: 1 neue Songs, 1 waren schon/.test(status), "Suche: bekannter Song ausgelassen: " + status);
  await seite.reload();
  pruefe((await seite.locator("#treffer label").count()) === 1, "Treffer überstehen Neuladen");
  await seite.locator("#treffer input").setChecked(true);
  await seite.click("#speichern");
  await seite.waitForSelector("#meldung.success");
  const [frage] = await gespeichert("questions");
  const [antwort] = await gespeichert("question_answers");
  pruefe(frage.daten[0].media_url === HOERPROBE + 1 && antwort.daten.length > 0, "Song mit Antwort gespeichert");
  await seite.waitForSelector("#einteilenStatus.success, #einteilenStatus.error", { timeout: 20000 });
  pruefe(/Fertig: 1 Songs eingeteilt/.test(await seite.innerText("#einteilenStatus")), "danach Schwierigkeit bestimmt");
  await seite.reload();
  pruefe(await seite.locator("#trefferKarte").isHidden(), "Import abgeschlossen, nichts mehr offen");

  await seite.goto(BASIS + "/metadaten.html");
  await seite.waitForFunction(() => /7 Songs/.test(document.querySelector("#bestand").textContent));
  const datei = (inhalt) => ({ name: "m.json", mimeType: "application/json", buffer: Buffer.from(inhalt) });
  await seite.setInputFiles("#datei", datei("{}"));
  await seite.waitForSelector("#meldung.error");
  pruefe(await seite.locator("#laden").isDisabled(), "falsche Datei wird abgelehnt");
  const song = { title: "T", artist: "K" };
  await seite.setInputFiles(
    "#datei",
    datei(
      JSON.stringify([
        { ...song, question_id: "alt" },
        { ...song, question_id: "weg" },
      ]),
    ),
  );
  await seite.click("#laden:enabled");
  await seite.waitForSelector("#meldung.success");
  const text = await seite.innerText("#meldung");
  pruefe(/1 Songs geladen, 1 ausgelassen/.test(text), text);
  pruefe((await gespeichert("song_metadata"))[0].daten.length === 1, "Metadaten gespeichert");
});
