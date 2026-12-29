import assert from "node:assert/strict";
import { test } from "node:test";
import { fehlertext, istNetzfehler } from "../../assets/netz.js";

test("Netzfehler aller Browser werden verständlich", () => {
  for (const message of ["Failed to fetch", "NetworkError when attempting to fetch resource.", "Load failed"]) {
    assert.ok(istNetzfehler({ message }), message);
    assert.match(fehlertext({ message }), /Keine Verbindung/);
  }
});

test("Fehler aus der Datenbank kommen unverändert an", () => {
  assert.equal(fehlertext({ message: "Lobby nicht gefunden" }), "Lobby nicht gefunden");
  assert.equal(fehlertext(undefined), "Unbekannter Fehler");
});
