// Liest das erste Blatt einer .xlsx-Datei im Browser, ohne fremde Bibliothek.
// Eine .xlsx ist ein ZIP mit XML-Dateien; entpackt wird mit DecompressionStream.
async function entpacke(datei) {
  const buf = await datei.arrayBuffer();
  const v = new DataView(buf);
  const text = new TextDecoder();
  let ende = buf.byteLength - 22;
  while (ende >= 0 && v.getUint32(ende, true) !== 0x06054b50) ende--;
  if (ende < 0) throw new Error("Das ist keine Excel-Datei (.xlsx)");
  const teile = new Map();
  for (let i = 0, p = v.getUint32(ende + 16, true), n = v.getUint16(ende + 10, true); i < n; i++) {
    const art = v.getUint16(p + 10, true);
    const groesse = v.getUint32(p + 20, true);
    const nl = v.getUint16(p + 28, true);
    const kopf = v.getUint32(p + 42, true);
    const name = text.decode(new Uint8Array(buf, p + 46, nl));
    const start = kopf + 30 + v.getUint16(kopf + 26, true) + v.getUint16(kopf + 28, true);
    teile.set(name, async () => {
      const roh = new Blob([new Uint8Array(buf, start, groesse)]);
      return art === 0
        ? roh.text()
        : new Response(roh.stream().pipeThrough(new DecompressionStream("deflate-raw"))).text();
    });
    p += 46 + nl + v.getUint16(p + 30, true) + v.getUint16(p + 32, true);
  }
  return teile;
}
const alle = (knoten, name) => [...knoten.getElementsByTagNameNS("*", name)];
// Text einer Zelle, ohne Lautschrift-Zusätze
const inhalt = (k) =>
  alle(k, "t")
    .filter((t) => t.parentNode.localName !== "rPh")
    .map((t) => t.textContent)
    .join("");

// Liefert Zeilen als Listen von Texten, Spalte A = Index 0
export async function leseXlsx(datei) {
  const teile = await entpacke(datei);
  const xml = async (name) => new DOMParser().parseFromString(await teile.get(name)(), "application/xml");
  const mappe = await xml("xl/workbook.xml");
  const bezuege = await xml("xl/_rels/workbook.xml.rels");
  const id = alle(mappe, "sheet")[0].getAttributeNS(
    "http://schemas.openxmlformats.org/officeDocument/2006/relationships",
    "id",
  );
  const ziel = alle(bezuege, "Relationship")
    .find((r) => r.getAttribute("Id") === id)
    .getAttribute("Target");
  const texte = teile.has("xl/sharedStrings.xml") ? alle(await xml("xl/sharedStrings.xml"), "si").map(inhalt) : [];
  const blatt = await xml(ziel.startsWith("/") ? ziel.slice(1) : "xl/" + ziel);
  return alle(blatt, "row").map((zeile) => {
    const werte = [];
    for (const c of alle(zeile, "c")) {
      const spalte = [...c.getAttribute("r").replace(/\d/g, "")].reduce((n, b) => n * 26 + b.charCodeAt(0) - 64, 0) - 1;
      const wert = alle(c, "v")[0]?.textContent ?? "";
      werte[spalte] =
        c.getAttribute("t") === "s" ? (texte[wert] ?? "") : c.getAttribute("t") === "inlineStr" ? inhalt(c) : wert;
    }
    return Array.from(werte, (w) => (w ?? "").trim());
  });
}
