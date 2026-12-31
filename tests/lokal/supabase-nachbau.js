// Ersetzt im Test assets/vendor/supabase.js: gleiche Aufrufe, aber gegen den Test-Server (server.mjs).
//
// Störungen lassen sich im Test von außen einschalten:
//   window.__weg = true         Handy schläft: keine Ereignisse, alle Anfragen scheitern
//   window.__stumm = true       nur die Echtzeit fällt aus
//   window.__kaputt = [Namen]   je Eintrag scheitert ein Aufruf dieser Funktion oder Tabelle
//   window.__email = "…"        Admin-Anmeldung mit dieser Adresse
export function createClient() {
  const nutzer = (localStorage.uid ||= crypto.randomUUID());
  const absender = Math.random();
  const kanaele = [];

  function scheitert(name) {
    const i = (window.__kaputt || []).indexOf(name);
    if (i >= 0) window.__kaputt.splice(i, 1);
    return window.__weg || i >= 0;
  }

  async function frage(anfrage) {
    if (scheitert(anfrage.fn || anfrage.tabelle || "rundruf"))
      return { data: null, count: null, error: { message: "TypeError: Failed to fetch" } };
    const antwort = await fetch("/db", { method: "POST", body: JSON.stringify({ ...anfrage, nutzer, absender }) });
    return antwort.json();
  }

  function passt(gesucht, { tabelle, ereignis, neu }) {
    if (gesucht.table !== tabelle) return false;
    if (gesucht.event !== "*" && gesucht.event !== ereignis) return false;
    if (!gesucht.filter) return true;
    const [spalte, wert] = gesucht.filter.split("=eq.");
    return String(neu[spalte]) === wert;
  }

  function verteile(kanal, m) {
    for (const { art, gesucht, rueckruf } of kanal.abos) {
      if (m.rundruf) {
        if (art === "broadcast" && m.absender !== absender && m.kanal === kanal.name) rueckruf({ payload: m.payload });
      } else if (art === "postgres_changes" && passt(gesucht, m)) rueckruf({ new: m.neu });
    }
  }

  new EventSource("/ereignisse").onmessage = (e) => {
    if (window.__weg || window.__stumm) return;
    const nachricht = JSON.parse(e.data);
    for (const kanal of [...kanaele]) verteile(kanal, nachricht);
  };

  function tabelle(name) {
    const anfrage = { tabelle: name, spalten: "*", filter: [], sortierung: [] };
    const abfrage = {
      select(spalten, optionen) {
        anfrage.spalten = spalten;
        anfrage.zaehlen = Boolean(optionen?.count);
        return abfrage;
      },
      eq(spalte, wert) {
        anfrage.filter.push([spalte, wert]);
        return abfrage;
      },
      order(spalte, optionen) {
        anfrage.sortierung.push([spalte, optionen?.ascending === false]);
        return abfrage;
      },
      limit(anzahl) {
        anfrage.hoechstens = anzahl;
        return abfrage;
      },
      single() {
        anfrage.einzeln = true;
        return abfrage;
      },
      maybeSingle: () => abfrage.single(),
      then: (gut, schlecht) => frage(anfrage).then(gut, schlecht),
    };
    return abfrage;
  }

  function channel(name) {
    const kanal = {
      name,
      abos: [],
      on(art, gesucht, rueckruf) {
        kanal.abos.push({ art, gesucht, rueckruf });
        return kanal;
      },
      subscribe(status) {
        kanaele.push(kanal);
        if (status) setTimeout(() => status("SUBSCRIBED"), 50);
        return kanal;
      },
      send: ({ payload }) => frage({ rundruf: true, kanal: name, payload }),
    };
    return kanal;
  }

  const user = { id: nutzer, email: window.__email };
  return {
    auth: {
      getSession: async () => ({ data: { session: { user } } }),
      signInAnonymously: async () => ({ data: { user } }),
      onAuthStateChange() {},
    },
    from: tabelle,
    rpc: (fn, args = {}) => frage({ fn, args }),
    channel,
    getChannels: () => kanaele,
    async removeChannel(kanal) {
      const i = kanaele.indexOf(kanal);
      if (i >= 0) kanaele.splice(i, 1);
    },
  };
}
