// Datenbank für Fernseher und Handys: anonyme Anmeldung, eine je Browser
import { hol, verbinde } from "./db.js";
import { fetchMitFrist } from "./netz.js";

export const supabase = verbinde({ global: { fetch: fetchMitFrist } });

// Meldet an, falls nötig, und liefert die Nutzer-ID
export async function meldeAn() {
  const { data } = await supabase.auth.getSession();
  if (data.session) return data.session.user.id;
  return (await hol(supabase.auth.signInAnonymously())).user.id;
}

// Ohne I, O, 0 und 1, die sich auf dem Fernseher leicht verwechseln lassen
const ZEICHEN = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
const CODE_LAENGE = 5;
const VERSUCHE = 5;

function neuerCode() {
  return Array.from({ length: CODE_LAENGE }, () => ZEICHEN[Math.floor(Math.random() * ZEICHEN.length)]).join("");
}

export async function neueLobby() {
  await meldeAn();
  for (let versuch = 1; ; versuch++) {
    const { data, error } = await supabase.rpc("create_lobby", { p_code: neuerCode() });
    if (!error) return data;
    if (versuch >= VERSUCHE || !String(error.message).includes("duplicate")) throw error;
  }
}
