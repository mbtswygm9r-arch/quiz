// Backoffice: Bilderrätsel bearbeiten, der Haken „verpixeln“ bleibt erhalten
import { BASIS, bildpfad, pruefe, szenario } from "../helfer.mjs";

// nachgestellte Datenbank mit zwei Bilderrätseln, merkt sich jedes Speichern in window.gespeichert
const DATENBANK = `
window.gespeichert = [];
const options = ["1", "2", "3", "4"].map((option_text, i) => ({ option_text, is_correct: i === 0 }));
const fragen = ["a#pixel", "b"].map((bild, i) => ({
  id: "q" + i, quiz_type: "image", answer_mode: "choice", answers: [], options,
  image_url: "/assets/bilder/raum.webp?" + bild, display_text: "Bild " + bild[0],
}));
const antworten = { is_admin: true, admin_questions: fragen, leaderboard: { games: 0, players: [] } };
const merke = (daten) => (window.gespeichert.push(daten), abfrage);
const gleich = () => abfrage;
const abfrage = {
  select: gleich, order: gleich, eq: gleich, single: gleich, delete: gleich, insert: merke, update: merke,
  then: (gut) => gut({ data: [], error: null }),
};
export const createClient = () => ({
  auth: { getSession: async () => ({ data: { session: { user: { email: "x" } } } }), onAuthStateChange() {} },
  from: () => abfrage,
  rpc: async (fn) => ({ data: antworten[fn] ?? [], error: null }),
});`;

szenario(async (s) => {
  const admin = await s.mk({ width: 1000, height: 1200 }, "admin");
  await admin.route("**/assets/vendor/supabase.js", (r) =>
    r.fulfill({ contentType: "text/javascript", body: DATENBANK }),
  );
  await admin.goto(BASIS + "/admin.html");
  await admin.waitForSelector(".frage");
  const nimm = async (t) => {
    await admin.locator(".frage", { hasText: t }).getByText("Bearbeiten").click();
  };
  await nimm("Bild a");
  pruefe(
    (await admin.isChecked("#bildPixel")) && !(await admin.inputValue("#imageUrl")).includes("#"),
    "Haken an, Adresse sauber",
  );
  await admin.screenshot({ path: bildpfad("bild-backoffice-admin") });
  await admin.click("#speichern");
  await admin.waitForFunction(() => window.gespeichert.some((u) => u.image_url));
  pruefe(
    (await admin.evaluate(() => window.gespeichert.find((u) => u.image_url).image_url)).endsWith("raum.webp?a#pixel"),
    "speichert #pixel",
  );
  await admin.waitForFunction(() => !document.querySelector("#bildPixel").checked);
  pruefe(true, "Haken nach Speichern aus");
  await nimm("Bild b");
  pruefe(!(await admin.isChecked("#bildPixel")), "normales Bild ohne Haken");
  await admin.evaluate(() => {
    window.gespeichert = [];
  });
  await admin.click("#speichern");
  await admin.waitForFunction(() => window.gespeichert.some((u) => u.image_url));
  pruefe(
    (await admin.evaluate(() => window.gespeichert.find((u) => u.image_url).image_url)).endsWith("raum.webp?b"),
    "bleibt normal",
  );
});
