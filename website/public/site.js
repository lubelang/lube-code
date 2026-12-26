(function () {
  function wireCopyButtons() {
    var btns = document.querySelectorAll("[data-copy]");
    for (var i = 0; i < btns.length; i++) {
      (function (btn) {
        if (btn.dataset.wired) return;
        btn.dataset.wired = "1";
        btn.addEventListener("click", function () {
          var targetId = btn.getAttribute("data-copy");
          var text = "";
          if (targetId && targetId.charAt(0) === "#") {
            var el = document.querySelector(targetId);
            if (el) text = el.textContent || "";
          } else {
            var pre = btn.parentElement && btn.parentElement.querySelector("pre");
            text = pre ? (pre.textContent || "") : targetId;
          }
          if (!text || !navigator.clipboard) return;
          navigator.clipboard.writeText(text.trim()).then(function () {
            var orig = btn.textContent;
            btn.textContent = "Copied!";
            btn.classList.add("copied");
            setTimeout(function () {
              btn.textContent = orig;
              btn.classList.remove("copied");
            }, 1400);
          });
        });
      })(btns[i]);
    }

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
    if (document.querySelectorAll("[data-copy]:not([data-wired])").length > 0) {
      wireCopyButtons();
    }
  }

  function wireNav() {
    var toggle = document.getElementById("nav-toggle");
    var links = document.getElementById("nav-links");
    if (toggle && links && !toggle.dataset.wired) {
      toggle.dataset.wired = "1";
      toggle.addEventListener("click", function () {
        links.classList.toggle("open");
      });
    }
  }

  function wireVideoSpeed() {
    var btns = document.querySelectorAll("[data-vid-rate]");
    for (var i = 0; i < btns.length; i++) {
      (function (btn) {
        if (btn.dataset.wired) return;
        btn.dataset.wired = "1";
        btn.addEventListener("click", function () {
          var rate = parseFloat(btn.getAttribute("data-vid-rate") || "1");
          var vids = document.querySelectorAll("video.timelapse-video");
          for (var k = 0; k < vids.length; k++) {
            vids[k].playbackRate = rate;
            if (vids[k].paused) vids[k].play();
          }
          var all = document.querySelectorAll("[data-vid-rate]");
          for (var m = 0; m < all.length; m++) all[m].classList.remove("active");
          btn.classList.add("active");
        });
      })(btns[i]);
    }
  }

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

  function init() {
    ensureFavicon();
    wireCopyButtons();
    wireNav();
    wireVideoSpeed();
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", init);
  } else {
    init();
  }
})();
