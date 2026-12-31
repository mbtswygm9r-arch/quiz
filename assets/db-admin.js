// Datenbank für das Backoffice. Eigener Speicherplatz für die Anmeldung, damit sie nicht die anonyme
// Host- oder Spieler-Sitzung im selben Browser ersetzt
import { verbinde } from "./db.js";
import { zeige } from "./dom.js";

export const supabase = verbinde({ auth: { storageKey: "quiz-admin-auth" } });

// Für die Seiten neben dem Backoffice: zeigt #bereich, wenn ein Admin angemeldet ist, sonst #keinLogin
export async function oeffneFuerAdmin() {
  const { data } = await supabase.auth.getSession();
  const angemeldet = data.session && !data.session.user.is_anonymous;
  const istAdmin = Boolean(angemeldet && (await supabase.rpc("is_admin")).data);
  zeige(istAdmin ? "bereich" : "keinLogin");
  return istAdmin;
}
