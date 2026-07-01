(function () {
  var ua = navigator.userAgent || "";
  if (!/KAKAOTALK/i.test(ua)) return;

  var currentUrl = location.href;
  var message = "\uce74\uce74\uc624\ud1a1\uc5d0\uc11c\ub294 Google \ub85c\uadf8\uc778\uc774 \uc81c\ud55c\ub429\ub2c8\ub2e4. \uc678\ubd80 \ube0c\ub77c\uc6b0\uc800\ub85c \uc5f4\uc5b4\uc8fc\uc138\uc694.";

  function showNotice() {
    if (!document.body || document.getElementById("kakaoExternalNotice")) return;
    var notice = document.createElement("div");
    notice.id = "kakaoExternalNotice";
    notice.setAttribute("role", "status");
    notice.style.cssText = [
      "position:fixed",
      "left:16px",
      "right:16px",
      "bottom:16px",
      "z-index:99999",
      "padding:12px 14px",
      "border-radius:10px",
      "background:#2f3134",
      "color:#fff",
      "font-size:14px",
      "font-weight:800",
      "line-height:1.45",
      "box-shadow:0 10px 24px rgba(0,0,0,.22)",
      "text-align:center",
    ].join(";");
    notice.textContent = message;
    document.body.appendChild(notice);
  }

  location.href = "kakaotalk://web/openExternal?url=" + encodeURIComponent(currentUrl);

  if (/Android/i.test(ua) && /^https?:\/\//i.test(currentUrl)) {
    window.setTimeout(function () {
      var scheme = location.protocol.replace(":", "");
      var withoutScheme = currentUrl.replace(/^https?:\/\//i, "");
      location.href = "intent://" + withoutScheme + "#Intent;scheme=" + scheme + ";package=com.android.chrome;end";
    }, 500);
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", showNotice, { once: true });
  } else {
    showNotice();
  }
})();
