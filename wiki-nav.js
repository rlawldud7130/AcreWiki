(function () {
  var NAV_ID = "wikiQuickNav";
  if (document.getElementById(NAV_ID)) return;

  var items = [
    { key: "troops", label: "\uBCD1\uC885", href: "/pages/troops/troops.html", match: /\/pages\/troops\// },
    { key: "heroes", label: "\uC601\uC6C5", href: "/pages/heroes/heroes.html", match: /\/pages\/heroes\// },
    { key: "weapons", label: "\uBB34\uAE30", href: "/pages/weapons/weapons.html", match: /\/pages\/weapons\// },
    { key: "combos", label: "\uCD94\uCC9C\uC870\uD569", href: "/pages/combos/combos.html", match: /\/pages\/combos\// },
    { key: "policy", label: "\uC815\uCC45", href: "/pages/policy/policy.html", match: /\/pages\/policy\// },
    { key: "guides", label: "\uACF5\uB7B5\uBAA8\uC74C", href: "/pages/guides/guides.html", match: /\/pages\/guides\// },
    { key: "qna", label: "QnA", href: "/pages/qna/qna.html", match: /\/pages\/qna\// },
    { key: "rankdate", label: "\uC2A4\uCF00\uC904", href: "/pages/rankdate/rankdate.html", match: /\/pages\/rankdate\// },
    { key: "alliance", label: "\uC5F0\uB9F9\uD64D\uBCF4", href: "/pages/alliance/alliance.html", match: /\/pages\/alliance\// },
  ];

  function activeKey() {
    var path = location.pathname || "/";
    var active = items.find(function (item) {
      return item.match.test(path);
    });
    return active ? active.key : "";
  }

  function injectStyle() {
    if (document.getElementById("wikiQuickNavStyle")) return;
    var style = document.createElement("style");
    style.id = "wikiQuickNavStyle";
    style.textContent = [
      "body.wiki-nav-mounted{--wiki-header-h:72px;--wiki-nav-h:39px;padding-top:calc(var(--wiki-header-h) + var(--wiki-nav-h))!important}",
      "body.wiki-nav-mounted>header,body.wiki-nav-mounted>.site-header,body.wiki-nav-mounted>.page-header{position:fixed!important;top:0;left:0;right:0;z-index:9100;max-width:none;width:100%;min-height:72px!important;margin:0;padding:8px 24px!important;box-sizing:border-box;background:#423123;box-shadow:none;border-bottom:0}",
      "html,body{max-width:100%;overflow-x:hidden!important}",
      "body.wiki-nav-mounted .logo{display:none!important}",
      "body.wiki-nav-mounted>header .page-title,body.wiki-nav-mounted>.page-header .page-title{color:#FFF8EA;text-shadow:0 2px 10px rgba(0,0,0,.28)}",
      "body.wiki-nav-mounted>header .back,body.wiki-nav-mounted>.page-header .back{border-color:rgba(255,248,234,.28)!important;background:rgba(255,248,234,.12)!important;color:#FFF8EA!important}",
      "body.wiki-nav-mounted .top-right,body.wiki-nav-mounted .site-profile-card{top:9px!important}",
      "body.wiki-nav-mounted .top-right,body.wiki-nav-mounted .site-profile-card{border-color:transparent!important;background:transparent!important;box-shadow:none!important;backdrop-filter:none!important;color:#FFF8EA!important}",
      "body.wiki-nav-mounted .user-label,body.wiki-nav-mounted .home-profile-text span,body.wiki-nav-mounted .home-profile-text small{color:#FFF8EA!important;text-shadow:0 1px 5px rgba(0,0,0,.35)}",
      "body.wiki-nav-mounted .top-right button{border-color:rgba(255,248,234,.38)!important;background:rgba(255,248,234,.08)!important;color:#FFF8EA!important;box-shadow:none!important}",
      "body.wiki-nav-mounted .top-right button:hover{background:rgba(255,248,234,.16)!important;color:#FFF8EA!important}",
      ".wiki-quick-nav{position:fixed;top:var(--wiki-header-h);left:0;right:0;z-index:9200;box-sizing:border-box;width:100%;padding:7px 12px 8px;border-top:1px solid rgba(255,248,234,.46);border-bottom:1px solid rgba(255,248,234,.4);background:#342A22;box-shadow:none}",
      ".wiki-quick-nav.has-recruiting .wiki-quick-nav__inner{overflow:visible}",
      ".wiki-quick-nav__inner{width:min(1180px,100%);margin:0 auto;display:flex;align-items:center;justify-content:center;gap:18px;overflow-x:auto;scrollbar-width:none}",
      ".wiki-quick-nav__inner::-webkit-scrollbar{display:none}",
      ".wiki-quick-nav a{position:relative;z-index:0;flex:0 0 auto;min-height:28px;display:inline-flex;align-items:center;justify-content:center;padding:0 4px;border:0;border-radius:0;background:transparent;color:#FFF8EA;text-decoration:none;font-size:14px;font-weight:900;letter-spacing:0;white-space:nowrap}",
      ".wiki-quick-nav a::after{content:\"\";position:absolute;left:0;right:0;bottom:-5px;height:2px;border-radius:999px;background:transparent}",
      ".wiki-quick-nav a:hover{color:#FFF8EA;background:rgba(255,248,234,.08)}",
      ".wiki-quick-nav a:hover::after{background:rgba(255,248,234,.34)}",
      ".wiki-quick-nav a.is-active{border-radius:999px;color:#FFF8EA}",
      ".wiki-quick-nav a.is-active::before{content:\"\";position:absolute;z-index:-1;left:-10px;right:-10px;top:0;bottom:0;border-radius:999px;background:rgba(255,248,234,.18);box-shadow:inset 0 0 0 1px rgba(255,248,234,.48),0 0 16px rgba(255,248,234,.1)}",
      ".wiki-quick-nav a.is-active::after{left:-10px;right:-10px;background:#FFF8EA;box-shadow:0 0 9px rgba(255,248,234,.55)}",
      ".wiki-quick-nav a[data-wiki-nav=\"rankdate\"].is-recruiting{color:#ff4b3f!important;text-shadow:0 0 8px rgba(255,75,63,.28)}",
      ".wiki-nav-alert-bubble{display:none;pointer-events:none}",
      ".wiki-quick-nav a.is-recruiting .wiki-nav-alert-bubble{position:absolute;left:50%;top:calc(100% + 7px);bottom:auto;display:block;min-width:max-content;padding:3px 7px;border:1px solid rgba(255,248,234,.84);border-radius:999px;background:#ff3b30;color:#fff8ea;font-size:11px;font-weight:1000;line-height:1.2;box-shadow:0 4px 12px rgba(55,23,18,.24);transform:translateX(-50%)}",
      ".wiki-quick-nav a.is-recruiting .wiki-nav-alert-bubble::after{content:\"\";position:absolute;left:50%;bottom:100%;width:0;height:0;border-left:6px solid transparent;border-right:6px solid transparent;border-bottom:7px solid #ff3b30;transform:translateX(-50%)}",
      "body.wiki-nav-mounted .wiki-brown-titlebar{width:100%!important;max-width:1120px!important;min-height:112px!important;box-sizing:border-box!important;margin:0 auto 22px!important;padding:22px clamp(20px,4vw,44px) 24px!important;border:0!important;border-radius:0!important;background:#423123!important;box-shadow:0 0 0 100vmax #423123!important;clip-path:inset(0 -100vmax)!important;color:#FFF8EA!important}",
      "body.wiki-nav-mounted .combos-main{margin-top:0!important;padding-top:0!important}",
      "body.wiki-nav-mounted .guides-main,body.wiki-nav-mounted .qna-main,body.wiki-nav-mounted .alliance-main,body.wiki-nav-mounted .rank-page{margin-top:0!important;padding-top:0!important}",
      "body.wiki-nav-mounted main.stack,body.wiki-nav-mounted .heroes-list-shell,body.wiki-nav-mounted .weapons-list-shell{margin-top:0!important;padding-top:0!important}",
      "body.wiki-nav-mounted.heroes-list-page .heroes-list-shell{width:min(1120px,calc(100% - 6px))!important;gap:0!important;row-gap:0!important;column-gap:0!important}",
      "body.wiki-nav-mounted.heroes-list-page .wiki-brown-titlebar{margin-bottom:24px!important}",
      "body.wiki-nav-mounted .combos-shell,body.wiki-nav-mounted .guides-shell,body.wiki-nav-mounted .qna-shell,body.wiki-nav-mounted .alliance-shell{padding-top:0!important}",
      "body.wiki-nav-mounted.combos-page .combos-shell{padding:0!important;border:0!important;border-radius:0!important;background:transparent!important;box-shadow:none!important}",
      "body.wiki-nav-mounted.combos-page .combos-title-row{margin-top:0!important}",
      "body.wiki-nav-mounted .combos-title-row,body.wiki-nav-mounted .guides-title-row{margin:0 0 22px!important}",
      "body.wiki-nav-mounted .wiki-brown-titlebar .wiki-brown-kicker{display:block!important;margin:0 0 9px!important;padding:0!important;color:rgba(255,248,234,.72)!important;font-family:system-ui,\"Noto Sans KR\",sans-serif!important;font-size:12px!important;font-weight:800!important;line-height:1.35!important;letter-spacing:.08em!important;text-transform:uppercase!important}",
      "body.wiki-nav-mounted .wiki-brown-titlebar .wiki-brown-title{display:block!important;margin:0!important;padding:0!important;color:#FFF8EA!important;font-family:Georgia,\"Times New Roman\",\"Noto Serif KR\",serif!important;font-size:34px!important;font-weight:800!important;line-height:1.2!important;text-shadow:none!important}",
      "body.wiki-nav-mounted .wiki-brown-titlebar .wiki-brown-title::after{display:none!important}",
      "body.wiki-nav-mounted.troop-list-page main.stack,body.wiki-nav-mounted.policy-list-page main.stack{padding-top:0!important}",
      ".wiki-quick-nav.is-wrapped .wiki-quick-nav__inner{justify-content:flex-start}",
      "@media (max-width:760px){.wiki-quick-nav__inner{justify-content:center;flex-wrap:wrap;overflow:visible;row-gap:5px;column-gap:14px}.wiki-quick-nav a::after{bottom:-3px}}",
      "@media (max-width:560px){body.wiki-nav-mounted{--wiki-header-h:56px}body.wiki-nav-mounted>header,body.wiki-nav-mounted>.site-header,body.wiki-nav-mounted>.page-header{min-height:56px!important;padding:6px 10px!important}body.wiki-nav-mounted .top-right,body.wiki-nav-mounted .site-profile-card{top:5px!important}body.wiki-nav-mounted .top-right{box-sizing:border-box!important;min-height:46px!important;height:46px!important;gap:4px!important;padding:4px!important}body.wiki-nav-mounted .top-right .user-label{max-width:46px!important;font-size:13px!important}body.wiki-nav-mounted .top-right button{min-height:36px!important;height:36px!important;padding:0 12px!important;font-size:13px!important}.wiki-quick-nav{padding:7px 8px 9px}.wiki-quick-nav__inner{gap:5px 12px}.wiki-quick-nav a{min-height:26px;padding:0 2px;font-size:13px}}",
    ].join("");
    document.head.appendChild(style);
  }

  function normalizeBrownTitlebars() {
    var titlebars = document.querySelectorAll(
      ".database-titlebar, .heroes-list-hero, .weapons-list-hero, .rank-titlebar"
    );

    titlebars.forEach(function (titlebar) {
      titlebar.classList.add("wiki-brown-titlebar");

      var kicker = titlebar.querySelector(
        ".database-kicker, .heroes-list-kicker, .weapons-list-kicker, .rank-kicker"
      );
      if (kicker) kicker.classList.add("wiki-brown-kicker");

      var title = titlebar.querySelector(".page-title, h1, h2");
      if (title) title.classList.add("wiki-brown-title");
    });
  }

  function updateNavWrapState(nav) {
    if (!nav) return;
    var links = Array.prototype.slice.call(nav.querySelectorAll("a"));
    var rows = links.reduce(function (tops, link) {
      var top = Math.round(link.getBoundingClientRect().top);
      if (tops.indexOf(top) === -1) tops.push(top);
      return tops;
    }, []);
    nav.classList.toggle("is-wrapped", rows.length > 1);
    var rankLink = nav.querySelector("a[data-wiki-nav='rankdate']");
    var firstRowTop = rows.length ? Math.min.apply(null, rows) : 0;
    var rankTop = rankLink ? Math.round(rankLink.getBoundingClientRect().top) : firstRowTop;
    nav.classList.toggle("rank-link-wrapped", rows.length > 1 && rankTop > firstRowTop);
    updateStickyOffsets(nav);
  }

  function updateStickyOffsets(nav) {
    if (!document.body) return;
    var header = document.querySelector("header, .site-header, .page-header");
    if (header) {
      document.body.style.setProperty("--wiki-header-h", Math.round(header.getBoundingClientRect().height) + "px");
    }
    if (nav) {
      document.body.style.setProperty("--wiki-nav-h", Math.round(nav.getBoundingClientRect().height) + "px");
    }
  }

  function setRecruitingState(isRecruiting) {
    var rankLink = document.querySelector(".wiki-quick-nav a[data-wiki-nav='rankdate']");
    var nav = document.querySelector(".wiki-quick-nav");
    if (!rankLink) return;
    rankLink.classList.toggle("is-recruiting", Boolean(isRecruiting));
    if (nav) nav.classList.toggle("has-recruiting", Boolean(isRecruiting));
    updateNavWrapState(nav);
    rankLink.setAttribute("aria-label", isRecruiting ? "\uC2A4\uCF00\uC904 \uBAA8\uC9D1\uC911" : "\uC2A4\uCF00\uC904");
  }

  function updateRecruitingState() {
    var cached = null;
    try {
      cached = JSON.parse(localStorage.getItem("rankRecruitingState") || "null");
    } catch (error) {
      cached = null;
    }
    if (cached && Date.now() - cached.checkedAt < 60000) {
      setRecruitingState(cached.isRecruiting);
    }

    if (!window.__wikiRankRecruitCheck) {
      window.__wikiRankRecruitCheck = Promise.all([
        import("/firebase.js"),
        import("https://www.gstatic.com/firebasejs/10.12.5/firebase-firestore.js"),
      ])
        .then(function (modules) {
          var db = modules[0].db;
          var firestore = modules[1];
          return Promise.all([
            firestore.getDocs(firestore.collection(db, "schedule_parties")),
            firestore.getDocs(firestore.collection(db, "active_ranks")),
          ]);
        })
        .then(function (snaps) {
          var isRecruiting = snaps.some(function (snap) {
            return !snap.empty;
          });
          try {
            localStorage.setItem(
              "rankRecruitingState",
              JSON.stringify({ isRecruiting: isRecruiting, checkedAt: Date.now() })
            );
          } catch (error) {}
          setRecruitingState(isRecruiting);
        })
        .catch(function () {
          setRecruitingState(cached && cached.isRecruiting);
        })
        .finally(function () {
          window.__wikiRankRecruitCheck = null;
        });
    }
  }

  function render() {
    if (!document.body || document.getElementById(NAV_ID)) return;

    injectStyle();

    var nav = document.createElement("nav");
    nav.id = NAV_ID;
    nav.className = "wiki-quick-nav";
    nav.setAttribute("aria-label", "\uC704\uD0A4 \uBE60\uB978 \uC774\uB3D9");

    var inner = document.createElement("div");
    inner.className = "wiki-quick-nav__inner";

    var current = activeKey();
    items.forEach(function (item) {
      var link = document.createElement("a");
      link.href = item.href;
      link.dataset.wikiNav = item.key;
      link.textContent = item.label;
      if (item.key === "rankdate") {
        var bubble = document.createElement("span");
        bubble.className = "wiki-nav-alert-bubble";
        bubble.setAttribute("aria-hidden", "true");
        bubble.textContent = "\uBAA8\uC9D1\uC911!";
        link.append(bubble);
      }
      if (item.key === current) link.className = "is-active";
      inner.appendChild(link);
    });

    nav.appendChild(inner);

    var header = document.querySelector("header, .site-header, .page-header");
    if (header && header.parentNode) {
      header.parentNode.insertBefore(nav, header.nextSibling);
    } else {
      document.body.prepend(nav);
    }
    document.body.classList.add("wiki-nav-mounted");
    normalizeBrownTitlebars();
    updateNavWrapState(nav);
    requestAnimationFrame(function () {
      updateNavWrapState(nav);
    });
    window.addEventListener("resize", function () {
      updateNavWrapState(nav);
    });
    window.addEventListener("load", function () {
      updateNavWrapState(nav);
    }, { once: true });
    updateRecruitingState();
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", render, { once: true });
  } else {
    render();
  }
})();
