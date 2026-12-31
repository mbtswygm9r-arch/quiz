// Prüft, ob Seite und Datenbank antworten und ob Hörproben und Cover noch abrufbar sind.
// Aufruf: node tests/medien.mjs [Anzahl]   ohne Anzahl: alle Medien, sonst eine Stichprobe
// Gibt nur Anzahlen und Fragen-IDs aus, nie Titel oder Adressen: Die Logs sind öffentlich.
const SEITE = "https://mbtswygm9r-arch.github.io/quiz/";
const DB = "https://deqgoakcxiijhcujzems.supabase.co/rest/v1/";
const KEY = "sb_publishable_wCAMvhqeluaumYlZ1XK1Dw_VKgo1WGT";
const stichprobe = Number(process.argv[2]) || Infinity;
let fehler = 0;
const ok = (c, m) => {
  if (!c) fehler++;
  console.log(`${c ? "✓" : "✗ FEHLER"} ${m}`);
};
const pause = (ms) => new Promise((r) => setTimeout(r, ms));
async function hole(url, o = {}, versuche = 3) {
  for (let v = 1; ; v++) {
    try {
      const r = await fetch(url, { ...o, signal: AbortSignal.timeout(15000) });
      if (r.ok || v >= versuche || (r.status < 500 && r.status !== 429 && r.status !== 403)) return r;
    } catch (e) {
      if (v >= versuche) return { ok: false, status: e.name, headers: new Headers() };
    }
    await pause(1500 * v);
  }
}
for (const s of ["host.html", "join.html", "session-v2.html", "assets/vendor/supabase.js"])
  ok((await hole(SEITE + s)).ok, `Seite ${s}`);

const fragen = [];
for (let ab = 0; ; ab += 1000) {
  const r = await hole(
    `${DB}questions?select=id,quiz_type,media_type,media_url,image_url&order=id&offset=${ab}&limit=1000`,
    { headers: { apikey: KEY } },
  );
  if (!r.ok) {
    ok(false, `Datenbank antwortet nicht (${r.status})`);
    break;
  }
  const teil = await r.json();
  fragen.push(...teil);
  if (teil.length < 1000) break;
}
ok(fragen.length > 1000, `Datenbank: ${fragen.length} Fragen`);

const medien = fragen
  .flatMap((f) => [
    f.media_type === "apple" && f.media_url && ["Hörprobe", f.media_url, f.id],
    f.image_url && ["Bild", f.image_url.split("#")[0], f.id],
  ])
  .filter(Boolean)
  .sort(() => Math.random() - 0.5)
  .slice(0, stichprobe);
const kaputt = {};
const ohneCors = {};
const gesamt = {};
let pos = 0;
await Promise.all(
  Array.from({ length: 24 }, async () => {
    while (pos < medien.length) {
      const [art, url, id] = medien[pos++];
      const r = await hole(url, { method: "HEAD", headers: { origin: new URL(SEITE).origin } });
      gesamt[art] = (gesamt[art] || 0) + 1;
      if (!r.ok) (kaputt[art] ??= []).push(`${id} (${r.status})`);
      else if (art === "Hörprobe" && !r.headers.get("access-control-allow-origin")) (ohneCors[art] ??= []).push(id);
    }
  }),
);
for (const art of Object.keys(gesamt)) {
  const k = kaputt[art] || [];
  const c = ohneCors[art] || [];
  // Das Spiel überspringt einzelne Ausfälle von selbst, Alarm erst ab 1 %
  ok(k.length <= gesamt[art] / 100, `${art}: ${gesamt[art] - k.length} von ${gesamt[art]} abrufbar`);
  if (k.length) console.log("  nicht abrufbar: " + k.slice(0, 200).join(", "));
  if (c.length) console.log(`  ohne CORS-Freigabe: ${c.length}`);
}
process.exit(fehler ? 1 : 0);
