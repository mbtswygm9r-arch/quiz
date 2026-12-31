// Fehlermeldungen des Browsers bei Funkloch oder WLAN-Aussetzer verständlich machen
export const istNetzfehler = (e) => /fetch|network|load failed/i.test(e?.message ?? "");
export const fehlertext = (e) =>
  istNetzfehler(e) ? "Keine Verbindung. Bitte nochmal versuchen." : (e?.message ?? "Unbekannter Fehler");

// Bleibt eine Anfrage hängen, wartet der Browser sonst 20 Sekunden und länger. Die Datenbank selbst bricht nach
// 8 Sekunden ab, danach kommt also nichts mehr. Lesen wiederholt die Supabase-Bibliothek von allein, wenn die
// Verbindung scheitert; die Anmeldung wiederholen wir hier, sie ist beliebig oft erlaubt.
export async function fetchMitFrist(url, init = {}) {
  const lesen = /^(GET|HEAD)$/i.test(init.method || "GET");
  const anmelden = String(url).includes("/auth/v1/signup");
  for (let i = 0; ; i++) {
    const stopp = new AbortController();
    const uhr = setTimeout(() => stopp.abort(), lesen || anmelden ? 8000 : 12000);
    const weiter = () => stopp.abort();
    if (init.signal?.aborted) stopp.abort();
    init.signal?.addEventListener("abort", weiter);
    try {
      return await fetch(url, { ...init, signal: stopp.signal });
    } catch (e) {
      if (init.signal?.aborted) throw e;
      if (!anmelden || i >= 2) throw new TypeError("Failed to fetch", { cause: e });
      await new Promise((r) => setTimeout(r, 500));
    } finally {
      clearTimeout(uhr);
      init.signal?.removeEventListener("abort", weiter);
    }
  }
}
