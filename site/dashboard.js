/* Dashboard: Supabase session, plan, analyses, API key and install snippets. */
(function () {
  "use strict";

  const A = window.StockcashAuth;
  const config = A.config;

  const setText = (selector, value) => {
    document.querySelectorAll(selector).forEach((node) => { node.textContent = value; });
  };
  const setValue = (selector, value) => {
    document.querySelectorAll(selector).forEach((node) => { node.value = value; });
  };

  const toast = (text, isError) => {
    const node = document.querySelector("[data-message]");
    if (!node) return;
    node.textContent = text;
    node.style.color = isError ? "#f87171" : "var(--accent)";
    node.hidden = false;
  };

  document.querySelectorAll("[data-copy]").forEach((button) => {
    button.addEventListener("click", () => {
      const input = button.closest(".copy-row")?.querySelector("input");
      const text = input ? input.value : "";
      if (navigator.clipboard) navigator.clipboard.writeText(text);
      const original = button.textContent;
      button.textContent = "Copied";
      setTimeout(() => { button.textContent = original; }, 1400);
    });
  });

  if (!A.ready) {
    A.showSetup();
    setText("[data-email]", "Not configured");
    return;
  }

  let supabase;
  let session;
  let profile;
  let apiKey = "";

  async function callWorker(path, body) {
    if (!config.WORKER_URL) throw new Error("WORKER_URL is not set in site/config.js");
    const response = await fetch(config.WORKER_URL.replace(/\/$/, "") + path, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok || !data.url) throw new Error(data.error || "Request failed");
    return data.url;
  }

  function installSnippets(key, url) {
    const cli = `claude mcp add --transport http stockcash ${url} --header "Authorization: Bearer ${key}"`;
    const json = JSON.stringify(
      {
        mcpServers: {
          stockcash: {
            type: "http",
            url,
            headers: { Authorization: `Bearer ${key}` },
          },
        },
      },
      null,
      2,
    );
    setValue("[data-snippet-cli]", cli);
    setValue("[data-snippet-json]", json);
  }

  const upgrade = document.querySelector('[data-upgrade]');
  const interval = document.querySelector('[data-interval]');
  let pending = new URLSearchParams(location.search).get('paid') === '1';
  async function load() {
    supabase = await A.client();
    const { data } = await supabase.auth.getSession();
    session = data.session;
    if (!session) {
      window.location.href = "login.html";
      return;
    }

    setText("[data-email]", session.user.email || "Account");

    if (pending) toast('Checking your plan with Stockcash…');
    const getProfile = () => supabase
      .from("profiles")
      .select("plan, period_end, stripe_customer_id")
      .eq("id", session.user.id)
      .maybeSingle();
    for (let attempt = 0; ; attempt++) {
      const result = await getProfile();
      if (result.error || !result.data) throw new Error('Could not verify your plan. Reload before attempting checkout.');
      profile = result.data;
      if (!pending || profile.plan === 'pro' || attempt === 5) break;
      await new Promise(resolve => setTimeout(resolve, 2000));
    }
    const isPro = profile.plan === 'pro';
    if (pending && isPro) {
      pending = false;
      window.history.replaceState({}, '', window.location.pathname);
      toast('Pro is active. You can now run your reorder plan.');
      window.plausible?.('pro_activated');
    } else if (pending) {
      toast('Pro is not confirmed yet. Refresh in a minute. If charged, do not pay again; contact hello@stockcash.bond.', true);
    }
    upgrade.disabled = interval.disabled = isPro || pending;
    if (isPro) { upgrade.style.display = 'none'; interval.style.display = 'none'; }
    setText('[data-plan-name]', isPro ? 'Pro' : 'Free');
    setText('[data-credit-text]', isPro ? '500 hosted reports per day' : '5 reports per day · resets at midnight Bangkok time');

    const keyResult = await supabase.rpc("ensure_api_key");
    apiKey = keyResult.data || "";
    setValue("[data-api-key]", apiKey || "—");
    setValue("[data-mcp-url]", config.MCP_URL || "https://mcp.stockcash.bond/mcp");
    if (apiKey) installSnippets(apiKey, config.MCP_URL || "https://mcp.stockcash.bond/mcp");

    // Local (stdio) license mirrors the Pro purchase. RLS limits this to the
    // signed-in email, so one customer can never read another key.
    const email = session.user.email || "";
    let localKey = "";
    if (email) {
      const license = await supabase
        .from("licenses")
        .select("key, period_end")
        .ilike("email", email)
        .order("updated_at", { ascending: false })
        .limit(1)
        .maybeSingle();
      localKey = license.data?.key || "";
    }
    setValue("[data-local-key]", localKey || "—");
    const localNote = document.querySelector("[data-local-note]");
    if (localNote) {
      localNote.textContent = localKey
        ? "Paste into STOCKCASH_LICENSE or run license {action:'activate'}. Works offline."
        : "Pro purchases include a local key, emailed and mirrored here.";
    }

    const badge = document.querySelector("[data-plan-badge]");
    if (badge) {
      badge.textContent = profile.plan === "pro" ? "PRO" : "FREE";
      badge.className = profile.plan === "pro" ? "badge ok" : "badge free";
    }
    setText(
      "[data-period]",
      profile.period_end ? `Period ends ${new Date(profile.period_end).toISOString().slice(0, 10)}` : "—",
    );
    setText("[data-api-state]", apiKey ? "ready" : "—");
    setText("[data-billing-state]", profile.stripe_customer_id ? "Stripe" : "Free plan");

    const usage = await supabase
      .from("usage_events")
      .select("tool, credits, created_at")
      .order("created_at", { ascending: false })
      .limit(8);
    const tbody = document.querySelector("[data-usage]");
    if (tbody && usage.data && usage.data.length > 0) {
      tbody.innerHTML = usage.data
        .map((row) => {
          const when = new Date(row.created_at).toISOString().slice(0, 16).replace("T", " ");
          return `<tr><td>${when}</td><td><code>${row.tool}</code></td><td>${row.credits > 0 ? "1 analysis" : "free"}</td></tr>`;
        })
        .join("");
    }

    // Show onboarding CTA for first-time users (no usage yet)
    const onboardingCta = document.getElementById("onboarding-cta");
    if (onboardingCta && (!usage.data || usage.data.length === 0)) {
      onboardingCta.style.display = "block";
    }
  }

  document.querySelector("[data-rotate]")?.addEventListener("click", async () => {
    if (!supabase || !session) return;
    if (!window.confirm("Rotate the API key? The old key stops working immediately.")) return;
    const result = await supabase.rpc("rotate_api_key");
    if (result.error) return toast(result.error.message, true);
    apiKey = result.data || "";
    setValue("[data-api-key]", apiKey);
    installSnippets(apiKey, config.MCP_URL || "https://mcp.stockcash.bond/mcp");
    toast("New key generated.");
  });

  document.querySelector("[data-upgrade]")?.addEventListener("click", async () => {
    if (!session || !profile || profile.plan !== 'free' || pending || upgrade.disabled) return;
    upgrade.disabled = interval.disabled = true;
    try {
      const url = await callWorker("/checkout", {
        interval: interval.value,
        user_id: session?.user?.id,
        email: session?.user?.email,
      });
      window.location.href = url;
    } catch (error) {
      upgrade.disabled = interval.disabled = false;
      toast(error.message, true);
    }
  });

  document.querySelector("[data-portal]")?.addEventListener("click", async () => {
    if (!profile?.stripe_customer_id) return toast("No Stripe customer yet. Upgrade first.", true);
    try {
      const url = await callWorker("/portal", { customer: profile.stripe_customer_id });
      window.location.href = url;
    } catch (error) {
      toast(error.message, true);
    }
  });

  document.querySelector("[data-signout]")?.addEventListener("click", async () => {
    if (supabase) await supabase.auth.signOut();
    window.location.href = "login.html";
  });

  load().catch((error) => toast(error.message, true));
})();
