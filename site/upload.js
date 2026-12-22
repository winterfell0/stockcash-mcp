/* upload.html client logic */
(function () {
  "use strict";

  const WORKER_URL =
    window.StockcashConfig?.GATEWAY_URL ||
    window.StockcashConfig?.WORKER_URL ||
    "https://mcp.stockcash.bond";
  const SUPABASE_URL = window.StockcashConfig?.SUPABASE_URL || "https://gxunyurokttfdfjubmni.supabase.co";
  const ANON_KEY = window.StockcashConfig?.SUPABASE_ANON_KEY || "sb_publishable_eDo0pEYlXQSRWOiOmrNEqg_a5VFnH5N";

  let supabaseClient = null;
  let session = null;
  let datasetId = null;

  // Stable per-browser id so the free allowance follows the person, not the file.
  function deviceId() {
    let id = localStorage.getItem("stockcash_device");
    if (!id) {
      id = (crypto.randomUUID ? crypto.randomUUID() : `${Date.now()}-${Math.random()}`).replace(/[^a-zA-Z0-9-]/g, "");
      localStorage.setItem("stockcash_device", id);
    }
    return id;
  }

  function track(event, props) {
    try {
      if (typeof window.plausible === "function") window.plausible(event, props ? { props } : undefined);
    } catch {
      // analytics must never break the upload flow
    }
    try {
      if (typeof window.stockcashTrack === "function") window.stockcashTrack(event, props || {});
    } catch {
      // analytics must never break the upload flow
    }
  }

  function noteResultShown() {
    if (sessionStorage.getItem("stockcash_result_shown")) return;
    sessionStorage.setItem("stockcash_result_shown", "1");
    track("first_result_view");
  }

  const form = document.getElementById("upload-form");
  const inventoryFile = document.getElementById("inventory-file");
  const ordersFile = document.getElementById("orders-file");
  const apiKeyInput = document.getElementById("api-key");
  const apiKeyRow = document.getElementById("api-key-row");
  const keyHint = document.getElementById("key-hint");
  const signinLink = document.getElementById("signin-link");
  const runBtn = document.getElementById("run-btn");
  const sampleBtn = document.getElementById("sample-btn");
  const errorMsg = document.getElementById("error-msg");
  const reportWrap = document.getElementById("report-wrap");
  const reportContent = document.getElementById("report-content");
  const rerunFull = document.getElementById("rerun-full");
  const rerunDead = document.getElementById("rerun-dead");
  const rerunReorder = document.getElementById("rerun-reorder");
  const deleteDataset = document.getElementById("delete-dataset");
  const datasetList = document.getElementById("dataset-list");
  const savedDatasets = document.getElementById("saved-datasets");

  const dropzones = document.querySelectorAll(".dropzone");

  function initDropzone(dz) {
    const input = dz.querySelector("input[type=file]");
    const preview = dz.querySelector(".dropzone-preview");
    const inner = dz.querySelector(".dropzone-inner");

    ["dragenter", "dragover"].forEach((evt) => {
      dz.addEventListener(evt, (e) => {
        e.preventDefault();
        e.stopPropagation();
        dz.classList.add("dragover");
      });
    });
    ["dragleave", "drop"].forEach((evt) => {
      dz.addEventListener(evt, (e) => {
        e.preventDefault();
        e.stopPropagation();
        dz.classList.remove("dragover");
      });
    });
    dz.addEventListener("drop", (e) => {
      const file = e.dataTransfer.files[0];
      if (file) {
        const selection = new DataTransfer();
        selection.items.add(file);
        input.files = selection.files;
        handleFile(input, file, preview);
      }
    });
    dz.addEventListener("click", (e) => {
      if (e.target === dz || e.target === inner || e.target.closest(".dropzone-inner")) {
        input.click();
      }
    });
    input.addEventListener("change", () => {
      handleFile(input, input.files[0], preview);
    });
  }

  function handleFile(input, file, preview) {
    if (!file || !file.name.match(/\.(csv|tsv|txt)$/i)) {
      input.value = '';
      delete input.dataset.filename;
      preview.textContent = '';
      preview.classList.add('hidden');
      input.closest('.dropzone').classList.remove('has-file');
      checkReady();
      showError("Please upload a .csv, .tsv, or .txt file");
      return;
    }
    clearError();
    input.dataset.filename = file.name;
    preview.textContent = file.name;
    preview.classList.remove("hidden");
    input.closest(".dropzone").classList.add("has-file");
    checkReady();
  }

  function checkReady() {
    const inv = inventoryFile.dataset.filename;
    const ord = ordersFile.dataset.filename;
    runBtn.disabled = sampleBtn.disabled || !(inv && ord);
  }

  function showError(msg) {
    errorMsg.textContent = msg;
    errorMsg.hidden = false;
    document.getElementById('limit-upgrade').hidden = !/5 (free )?reports|\bpro\b|50 skus/i.test(msg);
  }

  function clearError() {
    errorMsg.hidden = true;
    document.getElementById('limit-upgrade').hidden = true;
    errorMsg.textContent = "";
  }

  function setLoading(loading) {
    runBtn.querySelector('.btn-loading').classList.toggle('hidden', !loading);
    runBtn.querySelector(".btn-text").hidden = loading;
    runBtn.querySelector(".btn-loading").hidden = !loading;
    sampleBtn.disabled = loading;
    checkReady();
    reportWrap.querySelectorAll('button').forEach(button => button.disabled = loading);
  }

  function renderMarkdown(md) {
    // Simple markdown -> HTML: headings, tables, bold, lists, blockquote, hr
    let html = md
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;");

    // Headings
    html = html.replace(/^### (.+)$/gm, "<h3>$1</h3>");
    html = html.replace(/^## (.+)$/gm, "<h2>$1</h2>");
    html = html.replace(/^# (.+)$/gm, "<h1>$1</h1>");

    // Horizontal rule
    html = html.replace(/^---$/gm, "<hr />");

    // Bold
    html = html.replace(/\*\*(.+?)\*\*/g, "<strong>$1</strong>");

    // Blockquotes
    html = html.replace(/^&gt; (.+)$/gm, "<blockquote>$1</blockquote>");

    // Lists
    html = html.replace(/^- (.+)$/gm, "<li>$1</li>");
    html = html.replace(/(<li>.*<\/li>)/s, "<ul>$1</ul>");

    // Tables
    const tableRegex = /^\|(.+)\|\n\|([-\s|:]+)\|\n((?:\|.+\|\n?)+)/gm;
    html = html.replace(tableRegex, (match, header, sep, rows) => {
      const th = header.split("|").map((h) => `<th>${h.trim()}</th>`).join("");
      const tr = rows.trim().split("\n").map((r) => {
        const cells = r.split("|").slice(1, -1).map((c) => `<td>${c.trim()}</td>`).join("");
        return `<tr>${cells}</tr>`;
      }).join("");
      return `<table><thead><tr>${th}</tr></thead><tbody>${tr}</tbody></table>`;
    });

    // Paragraphs (simple)
    html = html.replace(/^(?!<[hultb])(.+)$/gm, "<p>$1</p>");
    html = html.replace(/<p><\/p>/g, "");

    return html;
  }

  async function uploadFiles(invFile, ordFile, apiKey) {
    const invText = await invFile.text();
    const ordText = await ordFile.text();

    const res = await fetch(`${WORKER_URL}/api/upload`, {
      method: "POST",
      headers: { "content-type": "application/json", "x-stockcash-device": deviceId() },
      body: JSON.stringify({ inventory: invText, orders: ordText, apiKey: apiKey || undefined }),
    });

    const data = await res.json();
    if (!res.ok) throw new Error(data.error || "Upload failed");
    return data.datasetId;
  }

  async function runReport(datasetId, tool, detail, format, apiKey) {
    const res = await fetch(`${WORKER_URL}/api/report`, {
      method: "POST",
      headers: { "content-type": "application/json", "x-stockcash-device": deviceId() },
      body: JSON.stringify({ datasetId, tool, detail, format, apiKey: apiKey || undefined }),
    });

    const data = await res.json();
    if (!res.ok) throw new Error(data.error || "Report failed");
    // The gateway can wrap a JSON-RPC response or SSE stream in report.
    const raw = data.report?.trim();
    if (!raw) throw new Error('Empty report. Please retry.');
    if (/^data:/m.test(raw) || raw.startsWith('{')) {
      const frames = raw.startsWith('{') ? [raw] : raw.split(/\r?\n/).filter(line => /^data:\s*\{/.test(line)).map(line => line.slice(5));
      const rpc = frames.map(line => JSON.parse(line)).find(frame => frame.result || frame.error);
      const text = rpc?.result?.content?.filter(part => part.type === 'text').map(part => part.text).join('\n');
      if (rpc?.error || rpc?.result?.isError || !text) throw new Error(rpc?.error?.message || text || 'Report unavailable. Please retry.');
      data.report = text;
    }
    document.getElementById('pro-offer').hidden = data.plan === 'pro';
    const coverage = data.report.match(/Free plan analyzes the top (\d+) SKUs by cash tied — showing (\d+) of (\d+)/);
    const note = document.getElementById('coverage-note');
    note.hidden = !coverage;
    note.textContent = coverage ? `Partial report: ${coverage[2]} of ${coverage[3]} SKUs. Totals exclude the remaining SKUs. Pro covers your full catalog.` : '';
    rerunReorder.textContent = data.plan === 'pro' ? 'Reorder plan' : 'Reorder plan · Pro';
    return data;
  }

  async function deleteDatasetApi(datasetId, apiKey) {
    const res = await fetch(`${WORKER_URL}/api/dataset/delete`, {
      method: "POST",
      headers: { "content-type": "application/json", "x-stockcash-device": deviceId() },
      body: JSON.stringify({ datasetId, apiKey: apiKey || undefined }),
    });

    const data = await res.json();
    if (!res.ok) throw new Error(data.error || "Delete failed");
    return data;
  }

  function saveDatasetList(list) {
    localStorage.setItem("stockcash_datasets", JSON.stringify(list));
  }

  function loadDatasetList() {
    try {
      return JSON.parse(localStorage.getItem("stockcash_datasets") || "[]");
    } catch {
      return [];
    }
  }

  function renderDatasetList() {
    const list = loadDatasetList();
    if (list.length === 0) {
      savedDatasets.hidden = true;
      return;
    }
    datasetList.innerHTML = list
      .map(
        (d) => `
      <li style="display:flex;justify-content:space-between;align-items:center;padding:0.5rem 0;border-bottom:1px solid var(--border)">
        <div>
          <strong>${d.invName}</strong> + <strong>${d.ordName}</strong>
          <span class="small dim" style="margin-left:0.5rem">${d.date}</span>
        </div>
        <button class="btn btn-sm btn-ghost" data-token="${d.token}" style="color:#f87171;border-color:#f87171">Delete</button>
      </li>
    `
      )
      .join("");
    savedDatasets.hidden = false;

    datasetList.querySelectorAll("button[data-token]").forEach((btn) => {
      btn.addEventListener("click", async () => {
        const token = btn.dataset.token;
        try {
          await deleteDatasetApi(token, apiKeyInput.value.trim() || undefined);
          const list = loadDatasetList().filter((d) => d.token !== token);
          saveDatasetList(list);
          renderDatasetList();
          if (datasetId === token) {
            reportWrap.hidden = true;
            datasetId = null;
          }
        } catch (e) {
          showError(e.message);
        }
      });
    });
  }

  async function checkSession() {
    try {
      const { createClient } = await import(
        "https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2/+esm"
      );
      supabaseClient = createClient(SUPABASE_URL, ANON_KEY);
      const { data } = await supabaseClient.auth.getSession();
      session = data.session;
      if (session) {
        // Get API key via RPC
        const { data: keyData } = await supabaseClient.rpc("ensure_api_key");
        if (keyData) {
          apiKeyInput.value = keyData;
          apiKeyInput.type = "password";
          keyHint.textContent = "Using your account: Pro = 500, Free = 5 reports a day.";
          apiKeyRow.hidden = false;
          signinLink.hidden = true;
        }
      } else {
        apiKeyRow.hidden = false;
        signinLink.hidden = false;
        keyHint.textContent = "Sign in to keep your history. Free accounts get 5 reports a day, the same as guests.";
      }
    } catch {
      // Supabase not available or not configured
      apiKeyRow.hidden = false;
      signinLink.hidden = false;
    }
  }

  // Event listeners
  dropzones.forEach(initDropzone);

  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    clearError();
    setLoading(true);
    track("upload_start", { source: "own_files" });
    track("upload_run_click", { source: "own_files" });

    const invFile = inventoryFile.files[0];
    const ordFile = ordersFile.files[0];
    const apiKey = apiKeyInput.value.trim() || undefined;

    try {
      reportWrap.hidden = true;
      datasetId = await uploadFiles(invFile, ordFile, apiKey);

      // Save to localStorage
      const list = loadDatasetList();
      list.unshift({
        token: datasetId,
        invName: invFile.name,
        ordName: ordFile.name,
        date: new Date().toLocaleDateString(),
      });
      if (list.length > 10) list.length = 10;
      saveDatasetList(list);
      renderDatasetList();
      const result = await runReport(datasetId, 'cash_summary', 'brief', 'markdown', apiKey);
      reportContent.innerHTML = renderMarkdown(result.report);
      reportWrap.hidden = false;
      noteResultShown();
      track('own_report_success');
      track('upload_complete', { source: 'own_files' });
      reportWrap.scrollIntoView({block:'start'});
    } catch (e) {
      showError(e.message);
    } finally {
      setLoading(false);
    }
  });

  // Load golden fixtures as sample data
  async function loadGoldenFixtures() {
    try {
      const [invRes, ordRes] = await Promise.all([
        fetch("/examples/golden-inventory.csv"),
        fetch("/examples/golden-orders.csv")
      ]);
      if (!invRes.ok || !ordRes.ok) throw new Error("Failed to load golden fixtures");
      const invText = await invRes.text();
      const ordText = await ordRes.text();
      return { inventory: invText, orders: ordText };
    } catch (e) {
      // Sample CSVs live in /examples; if they cannot be fetched, the caller shows an error.
      return null;
    }
  }

  sampleBtn.addEventListener("click", async () => {
    clearError();
    setLoading(true);
    track("upload_start", { source: "sample" });
    track("upload_run_click", { source: "sample" });
    const apiKey = apiKeyInput.value.trim() || undefined;
    try {
      // Try loading golden fixtures first
      const fixtures = await loadGoldenFixtures();
      if (!fixtures) {
        showError("Could not load the sample CSVs. Upload your own inventory and orders files instead.");
        setLoading(false);
        return;
      }
      const datasetIdResult = await uploadFiles(
        new Blob([fixtures.inventory], { type: "text/csv" }),
        new Blob([fixtures.orders], { type: "text/csv" }),
        apiKey
      );

      const result = await runReport(datasetIdResult, "cash_summary", "full", "markdown", apiKey);
      reportContent.innerHTML = renderMarkdown(result.report);
      reportWrap.hidden = false;
      noteResultShown();
      track("upload_complete", { source: "sample" });
      datasetId = datasetIdResult;

      // Save to localStorage
      const list = loadDatasetList();
      list.unshift({
        token: datasetIdResult,
        invName: "golden-inventory.csv",
        ordName: "golden-orders.csv",
        date: new Date().toLocaleDateString(),
      });
      if (list.length > 10) list.length = 10;
      saveDatasetList(list);
      renderDatasetList();
    } catch (e) {
      showError(e.message);
    } finally {
      setLoading(false);
    }
  });

  async function rerun(tool, detail) {
    if (!datasetId || datasetId === "demo") return;
    clearError();
    setLoading(true);
    const apiKey = apiKeyInput.value.trim() || undefined;
    try {
      const result = await runReport(datasetId, tool, detail, "markdown", apiKey);
      reportContent.innerHTML = renderMarkdown(result.report);
    } catch (e) {
      showError(e.message);
    } finally {
      setLoading(false);
    }
  }

  rerunFull.addEventListener("click", () => rerun("cash_summary", "full"));
  rerunDead.addEventListener("click", () => rerun("dead_stock_report", "full"));
  rerunReorder.addEventListener('click', () => {
    if (!document.getElementById('pro-offer').hidden) {
      window.location.href = 'pricing.html';
      return;
    }
    rerun('reorder_plan', 'full');
  });
  document.getElementById('pro-link').addEventListener('click', () => track('report_pro_click'));

  deleteDataset.addEventListener("click", async () => {
    if (!datasetId || datasetId === "demo") return;
    clearError();
    const apiKey = apiKeyInput.value.trim() || undefined;
    try {
      await deleteDatasetApi(datasetId, apiKey);
      const list = loadDatasetList().filter((d) => d.token !== datasetId);
      saveDatasetList(list);
      renderDatasetList();
      reportWrap.hidden = true;
      datasetId = null;
    } catch (e) {
      showError(e.message);
    }
  });

  signinLink.addEventListener("click", () => {
    window.location.href = "login.html";
  });

  // Mobile menu toggle
  const toggle = document.querySelector(".nav-toggle");
  const mobileMenu = document.getElementById("mobile-menu");
  toggle?.addEventListener("click", () => {
    const expanded = toggle.getAttribute("aria-expanded") === "true";
    toggle.setAttribute("aria-expanded", String(!expanded));
    mobileMenu.hidden = expanded;
  });

  // Init
  setLoading(false);
  checkSession();
  renderDatasetList();
})();
