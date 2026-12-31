// Anmeldung und Passwort
import { supabase } from "../db-admin.js";
import { $, setzeText, zeige } from "../dom.js";
import { ladeFragen } from "./fragen.js";

export async function pruefeLogin() {
  const {
    data: { session },
  } = await supabase.auth.getSession();
  if (!session || session.user.is_anonymous) return zeigeBereich(false);
  const { data: istAdmin, error } = await supabase.rpc("is_admin");
  if (error || !istAdmin) {
    await supabase.auth.signOut();
    setzeText("loginMeldung", error ? "Fehler: " + error.message : "Dieses Konto ist kein Admin.", "error");
    return zeigeBereich(false);
  }
  $("userEmail").textContent = session.user.email;
  zeigeBereich(true);
  ladeFragen();
}

function zeigeBereich(angemeldet) {
  zeige("loginBox", !angemeldet);
  zeige("adminBereich", angemeldet);
}

$("loginForm").onsubmit = async (e) => {
  e.preventDefault();
  setzeText("loginMeldung", "Melde an …");
  const { error } = await supabase.auth.signInWithPassword({
    email: $("email").value.trim(),
    password: $("password").value,
  });
  if (error) return setzeText("loginMeldung", "Anmeldung fehlgeschlagen: " + error.message, "error");
  $("password").value = "";
  setzeText("loginMeldung", "");
  pruefeLogin();
};

$("magicLink").onclick = async () => {
  const email = $("email").value.trim();
  if (!email) return setzeText("loginMeldung", "Bitte E-Mail eingeben.", "error");
  const redirect = new URL("admin.html", location.href);
  redirect.search = "";
  redirect.hash = "";
  const { error } = await supabase.auth.signInWithOtp({ email, options: { emailRedirectTo: redirect.toString() } });
  setzeText(
    "loginMeldung",
    error ? "Fehler: " + error.message : "Link verschickt. Bitte Mail öffnen und den Link in diesem Browser anklicken.",
    error ? "error" : "success",
  );
};

$("pwForm").onsubmit = async (e) => {
  e.preventDefault();
  const { error } = await supabase.auth.updateUser({ password: $("newPassword").value });
  $("newPassword").value = "";
  setzeText("pwMeldung", error ? "Fehler: " + error.message : "Passwort gespeichert.", error ? "error" : "success");
};

supabase.auth.onAuthStateChange((ev) => {
  if (ev === "SIGNED_IN") setTimeout(pruefeLogin, 0);
});

$("logout").onclick = async () => {
  await supabase.auth.signOut();
  pruefeLogin();
};
