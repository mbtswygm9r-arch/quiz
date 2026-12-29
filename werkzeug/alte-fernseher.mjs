// Baut aus host.html die Fernsehseite für alte Browser (Chrome 68 bis 105, z. B. LG-Fernseher ab 2020):
//   npm run alt
// Ergebnis: tv.html und assets/alt/. Nach jeder Änderung an der Fernsehseite neu ausführen, nie von Hand bearbeiten.
// Aktuelle Browser bekommen weiter host.html, assets/start.js leitet nur alte hierher um.
import { build } from "esbuild";
import { readFileSync as lies, writeFileSync as schreib, mkdirSync } from "node:fs";
import { resolve } from "node:path";
const R = resolve(import.meta.dirname, "..");
const ZIEL = "chrome68";

// ---------- CSS ----------
const aussen = (s, z) => {
  const t = [];
  let k = 0;
  let a = 0;
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if ("([".includes(c)) k++;
    else if (")]".includes(c)) k--;
    else if (!k && (z === " " ? /\s/.test(c) : c === z)) {
      t.push(s.slice(a, i));
      a = i + 1;
    }
  }
  t.push(s.slice(a));
  return t.map((x) => x.trim()).filter(Boolean);
};
const zu = (s, i) => {
  let k = 0;
  for (; i < s.length; i++) {
    if (s[i] === "(") k++;
    else if (s[i] === ")" && !--k) return i;
  }
  throw Error("Klammer fehlt: " + s);
};
const HAT = [];
const MASSE = [];
const LUECKEN = ['[style*="gap"]'];
const AUTO = [];
const isAuf = (s) => {
  const i = s.indexOf(":is(");
  if (i < 0) return [s];
  const e = zu(s, i + 3);
  return aussen(s.slice(i + 4, e), ",").flatMap((t) => isAuf(s.slice(0, i) + t + s.slice(e + 1)));
};
const ohneHat = (s) => {
  let i;
  while ((i = s.search(/:not\(:has\(|:has\(/)) >= 0) s = s.slice(0, i) + s.slice(zu(s, s.indexOf("(", i)) + 1);
  return s;
};
function hatErsatz(s) {
  let i;
  while ((i = s.indexOf(":has(")) >= 0) {
    const e = zu(s, i + 4);
    const was = s.slice(i + 5, e).trim();
    const inNot = s.slice(0, i).endsWith(":not(");
    // Wer hat etwas? Alles bis hierher, ohne :has und ohne Zustände wie :hover
    const wer = ohneHat(
      s.slice(0, inNot ? i - 5 : i).replace(/\.hat\d+|:not\(#_\)/g, "") +
        (inNot ? "" : s.slice(e + 1).match(/^(?:[.#][\w-]+)*/)[0]),
    );
    let h = HAT.find((x) => x[1] === wer && x[2] === was);
    if (!h) HAT.push((h = ["hat" + HAT.length, wer, was]));
    // gleiches Gewicht wie das Original, sonst gewinnen andere Regeln
    const n = (was.match(/#[\w-]+/g) || []).length;
    const k = Math.max(1, (was.replace(/:not\(|\)/g, "").match(/\.[\w-]+|\[|:[\w-]+/g) || []).length);
    s = s.slice(0, i) + (inNot ? "." + h[0] : ("." + h[0]).repeat(k) + ":not(#_)".repeat(n)) + s.slice(e + 1);
  }
  return s;
}
const auswahl = (s) =>
  aussen(s, ",")
    .filter((x) => !/\.(phone|admin)\b|::marker/.test(x))
    .flatMap(isAuf)
    .map((x) => hatErsatz(x).replace(/:focus-visible/g, ":focus"));

// clamp(16px,1.25vw,28px) wird eine Variable, die stuetzen.js ausrechnet
function rechne(v) {
  for (let m; (m = /\b(clamp|min|max)\(/.exec(v));) {
    const e = zu(v, m.index + m[0].length - 1);
    const a = v.slice(m.index, e + 1);
    if (/%|var\(|\bem\b|env\(/.test(a)) throw Error("Nicht berechenbar: " + a);
    const js = a
      .replace(/clamp\(([^()]*),((?:[^()]|\([^()]*\))*),([^(),]*)\)/g, "max($1,min($2,$3))")
      .replace(/\b(min|max)\(/g, "Math.$1(")
      .replace(/(\d*\.?\d+)(px|d?vh|vw|cqw)/g, (_, z, x) => (x === "px" ? z : z + "*" + x.replace("dvh", "vh")));
    let g = MASSE.find((x) => x[1] === js);
    if (!g) MASSE.push((g = ["--m" + MASSE.length, js]));
    v = v.slice(0, m.index) + `var(${g[0]})` + v.slice(e + 1);
  }
  return v.replace(/(\d*\.?\d+)cqw/g, (_, z) => `calc(${z}*var(--cqw))`).replace(/dvh\b/g, "vh");
}
// Farbverlauf: „farbe 0 96%“ kennen alte Browser nur als zwei Angaben
const verlauf = (v) =>
  /gradient\(/.test(v)
    ? v.replace(
        /((?:var\(--[\w-]+\)|#\w+)) ([\d.]+(?:px|%)?) ((?:calc\((?:[^()]|\([^()]*\))*\))|[\d.]+(?:px|%))/g,
        "$1 $2,$1 $3",
      )
    : v;
const kontur = (w, rest) =>
  [...Array(12).keys()]
    .map(
      (i) =>
        `${(Math.cos((i * Math.PI) / 6) * w).toFixed(3)}em ${(Math.sin((i * Math.PI) / 6) * w).toFixed(3)}em 0 var(--ink)`,
    )
    .join() + (rest ? "," + rest : "");
// Seitenverhältnis von Hand: aspect-ratio gibt es erst ab Chrome 88
const FORM = {
  ".tv .szene": "height:calc(56.25*var(--cqw))",
  ".tv #qr": "width:calc(24.4*var(--cqw));height:calc(24.4*var(--cqw))",
  ".tv .figur": "height:calc(var(--w)*1.5/864*100%)",
  ".tv .sofa": "height:104.17%",
  ".tv #media iframe": "height:" + rechne("min(39.375vw,61.875vh)"),
  ".tv [data-schritt=einstellungen] .raum": "",
};
function werte(block, wo) {
  const aus = [];
  for (const d of aussen(block, ";")) {
    const i = d.indexOf(":");
    const p = d.slice(0, i).trim();
    let v = d.slice(i + 1).trim();
    if (/^(container-type|text-wrap|accent-color)$/.test(p)) continue;
    if (p === "aspect-ratio") {
      if (!(wo in FORM)) throw Error("Seitenverhältnis ohne Ersatz: " + wo);
      if (FORM[wo]) aus.push(FORM[wo]);
      continue;
    }
    if (p === "inset") {
      const w = aussen(v, " ");
      ["top", "right", "bottom", "left"].forEach((s, n) => aus.push(s + ":" + (w[n] ?? w[n - 2] ?? w[0])));
      continue;
    }
    if (p === "-webkit-text-stroke") {
      const s = /text-shadow:([^;]*)/.exec(block)?.[1];
      aus.push("text-shadow:" + kontur(0.07, s));
      continue;
    }
    if (p === "text-shadow" && block.includes("-webkit-text-stroke")) continue;
    if (p === "paint-order") continue;
    if (v === "min(900px,100%)") {
      aus.push("width:100%", "max-width:900px");
      continue;
    }
    if (p === "top" && v.startsWith("calc(max(0,")) v = v.replace("max(0,", "(");
    v = verlauf(rechne(v));
    if (p === "overflow-wrap" && v === "anywhere") {
      aus.push("overflow-wrap:break-word", "word-break:break-word");
      continue;
    }
    if (p === "appearance") aus.push("-webkit-appearance:" + v);
    aus.push(p + ":" + v);
  }
  return aus.join(";");
}
function css(text) {
  let aus = "";
  let i = 0;
  while (i < text.length) {
    const a = text.indexOf("{", i);
    if (a < 0) break;
    let k = 0;
    let e = a;
    for (; e < text.length; e++) {
      if (text[e] === "{") k++;
      else if (text[e] === "}" && !--k) break;
    }
    const kopf = text.slice(i, a).trim();
    const rumpf = text.slice(a + 1, e);
    i = e + 1;
    if (kopf.startsWith("@media")) {
      const r = css(rumpf);
      if (r) aus += `${kopf}{${r}}\n`;
      continue;
    }
    // Schriften mit stufenloser Stärke zeigen alte Browser mit falschen Abständen, deshalb drei feste
    if (kopf === "@font-face" && rumpf.includes("inter.woff2")) {
      for (const w of [400, 700, 800])
        aus += `${kopf}{${rumpf.replace("inter.woff2", `inter-${w}.woff2`).replace("100 900", w)}}\n`;
      continue;
    }
    if (kopf.startsWith("@")) {
      aus += `${kopf}{${rumpf}}\n`;
      continue;
    }
    const sel = auswahl(kopf);
    if (!sel.length) continue;
    const w = werte(rumpf, kopf);
    if (!w) continue;
    if (/(^|;)gap:/.test(w)) LUECKEN.push(...sel);
    if (/margin(-left|-right)?:[^;]*auto/.test(w) && !/margin:auto 0/.test(w) && !/margin-right:auto/.test(w))
      AUTO.push(...sel);
    aus += `${sel.join()}{${w}}\n`;
  }
  return aus;
}
const kopf = "Erzeugt von werkzeug/alte-fernseher.mjs, nicht von Hand ändern";
const stil =
  css(lies(R + "/assets/style.css", "utf8").replace(/\/\*[\s\S]*?\*\//g, "")).replace(/url\("/g, 'url("../') +
  // Im Kasten mit fester Bildschirmhöhe zählt der Rand anders, siehe .figur in der Auflösung
  ".tv .ausguck .figur{height:calc(var(--w)*var(--px)*1.5)}\n";
mkdirSync(R + "/assets/alt", { recursive: true });
schreib(R + "/assets/alt/tv.css", `/* ${kopf} */\n${stil}`);

// ---------- Programm ----------
const START = '<script type="module" src="assets/tv/host.js"></script>';
const seite = lies(R + "/host.html", "utf8").replace(/<link rel="modulepreload"[^>]*>\n/g, "");
if (!seite.includes(START)) throw Error("host.html lädt assets/tv/host.js nicht");
const tabelle = `{HAT:${JSON.stringify(HAT)},MASSE:[${MASSE.map(([n, j]) => `["${n}",function(vw,vh,cqw){return ${j}}]`)}],LUECKEN:${JSON.stringify([...new Set(LUECKEN)])},AUTO:${JSON.stringify([...new Set(AUTO)].join())}}`;
const stuetzen = lies(R + "/werkzeug/stuetzen.js", "utf8").replace("TABELLE,", () => tabelle + ",");
const gemeinsam = {
  bundle: true,
  format: "iife",
  target: ZIEL,
  minify: true,
  charset: "utf8",
  legalComments: "none",
  write: false,
};
const bau = async (o) => (await build({ ...gemeinsam, ...o })).outputFiles[0].text;
const bibliothek = await bau({ entryPoints: [R + "/assets/vendor/supabase.js"], globalName: "quizSupabase" });
const programm = await bau({
  entryPoints: [R + "/assets/tv/host.js"],
  plugins: [
    {
      name: "bibliothek",
      setup(b) {
        b.onResolve({ filter: /vendor\/supabase\.js$/ }, () => ({ path: "supabase", namespace: "fertig" }));
        b.onLoad({ filter: /.*/, namespace: "fertig" }, () => ({
          contents: "module.exports=window.quizSupabase",
          loader: "js",
        }));
      },
    },
  ],
});
const stuetzenKlein = await bau({ stdin: { contents: stuetzen, loader: "js" }, bundle: false, format: undefined });
schreib(
  R + "/assets/alt/supabase.js",
  `/* ${kopf} */\nif(typeof globalThis==="undefined")window.globalThis=window;\n${bibliothek}`,
);
schreib(R + "/assets/alt/tv.js", `/* ${kopf} */\n${stuetzenKlein}${programm}`);
schreib(
  R + "/tv.html",
  seite
    .replace("<!doctype html>", `<!doctype html>\n<!-- ${kopf} -->`)
    .replace("assets/style.css", "assets/alt/tv.css")
    .replace(START, () => '<script src="assets/alt/supabase.js"></script>\n<script src="assets/alt/tv.js"></script>'),
);
console.log(`tv.html fertig: ${HAT.length} :has, ${MASSE.length} Maße, ${LUECKEN.length} Lücken`);
