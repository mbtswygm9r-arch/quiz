// Songsuche fürs Handy: Vorschläge von Deezer, ersatzweise iTunes.
// Beide Dienste antworten nur per JSONP, also mit fremdem Skript. Das läuft deshalb in einem
// abgeschotteten iframe (eigene Herkunft, kein Zugriff auf Login und Seite), zurück kommen nur Daten.
const RAHMEN = `<script>
onmessage=e=>{const{id,url}=e.data,cb="cb"+id,s=document.createElement("script");
const fertig=d=>{clearTimeout(t);delete window[cb];s.remove();parent.postMessage({id,daten:d},"*")};
const t=setTimeout(()=>fertig(null),5000);
window[cb]=fertig;s.onerror=()=>fertig(null);s.src=url+"&callback="+cb;document.head.append(s)};
parent.postMessage({bereit:true},"*");
</script>`;
let rahmen = null;
let nr = 0;
const offen = new Map();
const cache = new Map();

function starte() {
  return (rahmen ??= new Promise((ok) => {
    const f = document.createElement("iframe");
    f.setAttribute("sandbox", "allow-scripts");
    f.style.display = "none";
    f.title = "Songsuche";
    addEventListener("message", (e) => {
      if (e.source !== f.contentWindow) return;
      if (e.data?.bereit) return ok(f.contentWindow);
      offen.get(e.data?.id)?.(e.data.daten);
      offen.delete(e.data?.id);
    });
    f.srcdoc = RAHMEN;
    document.body.append(f);
  }));
}
export async function hole(url) {
  const w = await starte();
  const id = ++nr;
  return new Promise((ok) => {
    offen.set(id, ok);
    w.postMessage({ id, url }, "*");
  });
}

// "Mein Block (Beathoavenz Remix)" und "Song - Remastered 2010" auf den Songnamen kürzen
export function songname(t) {
  const kurz = String(t || "")
    .replace(/\s*[([][^)\]]*[)\]]/g, "")
    .replace(/\s+-\s+[^-]*(remaster|version|edit|mix|live|instrumental).*$/i, "")
    .trim();
  return kurz || String(t || "").trim();
}

// Liefert bis zu 6 {title,artist}, null wenn beide Dienste ausfallen
export async function sucheSongs(begriff) {
  const q = begriff.trim().toLowerCase();
  if (cache.has(q)) return cache.get(q);
  const e = encodeURIComponent(q);
  let roh = (await hole(`https://api.deezer.com/search?q=${e}&limit=25&output=jsonp`))?.data?.map((t) => [
    t.title,
    t.artist?.name,
  ]);
  if (!roh?.length)
    roh =
      (await hole(`https://itunes.apple.com/search?term=${e}&entity=song&country=DE&limit=25`))?.results?.map((t) => [
        t.trackName,
        t.artistName,
      ]) ?? roh;
  if (!roh) return null;
  const gesehen = new Set();
  const treffer = [];
  for (const [t, artist] of roh) {
    if (!t || !artist) continue;
    const title = songname(t);
    const k = (title + "|" + artist).toLowerCase();
    if (gesehen.has(k)) continue;
    gesehen.add(k);
    treffer.push({ title, artist });
    if (treffer.length === 6) break;
  }
  cache.set(q, treffer);
  return treffer;
}
