/* Setup Demo Generative UI — autoplays on scroll, replay/pause controls.
   Similar to demo.js but for the 4-step setup walkthrough. */
(function () {
  "use strict";

  const root = document.querySelector("[data-sud]");
  if (!root) return;

  const steps = Array.from(root.querySelectorAll("[data-sud-step]"));
  const replayBtn = root.querySelector("[data-sud-replay]");
  const toggleBtn = root.querySelector("[data-sud-toggle]");
  const hintEl = root.querySelector(".sud-hint");

  const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)");
  const forceMotion = new URLSearchParams(window.location.search).has("motion");
  const still = () => reduceMotion.matches && !forceMotion;
  if (forceMotion) root.classList.add("sud-motion");

  let token = 0;
  let playing = false;
  let visible = false;
  let paused = false;
  let started = false;
  let done = false;

  const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

  function reset() {
    steps.forEach((el) => el.classList.remove("in"));
    if (hintEl) hintEl.textContent = "~30 seconds total";
  }

  function showFinal() {
    reset();
    steps.forEach((el) => el.classList.add("in"));
    if (hintEl) hintEl.textContent = "Done · ~30 seconds total";
  }

  async function typeCommand(el, text, speed = 12) {
    if (!el) return;
    el.classList.add("typing");
    el.textContent = "";
    for (let i = 0; i < text.length; i++) {
      el.textContent = text.slice(0, i + 1);
      await sleep(speed + Math.random() * 8);
    }
    el.classList.remove("typing");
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
    await sleep(300);
    if (my !== token) return finish(my);

    for (const step of steps) {
      if (my !== token) return finish(my);
      while (paused && my === token) await sleep(120);

      const hold = Number(step.getAttribute("data-hold") || 500);
      const cmdEl = step.querySelector(".sud-cmd");
      const cmdText = cmdEl?.getAttribute("data-sud-type");

      step.classList.add("in");

      if (cmdEl && cmdText) {
        await sleep(200);
        if (my !== token) return finish(my);
        await typeCommand(cmdEl, cmdText);
      }

      await sleep(hold);
    }

    if (my !== token) return finish(my);
    if (hintEl) hintEl.textContent = "Done · ~30 seconds total";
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
    { threshold: 0.25 },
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