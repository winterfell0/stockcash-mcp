/* Autoplaying generative-UI demo for the landing page.
   Plays once when scrolled into view, can be paused or replayed.
   Respects prefers-reduced-motion by showing the finished state. */

(function () {
  "use strict";

  const root = document.querySelector("[data-scd]");
  if (!root) return;

  const promptEl = root.querySelector("[data-scd-prompt]");
  const steps = Array.from(root.querySelectorAll("[data-scd-step]"));
  const replayBtn = root.querySelector("[data-scd-replay]");
  const toggleBtn = root.querySelector("[data-scd-toggle]");
  const creditsEl = root.querySelector("[data-scd-credits]");

  const PROMPT =
    "How much cash is stuck in my stock? I exported inventory.csv and orders.csv.";

  const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)");
  // ?motion=1 forces the full animation (handy for demos and QA).
  const forceMotion = new URLSearchParams(window.location.search).has("motion");
  const still = () => reduceMotion.matches && !forceMotion;
  if (forceMotion) root.classList.add("scd-motion");

  let token = 0;
  let playing = false;
  let visible = false;
  let paused = false;
  let started = false;
  let done = false;

  const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

  function reset() {
    steps.forEach((el) => el.classList.remove("in"));
    if (promptEl) {
      promptEl.textContent = "";
      const caret = document.createElement("span");
      caret.className = "scd-caret";
      caret.setAttribute("data-scd-caret", "");
      promptEl.appendChild(caret);
    }
    if (creditsEl) creditsEl.textContent = "Unlimited";
  }

  function showFinal() {
    reset();
    if (promptEl) promptEl.textContent = PROMPT;
    steps.forEach((el) => el.classList.add("in"));
    if (creditsEl) creditsEl.textContent = "Unlimited · Pro";
  }

  function typePrompt(my) {
    return new Promise((resolve) => {
      if (!promptEl) return resolve();
      const caret = promptEl.querySelector("[data-scd-caret]");
      let i = 0;
      const tick = () => {
        if (my !== token) return resolve();
        i += 1;
        const text = PROMPT.slice(0, i);
        if (caret) {
          promptEl.textContent = text;
          promptEl.appendChild(caret);
        } else {
          promptEl.textContent = text;
        }
        if (i >= PROMPT.length) {
          if (caret) setTimeout(() => caret.remove(), 600);
          return resolve();
        }
        const ch = PROMPT[i - 1];
        const delay = ch === " " ? 26 : 16 + Math.random() * 34;
        setTimeout(tick, delay);
      };
      tick();
    });
  }

  async function play() {
    if (playing) return;
    playing = true;
    paused = false;
    done = false;
    const my = ++token;

    if (toggleBtn) {
      toggleBtn.textContent = "Pause";
      toggleBtn.hidden = still();
    }

    reset();
    await sleep(320);
    if (my !== token) return finish(my);

    await typePrompt(my);
    if (my !== token) return finish(my);

    await sleep(380);
    for (const step of steps) {
      if (my !== token) return finish(my);
      while (paused && my === token) await sleep(120);
      step.classList.add("in");
      const hold = Number(step.getAttribute("data-hold") || 560);
      await sleep(hold);
    }

    if (my !== token) return finish(my);
    if (creditsEl) creditsEl.textContent = "Unlimited · Pro";
    if (toggleBtn) {
      toggleBtn.textContent = "Replay";
      toggleBtn.hidden = true;
    }
    done = true;
    finish(my);
  }

  function finish(my) {
    if (my === token) playing = false;
  }

  replayBtn?.addEventListener("click", () => {
    token += 1;
    playing = false;
    play();
  });

  toggleBtn?.addEventListener("click", () => {
    if (!playing) {
      play();
      return;
    }
    paused = !paused;
    toggleBtn.textContent = paused ? "Resume" : "Pause";
  });

  // Reduced motion: show the finished answer, but keep Replay so the
  // animation is still one click away.
  if (still()) {
    showFinal();
    if (toggleBtn) toggleBtn.hidden = true;
    return;
  }

  const observer = new IntersectionObserver(
    (entries) => {
      for (const entry of entries) {
        visible = entry.isIntersecting;
        if (visible && !started) {
          started = true;
          play();
        }
      }
    },
    { threshold: 0.2 },
  );
  observer.observe(root);

  document.addEventListener("visibilitychange", () => {
    if (document.hidden) {
      token += 1;
      playing = false;
    } else if (visible && started && !done) {
      play();
    }
  });
})();
