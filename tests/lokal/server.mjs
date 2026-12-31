// Test-Server: liefert die Seiten aus und führt Supabase-Aufrufe gegen das lokale Postgres aus.
// Gegenstück im Browser ist supabase-nachbau.js
import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import pg from "pg";

const WURZEL = path.join(import.meta.dirname, "../..");
const TABELLEN = ["lobbies", "players", "rounds", "player_answers"];
const MIME = {
  ".html": "text/html",
  ".js": "text/javascript",
  ".css": "text/css",
  ".svg": "image/svg+xml",
};

// 0,4 Sekunden Stille als WAV, steht für jede Hörprobe
const STILLE = stillesWav(0.4);

function stillesWav(sekunden, rate = 8000) {
  const bytes = Math.round(sekunden * rate) * 2;
  const wav = Buffer.alloc(44 + bytes);
  wav.write("RIFF", 0);
  wav.writeUInt32LE(36 + bytes, 4);
  wav.write("WAVEfmt ", 8);
  wav.writeUInt32LE(16, 16);
  wav.writeUInt16LE(1, 20); // PCM
  wav.writeUInt16LE(1, 22); // mono
  wav.writeUInt32LE(rate, 24);
  wav.writeUInt32LE(rate * 2, 28);
  wav.writeUInt16LE(2, 32);
  wav.writeUInt16LE(16, 34);
  wav.write("data", 36);
  wav.writeUInt32LE(bytes, 40);
  return wav;
}

// Namen kommen aus dem Browser und landen im SQL-Text
function name(s) {
  if (!/^[a-z_0-9]+$/.test(s)) throw new Error("Unerlaubter Name: " + s);
  return s;
}

const RPC_MIT_LISTE = new Set(["join_lobby"]);

async function rufeFunktion(c, { fn, args }) {
  const namen = Object.keys(args);
  const parameter = namen.map((n, i) => `${name(n)}=>$${i + 1}`).join(",");
  const { rows } = await c.query(
    `select to_jsonb(x) j from ${name(fn)}(${parameter}) x`,
    namen.map((n) => args[n]),
  );
  return { data: RPC_MIT_LISTE.has(fn) ? rows.map((r) => r.j) : (rows[0]?.j ?? null) };
}

async function frageTabelle(c, { tabelle, spalten, filter, sortierung, hoechstens, einzeln, zaehlen }) {
  const wo = filter.length ? " where " + filter.map(([s], i) => `${name(s)}::text=$${i + 1}`).join(" and ") : "";
  const werte = filter.map(([, wert]) => String(wert));
  if (zaehlen) {
    const { rows } = await c.query(`select count(*)::int n from ${name(tabelle)}${wo}`, werte);
    return { count: rows[0].n };
  }
  const nach = sortierung.length
    ? " order by " + sortierung.map(([s, ab]) => name(s) + (ab ? " desc" : "")).join(",")
    : "";
  const grenze = hoechstens ? ` limit ${Number(hoechstens)}` : "";
  const { rows } = await c.query(`select ${spalten} from ${name(tabelle)}${wo}${nach}${grenze}`, werte);
  return { data: einzeln ? (rows[0] ?? null) : rows };
}

export async function starteServer(datenbank) {
  const db = new pg.Pool({ database: datenbank });
  const zuhoerer = new Set();
  const sende = (nachricht) => zuhoerer.forEach((r) => r.write(`data: ${JSON.stringify(nachricht)}\n\n`));

  // wie Supabase Realtime: nach jedem Aufruf melden, welche Zeilen sich geändert haben
  const bekannt = Object.fromEntries(TABELLEN.map((t) => [t, new Map()]));
  async function meldeAenderungen() {
    for (const tabelle of TABELLEN) {
      const { rows } = await db.query(`select to_jsonb(x) j from ${tabelle} x`);
      for (const { j } of rows) {
        const vorher = bekannt[tabelle].get(j.id);
        const jetzt = JSON.stringify(j);
        if (vorher === jetzt) continue;
        bekannt[tabelle].set(j.id, jetzt);
        sende({ tabelle, ereignis: vorher ? "UPDATE" : "INSERT", neu: j });
      }
    }
  }

  // jeder Aufruf läuft als angemeldeter Nutzer, damit die Zugriffsregeln der Datenbank greifen
  async function fuehreAus(anfrage) {
    const c = await db.connect();
    try {
      await c.query("begin");
      await c.query("select set_config('request.jwt.claim.sub',$1,true)", [anfrage.nutzer]);
      await c.query("set local role authenticated");
      const ergebnis = anfrage.fn ? await rufeFunktion(c, anfrage) : await frageTabelle(c, anfrage);
      await c.query("commit");
      return ergebnis;
    } catch (e) {
      await c.query("rollback");
      return { data: null, error: { message: e.message } };
    } finally {
      c.release();
    }
  }

  let reihe = Promise.resolve();
  async function beantworteDb(anfrage) {
    if (anfrage.rundruf) {
      sende(anfrage);
      return {};
    }
    const ergebnis = await fuehreAus(anfrage);
    if (anfrage.fn) reihe = reihe.then(meldeAenderungen).catch(() => {});
    return ergebnis;
  }

  function liefereDatei(pfad, antwort) {
    if (pfad === "/clip.wav") return antwort.writeHead(200, { "content-type": "audio/wav" }).end(STILLE);
    const datei = path.join(WURZEL, path.normalize(pfad));
    fs.readFile(datei, (fehler, inhalt) => {
      if (fehler) return antwort.writeHead(404).end();
      const typ = MIME[path.extname(datei)] || "application/octet-stream";
      antwort.writeHead(200, { "content-type": typ }).end(inhalt);
    });
  }

  const server = http.createServer(async (anfrage, antwort) => {
    const { pathname } = new URL(anfrage.url, "http://x");
    if (pathname === "/ereignisse") {
      antwort.writeHead(200, { "content-type": "text/event-stream" }).write(":\n\n");
      zuhoerer.add(antwort);
      anfrage.on("close", () => zuhoerer.delete(antwort));
      return;
    }
    if (pathname === "/db") {
      const teile = await Array.fromAsync(anfrage);
      return antwort.end(JSON.stringify(await beantworteDb(JSON.parse(Buffer.concat(teile)))));
    }
    liefereDatei(decodeURIComponent(pathname), antwort);
  });
  await new Promise((r) => server.listen(0, r));
  return {
    adresse: `http://localhost:${server.address().port}`,
    async beende() {
      server.closeAllConnections();
      server.close();
      await reihe;
      await db.end();
    },
  };
}
