import assert from "node:assert/strict";
import { test } from "node:test";
import { deutschrap, leseZeilen, planeAbfragen, schluessel, sucheSongs } from "../../assets/song-import.js";

const titel = (trackName, mehr = {}) => ({
  trackName,
  artistName: "Sido",
  artistId: 1,
  previewUrl: "https://audio-ssl.itunes.apple.com/" + encodeURIComponent(trackName),
  primaryGenreName: "Hip-Hop/Rap",
  releaseDate: "2004-01-01T00:00:00Z",
  ...mehr,
});

test("Eingabe: Künstler allein oder mit Titel", () => {
  const [a, b] = leseZeilen("Sido\n\nRapper B - Lied zwei\n");
  assert.equal(a.kuenstler, "Sido");
  assert.ok(!a.titel);
  assert.deepEqual([b.kuenstler, b.titel], ["Rapper B", "Lied zwei"]);
});

test("Mehrere Titel eines Künstlers werden zu einer Abfrage", () => {
  const plan = planeAbfragen(leseZeilen("Sido - Eins\nSido - Zwei\nRapper B - Drei"));
  assert.equal(plan.length, 2);
  assert.equal(plan[0].gruppe.length, 2);
});

test("Derselbe Song hat trotz anderer Schreibweise denselben Schlüssel", () => {
  assert.equal(schluessel("Mein Lied (feat. Jemand)", "Sido"), schluessel("mein lied", "SIDO & Gast"));
});

test("Kein Rap fällt weg, Fremdsprachiges muss ein Mensch prüfen", () => {
  assert.equal(deutschrap(titel("Mein Lied")), "ja");
  assert.equal(deutschrap(titel("This Is The Love")), "pruefen");
  assert.equal(deutschrap(titel("Lied", { artistName: "Popband", primaryGenreName: "Pop" })), "nein");
});

test("Suche: Remixe und doppelte Fassungen fallen weg, höchstens so viele wie gewünscht", async () => {
  const antwort = [titel("Eins"), titel("Eins", { artistName: "Sido & Gast" }), titel("Zwei (Remix)"), titel("Drei")];
  const { songs, ohne } = await sucheSongs({ kuenstler: "Sido" }, async () => antwort, 10);
  assert.deepEqual(
    songs.map((s) => s.titel),
    ["Eins", "Drei"],
  );
  assert.deepEqual(ohne, []);
  assert.equal((await sucheSongs({ kuenstler: "Sido" }, async () => antwort, 1)).songs.length, 1);
});
