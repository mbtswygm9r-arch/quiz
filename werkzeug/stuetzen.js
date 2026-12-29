// Stützen für Fernseher-Browser ab Chrome 68 (LG ab 2020). Läuft nur auf tv.html, vor dem eigentlichen Programm.
// alte-fernseher.mjs setzt TABELLE ein: HAT = Ersatz für :has, MASSE = min/max/clamp, LUECKEN = Kästen mit gap.
(function () {
  "use strict";
  var H = TABELLE,
    wurzel = document.documentElement;
  function fehlt(o, n, f) {
    if (!o[n]) Object.defineProperty(o, n, { value: f, writable: true, configurable: true });
  }
  fehlt(window, "queueMicrotask", function (f) {
    Promise.resolve().then(f);
  });
  fehlt(Array.prototype, "flat", function () {
    return [].concat.apply([], this);
  });
  fehlt(Array.prototype, "flatMap", function (f, t) {
    return [].concat.apply([], this.map(f, t));
  });
  function an(i) {
    i = Math.trunc(i) || 0;
    return this[i < 0 ? this.length + i : i];
  }
  fehlt(Array.prototype, "at", an);
  fehlt(Object, "fromEntries", function (l) {
    var o = {};
    Array.from(l).forEach(function (p) {
      o[p[0]] = p[1];
    });
    return o;
  });
  fehlt(Object, "hasOwn", function (o, k) {
    return Object.prototype.hasOwnProperty.call(o, k);
  });
  fehlt(Promise, "allSettled", function (l) {
    return Promise.all(
      Array.from(l).map(function (p) {
        return Promise.resolve(p).then(
          function (v) {
            return { status: "fulfilled", value: v };
          },
          function (e) {
            return { status: "rejected", reason: e };
          }
        );
      })
    );
  });
  fehlt(Promise, "any", function (l) {
    return new Promise(function (ja, nein) {
      var a = Array.from(l),
        n = a.length,
        f = [];
      if (!n) nein(new Error("leer"));
      a.forEach(function (p, i) {
        Promise.resolve(p).then(ja, function (e) {
          f[i] = e;
          if (!--n) nein(Object.assign(new Error("Alle gescheitert"), { errors: f }));
        });
      });
    });
  });
  [Element.prototype, DocumentFragment.prototype].forEach(function (p) {
    fehlt(p, "replaceChildren", function () {
      while (this.lastChild) this.removeChild(this.lastChild);
      this.append.apply(this, arguments);
    });
  });
  if (!("inert" in HTMLElement.prototype))
    Object.defineProperty(HTMLElement.prototype, "inert", {
      configurable: true,
      get: function () {
        return this.style.visibility === "hidden";
      },
      set: function (v) {
        this.style.visibility = v ? "hidden" : "";
      }
    });

  // Maße, die alte Browser nicht selbst rechnen können
  function messe() {
    var vw = innerWidth / 100,
      vh = innerHeight / 100,
      hoch = innerWidth / innerHeight <= 0.9;
    var cqw = hoch ? 1.58 * vw : Math.min(1.7778 * vh, vw);
    wurzel.style.setProperty("--cqw", cqw + "px");
    H.MASSE.forEach(function (m) {
      wurzel.style.setProperty(m[0], m[1](vw, vh, cqw) + "px");
    });
  }
  messe();

  // Alte Browser kennen gap nur im Raster, nicht in Flex-Kästen
  var probe = document.createElement("div");
  probe.style.cssText = "display:flex;flex-direction:column;row-gap:1px;position:absolute";
  probe.appendChild(document.createElement("i"));
  probe.appendChild(document.createElement("i"));
  document.body.appendChild(probe);
  var ohneLuecken = probe.scrollHeight !== 1;
  document.body.removeChild(probe);
  var runde = 0,
    kaesten = H.LUECKEN.join(",");
  function luecken() {
    [].forEach.call(document.querySelectorAll(kaesten), function (k) {
      if (!k.getClientRects().length) return;
      var s = getComputedStyle(k);
      if (!/flex/.test(s.display)) return;
      var quer = parseFloat(s.columnGap) || 0,
        laengs = parseFloat(s.rowGap) || 0,
        mehrzeilig = s.flexWrap !== "nowrap";
      var seite = /column/.test(s.flexDirection)
          ? "marginTop"
          : s.flexDirection === "row-reverse"
            ? "marginRight"
            : "marginLeft",
        g = seite === "marginTop" ? laengs : quer,
        erst = true;
      [].forEach.call(k.children, function (c) {
        var cs = getComputedStyle(c);
        if (cs.display === "none" || /absolute|fixed/.test(cs.position)) return;
        var soll = erst && !mehrzeilig ? 0 : g,
          merk = runde + seite + soll + mehrzeilig;
        erst = false;
        if (c.lueckeStand === merk) return;
        c.lueckeStand = merk;
        if (mehrzeilig) {
          c.style.marginRight = c.style.marginBottom = "";
          c.style.marginRight = parseFloat(getComputedStyle(c).marginRight) + quer + "px";
          c.style.marginBottom = parseFloat(getComputedStyle(c).marginBottom) + laengs + "px";
          return;
        }
        c.style.marginTop = c.style.marginLeft = c.style.marginRight = "";
        if (!soll || (seite !== "marginTop" && c.matches(H.AUTO))) return;
        c.style[seite] = parseFloat(getComputedStyle(c)[seite]) + soll + "px";
      });
    });
  }
  // Klassen statt :has, dazu die Posenbilder, die nie über die Fernsehkante ragen dürfen
  function pruefe() {
    H.HAT.forEach(function (h) {
      [].forEach.call(document.querySelectorAll(h[1]), function (n) {
        var ja =
          h[2].charAt(0) === "+"
            ? Boolean(n.nextElementSibling && n.nextElementSibling.matches(h[2].slice(1)))
            : Boolean(n.querySelector(h[2]));
        if (n.classList.contains(h[0]) !== ja) n.classList.toggle(h[0], ja);
      });
    });
    [].forEach.call(document.querySelectorAll(".figur .vorn"), function (v) {
      var pose = v.parentNode.parentNode.classList.contains("posenbild"),
        stand = pose + v.parentNode.parentNode.style.getPropertyValue("--oben");
      if (v.poseStand === stand) return;
      v.poseStand = stand;
      v.style.top = "";
      if (pose && parseFloat(getComputedStyle(v).top) < 0) v.style.top = "0";
    });
    if (ohneLuecken) luecken();
  }
  new MutationObserver(pruefe).observe(document.body, {
    childList: true,
    subtree: true,
    attributes: true,
    attributeFilter: ["class", "disabled", "data-schritt"]
  });
  addEventListener("resize", function () {
    messe();
    runde++;
    pruefe();
  });
  pruefe();
})();
