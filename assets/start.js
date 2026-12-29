// Läuft vor allem anderen und ohne moderne Syntax: erkennt Browser, in denen das Quiz nicht gehen kann,
// und Seiten, die nicht fertig laden. Die Seite meldet sich mit window.quizBereit(), sobald sie steht.
(function () {
  var alt = /tv\.html/.test(location.pathname),
    tv = alt || /host\.html/.test(location.pathname),
    box = null;
  function melde(titel, text, knopf) {
    if (!document.body)
      return document.addEventListener("DOMContentLoaded", function () {
        melde(titel, text, knopf);
      });
    if (box) return;
    box = document.createElement("div");
    box.id = "startHinweis";
    box.setAttribute("role", "alert");
    box.style.cssText =
      "position:fixed;left:0;right:0;top:0;z-index:99;padding:18px 20px;background:#fcebd3;color:#0d0a08;border-bottom:4px solid #0d0a08;font:600 18px/1.35 system-ui,sans-serif;text-align:center";
    var b = document.createElement("b"),
      p = document.createElement("div");
    b.textContent = titel;
    b.style.fontSize = "22px";
    p.textContent = text;
    box.appendChild(b);
    box.appendChild(p);
    if (tv) {
      // Fernseher legen Adressleiste und Tastatur über die Seite, oben und unten wäre der Hinweis verdeckt
      box.style.bottom = "0";
      box.style.paddingTop = "22vh";
      box.style.fontSize = "28px";
      b.style.fontSize = "38px";
      var v = document.createElement("div"),
        n = /(?:Chrome|Version|Firefox)\/(\d+)/.exec(navigator.userAgent),
        w = /Web0S|webOS|Tizen[^;)]*/i.exec(navigator.userAgent);
      v.textContent =
        "Browser: " + (w ? w[0] + ", " : "") + (n ? n[0].replace("/", " ") : navigator.userAgent.slice(-60));
      v.style.cssText = "margin-top:24px;font-weight:400";
      box.appendChild(v);
    }
    if (knopf) {
      var k = document.createElement("button");
      k.textContent = knopf;
      k.style.cssText = "margin-top:12px;width:auto";
      k.onclick = function () {
        location.reload();
      };
      box.appendChild(k);
    }
    document.body.appendChild(box);
  }
  var speicher = true;
  try {
    localStorage.setItem("quiz_test", "1");
    localStorage.removeItem("quiz_test");
  } catch (e) {
    speicher = false;
  }
  function istModern() {
    var grundlagen =
      "noModule" in document.createElement("script") &&
      window.CSS &&
      CSS.supports &&
      window.Promise &&
      window.AbortController;
    if (!grundlagen) return false;
    return tv ? Promise.prototype.finally && CSS.supports("display", "grid") : Promise.allSettled;
  }
  // Die normale Bühne braucht Container-Abfragen und :has (Chrome 106, Safari 16, Firefox 121)
  function kannBuehne() {
    return Promise.allSettled && CSS.supports("container-type:inline-size") && CSS.supports("selector(:has(a))");
  }
  var modern = istModern();
  // Ältere Fernseher (ab Chrome 68, LG ab 2020) bekommen tv.html, die Fassung für alte Browser
  if (modern && tv && !alt && !kannBuehne()) {
    location.replace("tv.html" + location.search);
    return;
  }
  if (!modern) {
    melde(
      "Dieser Browser ist zu alt fürs Quiz",
      tv
        ? "Nimm einen Laptop mit aktuellem Chrome, Safari oder Edge und verbinde ihn mit dem Fernseher."
        : "Öffne den Link in Chrome oder Safari, oder nimm ein anderes Handy."
    );
    window.quizBereit = function () {};
    return;
  }
  if (!speicher)
    melde(
      "Bitte im normalen Browser öffnen",
      "Hier darf sich das Quiz deinen Platz nicht merken. Öffne den Link in Safari oder Chrome."
    );
  var uhr = setTimeout(function () {
    melde(
      "Das Quiz lädt nicht fertig",
      "Prüfe die Verbindung. Klappt es im WLAN nicht, schalte es aus und nimm das Handynetz.",
      "Neu laden"
    );
  }, 15000);
  window.quizBereit = function () {
    clearTimeout(uhr);
    if (speicher && box) {
      box.parentNode.removeChild(box);
      box = null;
    }
  };
})();
