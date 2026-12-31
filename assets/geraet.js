// Was das Gerät mitmachen muss: Bildschirm anlassen, Vollbild, Mauszeiger ausblenden

// Bildschirm wach halten. Der Browser gibt die Sperre bei jedem App-Wechsel zurück, deshalb neu anfordern,
// auch beim nächsten Tippen: Im Stromsparmodus lehnt das iPhone den ersten Versuch ab.
let sperre = null;
let laeuft = false;
async function haltWach() {
  if (sperre || laeuft || document.visibilityState !== "visible") return;
  laeuft = true;
  try {
    sperre = await navigator.wakeLock.request("screen");
    sperre.addEventListener("release", () => {
      sperre = null;
    });
  } catch (e) {}
  laeuft = false;
}
export function bleibWach() {
  if (!navigator.wakeLock) return;
  haltWach();
  document.addEventListener("visibilitychange", haltWach);
  document.addEventListener("pointerdown", haltWach);
}

// Knopf nur zeigen, wenn der Browser Vollbild kann und es noch nicht an ist (iPhones können es nicht)
export function vollbildKnopf(knopf) {
  const wurzel = document.documentElement;
  const an = wurzel.requestFullscreen || wurzel.webkitRequestFullscreen;
  const ist = () => document.fullscreenElement || document.webkitFullscreenElement;
  const zeige = () => knopf.classList.toggle("hidden", !an || Boolean(ist()) || window !== top);
  knopf.onclick = () => Promise.resolve(an.call(wurzel)).catch(() => {});
  for (const e of ["fullscreenchange", "webkitfullscreenchange"]) document.addEventListener(e, zeige);
  zeige();
}

// Auf dem Fernseher stört der Mauszeiger, wenn ihn drei Sekunden niemand bewegt
export function zeigerAusblenden() {
  let uhr;
  const wach = () => {
    document.body.classList.remove("ohne-zeiger");
    clearTimeout(uhr);
    uhr = setTimeout(() => document.body.classList.add("ohne-zeiger"), 3000);
  };
  addEventListener("mousemove", wach);
  wach();
}
