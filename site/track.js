/* First-party funnel tracker for stockcash.bond.
 * Sends anonymous events to the leads worker. No PII, no cookies, no third party.
 * Never blocks navigation; all failures are swallowed.
 */
(function () {
  "use strict";
  var ENDPOINT =
    (window.StockcashConfig && window.StockcashConfig.LEADS_URL) ||
    "https://stockcash-leads.petchag7.workers.dev/event";

  function visitorId() {
    try {
      var id = localStorage.getItem("stockcash_vid");
      if (!id || !/^[\w-]{8,128}$/.test(id)) {
        id = (crypto.randomUUID ? crypto.randomUUID() : String(Date.now()) + "-" + Math.random().toString(36).slice(2))
          .replace(/[^a-zA-Z0-9-]/g, "")
          .slice(0, 64);
        localStorage.setItem("stockcash_vid", id);
      }
      return id;
    } catch (e) {
      return "anon-" + String(Date.now());
    }
  }

  function page() {
    try {
      return (location.pathname || "/").replace(/^\//, "").replace(/\.html$/, "") || "index";
    } catch (e) {
      return "unknown";
    }
  }

  function send(name, props) {
    try {
      var body = JSON.stringify({ name: name, v: visitorId(), p: Object.assign({ page: page() }, props || {}) });
      fetch(ENDPOINT, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: body,
        keepalive: true,
        mode: "cors",
      }).catch(function () {});
    } catch (e) {
      // analytics must never break the page
    }
  }

  window.stockcashTrack = send;

  function targetFor(href) {
    if (!href) return null;
    try {
      var u = new URL(href, location.href);
      if (u.origin !== location.origin) return null;
      var p = u.pathname.replace(/^\//, "");
      if (p === "upload.html" || p === "upload") return "upload";
      if (p === "signup.html" || p === "signup") return "signup";
      if (p === "pricing.html" || p === "pricing") return "pricing";
      if (p === "login.html" || p === "login") return "login";
      return null;
    } catch (e) {
      return null;
    }
  }

  document.addEventListener(
    "click",
    function (event) {
      try {
        var el = event.target && event.target.closest ? event.target.closest("a[href]") : null;
        if (!el) return;
        var target = targetFor(el.getAttribute("href"));
        if (!target) return;
        send("cta_click", { target: target, text: (el.textContent || "").trim().slice(0, 40) });
      } catch (e) {}
    },
    true
  );

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", function () {
      send("page_view");
    });
  } else {
    send("page_view");
  }
})();
