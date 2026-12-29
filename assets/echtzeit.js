// Echtzeit zwischen Fernseher und Handys. Zwei Wege:
// 1. horche(): Die Datenbank meldet, dass sich eine Zeile geändert hat.
// 2. steuerkanal(): Fernseher und Handys schicken sich kurze Nachrichten, die nirgends gespeichert werden.
//
// Nachrichten auf dem Steuerkanal (action):
//   Fernseher an Handys: time {remaining} · revealed · rescored · neu · figuren {figuren, bereit}
//   Handy an Fernseher:  start · weiter {runde} · replay · revanche · figur? · figur {spieler, figur}
//   beide Richtungen:    pause · resume
//
// Jede Nachricht kann verloren gehen (Bildschirm aus, WLAN weg). Deshalb gleichen alle Seiten den Stand
// zusätzlich regelmäßig mit der Datenbank ab.
import { supabase } from "./db-spiel.js";

export function horche(name, { event, table, filter }, rueckruf) {
  const was = { event, schema: "public", table, ...(filter && { filter }) };
  return supabase.channel(name).on("postgres_changes", was, rueckruf).subscribe();
}

// aktionen: {action: Funktion(Nachricht)}; status bekommt den Verbindungsstand
export function steuerkanal(lobbyId, aktionen, status) {
  const kanal = supabase.channel("control-" + lobbyId);
  kanal.on("broadcast", { event: "control" }, ({ payload }) => aktionen[payload.action]?.(payload)).subscribe(status);
  return kanal;
}

export function sendeAuf(kanal, action, daten = {}) {
  return kanal?.send({ type: "broadcast", event: "control", payload: { action, ...daten } });
}
