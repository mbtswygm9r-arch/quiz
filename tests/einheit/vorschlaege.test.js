import assert from "node:assert/strict";
import { test } from "node:test";
import { MAX, sucheRapper, sucheSongliste } from "../../assets/vorschlaege.js";

const LISTEN = {
  rapper: ["Müller M", "Die Beispiele", "Testo"],
  songs: [
    "Erster Song\tTesto",
    "Zweiter Versuch\tTesto",
    "Der erste Tag\tMüller M",
    ...[1, 2, 3, 4, 5, 6].map((n) => `Lied ${n}\tDie Beispiele`),
  ],
};
globalThis.fetch = async (pfad) => new Response(LISTEN[pfad.match(/(\w+)\.txt/)[1]].join("\n"));

const titel = async (treffer) => (await treffer).map((t) => t.title);

test("Rapper: Umlaute, Wortanfang und ein Tippfehler", async () => {
  assert.deepEqual(await titel(sucheRapper("mue")), ["Müller M"]);
  assert.deepEqual(await titel(sucheRapper("beis")), ["Die Beispiele"]);
  assert.deepEqual(await titel(sucheRapper("tesdo")), ["Testo"]);
  assert.deepEqual(await sucheRapper("t"), []);
});

test("Songs: Titel, die so anfangen, stehen vorn", async () => {
  assert.deepEqual(await titel(sucheSongliste("erste")), ["Erster Song", "Der erste Tag"]);
  assert.equal((await sucheSongliste("lied")).length, MAX);
});

test("Songs: ein Künstler mit wenigen Songs verrät keinen davon", async () => {
  assert.deepEqual(await sucheSongliste("testo"), []);
  assert.deepEqual(await titel(sucheSongliste("testo zwei")), ["Zweiter Versuch"]);
  assert.equal((await sucheSongliste("beispiele")).length, MAX);
});
