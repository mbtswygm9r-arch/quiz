import assert from "node:assert/strict";
import { test } from "node:test";
import { bekanntheit, bestimmeLevel, levelFuer } from "../../assets/schwierigkeit.js";

test("Level richten sich nach der Bekanntheit", () => {
  assert.deepEqual([900000, 400000, 399999, 200000, 100000, 0].map(levelFuer), [1, 1, 2, 3, 4, 5]);
});

test("Die bekannteste Fassung zählt, andere Künstler nicht", () => {
  const treffer = [
    { title: "Testsong", rank: 200, artist: { name: "Rapper A" } },
    { title: "Testsong (Remix)", rank: 500, artist: { name: "Rapper A" } },
    { title: "Testsong", rank: 900, artist: { name: "Rapper B" } },
  ];
  assert.equal(bekanntheit(treffer, ["Testsong"], "Rapper A"), 500);
  assert.equal(bekanntheit(treffer, ["Etwas anderes"], "Rapper A"), null);
});

test("Songs werden nach Level gespeichert, unbekannte gezählt", async () => {
  const gespeichert = [];
  const ergebnis = await bestimmeLevel(
    [
      { id: "a", titel: ["Testsong"], kuenstler: "Rapper A" },
      { id: "b", titel: ["Unbekannt"], kuenstler: "Rapper A" },
    ],
    {
      hole: async () => ({ data: [{ title: "Testsong", rank: 450000, artist: { name: "Rapper A" } }] }),
      speichere: async (level, ids) => gespeichert.push([level, ids]),
      weiter: () => true,
      wartenMs: 0,
    },
  );
  assert.deepEqual(gespeichert, [[1, ["a"]]]);
  assert.deepEqual(ergebnis, { gesetzt: 1, unbekannt: 1, fehler: 0, abgebrochen: false });
});
