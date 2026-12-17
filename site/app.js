/* Small, dependency-free interactions for the stockcash site. */
(function () {
  "use strict";

  /* ---------- mobile nav ---------- */
  document.querySelectorAll("[data-menu-toggle]").forEach(function (button) {
    button.addEventListener("click", function () {
      var menu = document.querySelector("[data-menu]");
      if (menu) {
        menu.classList.toggle("open");
        button.setAttribute("aria-expanded", menu.classList.contains("open") ? "true" : "false");
      }
    });
  });

  /* ---------- monthly / annual pricing ---------- */
  var billingButtons = document.querySelectorAll("[data-billing]");
  billingButtons.forEach(function (button) {
    button.addEventListener("click", function () {
      var mode = button.getAttribute("data-billing") || "monthly";
      billingButtons.forEach(function (other) {
        other.classList.toggle("active", other === button);
      });

      document.querySelectorAll("[data-price]").forEach(function (node) {
        node.textContent = "$" + node.getAttribute("data-" + mode);
      });
      document.querySelectorAll("[data-period]").forEach(function (node) {
        node.textContent = node.getAttribute("data-" + mode);
      });
      document.querySelectorAll("[data-was]").forEach(function (node) {
        node.textContent = node.getAttribute("data-" + mode);
      });
      document.querySelectorAll("[data-plan-note]").forEach(function (node) {
        node.textContent =
          mode === "annual"
            ? "Two months free. Billed once a year."
            : "One price. No seat fees, no usage meters.";
      });
    });
  });

  /* ---------- copy buttons ---------- */
  function copyText(text, button) {
    function done(ok) {
      var original = button.textContent;
      button.textContent = ok ? "Copied" : "Press ⌘C";
      setTimeout(function () {
        button.textContent = original;
      }, 1600);
    }
    if (navigator.clipboard && window.isSecureContext) {
      navigator.clipboard.writeText(text).then(function () { done(true); }).catch(function () { done(false); });
    } else {
      done(false);
    }
  }

  document.querySelectorAll("[data-copy]").forEach(function (button) {
    button.addEventListener("click", function () {
      var row = button.closest(".copy-row");
      var input = row && row.querySelector("input");
      copyText(input ? input.value : "", button);
    });
  });

  /* ---------- account preview ---------- */
  var PLANS = {
    free: {
      name: "Free — $0",
      badge: "FREE",
      badgeClass: "badge free",
      analysesTotal: 5,
      analysesLeft: 5,
      skus: "50",
      stores: "1",
      features: "3",
      nextCharge: "—",
      usage: { analyze: "0 calls", digest: "—", snapshot: "—", other: "0 calls", analyses: "0" }
    },
    pro: {
      name: "Pro — $19 / month",
      badge: "ACTIVE",
      badgeClass: "badge ok",
      analysesTotal: null,
      analysesLeft: null,
      skus: "∞",
      stores: "∞",
      features: "6",
      nextCharge: "Dec 9, 2026 · $19",
      usage: { analyze: "18 calls", digest: "4 calls", snapshot: "4 calls", other: "22 calls", analyses: "18" }
    }
  };

  var planButtons = document.querySelectorAll("[data-plan]");
  planButtons.forEach(function (button) {
    button.addEventListener("click", function () {
      var id = button.getAttribute("data-plan") || "pro";
      var plan = PLANS[id];
      if (!plan) return;
      planButtons.forEach(function (other) { other.classList.toggle("active", other === button); });

      var set = function (selector, value) {
        document.querySelectorAll(selector).forEach(function (node) { node.textContent = value; });
      };

      set("[data-plan-name]", plan.name);
      document.querySelectorAll("[data-plan-badge]").forEach(function (node) {
        node.textContent = plan.badge;
        node.className = plan.badgeClass;
      });
      document.querySelectorAll("[data-credit-bar]").forEach(function (node) {
        node.style.width = plan.analysesLeft === null ? "100%" : Math.max(4, Math.round((plan.analysesLeft / plan.analysesTotal) * 100)) + "%";
      });
      document.querySelectorAll("[data-credit-text]").forEach(function (node) {
        node.innerHTML = plan.analysesLeft === null ? "Unlimited analyses" : "<strong>" + plan.analysesLeft + "</strong> of " + plan.analysesTotal + " analyses left this month";
      });
      set("[data-kpi-skus]", plan.skus);
      set("[data-kpi-stores]", plan.stores);
      set("[data-kpi-features]", plan.features);
      set("[data-usage-analyze]", plan.usage.analyze);
      set("[data-usage-digest]", plan.usage.digest);
      set("[data-usage-snapshot]", plan.usage.snapshot);
      set("[data-usage-other]", plan.usage.other);
      set("[data-usage-credits]", plan.usage.analyses);
      set("[data-next-charge]", plan.nextCharge);
      document.querySelectorAll("[data-topup]").forEach(function (button) {
        button.hidden = id === "free";
      });

      var licenseNote = document.querySelector("[data-license-note]");
      var freeNote = document.querySelector("[data-free-note]");
      var licenseInput = document.querySelector("[data-license-value]");
      if (id === "free") {
        if (licenseNote) licenseNote.style.display = "none";
        if (freeNote) freeNote.style.display = "block";
        if (licenseInput) licenseInput.value = "—";
      } else {
        if (licenseNote) licenseNote.style.display = "block";
        if (freeNote) freeNote.style.display = "none";
        if (licenseInput) {
          var body = btoa(JSON.stringify({ v: 1, sub: "sub_demo", plan: id }));
          licenseInput.value = "sc_" + body.replace(/=+$/, "") + ".demo-signature-not-valid";
        }
      }
    });
  });

  /* ---------- harmless preview actions ---------- */
  function toast(message) {
    var node = document.createElement("div");
    node.textContent = message;
    node.style.cssText =
      "position:fixed;left:50%;bottom:24px;transform:translateX(-50%);z-index:200;" +
      "background:#18181b;border:1px solid rgba(255,255,255,.16);color:#f4f4f5;" +
      "padding:.65rem 1rem;border-radius:10px;font-size:.82rem;box-shadow:0 12px 40px rgba(0,0,0,.5)";
    document.body.appendChild(node);
    setTimeout(function () { node.remove(); }, 2600);
  }

  document.querySelectorAll("[data-topup]").forEach(function (button) {
    button.addEventListener("click", function () { toast("Billing is managed through Stripe in your dashboard."); });
  });
  document.querySelectorAll("[data-portal]").forEach(function (button) {
    button.addEventListener("click", function () { toast("Billing portal is provided by the merchant of record."); });
  });
  document.querySelectorAll("[data-cancel]").forEach(function (button) {
    button.addEventListener("click", function () {
      toast("Preview: plan would fall back to Free when the period ends.");
    });
  });

  /* ---------- scroll reveal animations ---------- */
  var revealObserver = new IntersectionObserver(function (entries) {
    entries.forEach(function (entry) {
      if (entry.isIntersecting) {
        entry.target.classList.add("in");
        revealObserver.unobserve(entry.target);
      }
    });
  }, { threshold: 0.1, rootMargin: "0px 0px -50px 0px" });

  document.querySelectorAll(".reveal").forEach(function (el) {
    revealObserver.observe(el);
  });
  document.querySelectorAll(".reveal-stagger").forEach(function (el) {
    revealObserver.observe(el);
  });

  /* ---------- calculator KPI cards stagger ---------- */
  var calcObserver = new IntersectionObserver(function (entries) {
    entries.forEach(function (entry) {
      if (entry.isIntersecting) {
        var cards = entry.target.querySelectorAll(".kpi-card");
        cards.forEach(function (card, i) {
          setTimeout(function () { card.classList.add("animate-in"); }, i * 80);
        });
        var rows = entry.target.querySelectorAll("#ladder-rows tr");
        rows.forEach(function (row, i) {
          setTimeout(function () { row.classList.add("animate-in"); }, 200 + i * 60);
        });
        calcObserver.unobserve(entry.target);
      }
    });
  }, { threshold: 0.2 });
  document.querySelectorAll("#results").forEach(function (el) {
    calcObserver.observe(el);
  });

  /* ---------- feature list stagger ---------- */
  var featureObserver = new IntersectionObserver(function (entries) {
    entries.forEach(function (entry) {
      if (entry.isIntersecting) {
        var items = entry.target.querySelectorAll(".feature-list li");
        items.forEach(function (item, i) {
          setTimeout(function () {
            item.style.opacity = "1";
            item.style.transform = "translateX(0)";
          }, i * 60);
        });
        featureObserver.unobserve(entry.target);
      }
    });
  }, { threshold: 0.2 });
  document.querySelectorAll(".plan-side").forEach(function (el) {
    featureObserver.observe(el);
  });

  /* ---------- Deliberate motion: magnetic CTA, ripple, hero glow ---------- */
  var reduce = window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  if (!reduce) {
    document.querySelectorAll(".btn-magnetic").forEach(function (btn) {
      var raf = 0;
      btn.addEventListener("pointermove", function (e) {
        if (e.pointerType === "touch") return;
        var r = btn.getBoundingClientRect();
        var x = (e.clientX - r.left - r.width / 2) / (r.width / 2);
        var y = (e.clientY - r.top - r.height / 2) / (r.height / 2);
        cancelAnimationFrame(raf);
        raf = requestAnimationFrame(function () {
          btn.style.setProperty("--mx", (x * 4).toFixed(2) + "px");
          btn.style.setProperty("--my", (y * 3).toFixed(2) + "px");
        });
      });
      btn.addEventListener("pointerleave", function () {
        cancelAnimationFrame(raf);
        btn.style.removeProperty("--mx");
        btn.style.removeProperty("--my");
      });
    });
    document.querySelectorAll(".btn-cta").forEach(function (btn) {
      btn.addEventListener("pointerdown", function (e) {
        var r = btn.getBoundingClientRect();
        btn.style.setProperty("--rx", (e.clientX - r.left) + "px");
        btn.style.setProperty("--ry", (e.clientY - r.top) + "px");
        btn.classList.remove("rippling");
        void btn.offsetWidth;
        btn.classList.add("rippling");
      });
      btn.addEventListener("animationend", function () { btn.classList.remove("rippling"); });
    });
    var hero = document.querySelector(".hero");
    if (hero) {
      var hr = 0;
      hero.addEventListener("pointermove", function (e) {
        if (e.pointerType === "touch") return;
        var r = hero.getBoundingClientRect();
        var x = e.clientX - r.left, y = e.clientY - r.top;
        cancelAnimationFrame(hr);
        hr = requestAnimationFrame(function () {
          hero.style.setProperty("--gx", x + "px");
          hero.style.setProperty("--gy", y + "px");
        });
      }, { passive: true });
    }
  }
  document.querySelectorAll("[data-cta-loader]").forEach(function (btn) {
    btn.addEventListener("click", function (e) {
      if (btn.dataset.busy) return;
      var label = btn.querySelector("span");
      if (!label) return;
      e.preventDefault();
      btn.dataset.busy = "1";
      btn.setAttribute("aria-busy", "true");
      label.textContent = "One moment…";
      setTimeout(function () { location.assign(btn.href); }, reduce ? 0 : 380);
    });
  });

  /* ---------- polish: scroll progress, sticky CTA, back-to-top, nav shadow ---------- */
  var spBar = document.querySelector(".scroll-progress");
  var spNav = document.querySelector(".nav");
  var spSticky = document.querySelector(".sticky-cta");
  var spTop = document.querySelector(".back-top");
  var spFooter = document.querySelector(".footer");
  var spTicking = false;
  var spDismissed = false;
  try { spDismissed = sessionStorage.getItem("sc_sticky_dismissed") === "1"; } catch (e) {}

  function spUpdate() {
    var y = window.scrollY || document.documentElement.scrollTop || 0;
    var docH = document.documentElement.scrollHeight - window.innerHeight;
    if (spBar) spBar.style.transform = "scaleX(" + (docH > 0 ? Math.min(1, y / docH) : 0) + ")";
    if (spNav) spNav.classList.toggle("scrolled", y > 8);
    if (spSticky) {
      var showSticky = y > 620 && !spDismissed;
      if (spFooter) {
        var fr = spFooter.getBoundingClientRect();
        if (fr.top < window.innerHeight - 40) showSticky = false;
      }
      spSticky.classList.toggle("show", showSticky);
    }
    if (spTop) spTop.classList.toggle("show", y > 900);
    spTicking = false;
  }

  function spRequest() {
    if (!spTicking) { spTicking = true; requestAnimationFrame(spUpdate); }
  }

  window.addEventListener("scroll", spRequest, { passive: true });
  window.addEventListener("resize", spRequest, { passive: true });
  spUpdate();

  if (spTop) {
    spTop.addEventListener("click", function () {
      window.scrollTo({ top: 0, behavior: reduce ? "auto" : "smooth" });
    });
  }

  if (spSticky) {
    var spClose = spSticky.querySelector(".sticky-close");
    if (spClose) {
      spClose.addEventListener("click", function () {
        spDismissed = true;
        spSticky.classList.remove("show");
        try { sessionStorage.setItem("sc_sticky_dismissed", "1"); } catch (e) {}
      });
    }
  }
})();
