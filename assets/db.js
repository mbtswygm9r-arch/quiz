// Verbindung zur Datenbank. Der Schlüssel ist öffentlich, geschützt sind die Daten durch die Regeln in der DB
import { createClient } from "./vendor/supabase.js";

const ADRESSE = "https://deqgoakcxiijhcujzems.supabase.co";
const SCHLUESSEL = "sb_publishable_wCAMvhqeluaumYlZ1XK1Dw_VKgo1WGT";

export const verbinde = (optionen) => createClient(ADRESSE, SCHLUESSEL, optionen);

// Abfrage ausführen und auspacken: Fehler werfen, damit ein Funkloch nicht wie "nichts da" aussieht
export async function hol(abfrage) {
  const { data, error } = await abfrage;
  if (error) throw error;
  return data;
}
