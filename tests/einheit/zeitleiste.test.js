import assert from "node:assert/strict";
import { test } from "node:test";
import { platzText } from "../../assets/zeitleiste.js";

test("Beschriftung der Plätze zwischen den Karten", () => {
  const karten = [{ jahr: 1998 }, { jahr: 2004 }, { jahr: 2004 }];
  assert.deepEqual(
    [0, 1, 2, 3].map((n) => platzText(karten, n)),
    ["vor 1998", "zwischen 1998 und 2004", "neben 2004", "nach 2004"],
  );
});
