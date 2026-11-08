/* Shared helpers for the auth pages. */
(function () {
  "use strict";

  var config = window.STOCKCASH_CONFIG || {};
  var ready = Boolean(config.SUPABASE_URL && config.SUPABASE_ANON_KEY);

  function showSetup() {
    var node = document.querySelector("[data-setup]");
    if (node) node.hidden = false;
    var form = document.querySelector("[data-auth-form]");
    if (form) form.hidden = true;
  }

  async function client() {
    if (!ready) throw new Error("Supabase is not configured (site/config.js).");
    var module = await import("https://esm.sh/@supabase/supabase-js@2");
    return module.createClient(config.SUPABASE_URL, config.SUPABASE_ANON_KEY, {
      auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true },
    });
  }

  function message(text, kind) {
    var node = document.querySelector("[data-message]");
    if (!node) return;
    node.textContent = text;
    node.style.color = kind === "error" ? "#f87171" : "var(--accent)";
    node.hidden = false;
  }

  window.StockcashAuth = { config: config, ready: ready, showSetup: showSetup, client: client, message: message };
})();
