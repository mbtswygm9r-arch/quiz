// Prüft vor dem Spiel, ob ein fremdes WLAN etwas sperrt, das das Quiz braucht.
// Ergebnis: Liste dessen, was nicht ankommt, z. B. ["Songs"]. Leer = alles in Ordnung.
const mitFrist = (p, ms) =>
  Promise.race([p, new Promise((_, nein) => setTimeout(() => nein(new Error("Zeit um")), ms))]);

async function beispiel(supabase, art, feld) {
  const { data, error } = await supabase.from("questions").select(feld).eq("quiz_type", art).limit(3);
  if (error) throw error;
  return (data ?? []).map((f) => f[feld]).filter(Boolean);
}
const laedtSong = async (url) => {
  const r = await fetch(url);
  if (!r.ok) throw new Error(r.status);
  await r.arrayBuffer();
};
const laedtBild = (url) =>
  new Promise((ja, nein) => {
    const b = new Image();
    b.onload = ja;
    b.onerror = () => nein(new Error("Bild"));
    b.src = url.split("#")[0];
  });
// Eigener Kanal, damit der Test das laufende Spiel nicht berührt
const verbindet = (supabase) =>
  new Promise((ja, nein) => {
    const k = supabase.channel("probe-" + Math.random().toString(36).slice(2));
    k.subscribe((s) => {
      if (s === "SUBSCRIBED") {
        ja();
        supabase.removeChannel?.(k);
      } else if (s === "CHANNEL_ERROR" || s === "TIMED_OUT") {
        nein(new Error(s));
        supabase.removeChannel?.(k);
      }
    });
  });
// Einzelne kaputte Adressen zählen nicht: Es reicht, wenn eine der drei lädt
async function eins(urls, lade) {
  if (urls.length) await Promise.any(urls.map(lade));
}

export async function pruefeNetz(supabase) {
  const proben = [
    ["Songs", beispiel(supabase, "music_steps", "media_url").then((u) => eins(u, laedtSong))],
    ["Bilder", beispiel(supabase, "image", "image_url").then((u) => eins(u, laedtBild))],
    ["Echtzeit-Signale der Handys", verbindet(supabase)],
  ];
  const erg = await Promise.allSettled(proben.map(([, p]) => mitFrist(p, 12000)));
  return proben.filter((_, i) => erg[i].status === "rejected").map(([name]) => name);
}
