(function () {
  var THEME_KEY = "lubecode-theme";

  function resolveInitialTheme() {
    try {
      var saved = localStorage.getItem(THEME_KEY);
      if (saved === "light" || saved === "dark") return saved;
    } catch (_) {}
    return "dark";
  }

  function applyTheme(theme, persist) {
    var next = theme === "light" ? "light" : "dark";
    document.documentElement.setAttribute("data-theme", next);
    if (persist) {
      try { localStorage.setItem(THEME_KEY, next); } catch (_) {}
    }
    var toggles = document.querySelectorAll("[data-theme-toggle]");
    var label = next === "light" ? "Switch to dark theme" : "Switch to light theme";
    for (var i = 0; i < toggles.length; i++) {
      toggles[i].setAttribute("title", label);
      toggles[i].setAttribute("aria-label", label);
    }
  }

  applyTheme(resolveInitialTheme(), false);

  function ensureFavicon() {
    if (!document.head) return;
    if (!document.querySelector('link[rel="icon"]')) {
      var ico = document.createElement("link");
      ico.rel = "icon";
      ico.type = "image/png";
      ico.href = "/assets/lubecode.png";
      document.head.appendChild(ico);
    }
    if (!document.querySelector('link[rel="apple-touch-icon"]')) {
      var touch = document.createElement("link");
      touch.rel = "apple-touch-icon";
      touch.href = "/assets/lubecode.png";
      document.head.appendChild(touch);
    }
  }

  function ensureCodeCopyButtons() {
    var pres = document.querySelectorAll(".doc-prose pre, .code-card pre");
    for (var j = 0; j < pres.length; j++) {
      var pre = pres[j];
      if (pre.parentElement && pre.parentElement.classList.contains("pre-wrap")) continue;
      if (pre.parentElement && pre.parentElement.querySelector("[data-copy]")) continue;
      var wrap = document.createElement("div");
      wrap.className = "pre-wrap";
      pre.parentNode.insertBefore(wrap, pre);
      wrap.appendChild(pre);
      var b = document.createElement("button");
      b.type = "button";
      b.className = "copy-btn";
      b.textContent = "Copy";
      b.setAttribute("data-copy", "");
      wrap.appendChild(b);
    }
  }

  document.addEventListener("click", function (e) {
    var themeBtn = e.target.closest("[data-theme-toggle]");
    if (themeBtn) {
      var cur = document.documentElement.getAttribute("data-theme") === "light" ? "light" : "dark";
      applyTheme(cur === "light" ? "dark" : "light", true);
      return;
    }

    var navToggle = e.target.closest("#nav-toggle");
    if (navToggle) {
      var links = document.getElementById("nav-links");
      if (links) links.classList.toggle("open");
      return;
    }

    var rateBtn = e.target.closest("[data-vid-rate]");
    if (rateBtn) {
      var rate = parseFloat(rateBtn.getAttribute("data-vid-rate") || "1");
      var frame = rateBtn.closest(".ide-frame") || document;
      var vids = frame.querySelectorAll("video.timelapse-video");
      for (var k = 0; k < vids.length; k++) {
        vids[k].playbackRate = rate;
        if (vids[k].paused) vids[k].play();
      }
      var all = frame.querySelectorAll("[data-vid-rate]");
      for (var m = 0; m < all.length; m++) all[m].classList.remove("active");
      rateBtn.classList.add("active");
      return;
    }

    var copyBtn = e.target.closest("[data-copy]");
    if (copyBtn) {
      var targetId = copyBtn.getAttribute("data-copy");
      var text = "";
      if (targetId && targetId.charAt(0) === "#") {
        var el = document.querySelector(targetId);
        if (el) text = el.textContent || "";
      } else if (targetId) {
        text = targetId;
      } else {
        var pre = copyBtn.parentElement && copyBtn.parentElement.querySelector("pre");
        text = pre ? (pre.textContent || "") : "";
      }
      if (!text || !navigator.clipboard) return;
      navigator.clipboard.writeText(text.trim()).then(function () {
        var orig = copyBtn.textContent;
        copyBtn.textContent = "Copied!";
        copyBtn.classList.add("copied");
        setTimeout(function () {
          copyBtn.textContent = orig === "Copied!" ? "Copy" : orig;
          copyBtn.classList.remove("copied");
        }, 1400);
      });
    }
  });

  function init() {
    ensureFavicon();
    applyTheme(resolveInitialTheme(), false);
    ensureCodeCopyButtons();
    var root = document.getElementById("lube");
    if (root && typeof MutationObserver !== "undefined") {
      var obs = new MutationObserver(function () { ensureCodeCopyButtons(); });
      obs.observe(root, { childList: true, subtree: true });
    }
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", init);
  } else {
    init();
  }
})();
