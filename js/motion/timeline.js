// About page timeline: an amber line draws down the timeline as you scroll (linked to the scroll
// position), and each numbered dot lights up when the line reaches it.
// Uses GSAP + ScrollTrigger (js/vendor). Styles are in css/motion/motion.css (.tl-progress, .is-lit).
// Without GSAP or with "reduce motion" nothing is added and the timeline stays as it was.
(() => {
  const timeline = document.querySelector(".timeline");
  const gsap = window.gsap, ST = window.ScrollTrigger;
  if (!timeline || !gsap || !ST || matchMedia("(prefers-reduced-motion: reduce)").matches) return;
  gsap.registerPlugin(ST);

  const line = document.createElement("span");
  line.className = "tl-progress";
  line.setAttribute("aria-hidden", "true");
  timeline.prepend(line);

  // The line grows from the first dot to the last as the middle of the screen passes them
  gsap.to(line, {
    scaleY: 1, ease: "none",
    scrollTrigger: { trigger: timeline, start: "top 55%", end: "bottom 55%", scrub: 0.4 },
  });
  // Each dot lights up as the middle of the screen reaches it, and dims again when scrolling back
  timeline.querySelectorAll(".tl-dot").forEach((dot) => {
    ST.create({
      trigger: dot, start: "center 55%",
      onEnter: () => dot.classList.add("is-lit"),          // stays lit after the dot scrolls away
      onLeaveBack: () => dot.classList.remove("is-lit"),   // goes dark only when scrolling back above it
    });
  });
})();
